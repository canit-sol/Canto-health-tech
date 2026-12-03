import secrets
from typing import Optional
from datetime import datetime, date, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from database import get_db
from auth import get_current_user, require_any_role, UserContext

router = APIRouter(prefix="/api/schedules", tags=["Schedules & Collision Prevention"])


def _enforce_assignment_schedule_access(
    user: UserContext,
    hospital_id: str,
    doctor_id: str,
    action_desc: str,
) -> None:
    if user.is_super_admin:
        return
    if user.is_hospital_admin:
        if hospital_id not in user.hospital_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Cannot {action_desc} for another hospital.",
            )
        return
    if user.is_doctor:
        if user.user_id != doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: Cannot {action_desc} for another doctor.",
            )
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Forbidden: Insufficient role permissions.",
    )


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------

class ScheduleRuleRequest(BaseModel):
    id: Optional[str] = None
    doctor_assignment_id: str
    day_of_week: int = Field(..., ge=0, le=6, description="0=Sun..6=Sat")
    session_type: str = Field(..., pattern="^(morning|afternoon|evening|full_day|custom)$")
    start_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    break_start_time: Optional[str] = None
    break_end_time: Optional[str] = None
    slot_duration_minutes: int = Field(20, ge=5, le=120)
    effective_start_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    effective_end_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_active: bool = True


class ScheduleExceptionRequest(BaseModel):
    hospital_id: Optional[str] = None
    branch_id: Optional[str] = None
    doctor_assignment_id: Optional[str] = None
    exception_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    session_type: str = "full_day"
    exception_type: str = Field(
        ...,
        pattern="^(doctor_leave|hospital_holiday|branch_closure|modified_hours|additional_session|break_override)$"
    )
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    break_start_time: Optional[str] = None
    break_end_time: Optional[str] = None
    slot_duration_minutes: Optional[int] = None
    reason: Optional[str] = None
    is_facility_closure: bool = False


class GenerateSlotsRequest(BaseModel):
    doctor_assignment_id: str
    start_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    days_count: int = Field(7, ge=1, le=90)


# ---------------------------------------------------------------------------
# GET /assignments/{id} — Weekly schedule for one assignment
# ---------------------------------------------------------------------------

@router.get("/assignments/{assignment_id}")
def get_assignment_schedule(
    assignment_id: str,
    user: UserContext = Depends(require_any_role)
):
    """
    Get weekly schedule rules and schedule exceptions for a doctor assignment.
    Enforces default-deny tenant and doctor boundaries.
    """
    with get_db() as conn:
        assign = conn.execute(
            """
            SELECT da.doctor_id, b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE da.id = ?
            """,
            (assignment_id,)
        ).fetchone()

        if not assign:
            raise HTTPException(status_code=404, detail="Doctor assignment not found.")

        _enforce_assignment_schedule_access(
            user, assign["hospital_id"], assign["doctor_id"], "view schedule"
        )

        rules = conn.execute(
            """
            SELECT * FROM schedule_rules
            WHERE doctor_assignment_id = ? AND is_active = 1
            ORDER BY day_of_week, start_time
            """,
            (assignment_id,)
        ).fetchall()

        exceptions = conn.execute(
            """
            SELECT * FROM schedule_exceptions
            WHERE doctor_assignment_id = ?
            ORDER BY exception_date ASC
            """,
            (assignment_id,)
        ).fetchall()

        return {
            "doctor_assignment_id": assignment_id,
            "rules": [dict(r) for r in rules],
            "exceptions": [dict(e) for e in exceptions]
        }


# ---------------------------------------------------------------------------
# POST /rules — Upsert a schedule rule with cross-hospital collision detection
# ---------------------------------------------------------------------------

