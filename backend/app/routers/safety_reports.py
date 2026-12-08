
from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models import SafetyReport
from app.schemas import REPORT_TYPES, SafetyReportCreate, SafetyReportResponse
from darkspot_ai import assess_dark_spot

router = APIRouter(
    prefix="/safety-reports",
    tags=["Safety Reports"],
)

_RATE_WINDOW_SECONDS = 60
_RATE_MAX_REQUESTS = 5
_submissions_by_client: dict[str, deque[float]] = defaultdict(deque)
_rate_limit_lock = Lock()
_rate_limit_calls = 0


def limit_report_submissions(request: Request) -> None:
    """Small per-process guard for demo deployments; use shared storage at scale."""
    global _rate_limit_calls
    client_ip = request.client.host if request.client else "unknown"
    now = monotonic()
    with _rate_limit_lock:
        _rate_limit_calls += 1
        if _rate_limit_calls % 64 == 0:
            expired_clients = [
                ip
                for ip, events in _submissions_by_client.items()
                if not events or now - events[-1] >= _RATE_WINDOW_SECONDS
            ]
            for ip in expired_clients:
                _submissions_by_client.pop(ip, None)
        recent = _submissions_by_client[client_ip]
        while recent and now - recent[0] >= _RATE_WINDOW_SECONDS:
            recent.popleft()
        if len(recent) >= _RATE_MAX_REQUESTS:
            retry_after = max(1, int(_RATE_WINDOW_SECONDS - (now - recent[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many reports. Please try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )
        recent.append(now)


def _save_report(report: SafetyReportCreate, db: Session) -> SafetyReport:
    new_report = SafetyReport(**report.model_dump())
    db.add(new_report)
    try:
        db.commit()
        db.refresh(new_report)
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save safety report",
        ) from error
    return new_report


async def assess_photo_upload(file: UploadFile) -> dict:
    allowed_types = {"image/jpeg", "image/png", "image/webp"}
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload JPG, PNG or WEBP only.",
        )
    image_bytes = await file.read(8 * 1024 * 1024 + 1)
    if len(image_bytes) > 8 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image must be smaller than 8 MB.",
        )
    try:
        return await run_in_threadpool(assess_dark_spot, image_bytes)
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Photo assessment failed. Check backend configuration and logs.",
        ) from error


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@router.post(
    "/",
    response_model=SafetyReportResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_safety_report(
    report: SafetyReportCreate,
    db: Session = Depends(get_db),
    _: None = Depends(limit_report_submissions),
):
    return _save_report(report, db)


@router.get("/types", response_model=dict[str, str])
def get_safety_report_types():
    """Return the canonical report type codes and user-facing labels."""
    return REPORT_TYPES


@router.post(
    "/from-photo",
    response_model=SafetyReportResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_report_from_photo(
    file: UploadFile = File(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    severity: int = Form(default=3, ge=1, le=5),
    description: str = Form(default="", max_length=350),
    report_type: str = Form(default="poor_lighting"),
    db: Session = Depends(get_db),
    _: None = Depends(limit_report_submissions),
):
    """Assess a street photo, then save the anonymous report and assessment note."""
    try:
        report = SafetyReportCreate(
            report_type=report_type,
            description=description.strip(),
            latitude=latitude,
            longitude=longitude,
            severity=severity,
        )
    except ValidationError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid report type, severity, description, or Bengaluru coordinates.",
        ) from error
    assessment = await assess_photo_upload(file)
    assessment_text = assessment.get("assessment", {})
    recommendation = assessment_text.get("recommendation", "")
    lighting = assessment_text.get("lighting_level", "unknown")
    photo_note = f"Photo assessment: lighting={lighting}. {recommendation}".strip()
    combined_description = " ".join(
        part for part in (description.strip(), photo_note) if part
    )
    report.description = combined_description[:500]
    return _save_report(report, db)


@router.get("/", response_model=list[SafetyReportResponse])
def get_safety_reports(
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=100),
    db: Session = Depends(get_db),
):
    try:
        return (
            db.query(SafetyReport)
            .order_by(SafetyReport.created_at.desc(), SafetyReport.id.desc())
            .offset(skip)
            .limit(limit)
            .all()
        )
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not retrieve safety reports",
        ) from error
