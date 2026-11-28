"""Authentication: password hashing, cookie sessions, and the current-user dependency.

Design (kept deliberately small):

- Passwords are hashed with scrypt from the standard library, so there is no
  extra dependency. Each hash records its own parameters, so they can be raised
  later without invalidating existing accounts.
- A session is a random 256-bit token sent to the browser as an HttpOnly,
  SameSite=Lax cookie. The database stores only its SHA-256, so a leaked
  database row cannot be replayed as a cookie.
- Accounts are created by an administrator (``python -m app.cli create-user``);
  there is no public sign-up.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Request, Response
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .errors import AuthenticationError
from .models import User, UserSession

# scrypt cost: N=2^15, r=8, p=1 uses ~32 MiB and ~50-100 ms per hash.
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2**15, 8, 1
_SCRYPT_MAXMEM = 64 * 1024 * 1024
MIN_PASSWORD_LENGTH = 12


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R,
                            p=_SCRYPT_P, maxmem=_SCRYPT_MAXMEM, dklen=32)
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        scheme, n, r, p, salt_b64, digest_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = base64.b64decode(digest_b64)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=base64.b64decode(salt_b64),
                                n=int(n), r=int(r), p=int(p), maxmem=_SCRYPT_MAXMEM,
                                dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


# Verified against when the email is unknown, so a failed login takes the same
# time whether or not the account exists.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def validate_new_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Passwords must be at least {MIN_PASSWORD_LENGTH} characters long.")


def normalize_email(email: str) -> str:
    return email.strip().lower()


def authenticate(db: Session, email: str, password: str) -> User | None:
    user = db.query(User).filter(User.email == normalize_email(email)).one_or_none()
    if user is None:
        verify_password(password, _DUMMY_HASH)
        return None
    if not verify_password(password, user.password_hash) or not user.is_active:
        return None
    return user


# --------------------------------------------------------------------------- #
# Sessions
# --------------------------------------------------------------------------- #
def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime) -> datetime:
    # SQLite returns naive datetimes even for timezone=True columns.
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def create_session(db: Session, user: User) -> str:
    """Start a session for ``user`` and return the raw token for the cookie."""
    now = _now()
    # Opportunistic cleanup of this user's expired sessions.
    for old in list(user.sessions):
        if _aware(old.expires_at) <= now:
            db.delete(old)
    token = secrets.token_urlsafe(32)
    db.add(UserSession(token_hash=_token_hash(token), user_id=user.id, created_at=now,
                       expires_at=now + timedelta(hours=settings.session_ttl_hours)))
    db.commit()
    return token


def end_session(db: Session, token: str | None) -> None:
    if not token:
        return
    row = db.query(UserSession).filter(UserSession.token_hash == _token_hash(token)).one_or_none()
    if row is not None:
        db.delete(row)
        db.commit()


def user_for_token(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    row = db.query(UserSession).filter(UserSession.token_hash == _token_hash(token)).one_or_none()
    if row is None:
        return None
    if _aware(row.expires_at) <= _now():
        db.delete(row)
        db.commit()
        return None
    user = row.user
    return user if user is not None and user.is_active else None


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        settings.session_cookie_name, token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True, samesite="lax", secure=settings.session_cookie_secure, path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(settings.session_cookie_name, path="/", httponly=True, samesite="lax",
                           secure=settings.session_cookie_secure)


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """FastAPI dependency: the signed-in user, or a 401."""
    user = user_for_token(db, request.cookies.get(settings.session_cookie_name))
    if user is None:
        raise AuthenticationError("You are not signed in, or your session has expired.").as_http()
    return user
