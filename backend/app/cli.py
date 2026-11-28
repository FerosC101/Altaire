"""Administrative commands.

    python -m app.cli create-user --email you@example.com [--name "Your Name"] [--admin]
    python -m app.cli set-password --email you@example.com

Passwords are read from an interactive prompt, or from standard input when it
is not a terminal (``--password-stdin`` style, for scripts), never from a flag,
so they do not end up in shell history.

The first account ever created becomes an administrator and takes ownership of
every project that has no owner (projects created before authentication existed).
"""
from __future__ import annotations

import argparse
import getpass
import sys

from . import auth
from .db import init_db, session_scope
from .models import Project, User


def _read_password(confirm: bool = True) -> str:
    if not sys.stdin.isatty():
        password = sys.stdin.readline().rstrip("\n")
    else:
        password = getpass.getpass("Password: ")
        if confirm and getpass.getpass("Repeat password: ") != password:
            raise SystemExit("Passwords do not match.")
    try:
        auth.validate_new_password(password)
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc
    return password


def create_user(email: str, name: str, admin: bool, password: str) -> tuple[User, int]:
    """Create an account. Returns the user and how many unowned projects it adopted."""
    email = auth.normalize_email(email)
    with session_scope() as db:
        if db.query(User).filter(User.email == email).first() is not None:
            raise SystemExit(f"An account for {email} already exists. Use set-password to change it.")
        is_first = db.query(User).filter(User.password_hash.isnot(None)).count() == 0
        user = User(email=email, display_name=name, password_hash=auth.hash_password(password),
                    is_admin=admin or is_first, is_active=True)
        db.add(user)
        db.flush()
        adopted = 0
        if is_first:
            adopted = (db.query(Project).filter(Project.owner_id.is_(None))
                       .update({Project.owner_id: user.id}, synchronize_session=False))
        db.expunge(user)
        return user, adopted


def set_password(email: str, password: str) -> None:
    email = auth.normalize_email(email)
    with session_scope() as db:
        user = db.query(User).filter(User.email == email).one_or_none()
        if user is None:
            raise SystemExit(f"No account for {email}.")
        user.password_hash = auth.hash_password(password)
        # A password change signs the user out everywhere.
        for session in list(user.sessions):
            db.delete(session)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="ALTAIR administration")
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create-user", help="Create an account")
    create.add_argument("--email", required=True)
    create.add_argument("--name", default="")
    create.add_argument("--admin", action="store_true", help="Grant administrator rights")
    reset = sub.add_parser("set-password", help="Set a new password and end the user's sessions")
    reset.add_argument("--email", required=True)
    args = parser.parse_args(argv)

    init_db()
    if args.command == "create-user":
        user, adopted = create_user(args.email, args.name, args.admin, _read_password())
        role = "administrator" if user.is_admin else "user"
        print(f"Created {role} {user.email}.")
        if adopted:
            print(f"Assigned {adopted} existing project(s) with no owner to {user.email}.")
    elif args.command == "set-password":
        set_password(args.email, _read_password())
        print(f"Password updated for {auth.normalize_email(args.email)}; existing sessions ended.")


if __name__ == "__main__":
    main()
