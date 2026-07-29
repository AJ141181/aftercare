"""Authentication. Verifies a Bearer RS256 JWT (role + sub), with an optional
dev mode that trusts X-Clinician-Id / X-Role headers for local UI testing.
Roles: admin | doctor | patient."""
from __future__ import annotations

from dataclasses import dataclass

import jwt
from fastapi import Depends, Header, HTTPException

from .config import config

STAFF_ROLES = {"admin", "doctor"}


@dataclass
class AuthUser:
    sub: str
    role: str


async def current_user(
    authorization: str | None = Header(default=None),
    x_clinician_id: str | None = Header(default=None, alias="X-Clinician-Id"),
    x_role: str | None = Header(default=None, alias="X-Role"),
) -> AuthUser:
    if authorization and authorization.startswith("Bearer "):
        token = authorization[len("Bearer "):].strip()
        if not config.jwt_public_key:
            raise HTTPException(status_code=500, detail="jwt_public_key_not_configured")
        try:
            claims = jwt.decode(token, config.jwt_public_key, algorithms=["RS256"],
                                issuer=config.jwt_issuer)
        except jwt.PyJWTError:
            raise HTTPException(status_code=401, detail="unauthorized")
        return AuthUser(sub=str(claims.get("sub", "")), role=str(claims.get("role", "")))

    if config.auth_dev_mode and x_clinician_id:
        return AuthUser(sub=x_clinician_id, role=x_role or "doctor")

    raise HTTPException(status_code=401, detail="unauthorized")


def require_roles(*roles: str):
    allowed = set(roles)

    async def _guard(user: AuthUser = Depends(current_user)) -> AuthUser:
        if user.role not in allowed:
            raise HTTPException(status_code=403, detail="forbidden")
        return user

    return _guard
