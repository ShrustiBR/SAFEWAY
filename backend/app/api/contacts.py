from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.authentication.security import get_current_user
from app.database.session import get_db
from app.models import TrustedContact, User, UserPreference
from app.schemas import ContactIn, ContactOut, PreferencesIO

router = APIRouter(prefix="/api", tags=["contacts & preferences"])
MAX_CONTACTS = 10


def _own(db: Session, user: User, cid: int) -> TrustedContact:
    c = db.get(TrustedContact, cid)
    if not c or c.user_id != user.id:
        raise HTTPException(404, "Contact not found")
    return c


def _clear_primary(db: Session, user: User):
    db.execute(update(TrustedContact).where(TrustedContact.user_id == user.id).values(is_primary=False))


@router.get("/contacts", response_model=list[ContactOut])
def list_contacts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(TrustedContact).where(TrustedContact.user_id == user.id)
                      .order_by(TrustedContact.is_primary.desc(), TrustedContact.name)).all()


@router.post("/contacts", response_model=ContactOut, status_code=201)
def add_contact(body: ContactIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    existing = db.scalars(select(TrustedContact).where(TrustedContact.user_id == user.id)).all()
    if len(existing) >= MAX_CONTACTS:
        raise HTTPException(400, f"You can save up to {MAX_CONTACTS} contacts")
    if any(c.phone == body.phone for c in existing):
        raise HTTPException(409, "This phone number is already saved")
    if body.is_primary or not existing:
        _clear_primary(db, user)
    c = TrustedContact(user_id=user.id, **body.model_dump())
    if not existing:
        c.is_primary = True
    db.add(c)
    db.commit()
    return c


@router.put("/contacts/{cid}", response_model=ContactOut)
def edit_contact(cid: int, body: ContactIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = _own(db, user, cid)
    if body.is_primary:
        _clear_primary(db, user)
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    db.commit()
    return c


@router.post("/contacts/{cid}/primary", response_model=ContactOut)
def make_primary(cid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = _own(db, user, cid)
    _clear_primary(db, user)
    c.is_primary = True
    db.commit()
    return c


@router.delete("/contacts/{cid}")
def delete_contact(cid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = _own(db, user, cid)
    was_primary = c.is_primary
    db.delete(c)
    db.commit()
    if was_primary:
        nxt = db.scalar(select(TrustedContact).where(TrustedContact.user_id == user.id))
        if nxt:
            nxt.is_primary = True
            db.commit()
    return {"ok": True}


def _prefs(db: Session, user: User) -> UserPreference:
    p = db.scalar(select(UserPreference).where(UserPreference.user_id == user.id))
    if not p:
        p = UserPreference(user_id=user.id)
        db.add(p)
        db.commit()
    return p


@router.get("/preferences", response_model=PreferencesIO)
def get_preferences(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _prefs(db, user)


@router.put("/preferences", response_model=PreferencesIO)
def put_preferences(body: PreferencesIO, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = _prefs(db, user)
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return p
