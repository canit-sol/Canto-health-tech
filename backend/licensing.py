"""
CANTO Health Tech — Hospital Doctor Seat Licensing & Warning Engine
Enforces per-hospital doctor seat limits, license validity dates, and status
(active / suspended / expired), and triggers 30d/7d expiry and 90% seat warnings.
"""

from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Set

from fastapi import HTTPException, status

from catalyst_store import catalyst_store
from email_service import send_email


def _count_hospital_active_doctors(hospital_id: str) -> int:
    """Counts distinct active doctors affiliated with `hospital_id`."""
    hosp_branches = {
        b["id"]
        for b in catalyst_store.select("branches", where={"hospital_id": hospital_id})
        if b.get("id")
    }
    bds = {
        bd["id"]
        for bd in catalyst_store.list_all("branch_departments")
        if bd.get("id") and bd.get("branch_id") in hosp_branches
    }
    docs_by_id = {d["id"]: d for d in catalyst_store.list_all("doctors") if d.get("id")}
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}

    active_doc_ids: Set[str] = set()
    for d_id, doc in docs_by_id.items():
        if doc.get("hospital_id") == hospital_id and doc.get("is_active", True) is not False:
            u = users_by_id.get(d_id)
            if not u or u.get("is_active", True) is not False:
                active_doc_ids.add(d_id)

    for da in catalyst_store.select("doctor_assignments", where={"is_active": True}):
        did = da.get("doctor_id")
        if not did:
            continue
        if da.get("branch_id") in hosp_branches or da.get("branch_department_id") in bds:
            doc = docs_by_id.get(did)
            u = users_by_id.get(did)
            if doc and doc.get("is_active", True) is not False and (not u or u.get("is_active", True) is not False):
                active_doc_ids.add(did)

    return len(active_doc_ids)


def _compute_effective_status(lic_row: Dict[str, Any]) -> tuple[str, Optional[int]]:
    raw_status = str(lic_row.get("status") or "active").strip().lower()
    valid_until = str(lic_row.get("valid_until") or "").strip()
    days_left: Optional[int] = None
    if valid_until:
        try:
            end_d = date.fromisoformat(valid_until[:10])
            days_left = (end_d - datetime.now(timezone.utc).date()).days
        except ValueError:
            days_left = None

    if raw_status == "suspended":
        return "suspended", days_left
    if raw_status == "expired" or (days_left is not None and days_left < 0):
        return "expired", days_left
    return "active", days_left


def get_hospital_license_summary(hospital_id: str) -> Dict[str, Any]:
    """Returns full license summary + seat usage for `hospital_id`."""
    seats_used = _count_hospital_active_doctors(hospital_id)
    lic = catalyst_store.find_one("hospital_licenses", hospital_id=hospital_id)
    if not lic:
        return {
            "has_license": False,
            "hospital_id": hospital_id,
            "plan_name": "Unconfigured",
            "max_doctors": None,
            "seats_used": seats_used,
            "seats_remaining": None,
            "usage_pct": 0.0,
            "valid_from": None,
            "valid_until": None,
            "days_until_expiry": None,
            "status": "unconfigured",
            "notes": "",
        }

    max_docs = int(lic.get("max_doctors") or 0)
    eff_status, days_left = _compute_effective_status(lic)
    usage_pct = round((seats_used / max_docs) * 100.0, 1) if max_docs > 0 else 100.0
    return {
        "has_license": True,
        "id": lic.get("id"),
        "hospital_id": hospital_id,
        "plan_name": lic.get("plan_name") or "Standard",
        "max_doctors": max_docs,
        "seats_used": seats_used,
        "seats_remaining": max(0, max_docs - seats_used),
        "usage_pct": usage_pct,
        "valid_from": lic.get("valid_from"),
        "valid_until": lic.get("valid_until"),
        "days_until_expiry": days_left,
        "status": eff_status,
        "notes": lic.get("notes") or "",
        "updated_at": lic.get("updated_at"),
    }


