import json
import math
import os
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.request import Request as UrlRequest, urlopen

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlalchemy import or_, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import AssistanceRequest, VolunteerProfile
from app.schemas import (
    AssistanceRequestCreate,
    AssistanceRequestResponse,
    OpenAssistanceRequestResponse,
    VolunteerAccept,
    VolunteerLocationUpdate,
)

load_dotenv()

router = APIRouter(prefix="/assistance", tags=["Assistance Tracking"])
ACTIVE_STATUSES = {"open", "accepted"}
TERMINAL_STATUSES = {"completed", "cancelled", "unsuccessful"}
VOLUNTEER_MATCH_RADIUS_KM = 5.0
try:
    ASSISTANCE_REQUEST_TTL_MINUTES = max(1, int(os.getenv("ASSISTANCE_REQUEST_TTL_MINUTES", "10")))
except ValueError:
    ASSISTANCE_REQUEST_TTL_MINUTES = 10


def _distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Return great-circle distance between two coordinates using Haversine."""
    earth_radius_km = 6371.0
    lat1_rad, lat2_rad = math.radians(lat1), math.radians(lat2)
    delta_lat = math.radians(lat2 - lat1)
    delta_lon = math.radians(lon2 - lon1)
    value = (
        math.sin(delta_lat / 2) ** 2
        + math.cos(lat1_rad) * math.cos(lat2_rad) * math.sin(delta_lon / 2) ** 2
    )
    return earth_radius_km * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def require_user(authorization: str | None = Header(default=None)) -> dict:
    """Validate the caller's Supabase access token and return the Auth user."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in to use assistance tracking")

    base_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not base_url or not anon_key:
        raise HTTPException(status_code=503, detail="Supabase Auth is not configured")

    token = authorization.split(" ", 1)[1].strip()
    request = UrlRequest(
        f"{base_url}/auth/v1/user",
        headers={"apikey": anon_key, "Authorization": f"Bearer {token}"},
        method="GET",
    )
    try:
        with urlopen(request, timeout=8) as response:
            user = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        if error.code in {400, 401, 403}:
            raise HTTPException(status_code=401, detail="Your session is invalid or expired") from error
        raise HTTPException(status_code=502, detail="Could not validate the signed-in user") from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=502, detail="Could not reach Supabase Auth") from error

    if not user.get("id"):
        raise HTTPException(status_code=401, detail="Your session is invalid or expired")
    return user



def _is_eligible_volunteer(db: Session, user_id: str) -> bool:
    profile = (
        db.query(VolunteerProfile)
        .filter(
            VolunteerProfile.user_id == user_id,
            VolunteerProfile.is_available.is_(True),
            VolunteerProfile.is_verified.is_(True),
        )
        .first()
    )
    return profile is not None


def _not_found():
    raise HTTPException(status_code=404, detail="Assistance request not found")


def _safe_commit(db: Session):
    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not update assistance request",
        ) from error


def _set_private_headers(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


def expire_open_assistance_requests(db: Session) -> int:
    """Close unaccepted requests whose response window has elapsed."""
    result = db.execute(
        update(AssistanceRequest)
        .where(
            AssistanceRequest.status == "open",
            AssistanceRequest.expires_at <= datetime.now(timezone.utc),
        )
        .values(
            status="unsuccessful",
            volunteer_location_shared=False,
            volunteer_latitude=None,
            volunteer_longitude=None,
        )
    )
    if result.rowcount:
        _safe_commit(db)
    else:
        db.rollback()
    return result.rowcount or 0


@router.post("/", response_model=AssistanceRequestResponse, status_code=201)
def create_request(
    payload: AssistanceRequestCreate,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    request = AssistanceRequest(
        requester_id=user["id"],
        requester_message=payload.requester_message,
        latitude=payload.latitude,
        longitude=payload.longitude,
        status="open",
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=ASSISTANCE_REQUEST_TTL_MINUTES),
    )
    db.add(request)
    _safe_commit(db)
    db.refresh(request)
    return request


@router.get("/open", response_model=list[OpenAssistanceRequestResponse])
def list_open_requests(
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    expire_open_assistance_requests(db)
    if not _is_eligible_volunteer(db, user["id"]):
        return []
    profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == user["id"])
        .first()
    )
    if profile is None or profile.latitude is None or profile.longitude is None:
        return []

    requests = (
        db.query(AssistanceRequest)
        .filter(
            AssistanceRequest.status == "open",
            AssistanceRequest.requester_id != user["id"],
        )
        .order_by(AssistanceRequest.created_at.asc())
        .limit(500)
        .all()
    )
    nearby_requests = []
    for request in requests:
        distance_km = _distance_km(
            profile.latitude,
            profile.longitude,
            request.latitude,
            request.longitude,
        )
        if distance_km <= VOLUNTEER_MATCH_RADIUS_KM:
            # Keep precise requester coordinates private until a volunteer accepts.
            nearby_requests.append({
                "id": request.id,
                "requester_message": request.requester_message,
                "status": request.status,
                "created_at": request.created_at,
                "expires_at": request.expires_at,
                "distance_km": round(distance_km, 1),
            })
    return nearby_requests


