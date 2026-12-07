from typing import List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.models import SafetyReport
from app.routers.auth import router as auth_router
from app.routers.safety_reports import get_db, router as safety_reports_router
from darkspot_ai import assess_dark_spot
from safety_scoring import calculate_route_safety


app = FastAPI(
    title="SafeRoute AI Safety API",
    description="Route safety scoring service",
    version="1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(safety_reports_router)
app.include_router(auth_router)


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
    allowed_types = ["image/jpeg", "image/png", "image/webp"]

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Upload JPG, PNG or WEBP only.",
        )

    image_bytes = await file.read()

    if len(image_bytes) > 8 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Image must be smaller than 8 MB.",
        )

    try:
        return assess_dark_spot(image_bytes)
    except Exception as error:
        print("DARKSPOT AI ERROR:", repr(error))
        raise HTTPException(
            status_code=502,
            detail="Photo assessment failed. Check backend terminal.",
        ) from error