@router.post("/rules")
def upsert_schedule_rule(req: ScheduleRuleRequest, user: UserContext = Depends(require_any_role)):
    """
    Upserts a schedule rule with strict Cross-Hospital Collision Prevention.
    Verifies that the doctor does not have an overlapping shift on the same day
    across ANY hospital or branch.
    """
    # Validate effective date range
    if req.effective_start_date and req.effective_end_date:
        if req.effective_start_date > req.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="effective_start_date must be on or before effective_end_date."
            )

    # Validate time window
    if req.start_time >= req.end_time:
        raise HTTPException(status_code=400, detail="start_time must be before end_time.")

    with get_db(immediate=True) as conn:
        # 1. Resolve doctor_id from assignment
        assign = conn.execute(
            """
            SELECT da.doctor_id, b.name as branch_name, h.name as hospital_name, b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE da.id = ?
            """,
            (req.doctor_assignment_id,)
        ).fetchone()

        if not assign:
            raise HTTPException(status_code=404, detail="Doctor assignment not found.")

        doctor_id = assign["doctor_id"]

        # Permission check
        _enforce_assignment_schedule_access(
            user, assign["hospital_id"], doctor_id, "modify schedule"
        )

        # 2. Find existing rule (for upsert — identifies which rule id to exclude from conflict check)
        existing_target_rule = conn.execute(
            """
            SELECT id FROM schedule_rules
            WHERE doctor_assignment_id = ? AND day_of_week = ? AND session_type = ?
            """,
            (req.doctor_assignment_id, req.day_of_week, req.session_type)
        ).fetchone()

        rule_id = req.id or (existing_target_rule["id"] if existing_target_rule else f"sr-{secrets.token_hex(8)}")

        # 3. CROSS-HOSPITAL COLLISION CHECK
        existing_rules = conn.execute(
            """
            SELECT sr.id, sr.start_time, sr.end_time, sr.session_type,
                   h.name as hospital_name, b.name as branch_name
            FROM schedule_rules sr
            JOIN doctor_assignments da ON sr.doctor_assignment_id = da.id
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            JOIN hospitals h ON b.hospital_id = h.id
            WHERE da.doctor_id = ?
              AND sr.day_of_week = ?
              AND sr.is_active = 1
              AND sr.id != ?
            """,
            (doctor_id, req.day_of_week, rule_id)
        ).fetchall()

        for er in existing_rules:
            if (req.start_time < er["end_time"]) and (req.end_time > er["start_time"]):
                day_names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Scheduling Conflict: Doctor already has an active {er['session_type']} shift "
                        f"at {er['hospital_name']} ({er['branch_name']}) from {er['start_time']} to {er['end_time']} "
                        f"on {day_names[req.day_of_week]}. Shifts across facilities must not overlap."
                    )
                )

        # 4. Upsert the rule
        conn.execute(
            """
            INSERT OR REPLACE INTO schedule_rules (
                id, doctor_assignment_id, day_of_week, session_type, start_time, end_time,
                break_start_time, break_end_time, slot_duration_minutes,
                effective_start_date, effective_end_date, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rule_id, req.doctor_assignment_id, req.day_of_week, req.session_type,
                req.start_time, req.end_time, req.break_start_time, req.break_end_time,
                req.slot_duration_minutes, req.effective_start_date, req.effective_end_date,
                int(req.is_active)
            )
        )

        return {
            "success": True,
            "message": "Schedule rule saved successfully.",
            "rule_id": rule_id
        }


# ---------------------------------------------------------------------------
# POST /exceptions — Create a schedule exception
# ---------------------------------------------------------------------------

@router.post("/exceptions")
def create_schedule_exception(req: ScheduleExceptionRequest, user: UserContext = Depends(require_any_role)):
    """
    Creates a schedule exception:
    - doctor_leave: Doctor absent (all slots for that assignment suppressed).
    - hospital_holiday: Facility holiday (all doctors at hospital suppressed).
    - branch_closure: Specific branch closed (all doctors at branch suppressed).
    - modified_hours: Override shift window on a specific date.
    - additional_session: Add a one-off extra session on a date.
    - break_override: Override break window on a specific date.
    """
    # Validate that at least one scope is provided
    if not req.doctor_assignment_id and not req.hospital_id and not req.branch_id:
        raise HTTPException(
            status_code=400,
            detail="At least one of doctor_assignment_id, hospital_id, or branch_id must be provided."
        )

    # Validate time fields for exceptions that require them
    time_required_types = {"modified_hours", "additional_session", "break_override"}
    if req.exception_type in time_required_types:
        if not req.start_time or not req.end_time:
            raise HTTPException(
                status_code=400,
                detail=f"start_time and end_time are required for exception_type '{req.exception_type}'."
            )

    with get_db(immediate=True) as conn:
        # Enforce default-deny tenancy and role check
        if not user.is_super_admin:
            if user.is_hospital_admin:
                if req.hospital_id and req.hospital_id not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot create schedule exception for another hospital."
                    )
                if req.branch_id:
                    br = conn.execute("SELECT hospital_id FROM branches WHERE id = ?", (req.branch_id,)).fetchone()
                    if br and br["hospital_id"] not in user.hospital_ids:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Forbidden: Cannot create schedule exception for another hospital."
                        )
                if req.doctor_assignment_id:
                    asgn = conn.execute(
                        """
                        SELECT b.hospital_id, da.doctor_id FROM doctor_assignments da
                        JOIN branch_departments bd ON da.branch_department_id = bd.id
                        JOIN branches b ON bd.branch_id = b.id
                        WHERE da.id = ?
                        """,
                        (req.doctor_assignment_id,)
                    ).fetchone()
                    if asgn and asgn["hospital_id"] not in user.hospital_ids:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Forbidden: Cannot create schedule exception for another hospital."
                        )
            elif user.is_doctor:
                if req.hospital_id or req.branch_id or not req.doctor_assignment_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Doctors may only create exceptions for their own assignment."
                    )
                asgn = conn.execute(
                    "SELECT doctor_id FROM doctor_assignments WHERE id = ?",
                    (req.doctor_assignment_id,),
                ).fetchone()
                if not asgn or asgn["doctor_id"] != user.user_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot create schedule exception for another doctor."
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Insufficient role permissions."
                )

        exception_id = f"ex-{secrets.token_hex(8)}"
        now_iso = datetime.now(timezone.utc).isoformat()

        conn.execute(
            """
            INSERT INTO schedule_exceptions (
                id, hospital_id, branch_id, doctor_assignment_id, exception_date,
                session_type, exception_type, start_time, end_time, break_start_time,
                break_end_time, slot_duration_minutes, reason, is_facility_closure, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                exception_id, req.hospital_id, req.branch_id, req.doctor_assignment_id,
                req.exception_date, req.session_type, req.exception_type, req.start_time,
                req.end_time, req.break_start_time, req.break_end_time, req.slot_duration_minutes,
                req.reason, int(req.is_facility_closure), now_iso
            )
        )

        return {
            "success": True,
            "message": f"Schedule exception ({req.exception_type}) created for {req.exception_date}.",
            "exception_id": exception_id
        }


