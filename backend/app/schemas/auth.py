from __future__ import annotations

from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class TokenResponse(BaseModel):
    accessToken: str
    tokenType: str = "bearer"
    user: dict


class UserOut(BaseModel):
    id: str
    email: str
    fullName: str
    role: str
    employeeId: str | None = None
    permissions: list[str] = []
