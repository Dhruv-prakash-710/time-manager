from __future__ import annotations

import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.life import Category
from app.models.user import User
from app.schemas.life import CategoryCreate, CategoryResponse

router = APIRouter(prefix="/categories", tags=["Categories"])


STANDARD_TASK_CATEGORIES = [
    ("Study", "#38BDF8", "book-open", "learning"),
    ("Assignment", "#6366F1", "file-text", "learning"),
    ("Project", "#8B5CF6", "folder-kanban", "work"),
    ("Work", "#4F46E5", "briefcase", "work"),
    ("Meeting", "#F59E0B", "users", "work"),
    ("Personal", "#14B8A6", "sparkles", "personal"),
    ("Other", "#64748B", "tag", "general"),
]


@router.get("", response_model=List[CategoryResponse])
def list_categories(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Category).where(Category.user_id == current_user.id).order_by(Category.is_default.desc(), Category.name)
    ).all()
    existing_lower = {r.name.strip().lower() for r in rows}
    added = False
    for name, color, icon, kind in STANDARD_TASK_CATEGORIES:
        if name.lower() not in existing_lower:
            db.add(Category(user_id=current_user.id, name=name, color=color, icon=icon, kind=kind, is_default=True))
            existing_lower.add(name.lower())
            added = True
    if added:
        db.commit()
        rows = db.scalars(
            select(Category).where(Category.user_id == current_user.id).order_by(Category.is_default.desc(), Category.name)
        ).all()
    return [CategoryResponse.model_validate(r) for r in rows]


@router.post("", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    existing = db.scalar(
        select(Category).where(Category.user_id == current_user.id, Category.name.ilike(name))
    )
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Category with this name already exists")

    cat = Category(
        user_id=current_user.id,
        name=name,
        color=payload.color,
        icon=payload.icon,
        kind=payload.kind,
        is_default=False,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return CategoryResponse.model_validate(cat)


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category(
    category_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cat = db.scalar(select(Category).where(Category.id == category_id, Category.user_id == current_user.id))
    if not cat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    db.delete(cat)
    db.commit()
