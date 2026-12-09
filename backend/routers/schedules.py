"""
CANTO Health Tech — Schedules, Exceptions & Slot Generation Router
100% backed by Zoho Catalyst Data Store (`schedule_rules`, `schedule_exceptions`,
`appointment_slots`, `doctor_assignments`, `branch_departments`, `branches`,
`hospitals`, `calendars`, `audit_logs`). Zero SQLite or local persistence.
"""

import json
import secrets
from typing import Optional, List, Dict, Any, Set
from datetime import datetime, date, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from catalyst_store import catalyst_store, CatalystDuplicateError
from auth import require_any_role, UserContext

router = APIRouter(prefix="/api/schedules", tags=["Schedules & Collision Prevention"])

ALLOWED_SLOT_DURATIONS = {5, 10, 15, 20, 30, 45, 60}
DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]


def _write_audit_log(
    user_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: str,
    old_values: Optional[Dict[str, Any]] = None,
    new_values: Optional[Dict[str, Any]] = None,
) -> None:
    try:
        catalyst_store.insert(
            "audit_logs",
            {
                "id": f"aud-{secrets.token_hex(6)}",
                "user_id": user_id,
                "action": action[:20],
                "entity_type": entity_type[:50],
                "entity_id": str(entity_id)[:64],
                "old_values": json.dumps(old_values, default=str) if old_values is not None else None,
                "new_values": json.dumps(new_values, default=str) if new_values is not None else None,
            },
        )
    except Exception:
        pass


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


def _resolve_assignment_context(
    assignment_id: str,
    *,
    require_active: bool = False,
) -> Optional[Dict[str, Any]]:
    da = catalyst_store.find_one("doctor_assignments", id=assignment_id)
    if not da:
        return None
    if require_active and not bool(da.get("is_active", True)):
        return None

    branch_id = da.get("branch_id")
    if not branch_id and da.get("branch_department_id"):
        bd = catalyst_store.find_one("branch_departments", id=da["branch_department_id"])
        if bd:
            branch_id = bd.get("branch_id")
    if not branch_id:
        return None

    branch = catalyst_store.find_one("branches", id=branch_id)
    if not branch:
        return None

    hospital = catalyst_store.find_one("hospitals", id=branch["hospital_id"])
    return {
        "assignment": da,
        "doctor_id": da["doctor_id"],
        "branch_id": branch["id"],
        "branch_name": branch.get("name") or branch.get("branch_name") or "",
        "hospital_id": branch["hospital_id"],
        "hospital_name": (hospital.get("name") if hospital else None) or "",
    }


def _resolve_calendar_id(assignment_id: str) -> str:
    cal = catalyst_store.find_one("calendars", doctor_assignment_id=assignment_id)
    if cal and cal.get("id"):
        return cal["id"]
    return f"cal-{assignment_id}"


def _build_assignment_lookup_maps() -> tuple[
    Dict[str, Dict[str, Any]],
    Dict[str, Dict[str, Any]],
    Dict[str, Dict[str, Any]],
    Dict[str, Dict[str, Any]],
]:
    assigns_by_id = {a["id"]: a for a in catalyst_store.list_all("doctor_assignments")}
    bd_by_id = {bd["id"]: bd for bd in catalyst_store.list_all("branch_departments")}
    branch_by_id = {b["id"]: b for b in catalyst_store.list_all("branches")}
    hosp_by_id = {h["id"]: h for h in catalyst_store.list_all("hospitals")}
    return assigns_by_id, bd_by_id, branch_by_id, hosp_by_id


def _assignment_branch_and_hospital(
    da: Dict[str, Any],
    bd_by_id: Dict[str, Dict[str, Any]],
    branch_by_id: Dict[str, Dict[str, Any]],
    hosp_by_id: Dict[str, Dict[str, Any]],
) -> tuple[Optional[str], str, Optional[str], str]:
    bd = bd_by_id.get(da.get("branch_department_id") or "")
    bid = (bd.get("branch_id") if bd else None) or da.get("branch_id")
    b = branch_by_id.get(bid or "")
    if not b:
        return None, "", None, ""
    hid = b.get("hospital_id")
    h = hosp_by_id.get(hid or "")
    return (
        b["id"],
        b.get("name") or b.get("branch_name") or "",
        hid,
        (h.get("name") if h else None) or "",
    )


def _validate_rule_fields(
    *,
    start_time: str,
    end_time: str,
    slot_duration_minutes: int,
    break_start_time: Optional[str],
    break_end_time: Optional[str],
    effective_start_date: Optional[str],
    effective_end_date: Optional[str],
) -> None:
    if effective_start_date and effective_end_date:
        if effective_start_date > effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="effective_start_date must be on or before effective_end_date.",
            )

    if start_time >= end_time:
        raise HTTPException(status_code=400, detail="start_time must be before end_time.")

    if slot_duration_minutes not in ALLOWED_SLOT_DURATIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"slot_duration_minutes must be one of {sorted(ALLOWED_SLOT_DURATIONS)}.",
        )

    if (break_start_time and not break_end_time) or (break_end_time and not break_start_time):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Both break_start_time and break_end_time must be provided together.",
        )

    if break_start_time and break_end_time:
        if break_start_time >= break_end_time:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="break_start_time must be before break_end_time.",
            )
        if break_start_time < start_time or break_end_time > end_time:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Break window must fall within the shift start_time and end_time.",
            )


def _rule_day_of_week(rule: Dict[str, Any]) -> int:
    val = rule.get("day_of_week")
    if val is None:
        val = rule.get("weekday", 0)
    return int(val)


def _rule_session_type(rule: Dict[str, Any]) -> str:
    return str(rule.get("session_type") or rule.get("session") or "morning")


def _rule_slot_duration(rule: Dict[str, Any]) -> int:
    val = rule.get("slot_duration_minutes")
    if val is None:
        val = rule.get("slot_duration", 20)
    return int(val)


