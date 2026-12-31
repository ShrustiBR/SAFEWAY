from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.authentication.security import (create_access_token, get_current_user, hash_password, hash_token,
                                         new_reset_token, verify_password)
from app.config import get_settings
from app.database.session import get_db
from app.models import User, UserPreference
from app.schemas import (ChangePasswordIn, ForgotIn, LoginIn, RegisterIn, ResetIn, TokenOut, UserOut, UserUpdate)
from app.services.mailer import send_email

router = APIRouter(prefix="/api/auth", tags=["auth"])
settings = get_settings()


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    first_user = (db.scalar(select(func.count(User.id))) or 0) == 0
    is_admin = email in settings.admin_emails or (first_user and not settings.admin_emails)
    user = User(email=email, full_name=body.full_name.strip(), phone=body.phone,
                password_hash=hash_password(body.password), is_admin=is_admin)
    user.preferences = UserPreference()
    db.add(user)
    db.commit()
    db.refresh(user)
    return TokenOut(access_token=create_access_token(user.id), user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    if not user.is_active:
        raise HTTPException(403, "Account disabled")
    return TokenOut(access_token=create_access_token(user.id), user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.put("/me", response_model=UserOut)
def update_me(body: UserUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.full_name is not None:
        user.full_name = body.full_name.strip()
    if "phone" in body.model_fields_set:
        user.phone = body.phone
    db.commit()
    return user


@router.post("/change-password")
def change_password(body: ChangePasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return {"ok": True}


@router.post("/forgot-password")
def forgot_password(body: ForgotIn, db: Session = Depends(get_db)):
    if not settings.email_enabled and settings.environment != "development":
        # Checked before the lookup, so it does not reveal who is registered.
        raise HTTPException(503, "Password reset email is not set up on this server yet.")
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    generic = {"ok": True, "message": "If that email is registered, a reset link has been sent."}
    if not user:
        return generic
    token, token_hash = new_reset_token()
    user.reset_token_hash = token_hash
    user.reset_token_expires = datetime.now(timezone.utc) + timedelta(minutes=30)
    db.commit()
    link = f"{settings.frontend_url}/reset-password?token={token}"
    sent = send_email(user.email, "Reset your SAFEWAY password",
                      f"Hi {user.full_name},\n\nReset your password (valid 30 minutes):\n{link}\n\nIf you did not ask for this, ignore this email.")
    if sent:
        return generic
    if settings.environment == "development":
        # No SMTP configured: show the link ONLY in development, clearly labelled.
        return {"ok": True, "demo_mode": True, "message": "Email is not configured (development demo mode). Use this link:",
                "reset_link": link}
    return generic


@router.post("/reset-password")
def reset_password(body: ResetIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.reset_token_hash == hash_token(body.token)))
    exp = user.reset_token_expires if user else None
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if not user or not exp or exp < datetime.now(timezone.utc):
        raise HTTPException(400, "Reset link is invalid or has expired")
    user.password_hash = hash_password(body.new_password)
    user.reset_token_hash = None
    user.reset_token_expires = None
    db.commit()
    return {"ok": True}


@router.delete("/me")
def delete_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.delete(user)
    db.commit()
    return {"ok": True, "message": "Account and personal data deleted"}