# ---------------------------------------------------------------------------
# POST /generate-slots — Generate discrete appointment slots
# ---------------------------------------------------------------------------

@router.post("/generate-slots")
def generate_slots(req: GenerateSlotsRequest, user: UserContext = Depends(require_any_role)):
    """
    Generates discrete appointment slots for a doctor assignment over a date window.

    Full exception handling:
    - doctor_leave / hospital_holiday / branch_closure: suppresses all slots for that date.
    - modified_hours: replaces the shift window (new start/end time override).
    - additional_session: appends an extra session on top of the regular schedule.
    - break_override: replaces the break window within the regular shift.

    Effective date guards:
    - Rules with effective_start_date / effective_end_date are only applied within that window.

    INSERT OR IGNORE protects already-booked slots from being overwritten.
    """
    with get_db(immediate=True) as conn:
        # Load assignment with hospital/branch context for facility-level exception queries
        assignment = conn.execute(
            """
            SELECT da.id, da.doctor_id,
                   b.id as branch_id, b.hospital_id
            FROM doctor_assignments da
            JOIN branch_departments bd ON da.branch_department_id = bd.id
            JOIN branches b ON bd.branch_id = b.id
            WHERE da.id = ? AND da.is_active = 1
            """,
            (req.doctor_assignment_id,)
        ).fetchone()

        if not assignment:
            raise HTTPException(status_code=404, detail="Active doctor assignment not found.")

        hospital_id = assignment["hospital_id"]
        branch_id = assignment["branch_id"]

        _enforce_assignment_schedule_access(
            user, hospital_id, assignment["doctor_id"], "generate slots"
        )

        # Load all active schedule rules for this assignment
        rules = conn.execute(
            "SELECT * FROM schedule_rules WHERE doctor_assignment_id = ? AND is_active = 1",
            (req.doctor_assignment_id,)
        ).fetchall()

        if not rules:
            return {
                "success": False,
                "message": "No active schedule rules found for assignment.",
                "slots_generated": 0
            }

        # Load all exceptions for this assignment, hospital, and branch
        # (covering all scopes: assignment-level, branch-level, hospital-level)
        exceptions = conn.execute(
            """
            SELECT * FROM schedule_exceptions
            WHERE (doctor_assignment_id = ?)
               OR (hospital_id = ? AND doctor_assignment_id IS NULL)
               OR (branch_id = ? AND doctor_assignment_id IS NULL)
            ORDER BY exception_date ASC
            """,
            (req.doctor_assignment_id, hospital_id, branch_id)
        ).fetchall()

        start_dt = datetime.strptime(req.start_date, "%Y-%m-%d").date()
        now_iso = datetime.now(timezone.utc).isoformat()
        slots_to_insert = []

        for offset in range(req.days_count):
            slot_date = start_dt + timedelta(days=offset)
            date_str = slot_date.isoformat()
            dow = (slot_date.weekday() + 1) % 7  # 0=Sun..6=Sat

            # Collect exceptions for this date
            day_exceptions = [e for e in exceptions if e["exception_date"] == date_str]

            # --- Suppression check: leave / holiday / closure ---
            is_suppressed = any(
                e["exception_type"] in ("doctor_leave", "hospital_holiday", "branch_closure")
                for e in day_exceptions
            )
            if is_suppressed:
                continue

            # Find rules applicable to this day of week
            day_rules = [
                r for r in rules
                if r["day_of_week"] == dow
                and _rule_is_effective(r, date_str)
            ]

            # Check if there is a full-day modified_hours exception
            full_day_mod = next(
                (e for e in day_exceptions
                 if e["exception_type"] == "modified_hours"
                 and e["session_type"] in ("full_day", "custom", None)
                 and (e["doctor_assignment_id"] == req.doctor_assignment_id or e["doctor_assignment_id"] is None)),
                None
            )

            if full_day_mod and full_day_mod["start_time"] and full_day_mod["end_time"]:
                # Full day override: replaces all regular schedule rules for this day
                slot_dur = full_day_mod["slot_duration_minutes"] or 20
                break_start_str = full_day_mod["break_start_time"]
                break_end_str = full_day_mod["break_end_time"]
                new_slots = _generate_session_slots(
                    slot_date, date_str, req.doctor_assignment_id,
                    "modified", full_day_mod["start_time"], full_day_mod["end_time"],
                    slot_dur, break_start_str, break_end_str,
                    now_iso, slot_idx_prefix=0
                )
                slots_to_insert.extend(new_slots)
            else:
                for r in day_rules:
                    # Session-specific modified_hours exception
                    mod_exc = next(
                        (e for e in day_exceptions
                         if e["exception_type"] == "modified_hours"
                         and e["session_type"] == r["session_type"]
                         and (e["doctor_assignment_id"] == req.doctor_assignment_id or e["doctor_assignment_id"] is None)),
                        None
                    )

                    # Break override exception for this session or day
                    break_exc = next(
                        (e for e in day_exceptions
                         if e["exception_type"] == "break_override"
                         and e["session_type"] in (r["session_type"], "full_day")
                         and (e["doctor_assignment_id"] == req.doctor_assignment_id or e["doctor_assignment_id"] is None)),
                        None
                    )

                    if mod_exc and mod_exc["start_time"] and mod_exc["end_time"]:
                        shift_start = mod_exc["start_time"]
                        shift_end = mod_exc["end_time"]
                        slot_dur = mod_exc["slot_duration_minutes"] or r["slot_duration_minutes"]
                        break_start_str = mod_exc["break_start_time"]
                        break_end_str = mod_exc["break_end_time"]
                    else:
                        shift_start = r["start_time"]
                        shift_end = r["end_time"]
                        slot_dur = r["slot_duration_minutes"]
                        break_start_str = r["break_start_time"]
                        break_end_str = r["break_end_time"]

                    if break_exc and break_exc["break_start_time"] and break_exc["break_end_time"]:
                        break_start_str = break_exc["break_start_time"]
                        break_end_str = break_exc["break_end_time"]

                    new_slots = _generate_session_slots(
                        slot_date, date_str, req.doctor_assignment_id,
                        r["session_type"], shift_start, shift_end,
                        slot_dur, break_start_str, break_end_str,
                        now_iso, slot_idx_prefix=0
                    )
                    slots_to_insert.extend(new_slots)

            # --- Additional session exceptions (append extra slots) ---
            for add_exc in day_exceptions:
                if add_exc["exception_type"] != "additional_session":
                    continue
                if not add_exc["start_time"] or not add_exc["end_time"]:
                    continue
                extra_dur = add_exc["slot_duration_minutes"] or 20
                extra_slots = _generate_session_slots(
                    slot_date, date_str, req.doctor_assignment_id,
                    "additional", add_exc["start_time"], add_exc["end_time"],
                    extra_dur, add_exc["break_start_time"], add_exc["break_end_time"],
                    now_iso, slot_idx_prefix=900
                )
                slots_to_insert.extend(extra_slots)

        # INSERT OR IGNORE — never overwrite booked slots
        conn.executemany(
            """
            INSERT OR IGNORE INTO appointment_slots (
                id, doctor_assignment_id, slot_date, start_time, end_time,
                start_timestamp_utc, end_timestamp_utc, status, reserved_until, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            slots_to_insert
        )

        return {
            "success": True,
            "message": f"Slots generated successfully for next {req.days_count} days.",
            "slots_generated": len(slots_to_insert)
        }


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _rule_is_effective(rule, date_str: str) -> bool:
    """
    Returns True if the schedule rule is effective on the given date.
    Rules without effective dates are always effective.
    """
    eff_start = rule["effective_start_date"]
    eff_end = rule["effective_end_date"]
    if eff_start and date_str < eff_start:
        return False
    if eff_end and date_str > eff_end:
        return False
    return True


def _generate_session_slots(
    slot_date: date,
    date_str: str,
    doctor_assignment_id: str,
    session_type: str,
    shift_start: str,
    shift_end: str,
    slot_dur: int,
    break_start_str: Optional[str],
    break_end_str: Optional[str],
    now_iso: str,
    slot_idx_prefix: int = 0,
) -> list:
    """
    Generates a list of slot tuples for a single session window.
    Skips slots that fall within the break window.
    Returns list of tuples matching appointment_slots INSERT order.
    """
    start_h, start_m = map(int, shift_start.split(":"))
    end_h, end_m = map(int, shift_end.split(":"))

    curr_dt = datetime(slot_date.year, slot_date.month, slot_date.day, start_h, start_m)
    end_dt = datetime(slot_date.year, slot_date.month, slot_date.day, end_h, end_m)

    break_start_dt = None
    break_end_dt = None
    if break_start_str and break_end_str:
        bsh, bsm = map(int, break_start_str.split(":"))
        beh, bem = map(int, break_end_str.split(":"))
        break_start_dt = datetime(slot_date.year, slot_date.month, slot_date.day, bsh, bsm)
        break_end_dt = datetime(slot_date.year, slot_date.month, slot_date.day, beh, bem)

    slots = []
    slot_idx = slot_idx_prefix

    while curr_dt + timedelta(minutes=slot_dur) <= end_dt:
        slot_end = curr_dt + timedelta(minutes=slot_dur)

        # Skip slots overlapping break
        in_break = False
        if break_start_dt and break_end_dt:
            if not (slot_end <= break_start_dt or curr_dt >= break_end_dt):
                in_break = True

        if not in_break:
            slot_id = f"slot-{doctor_assignment_id}-{date_str}-{session_type}-{slot_idx}"
            t_start = curr_dt.strftime("%H:%M")
            t_end = slot_end.strftime("%H:%M")
            utc_start = curr_dt.replace(tzinfo=timezone.utc).isoformat()
            utc_end = slot_end.replace(tzinfo=timezone.utc).isoformat()

            slots.append((
                slot_id, doctor_assignment_id, date_str, t_start, t_end,
                utc_start, utc_end, "available", None, now_iso
            ))
            slot_idx += 1

        curr_dt = slot_end

    return slots