def _check_doctor_rule_collisions(
    *,
    doctor_id: str,
    target_assignment_id: str,
    day_of_week: int,
    start_time: str,
    end_time: str,
    exclude_rule_ids: Set[str],
    all_rules: Optional[List[Dict[str, Any]]] = None,
) -> None:
    assigns_by_id, bd_by_id, branch_by_id, hosp_by_id = _build_assignment_lookup_maps()
    doctor_assign_ids = {
        aid for aid, da in assigns_by_id.items() if da.get("doctor_id") == doctor_id
    }
    rules_pool = all_rules if all_rules is not None else catalyst_store.select("schedule_rules", where={"is_active": True})

    for er in rules_pool:
        if not bool(er.get("is_active", True)):
            continue
        if er.get("id") in exclude_rule_ids:
            continue
        if er.get("doctor_assignment_id") not in doctor_assign_ids:
            continue
        if _rule_day_of_week(er) != day_of_week:
            continue

        er_start = str(er.get("start_time") or "")
        er_end = str(er.get("end_time") or "")
        if not er_start or not er_end:
            continue

        if (start_time < er_end) and (end_time > er_start):
            da = assigns_by_id.get(er.get("doctor_assignment_id") or "") or {}
            _, b_name, _, h_name = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
            er_sess = _rule_session_type(er)
            if er.get("doctor_assignment_id") == target_assignment_id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=(
                        f"Overlapping time range: Doctor already has an active {er_sess} shift "
                        f"from {er_start} to {er_end} on {DAY_NAMES[day_of_week]} at {b_name or 'this branch'}."
                    ),
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Scheduling Conflict: Doctor already has an active {er_sess} shift "
                    f"at {h_name} ({b_name}) from {er_start} to {er_end} "
                    f"on {DAY_NAMES[day_of_week]}. Shifts across facilities must not overlap."
                ),
            )


def _mirrored_rule_payload(
    *,
    rule_id: str,
    calendar_id: str,
    doctor_assignment_id: str,
    day_of_week: int,
    session_type: str,
    start_time: str,
    end_time: str,
    break_start_time: Optional[str],
    break_end_time: Optional[str],
    slot_duration_minutes: int,
    effective_start_date: Optional[str],
    effective_end_date: Optional[str],
    is_active: bool,
    include_identity: bool = True,
) -> Dict[str, Any]:
    payload: Dict[str, Any] = {
        "day_of_week": day_of_week,
        "weekday": day_of_week,
        "session_type": session_type,
        "session": session_type,
        "start_time": start_time,
        "end_time": end_time,
        "break_start_time": break_start_time,
        "break_end_time": break_end_time,
        "slot_duration_minutes": slot_duration_minutes,
        "slot_duration": slot_duration_minutes,
        "effective_start_date": effective_start_date,
        "effective_from": effective_start_date,
        "effective_end_date": effective_end_date,
        "effective_to": effective_end_date,
        "is_active": bool(is_active),
    }
    if include_identity:
        payload["id"] = rule_id
        payload["calendar_id"] = calendar_id
        payload["doctor_assignment_id"] = doctor_assignment_id
        payload["composite_key"] = (
            f"{doctor_assignment_id}_{day_of_week}_{session_type}_{start_time}_{secrets.token_hex(3)}"
        )
    return payload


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


class ScheduleRuleUpdateRequest(BaseModel):
    day_of_week: Optional[int] = Field(None, ge=0, le=6, description="0=Sun..6=Sat")
    session_type: Optional[str] = Field(None, pattern="^(morning|afternoon|evening|full_day|custom)$")
    start_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    end_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    break_start_time: Optional[str] = None
    break_end_time: Optional[str] = None
    slot_duration_minutes: Optional[int] = Field(None, ge=5, le=120)
    effective_start_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    effective_end_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    is_active: Optional[bool] = None


class BulkScheduleRuleItem(BaseModel):
    id: Optional[str] = None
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


class BulkScheduleRulesRequest(BaseModel):
    doctor_assignment_id: str
    rules: List[BulkScheduleRuleItem]
    replace_existing: bool = True


