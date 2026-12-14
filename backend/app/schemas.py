from pydantic import BaseModel, ConfigDict, StrictBool, Field, ValidationError, computed_field, field_validator, model_validator
from datetime import datetime
from typing import Literal, Optional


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


class AssistanceRequestCreate(BaseModel):
    requester_message: str = Field(default="I need assistance", min_length=1, max_length=300)
    latitude: float = Field(ge=12.70, le=13.20)
    longitude: float = Field(ge=77.30, le=77.90)

    @field_validator("requester_message")
    @classmethod
    def clean_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Enter a short message")
        return cleaned


class VolunteerAccept(BaseModel):
    volunteer_name: str = Field(min_length=1, max_length=80)
    volunteer_phone: str = Field(min_length=8, max_length=24)

    @field_validator("volunteer_name")
    @classmethod
    def clean_volunteer_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Enter your name")
        return cleaned

    @field_validator("volunteer_phone")
    @classmethod
    def validate_volunteer_phone(cls, value: str) -> str:
        normalized = value.strip()
        digits = "".join(character for character in normalized if character.isdigit())
        if len(digits) < 8:
            raise ValueError("Enter a reachable volunteer phone number")
        return normalized


class VolunteerLocationUpdate(BaseModel):
    consent: bool
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def require_location_with_consent(self):
        if self.consent and (self.latitude is None or self.longitude is None):
            raise ValueError("Current coordinates are required when sharing location")
        if self.consent and not (
            12.70 <= self.latitude <= 13.20
            and 77.30 <= self.longitude <= 77.90
        ):
            raise ValueError("Volunteer coordinates must be within the Bengaluru area")
        return self


class AssistanceRequestResponse(BaseModel):
    id: int
    requester_message: str
    latitude: float
    longitude: float
    status: str
    requester_id: str
    accepted_volunteer_id: Optional[str]
    volunteer_name: Optional[str]
    volunteer_phone: Optional[str]
    volunteer_location_shared: bool
    volunteer_latitude: Optional[float]
    volunteer_longitude: Optional[float]
    created_at: datetime
    expires_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class OpenAssistanceRequestResponse(BaseModel):
    id: int
    requester_message: str
    status: str
    created_at: datetime
    expires_at: datetime
    distance_km: float

    class Config:
        from_attributes = True



class VolunteerAvailabilityUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_available: StrictBool
    latitude: Optional[float] = Field(default=None, ge=12.70, le=13.20)
    longitude: Optional[float] = Field(default=None, ge=77.30, le=77.90)

    @model_validator(mode="after")
    def validate_availability_location(self):
        if self.is_available and (self.latitude is None or self.longitude is None):
            raise ValueError("Current coordinates are required when going available")
        if not self.is_available and (self.latitude is not None or self.longitude is not None):
            raise ValueError("Coordinates must not be sent when going unavailable")
        return self


class VolunteerProfileResponse(BaseModel):
    registered: bool
    full_name: Optional[str] = None
    phone: Optional[str] = None
    area: Optional[str] = None
    skills: Optional[str] = None
    approval_status: Literal["pending", "approved", "rejected"] = "pending"
    user_id: Optional[str] = None
    is_available: bool = False
    is_verified: bool = False
    updated_at: Optional[datetime] = None


class AdminVolunteerSummary(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    area: Optional[str] = None
    skills: Optional[str] = None

    @computed_field
    @property
    def incomplete_fields(self) -> list[str]:
        try:
            VolunteerDetails(full_name=self.full_name, phone=self.phone, area=self.area)
        except ValidationError as exc:
            return [error["loc"][0] for error in exc.errors()]
        return []

    user_id: str
    email: Optional[str] = None
    is_available: bool
    is_verified: bool
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class AdminVolunteerVerificationUpdate(BaseModel):
    is_verified: StrictBool
    reject: StrictBool = False


_SINGLE_LINE = r"^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$"


class VolunteerDetails(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=80, pattern=_SINGLE_LINE)
    phone: str = Field(pattern=r"^\+?[0-9]{7,15}$")
    area: str = Field(min_length=2, max_length=80, pattern=_SINGLE_LINE)
    skills: str = Field(default="", max_length=300, pattern=r"^[^\x00]*$")
