
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import SafetyReport
from app.schemas import SafetyReportCreate, SafetyReportResponse

router = APIRouter(
    prefix="/safety-reports",
    tags=["Safety Reports"],
)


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
):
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
