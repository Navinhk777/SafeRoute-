from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import VolunteerProfile
from app.routers.assistance import get_db, require_user
from app.schemas import VolunteerDetails, VolunteerAvailabilityUpdate, VolunteerProfileResponse

router = APIRouter(prefix="/volunteer", tags=["Volunteer Management"])


def _member(user: dict = Depends(require_user)):
    if user.get("is_anonymous"):
        raise HTTPException(401, "Sign in with a permanent account to volunteer.")
    return user


@router.post("/me", response_model=VolunteerProfileResponse, status_code=201)
def register_volunteer(
    details: VolunteerDetails,
    user: dict = Depends(_member),
    db: Session = Depends(get_db),
):
    profile = VolunteerProfile(user_id=user["id"], email=user.get("email"), **details.model_dump())
    db.add(profile)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if db.get(VolunteerProfile, user["id"]) is not None:
            raise HTTPException(409, "You are already registered as a volunteer.") from error
        raise HTTPException(422, "Check your volunteer details.") from error
    db.refresh(profile)
    return _response(profile)


@router.put("/me", response_model=VolunteerProfileResponse)
def update_details(
    details: VolunteerDetails,
    user: dict = Depends(_member),
    db: Session = Depends(get_db),
):
    profile = db.get(VolunteerProfile, user["id"])
    if profile is None:
        raise HTTPException(404, "Register as a volunteer first.")
    for field, value in details.model_dump().items():
        setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return _response(profile)


@router.get("/me", response_model=VolunteerProfileResponse)
def get_my_volunteer_profile(
    user: dict = Depends(_member),
    db: Session = Depends(get_db),
):
    profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == user["id"])
        .first()
    )
    if profile is None:
        return VolunteerProfileResponse(registered=False)
    return _response(profile)


def _response(profile):
    return VolunteerProfileResponse(
        full_name=profile.full_name, phone=profile.phone, area=profile.area, skills=profile.skills,
        approval_status="approved" if profile.is_verified else "rejected" if profile.is_rejected else "pending",
        registered=True,
        user_id=profile.user_id,
        is_available=profile.is_available,
        is_verified=profile.is_verified,
        updated_at=profile.updated_at,
    )


@router.put("/availability", response_model=VolunteerProfileResponse)
def update_my_volunteer_availability(
    payload: VolunteerAvailabilityUpdate,
    user: dict = Depends(_member),
    db: Session = Depends(get_db),
):
    profile = db.get(VolunteerProfile, user["id"], with_for_update=True)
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
    return _response(profile)
