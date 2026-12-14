from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String, Text, Uuid
from sqlalchemy.sql import func
from app.database import Base


class SafetyReport(Base):
    __tablename__ = "safety_reports"

    id = Column(Integer, primary_key=True, index=True)
    report_type = Column(String(100), nullable=False)
    description = Column(String(500))
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    severity = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class AssistanceRequest(Base):
    __tablename__ = "assistance_requests"

    id = Column(Integer, primary_key=True, index=True)
    requester_id = Column(Uuid(as_uuid=False), nullable=False, index=True)
    requester_message = Column(Text, nullable=False, default="I need assistance")
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    status = Column(String(20), nullable=False, default="open", index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    accepted_volunteer_id = Column(Uuid(as_uuid=False), nullable=True, index=True)
    volunteer_name = Column(String(80), nullable=True)
    volunteer_phone = Column(String(24), nullable=True)
    volunteer_location_shared = Column(Boolean, nullable=False, default=False)
    volunteer_latitude = Column(Float, nullable=True)
    volunteer_longitude = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class VolunteerProfile(Base):
    __tablename__ = "volunteer_profiles"

    user_id = Column(Uuid(as_uuid=False), primary_key=True)
    full_name = Column(String(80))
    phone = Column(String(16))
    area = Column(String(80))
    skills = Column(String(300))
    is_rejected = Column(Boolean, nullable=False, default=False, server_default="false")
    email = Column(String(320), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    is_available = Column(Boolean, nullable=False, default=False, server_default="false")
    is_verified = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)