def enforce_doctor_seat_limit(hospital_id: str, activating_new_doctor: bool = True) -> None:
    """
    Blocks creating or activating a doctor if the hospital's license is suspended,
    expired, or at/above its max_doctors seat limit.
    """
    summary = get_hospital_license_summary(hospital_id)
    if not summary["has_license"]:
        return

    if summary["status"] == "suspended":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hospital license is suspended. Contact platform support before adding or activating doctors.",
        )
    if summary["status"] == "expired":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hospital license has expired. Renew the license before adding or activating doctors.",
        )
    max_docs = int(summary["max_doctors"] or 0)
    if activating_new_doctor and summary["seats_used"] >= max_docs:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Doctor seat limit reached ({summary['seats_used']}/{max_docs} seats used "
                f"on {summary['plan_name']}). Ask Super Admin to increase your seat limit."
            ),
        )


def _warning_recipients(hospital_id: str) -> List[str]:
    users_by_id = {u["id"]: u for u in catalyst_store.list_all("users") if u.get("id")}
    emails: Set[str] = set()
    for ur in catalyst_store.list_all("user_roles"):
        rid = ur.get("role_id")
        if rid == "super_admin" or (rid == "hospital_admin" and ur.get("hospital_id") == hospital_id):
            u = users_by_id.get(ur.get("user_id") or "")
            if u and u.get("is_active", True) is not False and u.get("email"):
                emails.add(str(u["email"]).strip().lower())
    return sorted(emails)


def check_and_send_license_warnings(hospital_id: str) -> None:
    """Sends 30d/7d expiry and >=90% seat warnings once per threshold to Super Admin & Hospital Admins."""
    lic = catalyst_store.find_one("hospital_licenses", hospital_id=hospital_id)
    if not lic:
        return
    summary = get_hospital_license_summary(hospital_id)
    if summary["status"] != "active":
        return

    hosp = catalyst_store.find_one("hospitals", id=hospital_id) or {}
    hosp_name = hosp.get("name") or hospital_id
    days_left = summary.get("days_until_expiry")
    usage_pct = summary.get("usage_pct") or 0.0
    recipients = _warning_recipients(hospital_id)
    if not recipients:
        return

    updates: Dict[str, Any] = {}
    warnings_to_send: List[tuple[str, str]] = []

    if days_left is not None and 0 <= days_left <= 7 and not bool(lic.get("warn_7d_sent")):
        updates["warn_7d_sent"] = True
        updates["warn_30d_sent"] = True
        warnings_to_send.append((
            f"URGENT: {hosp_name} license expires in {days_left} day(s)",
            f"Your license expires in {days_left} day(s) on {summary.get('valid_until')}.",
        ))
    elif days_left is not None and 0 <= days_left <= 30 and not bool(lic.get("warn_30d_sent")):
        updates["warn_30d_sent"] = True
        warnings_to_send.append((
            f"Reminder: {hosp_name} license expires in {days_left} days",
            f"Your license expires in {days_left} days on {summary.get('valid_until')}.",
        ))

    if usage_pct >= 90.0 and not bool(lic.get("warn_90pct_sent")):
        updates["warn_90pct_sent"] = True
        warnings_to_send.append((
            f"Seat capacity alert: {hosp_name} at {usage_pct:.0f}%",
            f"{summary['seats_used']} of {summary['max_doctors']} doctor seats are currently used ({usage_pct:.0f}%).",
        ))

    if updates and lic.get("ROWID"):
        catalyst_store.update_by_rowid("hospital_licenses", str(lic["ROWID"]), updates)

    for subj, warn_msg in warnings_to_send:
        for email in recipients:
            send_email(
                email,
                "license_updated",
                {
                    "hospital_name": hosp_name,
                    "plan_name": summary["plan_name"],
                    "status": summary["status"],
                    "max_doctors": summary["max_doctors"],
                    "valid_until": summary.get("valid_until") or "N/A",
                    "warning_message": warn_msg,
                    "subject_override": subj,
                },
            )
