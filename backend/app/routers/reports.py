from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import SafetyReport
from app.schemas import SafetyReportCreate, SafetyReportResponse

router = APIRouter(prefix="/reports", tags=["reports"])


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@router.post(
    "",
    response_model=SafetyReportResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_report(
    report: SafetyReportCreate,
    db: Session = Depends(get_db),
):
    db_report = SafetyReport(**report.model_dump())
    db.add(db_report)

    try:
        db.commit()
        db.refresh(db_report)
    except Exception as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save safety report",
        ) from error

    return db_report


@router.get("", response_model=list[SafetyReportResponse])
def list_reports(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
):
    if skip < 0:
        raise HTTPException(status_code=400, detail="skip must be zero or greater")
    if limit < 1 or limit > 100:
        raise HTTPException(status_code=400, detail="limit must be between 1 and 100")

    return (
        db.query(SafetyReport)
        .order_by(SafetyReport.created_at.desc(), SafetyReport.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )