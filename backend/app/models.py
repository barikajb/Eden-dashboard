from typing import Literal

from pydantic import BaseModel, Field, field_validator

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
