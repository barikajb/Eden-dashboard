from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

CallStatus = Literal["not_called", "no_answer", "booked_demo", "not_interested"]


class PullRequest(BaseModel):
    location: str = Field(min_length=2, max_length=200)
    industry: str = Field(min_length=2, max_length=200)
    force_refresh: bool = False

    @field_validator("location", "industry")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("must be at least 2 characters")
        return v


class BusinessPatch(BaseModel):
    call_status: CallStatus | None = None
    caller_notes: str | None = Field(default=None, max_length=5000)


# ---------------------------------------------------------------------------
# CRM
# ---------------------------------------------------------------------------

Role = Literal["admin", "rep"]
Stage = Literal["Cold", "Demo Sent", "Meeting Booked", "Closed Won", "Lost"]
STAGES: tuple[str, ...] = ("Cold", "Demo Sent", "Meeting Booked", "Closed Won", "Lost")
Outcome = Literal["No Answer", "Gatekeeper", "Demo Sent", "Meeting Booked", "Not Interested"]

_EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class LoginRequest(BaseModel):
    email: str | None = Field(default=None, max_length=320)
    password: str | None = Field(default=None, max_length=200)
    access_key: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _one_method(self):
        if self.access_key:
            return self
        if self.email and self.password:
            return self
        raise ValueError("Enter your email and password, or the access key")


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(pattern=_EMAIL_RE, max_length=320)
    password: str = Field(min_length=8, max_length=72)
    role: Role = "rep"
    google_calendar_id: str | None = Field(default=None, max_length=320)


class UserPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    password: str | None = Field(default=None, min_length=8, max_length=72)
    role: Role | None = None
    is_active: bool | None = None
    google_calendar_id: str | None = Field(default=None, max_length=320)


class DealCreate(BaseModel):
    business_id: str = Field(min_length=1, max_length=300)
    assigned_rep_id: UUID | None = None  # admins only; reps always get the deal themselves
    stage: Stage = "Cold"
    package_name: str | None = Field(default=None, max_length=200)
    deal_value: Decimal = Field(default=Decimal("0"), ge=0, le=Decimal("9999999999"), decimal_places=2)


class DealPatch(BaseModel):
    stage: Stage | None = None
    package_name: str | None = Field(default=None, max_length=200)
    deal_value: Decimal | None = Field(default=None, ge=0, le=Decimal("9999999999"), decimal_places=2)
    amount_collected: Decimal | None = Field(default=None, ge=0, le=Decimal("9999999999"), decimal_places=2)
    assigned_rep_id: UUID | None = None


class CallLogCreate(BaseModel):
    business_id: str = Field(min_length=1, max_length=300)
    outcome: Outcome
    notes: str | None = Field(default=None, max_length=5000)
    next_follow_up: datetime | None = None


class BookingRequest(BaseModel):
    business_name: str = Field(min_length=1, max_length=200)
    contact_name: str = Field(min_length=1, max_length=120)
    contact_email: str = Field(pattern=_EMAIL_RE, max_length=320)
    start_time: datetime
    notes: str | None = Field(default=None, max_length=2000)
    # honeypot: real visitors never see or fill this field
    website: str | None = Field(default=None, max_length=500)

    @field_validator("business_name", "contact_name", "contact_email")
    @classmethod
    def _clean(cls, v: str) -> str:
        return " ".join(v.split())
