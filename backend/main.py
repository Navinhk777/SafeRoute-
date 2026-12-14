import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress
from typing import List, Optional

from fastapi import Depends, FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import SafetyReport
from app.routers.assistance import (
    expire_open_assistance_requests,
    router as assistance_router,
)
from app.routers.admin import router as admin_router
from app.routers.auth import router as auth_router
from app.routers.volunteers import router as volunteers_router
from app.routers.safety_reports import (
    assess_photo_upload,
    get_db,
    router as safety_reports_router,
)
from safety_scoring import calculate_route_safety


logger = logging.getLogger(__name__)


def _expire_assistance_requests_once() -> None:
    db = SessionLocal()
    try:
        expired_count = expire_open_assistance_requests(db)
        if expired_count:
            logger.info("Expired %s unanswered assistance requests", expired_count)
    finally:
        db.close()


async def _expire_assistance_requests_periodically() -> None:
    while True:
        try:
            await asyncio.to_thread(_expire_assistance_requests_once)
        except Exception:
            logger.exception("Could not expire unanswered assistance requests")
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_expire_assistance_requests_periodically())
    app.state.assistance_expiry_task = task
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    title="SafeRoute AI Safety API",
    description="Route safety scoring service",
    version="1.0",
    lifespan=lifespan,
)

cors_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(safety_reports_router)
app.include_router(auth_router)
app.include_router(assistance_router)
app.include_router(volunteers_router)

app.include_router(admin_router)


class RouteReport(BaseModel):
    latitude: float
    longitude: float
    severity: str = "medium"
    type: str = "general"
    timestamp: Optional[str] = None


class RouteRequest(BaseModel):
    # Each point is [latitude, longitude]; require at least two points.
    route_points: List[tuple[float, float]] = Field(min_length=2)
    # Keep compatibility with the integrated scoring API, which sends reports.
    # If omitted, reports are loaded directly from the database.
    reports: Optional[List[RouteReport]] = None
    current_hour: Optional[int] = Field(default=None, ge=0, le=23)


@app.get("/")
def home():
    return {"message": "SafeRoute Safety API is running!"}


@app.post("/score-route")
def score_route(
    request: RouteRequest,
    db: Session = Depends(get_db),
):
    severity_labels = {
        1: "low",
        2: "low",
        3: "medium",
        4: "high",
        5: "high",
    }

    if request.reports is not None:
        # Supports the existing scoring API contract used by the frontend.
        reports = [report.model_dump() for report in request.reports]
    else:
        saved_reports = db.query(SafetyReport).all()
        reports = [
            {
                "latitude": report.latitude,
                "longitude": report.longitude,
                "severity": severity_labels.get(report.severity, "medium"),
                "type": report.report_type,
                "timestamp": (
                    report.created_at.isoformat()
                    if report.created_at
                    else None
                ),
            }
            for report in saved_reports
        ]

    return calculate_route_safety(
        route_points=request.route_points,
        reports=reports,
        current_hour=request.current_hour,
    )


@app.post("/assess-dark-spot")
async def assess_dark_spot_endpoint(file: UploadFile = File(...)):
    return await assess_photo_upload(file)

