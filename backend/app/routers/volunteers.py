from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.models import VolunteerProfile
from app.routers.assistance import get_db, require_user
from app.schemas import VolunteerAvailabilityUpdate, VolunteerProfileResponse

router = APIRouter(prefix="/volunteer", tags=["Volunteer Management"])


@router.get("/me", response_model=VolunteerProfileResponse)
def get_my_volunteer_profile(
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == user["id"])
        .first()
    )
    if profile is None:
        return VolunteerProfileResponse(registered=False)
    return VolunteerProfileResponse(
        registered=True,
        user_id=profile.user_id,
        is_available=profile.is_available,
        is_verified=profile.is_verified,
        updated_at=profile.updated_at,
    )


@router.put("/availability", response_model=VolunteerProfileResponse)
def update_my_volunteer_availability(
    payload: VolunteerAvailabilityUpdate,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == user["id"])
        .first()
    )
    if profile is None:
        raise HTTPException(
            status_code=403,
            detail="Volunteer registration is required before changing availability",
        )

    # Unverified accounts must not become eligible to receive nearby SOS requests.
    if payload.is_available and not profile.is_verified:
        raise HTTPException(
            status_code=403,
            detail="Your volunteer profile is awaiting verification. You can switch availability on after verification.",
        )

    profile.is_available = payload.is_available
    profile.latitude = payload.latitude if payload.is_available else None
    profile.longitude = payload.longitude if payload.is_available else None
    db.commit()
    db.refresh(profile)
    return VolunteerProfileResponse(
        registered=True,
        user_id=profile.user_id,
        is_available=profile.is_available,
        is_verified=profile.is_verified,
        updated_at=profile.updated_at,
    )
