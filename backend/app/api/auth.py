"""Sign-in endpoints. These are the only routes (with /system/health) open without a session."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import auth
from ..config import settings
from ..db import get_db
from ..errors import AuthenticationError
from ..models import User

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=1024)


def serialize_user(user: User) -> dict:
    return {"id": user.id, "email": user.email, "display_name": user.display_name,
            "is_admin": user.is_admin}


@router.post("/login")
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)) -> dict:
    user = auth.authenticate(db, payload.email, payload.password)
    if user is None:
        # One message for unknown email, wrong password and disabled account.
        raise AuthenticationError(
            "That email and password combination is not valid.",
            remedy="Check your details, or ask an administrator to create or reset your account.",
        ).as_http()
    token = auth.create_session(db, user)
    auth.set_session_cookie(response, token)
    return {"user": serialize_user(user)}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> None:
    auth.end_session(db, request.cookies.get(settings.session_cookie_name))
    auth.clear_session_cookie(response)


@router.get("/me")
def me(user: User = Depends(auth.current_user)) -> dict:
    return {"user": serialize_user(user)}