class ScheduleExceptionRequest(BaseModel):
    hospital_id: Optional[str] = None
    branch_id: Optional[str] = None
    doctor_assignment_id: Optional[str] = None
    exception_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    session_type: str = "full_day"
    exception_type: str = Field(
        ...,
        pattern="^(doctor_leave|hospital_holiday|branch_closure|modified_hours|additional_session|break_override)$",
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


class DaySessionInput(BaseModel):
    session_type: str = Field("morning", pattern="^(morning|afternoon|evening|full_day|custom)$")
    start_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")


class DayScheduleInput(BaseModel):
    day_of_week: int = Field(..., ge=0, le=6)
    is_active: bool = True
    slot_duration_minutes: int = Field(20, ge=5, le=120)
    sessions: List[DaySessionInput] = Field(default_factory=list, max_length=3)


class DayWiseScheduleSaveRequest(BaseModel):
    days: List[DayScheduleInput]
    confirm_override: bool = False


def _hhmm_to_minutes(hhmm: str) -> int:
    parts = hhmm.split(":")
    return int(parts[0]) * 60 + int(parts[1])


@router.put("/assignments/{assignment_id}/day-wise")
def save_day_wise_schedule(
    assignment_id: str,
    req: DayWiseScheduleSaveRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Atomically replaces per-day sessions (up to 3 per day) for a doctor assignment.
    Validates per day (end > start, slot duration fits, no overlaps) and warns with HTTP 409
    if future booked appointments would fall outside the new hours unless confirm_override=True.
    Never cancels existing appointments automatically.
    """
    ctx = _resolve_assignment_context(assignment_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], ctx["doctor_id"], "update schedule"
    )

    seen_dows: set[int] = set()
    active_by_dow: Dict[int, Dict[str, Any]] = {}
    day_names = {0: "Sunday", 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday"}

    for day in req.days:
        if day.day_of_week in seen_dows:
            raise HTTPException(
                status_code=422,
                detail=f"Duplicate schedule entry for {day_names.get(day.day_of_week, day.day_of_week)}.",
            )
        seen_dows.add(day.day_of_week)
        if day.slot_duration_minutes not in ALLOWED_SLOT_DURATIONS:
            raise HTTPException(
                status_code=422,
                detail=f"slot_duration_minutes must be one of {sorted(ALLOWED_SLOT_DURATIONS)}.",
            )
        if not day.is_active:
            continue
        if not day.sessions:
            raise HTTPException(
                status_code=422,
                detail=f"{day_names.get(day.day_of_week)} is enabled and must have at least 1 session.",
            )
        if len(day.sessions) > 3:
            raise HTTPException(
                status_code=422,
                detail=f"{day_names.get(day.day_of_week)} cannot have more than 3 sessions.",
            )

        sorted_sess = sorted(day.sessions, key=lambda s: s.start_time)
        for idx, s in enumerate(sorted_sess):
            s_min = _hhmm_to_minutes(s.start_time)
            e_min = _hhmm_to_minutes(s.end_time)
            if s_min >= e_min:
                raise HTTPException(
                    status_code=422,
                    detail=f"{day_names.get(day.day_of_week)}: session end time must be after start time.",
                )
            if (e_min - s_min) < day.slot_duration_minutes:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"{day_names.get(day.day_of_week)}: session {s.start_time}-{s.end_time} "
                        f"is shorter than the {day.slot_duration_minutes}-minute slot duration."
                    ),
                )
            if idx > 0 and s.start_time < sorted_sess[idx - 1].end_time:
                raise HTTPException(
                    status_code=409,
                    detail=f"{day_names.get(day.day_of_week)}: sessions cannot overlap.",
                )
        active_by_dow[day.day_of_week] = {
            "slot_duration_minutes": day.slot_duration_minutes,
            "sessions": sorted_sess,
        }

    # Check future booked appointments in Asia/Kolkata
    try:
        from zoneinfo import ZoneInfo
        ist_tz = ZoneInfo("Asia/Kolkata")
    except Exception:
        ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    today_ist = now_ist.strftime("%Y-%m-%d")
    now_hhmm = now_ist.strftime("%H:%M")

    appts = catalyst_store.select("appointments", where={"doctor_assignment_id": assignment_id})
    conflicts: List[Dict[str, Any]] = []
    for a in appts:
        if str(a.get("status") or "").lower() not in ("booked", "confirmed"):
            continue
        adate = str(a.get("appointment_date") or "")[:10]
        if not adate or adate < today_ist:
            continue
        astart = str(a.get("start_time") or "")[:5]
        aend = str(a.get("end_time") or "")[:5]
        if adate == today_ist and astart and astart < now_hhmm:
            continue
        try:
            dt = datetime.strptime(adate, "%Y-%m-%d")
        except ValueError:
            continue
        # Python weekday(): Mon=0..Sun=6 -> convert to Sun=0..Sat=6
        dow = (dt.weekday() + 1) % 7
        day_cfg = active_by_dow.get(dow)
        inside = False
        if day_cfg:
            for s in day_cfg["sessions"]:
                if s.start_time <= astart and aend <= s.end_time:
                    inside = True
                    break
        if not inside:
            conflicts.append(
                {
                    "id": a.get("id"),
                    "booking_reference": a.get("booking_reference"),
                    "appointment_date": adate,
                    "start_time": astart,
                    "end_time": aend,
                    "patient_name": a.get("patient_name") or "Patient",
                }
            )

    if conflicts and not req.confirm_override:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "FUTURE_BOOKINGS_OUTSIDE_HOURS",
                "message": (
                    f"{len(conflicts)} future booked appointment(s) fall outside the updated hours. "
                    "Confirm to save schedule without cancelling those appointments."
                ),
                "conflicts": conflicts,
            },
        )

    # Replace rules cleanly so Doctor Dashboard, Doctor Edit, and Manage Schedule share 1 source with 0 duplicates
    existing_rules = catalyst_store.select("schedule_rules", where={"doctor_assignment_id": assignment_id})
    for old_r in existing_rules:
        catalyst_store.delete_by_rowid("schedule_rules", str(old_r["ROWID"]))

    now_iso = datetime.now(timezone.utc).isoformat()
    created_rules: List[Dict[str, Any]] = []
    for dow in sorted(active_by_dow.keys()):
        cfg = active_by_dow[dow]
        for idx, s in enumerate(cfg["sessions"]):
            rule_id = f"sr-{secrets.token_hex(5)}"
            row = catalyst_store.insert(
                "schedule_rules",
                {
                    "id": rule_id,
                    "doctor_assignment_id": assignment_id,
                    "day_of_week": dow,
                    "weekday": dow,
                    "session_type": s.session_type,
                    "session": s.session_type,
                    "session_label": f"Session {idx + 1}",
                    "start_time": s.start_time,
                    "end_time": s.end_time,
                    "slot_duration_minutes": cfg["slot_duration_minutes"],
                    "slot_duration": cfg["slot_duration_minutes"],
                    "is_active": True,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                },
            )
            created_rules.append(row)

    catalyst_store.insert(
        "audit_logs",
        {
            "id": f"aud-{secrets.token_hex(5)}",
            "user_id": user.user_id,
            "action": "SCHEDULE_DAYWISE_UPDATED",
            "entity_type": "doctor_assignments",
            "entity_id": assignment_id,
            "new_values": json.dumps(
                {
                    "active_days": sorted(active_by_dow.keys()),
                    "rules_count": len(created_rules),
                    "conflicts_acknowledged": len(conflicts),
                }
            ),
            "created_at": now_iso,
        },
    )

    return {
        "success": True,
        "doctor_assignment_id": assignment_id,
        "rules": created_rules,
        "conflicts_acknowledged": len(conflicts),
    }


# ---------------------------------------------------------------------------
# GET /assignments/{id} — Weekly schedule for one assignment
# ---------------------------------------------------------------------------

@router.get("/assignments/{assignment_id}")
def get_assignment_schedule(
    assignment_id: str,
    user: UserContext = Depends(require_any_role),
):
    """
    Get weekly schedule rules and schedule exceptions for a doctor assignment.
    Enforces default-deny tenant and doctor boundaries.
    """
    ctx = _resolve_assignment_context(assignment_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], ctx["doctor_id"], "view schedule"
    )

    rules = catalyst_store.select(
        "schedule_rules",
        where={"doctor_assignment_id": assignment_id, "is_active": True},
    )
    rules.sort(key=lambda r: (_rule_day_of_week(r), str(r.get("start_time") or "")))

    exceptions = catalyst_store.select(
        "schedule_exceptions",
        where={"doctor_assignment_id": assignment_id},
    )
    exceptions.sort(key=lambda e: str(e.get("exception_date") or ""))

    return {
        "doctor_assignment_id": assignment_id,
        "rules": rules,
        "exceptions": exceptions,
    }


# ---------------------------------------------------------------------------
# GET /rules — List schedule rules with strict RBAC scoping
# ---------------------------------------------------------------------------

@router.get("/rules")
def list_schedule_rules(
    doctor_assignment_id: Optional[str] = Query(None),
    doctor_id: Optional[str] = Query(None),
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    include_inactive: bool = Query(False),
    user: UserContext = Depends(require_any_role),
):
    """Lists schedule rules filtered by assignment/doctor/hospital/branch under strict RBAC."""
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Insufficient role permissions.",
        )

    assigns_by_id, bd_by_id, branch_by_id, hosp_by_id = _build_assignment_lookup_maps()

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view schedule for another hospital.")
            if branch_id:
                br = branch_by_id.get(branch_id)
                if br and br.get("hospital_id") not in user.hospital_ids:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot view schedule for another hospital.")
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if da:
                    _, _, da_hid, _ = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
                    if da_hid not in user.hospital_ids:
                        raise HTTPException(status_code=403, detail="Forbidden: Cannot view schedule for another hospital.")
        elif user.is_doctor:
            if doctor_id and doctor_id != user.user_id:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view schedule for another doctor.")
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if da and da.get("doctor_id") != user.user_id:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot view schedule for another doctor.")
            doctor_id = user.user_id

    allowed_assign_ids: Set[str] = set()
    for aid, da in assigns_by_id.items():
        if doctor_assignment_id and aid != doctor_assignment_id:
            continue
        if doctor_id and da.get("doctor_id") != doctor_id:
            continue
        da_bid, _, da_hid, _ = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
        if hospital_id and da_hid != hospital_id:
            continue
        if branch_id and da_bid != branch_id:
            continue
        if not user.is_super_admin and user.is_hospital_admin:
            if da_hid not in user.hospital_ids:
                continue
        allowed_assign_ids.add(aid)

    if not allowed_assign_ids:
        return []

    where_clause: Optional[Dict[str, Any]] = None if include_inactive else {"is_active": True}
    rules = [
        r
        for r in catalyst_store.select("schedule_rules", where=where_clause)
        if r.get("doctor_assignment_id") in allowed_assign_ids
    ]
    rules.sort(key=lambda r: (str(r.get("doctor_assignment_id") or ""), _rule_day_of_week(r), str(r.get("start_time") or "")))
    return rules


# ---------------------------------------------------------------------------
# POST /rules — Upsert a schedule rule with collision prevention
# ---------------------------------------------------------------------------

@router.post("/rules")
def upsert_schedule_rule(req: ScheduleRuleRequest, user: UserContext = Depends(require_any_role)):
    """
    Upserts a schedule rule with strict same-branch overlap & cross-hospital collision prevention.
    Supports morning/afternoon/evening/full_day/custom sessions and mirrors
    day_of_week/weekday, session_type/session, slot_duration_minutes/slot_duration.
    """
    _validate_rule_fields(
        start_time=req.start_time,
        end_time=req.end_time,
        slot_duration_minutes=req.slot_duration_minutes,
        break_start_time=req.break_start_time,
        break_end_time=req.break_end_time,
        effective_start_date=req.effective_start_date,
        effective_end_date=req.effective_end_date,
    )

    ctx = _resolve_assignment_context(req.doctor_assignment_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    doctor_id = ctx["doctor_id"]
    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], doctor_id, "modify schedule"
    )

    all_rules = catalyst_store.list_all("schedule_rules")

    # Identify existing target rule (by explicit id, or by (assignment, dow, session_type) for named sessions)
    existing_target: Optional[Dict[str, Any]] = None
    if req.id:
        existing_target = next((r for r in all_rules if r.get("id") == req.id), None)
        if existing_target and existing_target.get("doctor_assignment_id") != req.doctor_assignment_id:
            raise HTTPException(
                status_code=403,
                detail="Forbidden: Rule does not belong to the specified doctor assignment.",
            )
    elif req.session_type != "custom":
        existing_target = next(
            (
                r
                for r in all_rules
                if r.get("doctor_assignment_id") == req.doctor_assignment_id
                and _rule_day_of_week(r) == req.day_of_week
                and _rule_session_type(r) == req.session_type
            ),
            None,
        )

    rule_id = req.id or (existing_target["id"] if existing_target else f"sr-{secrets.token_hex(8)}")

    if req.is_active:
        _check_doctor_rule_collisions(
            doctor_id=doctor_id,
            target_assignment_id=req.doctor_assignment_id,
            day_of_week=req.day_of_week,
            start_time=req.start_time,
            end_time=req.end_time,
            exclude_rule_ids={rule_id},
            all_rules=all_rules,
        )

    calendar_id = (existing_target.get("calendar_id") if existing_target else None) or _resolve_calendar_id(
        req.doctor_assignment_id
    )

    if existing_target:
        updates = _mirrored_rule_payload(
            rule_id=rule_id,
            calendar_id=calendar_id,
            doctor_assignment_id=req.doctor_assignment_id,
            day_of_week=req.day_of_week,
            session_type=req.session_type,
            start_time=req.start_time,
            end_time=req.end_time,
            break_start_time=req.break_start_time,
            break_end_time=req.break_end_time,
            slot_duration_minutes=req.slot_duration_minutes,
            effective_start_date=req.effective_start_date,
            effective_end_date=req.effective_end_date,
            is_active=req.is_active,
            include_identity=False,
        )
        saved = catalyst_store.update_by_rowid("schedule_rules", str(existing_target["ROWID"]), updates)
        _write_audit_log(
            user.user_id,
            "update",
            "schedule_rule",
            rule_id,
            old_values=existing_target,
            new_values=updates,
        )
    else:
        payload = _mirrored_rule_payload(
            rule_id=rule_id,
            calendar_id=calendar_id,
            doctor_assignment_id=req.doctor_assignment_id,
            day_of_week=req.day_of_week,
            session_type=req.session_type,
            start_time=req.start_time,
            end_time=req.end_time,
            break_start_time=req.break_start_time,
            break_end_time=req.break_end_time,
            slot_duration_minutes=req.slot_duration_minutes,
            effective_start_date=req.effective_start_date,
            effective_end_date=req.effective_end_date,
            is_active=req.is_active,
            include_identity=True,
        )
        saved = catalyst_store.insert("schedule_rules", payload)
        _write_audit_log(
            user.user_id,
            "create",
            "schedule_rule",
            rule_id,
            old_values=None,
            new_values=payload,
        )

    return {
        "success": True,
        "message": "Schedule rule saved successfully.",
        "rule_id": rule_id,
        "rule": saved,
    }


# ---------------------------------------------------------------------------
# PUT /rules/{rule_id} — Update a specific schedule rule by ID
# ---------------------------------------------------------------------------

@router.put("/rules/{rule_id}")
def update_schedule_rule(
    rule_id: str,
    req: ScheduleRuleUpdateRequest,
    user: UserContext = Depends(require_any_role),
):
    existing = catalyst_store.find_one("schedule_rules", id=rule_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Schedule rule not found.")

    assignment_id = existing["doctor_assignment_id"]
    ctx = _resolve_assignment_context(assignment_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], ctx["doctor_id"], "modify schedule"
    )

    new_dow = req.day_of_week if req.day_of_week is not None else _rule_day_of_week(existing)
    new_session = req.session_type if req.session_type is not None else _rule_session_type(existing)
    new_start = req.start_time if req.start_time is not None else str(existing.get("start_time") or "")
    new_end = req.end_time if req.end_time is not None else str(existing.get("end_time") or "")
    new_dur = req.slot_duration_minutes if req.slot_duration_minutes is not None else _rule_slot_duration(existing)
    new_bstart = req.break_start_time if req.break_start_time is not None else existing.get("break_start_time")
    new_bend = req.break_end_time if req.break_end_time is not None else existing.get("break_end_time")
    new_eff_start = (
        req.effective_start_date
        if req.effective_start_date is not None
        else (existing.get("effective_start_date") or existing.get("effective_from"))
    )
    new_eff_end = (
        req.effective_end_date
        if req.effective_end_date is not None
        else (existing.get("effective_end_date") or existing.get("effective_to"))
    )
    new_active = req.is_active if req.is_active is not None else bool(existing.get("is_active", True))

    _validate_rule_fields(
        start_time=new_start,
        end_time=new_end,
        slot_duration_minutes=new_dur,
        break_start_time=new_bstart,
        break_end_time=new_bend,
        effective_start_date=new_eff_start,
        effective_end_date=new_eff_end,
    )

    if new_active:
        _check_doctor_rule_collisions(
            doctor_id=ctx["doctor_id"],
            target_assignment_id=assignment_id,
            day_of_week=new_dow,
            start_time=new_start,
            end_time=new_end,
            exclude_rule_ids={rule_id},
        )

    updates = _mirrored_rule_payload(
        rule_id=rule_id,
        calendar_id=existing.get("calendar_id") or _resolve_calendar_id(assignment_id),
        doctor_assignment_id=assignment_id,
        day_of_week=new_dow,
        session_type=new_session,
        start_time=new_start,
        end_time=new_end,
        break_start_time=new_bstart,
        break_end_time=new_bend,
        slot_duration_minutes=new_dur,
        effective_start_date=new_eff_start,
        effective_end_date=new_eff_end,
        is_active=new_active,
        include_identity=False,
    )
    updated = catalyst_store.update_by_rowid("schedule_rules", str(existing["ROWID"]), updates)

    _write_audit_log(
        user.user_id,
        "update",
        "schedule_rule",
        rule_id,
        old_values=existing,
        new_values=updates,
    )

    return {
        "success": True,
        "message": "Schedule rule updated successfully.",
        "rule_id": rule_id,
        "rule": updated,
    }


# ---------------------------------------------------------------------------
# DELETE /rules/{rule_id} — Delete a specific schedule rule by ID
# ---------------------------------------------------------------------------

@router.delete("/rules/{rule_id}")
def delete_schedule_rule(
    rule_id: str,
    user: UserContext = Depends(require_any_role),
):
    existing = catalyst_store.find_one("schedule_rules", id=rule_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Schedule rule not found.")

    ctx = _resolve_assignment_context(existing["doctor_assignment_id"])
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], ctx["doctor_id"], "delete schedule rule"
    )

    catalyst_store.delete_by_rowid("schedule_rules", str(existing["ROWID"]))

    _write_audit_log(
        user.user_id,
        "delete",
        "schedule_rule",
        rule_id,
        old_values=existing,
        new_values=None,
    )

    return {
        "success": True,
        "message": "Schedule rule deleted successfully.",
        "rule_id": rule_id,
    }


# ---------------------------------------------------------------------------
# POST /rules/bulk — Bulk save weekly rules for an assignment
# ---------------------------------------------------------------------------

@router.post("/rules/bulk")
def bulk_save_schedule_rules(
    req: BulkScheduleRulesRequest,
    user: UserContext = Depends(require_any_role),
):
    """
    Atomically validates and saves a full weekly schedule (supporting 3 sessions or
    arbitrary non-overlapping time ranges per day) for a doctor assignment.
    Rejects intra-batch overlapping ranges with 422 and cross-branch collisions with 409.
    """
    ctx = _resolve_assignment_context(req.doctor_assignment_id)
    if not ctx:
        raise HTTPException(status_code=404, detail="Doctor assignment not found.")

    _enforce_assignment_schedule_access(
        user, ctx["hospital_id"], ctx["doctor_id"], "modify schedule"
    )

    # 1. Validate every rule in the batch individually
    for item in req.rules:
        _validate_rule_fields(
            start_time=item.start_time,
            end_time=item.end_time,
            slot_duration_minutes=item.slot_duration_minutes,
            break_start_time=item.break_start_time,
            break_end_time=item.break_end_time,
            effective_start_date=item.effective_start_date,
            effective_end_date=item.effective_end_date,
        )

    # 2. Validate no intra-batch overlaps among active rules on the same day
    active_by_day: Dict[int, List[BulkScheduleRuleItem]] = {}
    for item in req.rules:
        if item.is_active:
            active_by_day.setdefault(item.day_of_week, []).append(item)
    for dow, day_items in active_by_day.items():
        day_items.sort(key=lambda x: (x.start_time, x.end_time))
        for i in range(1, len(day_items)):
            prev = day_items[i - 1]
            curr = day_items[i]
            if curr.start_time < prev.end_time:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=(
                        f"Overlapping time ranges on {DAY_NAMES[dow]}: "
                        f"{prev.start_time}-{prev.end_time} overlaps with {curr.start_time}-{curr.end_time}."
                    ),
                )

    all_rules = catalyst_store.list_all("schedule_rules")
    existing_for_assign = [
        r for r in all_rules if r.get("doctor_assignment_id") == req.doctor_assignment_id
    ]
    exclude_ids = {r["id"] for r in existing_for_assign} if req.replace_existing else {
        item.id for item in req.rules if item.id
    }

    # 3. Validate against remaining rules (including other branches / hospitals)
    for item in req.rules:
        if item.is_active:
            _check_doctor_rule_collisions(
                doctor_id=ctx["doctor_id"],
                target_assignment_id=req.doctor_assignment_id,
                day_of_week=item.day_of_week,
                start_time=item.start_time,
                end_time=item.end_time,
                exclude_rule_ids=exclude_ids,
                all_rules=all_rules,
            )

    calendar_id = _resolve_calendar_id(req.doctor_assignment_id)

    if req.replace_existing:
        for old_r in existing_for_assign:
            catalyst_store.delete_by_rowid("schedule_rules", str(old_r["ROWID"]))

    rows_to_insert: List[Dict[str, Any]] = []
    for item in req.rules:
        rule_id = item.id or f"sr-{secrets.token_hex(8)}"
        rows_to_insert.append(
            _mirrored_rule_payload(
                rule_id=rule_id,
                calendar_id=calendar_id,
                doctor_assignment_id=req.doctor_assignment_id,
                day_of_week=item.day_of_week,
                session_type=item.session_type,
                start_time=item.start_time,
                end_time=item.end_time,
                break_start_time=item.break_start_time,
                break_end_time=item.break_end_time,
                slot_duration_minutes=item.slot_duration_minutes,
                effective_start_date=item.effective_start_date,
                effective_end_date=item.effective_end_date,
                is_active=item.is_active,
                include_identity=True,
            )
        )

    saved_rules = catalyst_store.insert_many("schedule_rules", rows_to_insert) if rows_to_insert else []
    saved_rules.sort(key=lambda r: (_rule_day_of_week(r), str(r.get("start_time") or "")))

    _write_audit_log(
        user.user_id,
        "bulk_save",
        "schedule_rule",
        req.doctor_assignment_id,
        old_values={"previous_count": len(existing_for_assign)},
        new_values={"saved_count": len(saved_rules), "replace_existing": req.replace_existing},
    )

    return {
        "success": True,
        "doctor_assignment_id": req.doctor_assignment_id,
        "rules_saved": len(saved_rules),
        "rules": saved_rules,
    }


# ---------------------------------------------------------------------------
# GET /exceptions — List schedule exceptions / doctor leave
# ---------------------------------------------------------------------------

@router.get("/exceptions")
def list_schedule_exceptions(
    doctor_assignment_id: Optional[str] = Query(None),
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    user: UserContext = Depends(require_any_role),
):
    """Lists schedule exceptions (doctor leave, holidays, closures, overrides) under strict RBAC."""
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Insufficient role permissions.",
        )

    assigns_by_id, bd_by_id, branch_by_id, hosp_by_id = _build_assignment_lookup_maps()

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view exceptions for another hospital.")
            if branch_id:
                br = branch_by_id.get(branch_id)
                if br and br.get("hospital_id") not in user.hospital_ids:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot view exceptions for another hospital.")
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if da:
                    _, _, da_hid, _ = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
                    if da_hid not in user.hospital_ids:
                        raise HTTPException(status_code=403, detail="Forbidden: Cannot view exceptions for another hospital.")
        elif user.is_doctor:
            if hospital_id or branch_id:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: Doctors may only query exceptions for their own assignments.",
                )
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if not da or da.get("doctor_id") != user.user_id:
                    raise HTTPException(
                        status_code=403,
                        detail="Forbidden: Cannot view exceptions for another doctor.",
                    )

    my_doctor_assign_ids = (
        {aid for aid, da in assigns_by_id.items() if da.get("doctor_id") == user.user_id}
        if user.is_doctor and not user.is_super_admin and not user.is_hospital_admin
        else set()
    )

    out: List[Dict[str, Any]] = []
    for exc in catalyst_store.list_all("schedule_exceptions"):
        exc_aid = exc.get("doctor_assignment_id")
        exc_bid = exc.get("branch_id")
        exc_hid = exc.get("hospital_id")

        if not exc_hid and exc_bid and exc_bid in branch_by_id:
            exc_hid = branch_by_id[exc_bid].get("hospital_id")
        if not exc_hid and exc_aid and exc_aid in assigns_by_id:
            da_bid, _, da_hid, _ = _assignment_branch_and_hospital(
                assigns_by_id[exc_aid], bd_by_id, branch_by_id, hosp_by_id
            )
            exc_hid = da_hid
            exc_bid = exc_bid or da_bid

        if not user.is_super_admin:
            if user.is_hospital_admin:
                if exc_hid not in user.hospital_ids:
                    continue
            elif user.is_doctor:
                if exc_aid not in my_doctor_assign_ids:
                    continue

        if doctor_assignment_id and exc_aid != doctor_assignment_id:
            continue
        if hospital_id and exc_hid != hospital_id:
            continue
        if branch_id and exc_bid != branch_id:
            continue
        exc_date = str(exc.get("exception_date") or "")
        if start_date and exc_date < start_date:
            continue
        if end_date and exc_date > end_date:
            continue

        out.append(exc)

    out.sort(key=lambda e: (str(e.get("exception_date") or ""), str(e.get("id") or "")))
    return out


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
    if not req.doctor_assignment_id and not req.hospital_id and not req.branch_id:
        raise HTTPException(
            status_code=400,
            detail="At least one of doctor_assignment_id, hospital_id, or branch_id must be provided.",
        )

    time_required_types = {"modified_hours", "additional_session", "break_override"}
    if req.exception_type in time_required_types:
        if not req.start_time or not req.end_time:
            raise HTTPException(
                status_code=400,
                detail=f"start_time and end_time are required for exception_type '{req.exception_type}'.",
            )
    if req.start_time and req.end_time and req.start_time >= req.end_time:
        raise HTTPException(status_code=400, detail="start_time must be before end_time.")
    if req.slot_duration_minutes is not None and req.slot_duration_minutes not in ALLOWED_SLOT_DURATIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"slot_duration_minutes must be one of {sorted(ALLOWED_SLOT_DURATIONS)}.",
        )

    # Enforce default-deny tenancy and role check
    if not user.is_super_admin:
        if user.is_hospital_admin:
            if req.hospital_id and req.hospital_id not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot create schedule exception for another hospital.",
                )
            if req.branch_id:
                br = catalyst_store.find_one("branches", id=req.branch_id)
                if br and br.get("hospital_id") not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot create schedule exception for another hospital.",
                    )
            if req.doctor_assignment_id:
                ctx = _resolve_assignment_context(req.doctor_assignment_id)
                if ctx and ctx["hospital_id"] not in user.hospital_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Forbidden: Cannot create schedule exception for another hospital.",
                    )
        elif user.is_doctor:
            if req.hospital_id or req.branch_id or not req.doctor_assignment_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Doctors may only create exceptions for their own assignment.",
                )
            da = catalyst_store.find_one("doctor_assignments", id=req.doctor_assignment_id)
            if not da or da.get("doctor_id") != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot create schedule exception for another doctor.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    exception_id = f"ex-{secrets.token_hex(8)}"
    now_iso = datetime.now(timezone.utc).isoformat()
    payload = {
        "id": exception_id,
        "hospital_id": req.hospital_id,
        "branch_id": req.branch_id,
        "doctor_assignment_id": req.doctor_assignment_id,
        "exception_date": req.exception_date,
        "session_type": req.session_type,
        "exception_type": req.exception_type,
        "start_time": req.start_time,
        "end_time": req.end_time,
        "break_start_time": req.break_start_time,
        "break_end_time": req.break_end_time,
        "slot_duration_minutes": req.slot_duration_minutes,
        "reason": req.reason,
        "is_facility_closure": bool(req.is_facility_closure),
        "created_at": now_iso,
    }
    catalyst_store.insert("schedule_exceptions", payload)

    _write_audit_log(
        user.user_id,
        "create",
        "schedule_exception",
        exception_id,
        old_values=None,
        new_values=payload,
    )

    return {
        "success": True,
        "message": f"Schedule exception ({req.exception_type}) created for {req.exception_date}.",
        "exception_id": exception_id,
    }


# ---------------------------------------------------------------------------
# DELETE /exceptions/{exception_id} — Delete a schedule exception
# ---------------------------------------------------------------------------

@router.delete("/exceptions/{exception_id}")
def delete_schedule_exception(
    exception_id: str,
    user: UserContext = Depends(require_any_role),
):
    exc = catalyst_store.find_one("schedule_exceptions", id=exception_id)
    if not exc:
        raise HTTPException(status_code=404, detail="Schedule exception not found.")

    if not user.is_super_admin:
        if user.is_hospital_admin:
            exc_hid = exc.get("hospital_id")
            if not exc_hid and exc.get("branch_id"):
                br = catalyst_store.find_one("branches", id=exc["branch_id"])
                exc_hid = br.get("hospital_id") if br else None
            if not exc_hid and exc.get("doctor_assignment_id"):
                ctx = _resolve_assignment_context(exc["doctor_assignment_id"])
                exc_hid = ctx["hospital_id"] if ctx else None
            if exc_hid not in user.hospital_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot delete schedule exception for another hospital.",
                )
        elif user.is_doctor:
            if not exc.get("doctor_assignment_id") or exc.get("is_facility_closure"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Doctors may only delete their own assignment exceptions.",
                )
            da = catalyst_store.find_one("doctor_assignments", id=exc["doctor_assignment_id"])
            if not da or da.get("doctor_id") != user.user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot delete schedule exception for another doctor.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Insufficient role permissions.",
            )

    catalyst_store.delete_by_rowid("schedule_exceptions", str(exc["ROWID"]))

    _write_audit_log(
        user.user_id,
        "delete",
        "schedule_exception",
        exception_id,
        old_values=exc,
        new_values=None,
    )

    return {
        "success": True,
        "message": "Schedule exception deleted successfully.",
        "exception_id": exception_id,
    }


# ---------------------------------------------------------------------------
# GET /slots — List generated appointment slots under strict RBAC
# ---------------------------------------------------------------------------

@router.get("/slots")
def list_schedule_slots(
    doctor_assignment_id: Optional[str] = Query(None),
    doctor_id: Optional[str] = Query(None),
    hospital_id: Optional[str] = Query(None),
    branch_id: Optional[str] = Query(None),
    slot_date: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    user: UserContext = Depends(require_any_role),
):
    """Lists discrete appointment slots filtered by assignment/doctor/facility/date under strict RBAC."""
    if not user.is_super_admin and not user.is_hospital_admin and not user.is_doctor:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Insufficient role permissions.",
        )

    assigns_by_id, bd_by_id, branch_by_id, hosp_by_id = _build_assignment_lookup_maps()

    if not user.is_super_admin:
        if user.is_hospital_admin:
            if not user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: No hospital scope assigned.")
            if hospital_id and hospital_id not in user.hospital_ids:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view slots for another hospital.")
            if branch_id:
                br = branch_by_id.get(branch_id)
                if br and br.get("hospital_id") not in user.hospital_ids:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot view slots for another hospital.")
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if da:
                    _, _, da_hid, _ = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
                    if da_hid not in user.hospital_ids:
                        raise HTTPException(status_code=403, detail="Forbidden: Cannot view slots for another hospital.")
        elif user.is_doctor:
            if doctor_id and doctor_id != user.user_id:
                raise HTTPException(status_code=403, detail="Forbidden: Cannot view slots for another doctor.")
            if doctor_assignment_id:
                da = assigns_by_id.get(doctor_assignment_id)
                if da and da.get("doctor_id") != user.user_id:
                    raise HTTPException(status_code=403, detail="Forbidden: Cannot view slots for another doctor.")
            doctor_id = user.user_id

    allowed_assign_ids: Set[str] = set()
    for aid, da in assigns_by_id.items():
        if doctor_assignment_id and aid != doctor_assignment_id:
            continue
        if doctor_id and da.get("doctor_id") != doctor_id:
            continue
        da_bid, _, da_hid, _ = _assignment_branch_and_hospital(da, bd_by_id, branch_by_id, hosp_by_id)
        if hospital_id and da_hid != hospital_id:
            continue
        if branch_id and da_bid != branch_id:
            continue
        if not user.is_super_admin and user.is_hospital_admin:
            if da_hid not in user.hospital_ids:
                continue
        allowed_assign_ids.add(aid)

    if not allowed_assign_ids:
        return []

    slots = []
    for s in catalyst_store.list_all("appointment_slots"):
        if s.get("doctor_assignment_id") not in allowed_assign_ids:
            continue
        sd = str(s.get("slot_date") or "")
        if slot_date and sd != slot_date:
            continue
        if start_date and sd < start_date:
            continue
        if end_date and sd > end_date:
            continue
        if status_filter and (s.get("status") or "").lower() != status_filter.lower():
            continue
        slots.append(s)

    slots.sort(key=lambda s: (str(s.get("slot_date") or ""), str(s.get("start_time") or "")))
    return slots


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

    Existing/booked slots are preserved and never overwritten.
    """
    ctx = _resolve_assignment_context(req.doctor_assignment_id, require_active=True)
    if not ctx:
        raise HTTPException(status_code=404, detail="Active doctor assignment not found.")

    hospital_id = ctx["hospital_id"]
    branch_id = ctx["branch_id"]

    _enforce_assignment_schedule_access(
        user, hospital_id, ctx["doctor_id"], "generate slots"
    )

    rules = catalyst_store.select(
        "schedule_rules",
        where={"doctor_assignment_id": req.doctor_assignment_id, "is_active": True},
    )
    if not rules:
        return {
            "success": False,
            "message": "No active schedule rules found for assignment.",
            "slots_generated": 0,
        }

    # Load all matching exceptions (assignment-level, hospital-level, branch-level)
    all_exceptions = catalyst_store.list_all("schedule_exceptions")
    exceptions = [
        e
        for e in all_exceptions
        if e.get("doctor_assignment_id") == req.doctor_assignment_id
        or (e.get("hospital_id") == hospital_id and not e.get("doctor_assignment_id"))
        or (e.get("branch_id") == branch_id and not e.get("doctor_assignment_id"))
    ]
    exceptions.sort(key=lambda e: str(e.get("exception_date") or ""))

    calendar_id = _resolve_calendar_id(req.doctor_assignment_id)
    start_dt = datetime.strptime(req.start_date, "%Y-%m-%d").date()
    now_iso = datetime.now(timezone.utc).isoformat()
    candidate_slots: List[Dict[str, Any]] = []

    for offset in range(req.days_count):
        slot_date = start_dt + timedelta(days=offset)
        date_str = slot_date.isoformat()
        dow = (slot_date.weekday() + 1) % 7  # 0=Sun..6=Sat

        day_exceptions = [e for e in exceptions if str(e.get("exception_date") or "")[:10] == date_str]

        is_suppressed = any(
            e.get("exception_type") in ("doctor_leave", "hospital_holiday", "branch_closure")
            for e in day_exceptions
        )
        if is_suppressed:
            continue

        day_rules = [
            r
            for r in rules
            if _rule_day_of_week(r) == dow and _rule_is_effective(r, date_str)
        ]

        full_day_mod = next(
            (
                e
                for e in day_exceptions
                if e.get("exception_type") == "modified_hours"
                and e.get("session_type") in ("full_day", "custom", None)
                and (e.get("doctor_assignment_id") == req.doctor_assignment_id or not e.get("doctor_assignment_id"))
            ),
            None,
        )

        if full_day_mod and full_day_mod.get("start_time") and full_day_mod.get("end_time"):
            slot_dur = int(full_day_mod.get("slot_duration_minutes") or 20)
            new_slots = _generate_session_slots(
                slot_date,
                date_str,
                req.doctor_assignment_id,
                calendar_id,
                "modified",
                full_day_mod["start_time"],
                full_day_mod["end_time"],
                slot_dur,
                full_day_mod.get("break_start_time"),
                full_day_mod.get("break_end_time"),
                now_iso,
                slot_idx_prefix=0,
            )
            candidate_slots.extend(new_slots)
        else:
            for r in day_rules:
                r_sess = _rule_session_type(r)
                mod_exc = next(
                    (
                        e
                        for e in day_exceptions
                        if e.get("exception_type") == "modified_hours"
                        and e.get("session_type") == r_sess
                        and (e.get("doctor_assignment_id") == req.doctor_assignment_id or not e.get("doctor_assignment_id"))
                    ),
                    None,
                )
                break_exc = next(
                    (
                        e
                        for e in day_exceptions
                        if e.get("exception_type") == "break_override"
                        and e.get("session_type") in (r_sess, "full_day")
                        and (e.get("doctor_assignment_id") == req.doctor_assignment_id or not e.get("doctor_assignment_id"))
                    ),
                    None,
                )

                if mod_exc and mod_exc.get("start_time") and mod_exc.get("end_time"):
                    shift_start = mod_exc["start_time"]
                    shift_end = mod_exc["end_time"]
                    slot_dur = int(mod_exc.get("slot_duration_minutes") or _rule_slot_duration(r))
                    break_start_str = mod_exc.get("break_start_time")
                    break_end_str = mod_exc.get("break_end_time")
                else:
                    shift_start = r["start_time"]
                    shift_end = r["end_time"]
                    slot_dur = _rule_slot_duration(r)
                    break_start_str = r.get("break_start_time")
                    break_end_str = r.get("break_end_time")

                if break_exc and break_exc.get("break_start_time") and break_exc.get("break_end_time"):
                    break_start_str = break_exc["break_start_time"]
                    break_end_str = break_exc["break_end_time"]

                new_slots = _generate_session_slots(
                    slot_date,
                    date_str,
                    req.doctor_assignment_id,
                    calendar_id,
                    r_sess,
                    shift_start,
                    shift_end,
                    slot_dur,
                    break_start_str,
                    break_end_str,
                    now_iso,
                    slot_idx_prefix=0,
                )
                candidate_slots.extend(new_slots)

        for add_exc in day_exceptions:
            if add_exc.get("exception_type") != "additional_session":
                continue
            if not add_exc.get("start_time") or not add_exc.get("end_time"):
                continue
            extra_dur = int(add_exc.get("slot_duration_minutes") or 20)
            extra_slots = _generate_session_slots(
                slot_date,
                date_str,
                req.doctor_assignment_id,
                calendar_id,
                "additional",
                add_exc["start_time"],
                add_exc["end_time"],
                extra_dur,
                add_exc.get("break_start_time"),
                add_exc.get("break_end_time"),
                now_iso,
                slot_idx_prefix=900,
            )
            candidate_slots.extend(extra_slots)

    # Preserve existing / booked slots (INSERT OR IGNORE semantics in Catalyst Data Store)
    existing_slots = catalyst_store.select(
        "appointment_slots",
        where={"doctor_assignment_id": req.doctor_assignment_id},
    )
    existing_keys = {
        (str(s.get("slot_date") or "")[:10], str(s.get("start_time") or ""))
        for s in existing_slots
    }
    existing_ids = {s.get("id") for s in existing_slots}

    seen_batch_keys: Set[tuple] = set()
    rows_to_insert: List[Dict[str, Any]] = []
    for row in candidate_slots:
        key = (row["slot_date"], row["start_time"])
        if key in existing_keys or key in seen_batch_keys or row["id"] in existing_ids:
            continue
        seen_batch_keys.add(key)
        rows_to_insert.append(row)

    inserted_count = 0
    if rows_to_insert:
        try:
            inserted = catalyst_store.insert_many("appointment_slots", rows_to_insert)
            inserted_count = len(inserted)
        except CatalystDuplicateError:
            for row in rows_to_insert:
                try:
                    catalyst_store.insert("appointment_slots", row)
                    inserted_count += 1
                except CatalystDuplicateError:
                    continue

    _write_audit_log(
        user.user_id,
        "generate_slots",
        "appointment_slot",
        req.doctor_assignment_id,
        old_values=None,
        new_values={
            "start_date": req.start_date,
            "days_count": req.days_count,
            "slots_generated": inserted_count,
        },
    )

    return {
        "success": True,
        "message": f"Slots generated successfully for next {req.days_count} days.",
        "slots_generated": inserted_count,
    }


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _rule_is_effective(rule: Dict[str, Any], date_str: str) -> bool:
    """
    Returns True if the schedule rule is effective on the given date.
    Rules without effective dates are always effective.
    """
    eff_start = rule.get("effective_start_date") or rule.get("effective_from")
    eff_end = rule.get("effective_end_date") or rule.get("effective_to")
    if eff_start and date_str < str(eff_start)[:10]:
        return False
    if eff_end and date_str > str(eff_end)[:10]:
        return False
    return True


def _generate_session_slots(
    slot_date: date,
    date_str: str,
    doctor_assignment_id: str,
    calendar_id: str,
    session_type: str,
    shift_start: str,
    shift_end: str,
    slot_dur: int,
    break_start_str: Optional[str],
    break_end_str: Optional[str],
    now_iso: str,
    slot_idx_prefix: int = 0,
) -> List[Dict[str, Any]]:
    """
    Generates a list of appointment_slots row dicts for a single session window.
    Skips slots that fall within the break window.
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

    slots: List[Dict[str, Any]] = []
    slot_idx = slot_idx_prefix

    while curr_dt + timedelta(minutes=slot_dur) <= end_dt:
        slot_end = curr_dt + timedelta(minutes=slot_dur)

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

            slots.append(
                {
                    "id": slot_id,
                    "calendar_id": calendar_id,
                    "doctor_assignment_id": doctor_assignment_id,
                    "slot_date": date_str,
                    "start_time": t_start,
                    "end_time": t_end,
                    "start_timestamp_utc": utc_start,
                    "end_timestamp_utc": utc_end,
                    "status": "available",
                    "reserved_until": None,
                    "created_at": now_iso,
                    "composite_key": f"{doctor_assignment_id}_{date_str}_{t_start}",
                }
            )
            slot_idx += 1

        curr_dt = slot_end

    return slots