@router.get("/mine", response_model=list[AssistanceRequestResponse])
def list_my_requests(
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    expire_open_assistance_requests(db)
    return (
        db.query(AssistanceRequest)
        .filter(
            or_(
                AssistanceRequest.requester_id == user["id"],
                AssistanceRequest.accepted_volunteer_id == user["id"],
            )
        )
        .order_by(AssistanceRequest.created_at.desc())
        .limit(100)
        .all()
    )


@router.post("/{request_id}/accept", response_model=AssistanceRequestResponse)
def accept_request(
    request_id: int,
    payload: VolunteerAccept,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    if not _is_eligible_volunteer(db, user["id"]):
        raise HTTPException(
            status_code=403,
            detail="Only verified, available volunteers can accept assistance requests",
        )
    volunteer_profile = (
        db.query(VolunteerProfile)
        .filter(VolunteerProfile.user_id == user["id"])
        .first()
    )
    if (
        volunteer_profile is None
        or volunteer_profile.latitude is None
        or volunteer_profile.longitude is None
    ):
        raise HTTPException(
            status_code=400,
            detail="A saved volunteer location is required to accept nearby requests",
        )

    assistance_request = (
        db.query(AssistanceRequest)
        .filter(
            AssistanceRequest.id == request_id,
            AssistanceRequest.status == "open",
            AssistanceRequest.expires_at > datetime.now(timezone.utc),
        )
        .first()
    )
    if assistance_request is None:
        existing_request = (
            db.query(AssistanceRequest)
            .filter(AssistanceRequest.id == request_id)
            .first()
        )
        if existing_request is None:
            _not_found()
        raise HTTPException(status_code=409, detail="This request is no longer open")

    distance_km = _distance_km(
        volunteer_profile.latitude,
        volunteer_profile.longitude,
        assistance_request.latitude,
        assistance_request.longitude,
    )
    if distance_km > VOLUNTEER_MATCH_RADIUS_KM:
        raise HTTPException(
            status_code=403,
            detail="You must be within 5 km of the request to accept it",
        )

    result = db.execute(
        update(AssistanceRequest)
        .where(
            AssistanceRequest.id == request_id,
            AssistanceRequest.status == "open",
            AssistanceRequest.expires_at > datetime.now(timezone.utc),
            AssistanceRequest.requester_id != user["id"],
        )
        .values(
            status="accepted",
            accepted_volunteer_id=user["id"],
            volunteer_name=payload.volunteer_name,
            volunteer_phone=payload.volunteer_phone,
            volunteer_location_shared=False,
            volunteer_latitude=None,
            volunteer_longitude=None,
        )
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        request = db.query(AssistanceRequest).filter(AssistanceRequest.id == request_id).first()
        if request is None:
            _not_found()
        raise HTTPException(status_code=409, detail="This request is no longer open")
    _safe_commit(db)
    return db.query(AssistanceRequest).filter(AssistanceRequest.id == request_id).one()


@router.put("/{request_id}/location", response_model=AssistanceRequestResponse)
def update_volunteer_location(
    request_id: int,
    payload: VolunteerLocationUpdate,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    request = (
        db.query(AssistanceRequest)
        .filter(
            AssistanceRequest.id == request_id,
            AssistanceRequest.accepted_volunteer_id == user["id"],
            AssistanceRequest.status == "accepted",
        )
        .first()
    )
    if request is None:
        _not_found()
    request.volunteer_location_shared = payload.consent
    request.volunteer_latitude = payload.latitude if payload.consent else None
    request.volunteer_longitude = payload.longitude if payload.consent else None
    _safe_commit(db)
    db.refresh(request)
    return request


def _close_request(request_id: int, user: dict, db: Session, new_status: str, actor: str):
    if actor == "requester":
        allowed_actor = AssistanceRequest.requester_id == user["id"]
        allowed_status = AssistanceRequest.status.in_(["open", "accepted"])
    else:
        allowed_actor = AssistanceRequest.accepted_volunteer_id == user["id"]
        allowed_status = AssistanceRequest.status == "accepted"
    result = db.execute(
        update(AssistanceRequest)
        .where(AssistanceRequest.id == request_id, allowed_actor, allowed_status)
        .values(
            status=new_status,
            volunteer_location_shared=False,
            volunteer_latitude=None,
            volunteer_longitude=None,
        )
    )
    if result.rowcount != 1:
        db.rollback()
        request = db.query(AssistanceRequest).filter(AssistanceRequest.id == request_id).first()
        if request is None:
            _not_found()
        raise HTTPException(status_code=409, detail="This request can no longer be changed")
    _safe_commit(db)
    return db.query(AssistanceRequest).filter(AssistanceRequest.id == request_id).one()


@router.post("/{request_id}/complete", response_model=AssistanceRequestResponse)
def complete_request(
    request_id: int,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    return _close_request(request_id, user, db, "completed", "volunteer")


@router.post("/{request_id}/unsuccessful", response_model=AssistanceRequestResponse)
def mark_unsuccessful(
    request_id: int,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    return _close_request(request_id, user, db, "unsuccessful", "volunteer")


@router.post("/{request_id}/cancel", response_model=AssistanceRequestResponse)
def cancel_request(
    request_id: int,
    response: Response,
    user: dict = Depends(require_user),
    db: Session = Depends(get_db),
):
    _set_private_headers(response)
    return _close_request(request_id, user, db, "cancelled", "requester")

