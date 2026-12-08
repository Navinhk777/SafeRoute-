from pydantic import BaseModel, Field, field_validator, model_validator
from datetime import datetime
from typing import Optional


REPORT_TYPES = {
    "poor_lighting": "Poor or no street lighting",
    "isolated_area": "Isolated or deserted area",
    "harassment": "Harassment or catcalling",
    "suspicious_activity": "Suspicious activity or people",
    "unsafe_path": "Unsafe path: broken road, no footpath, blocked way",
    "other": "Other, describe below",
}

# Approximate Bengaluru urban bounding box, used as a coarse location sanity check.
BENGALURU_BOUNDS = {
    "min_latitude": 12.70,
    "max_latitude": 13.20,
    "min_longitude": 77.30,
    "max_longitude": 77.90,
}


class SafetyReportCreate(BaseModel):
    report_type: str = Field(min_length=1, max_length=40)
    description: Optional[str] = Field(default=None, max_length=500)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    severity: int = Field(ge=1, le=5)

    @field_validator("report_type")
    @classmethod
    def validate_report_type(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in REPORT_TYPES:
            allowed = ", ".join(REPORT_TYPES)
            raise ValueError(f"report_type must be one of: {allowed}")
        return normalized

    @model_validator(mode="after")
    def validate_bengaluru_coordinates(self):
        if self.report_type == "other" and not (self.description or "").strip():
            raise ValueError("description is required when report_type is 'other'")
        if not (
            BENGALURU_BOUNDS["min_latitude"]
            <= self.latitude
            <= BENGALURU_BOUNDS["max_latitude"]
            and BENGALURU_BOUNDS["min_longitude"]
            <= self.longitude
            <= BENGALURU_BOUNDS["max_longitude"]
        ):
            raise ValueError("coordinates must be within the Bengaluru area")
        return self


class SafetyReportResponse(BaseModel):
    id: int
    report_type: str
    description: Optional[str]
    latitude: float
    longitude: float
    severity: int
    created_at: datetime

    class Config:
        from_attributes = True
