import json
import logging
import os
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, SecretStr, field_validator
from sqlalchemy.exc import SQLAlchemyError

from app.database import SessionLocal
from app.models import VolunteerProfile

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["Authentication"])


class AuthCredentials(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: SecretStr = Field(min_length=8, max_length=128)
    volunteer_opt_in: bool = False

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value


def _auth_settings() -> tuple[str, str]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    api_key = os.getenv("SUPABASE_ANON_KEY", "").strip()

    # A direct Supabase database hostname can provide the project URL when it
    # follows db.<project-ref>.supabase.co. Set SUPABASE_URL for other hosts.
    if not supabase_url:
        database_url = os.getenv("DATABASE_URL", "")
        hostname = urlsplit(database_url).hostname or ""
        suffix = ".supabase.co"
        if hostname.startswith("db.") and hostname.endswith(suffix):
            project_ref = hostname[len("db.") : -len(suffix)]
            supabase_url = f"https://{project_ref}.supabase.co"

    if not supabase_url or not api_key:
        raise HTTPException(
            status_code=503,
            detail="Supabase Auth is not configured on the backend",
        )
    return supabase_url, api_key


def _ensure_volunteer_profile(user_id: str, email: str | None = None) -> None:
    """Create an opted-in volunteer profile once; it starts unavailable."""
    db = SessionLocal()
    try:
        profile = db.query(VolunteerProfile).filter(
            VolunteerProfile.user_id == user_id
        ).first()
        if profile is None:
            db.add(VolunteerProfile(user_id=user_id, email=email, is_available=False))
            db.commit()
        elif email and profile.email != email:
            profile.email = email
            db.commit()
    except SQLAlchemyError:
        db.rollback()
        # Signup has already succeeded at Supabase. Keep the opt-in in user
        # metadata so a later successful login can safely retry this insert.
        logger.exception("Could not create volunteer profile for new account")
    finally:
        db.close()


def _auth_post(path: str, credentials: AuthCredentials) -> dict:
    supabase_url, api_key = _auth_settings()
    payload = {
        "email": credentials.email,
        "password": credentials.password.get_secret_value(),
    }
    if path == "signup" and credentials.volunteer_opt_in:
        # Supabase returns this metadata with the user even when email
        # confirmation means there is no access token yet.
        payload["data"] = {"saferoute_volunteer_opt_in": True}

    request = Request(
        f"{supabase_url}/auth/v1/{path}",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "apikey": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urlopen(request, timeout=12) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        try:
            body = json.loads(error.read().decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            body = {}
        detail = (
            body.get("msg")
            or body.get("message")
            or body.get("error_description")
            or "Supabase Auth could not complete the request"
        )
        raise HTTPException(status_code=error.code, detail=detail) from error
    except (URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(
            status_code=502,
            detail="Could not reach Supabase Auth",
        ) from error

    user = result.get("user") or {}
    metadata = user.get("user_metadata") or {}
    if user.get("id") and metadata.get("saferoute_volunteer_opt_in") is True:
        _ensure_volunteer_profile(user["id"], user.get("email"))
    return result


@router.post("/register")
def register(credentials: AuthCredentials):
    """Create an account through Supabase Auth."""
    return _auth_post("signup", credentials)


@router.post("/login")
def login(credentials: AuthCredentials):
    """Sign in through Supabase Auth and return its session response."""
    return _auth_post("token?grant_type=password", credentials)
