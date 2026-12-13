from uuid import UUID
import os

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.models import VolunteerProfile
from app.routers.assistance import get_db, require_user
from app.schemas import AdminVolunteerSummary, AdminVolunteerVerificationUpdate

router = APIRouter(prefix="/admin", tags=["Admin"])


def require_admin(user: dict = Depends(require_user)) -> dict:
    allowed_emails = {
        email.strip().lower()
        for email in os.getenv("SAFEROUTE_ADMIN_EMAILS", "").split(",")
        if email.strip()
    }
    user_email = (user.get("email") or "").strip().lower()
    if not allowed_emails or user_email not in allowed_emails:
        raise HTTPException(status_code=403, detail="Admin access is not enabled for this account")
    return user


@router.get("/me")
def admin_status(user: dict = Depends(require_admin)):
    return {"is_admin": True}


@router.get("/volunteers/pending", response_model=list[AdminVolunteerSummary])
def list_pending_volunteers(
    user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.is_verified.is_(False), VolunteerProfile.is_rejected.is_(False))
        .order_by(VolunteerProfile.created_at.asc())
        .limit(200)
        .all()
    )


@router.put("/volunteers/{user_id}/verification", response_model=AdminVolunteerSummary)
def update_volunteer_verification(
    user_id: UUID,
    payload: AdminVolunteerVerificationUpdate,
    user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if payload.reject and payload.is_verified:
        raise HTTPException(422, "Choose verification or rejection.")
    if user_id == UUID(user["id"]):
        raise HTTPException(status_code=400, detail="An admin cannot verify their own volunteer profile")

    profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == str(user_id))
        .with_for_update()
        .first()
    )
    if profile is None:
        raise HTTPException(status_code=404, detail="Volunteer profile not found")

    if payload.is_verified and AdminVolunteerSummary.model_validate(profile).incomplete_fields:
        raise HTTPException(422, "Incomplete profile. A valid full name, phone number and area are required.")

    profile.is_rejected = payload.reject
    profile.is_verified = payload.is_verified
    if not payload.is_verified:
        profile.is_available = False
        profile.latitude = profile.longitude = None
    db.commit()
    db.refresh(profile)
    return profile
