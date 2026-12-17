from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, provision_user_defaults
from app.models.life import Activity, Category, Goal, Task
from app.models.system import AuditLog
from app.models.user import User
from app.schemas.user import (
    MeResponse,
    OnboardingRequest,
    UserPreferenceResponse,
    UserPreferenceUpdate,
    UserProfileResponse,
    UserProfileUpdate,
)

router = APIRouter(prefix="/users", tags=["Users & Onboarding"])


@router.get("/me", response_model=MeResponse)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    provision_user_defaults(db, current_user)
    db.commit()
    db.refresh(current_user)
    return MeResponse(
        id=current_user.id,
        email=current_user.email,
        auth_provider=current_user.auth_provider,
        is_verified=current_user.is_verified,
        created_at=current_user.created_at,
        profile=UserProfileResponse.model_validate(current_user.profile),
        preferences=UserPreferenceResponse.model_validate(current_user.preferences),
        plan_tier=current_user.subscription.plan_tier if current_user.subscription else "free_beta",
    )


@router.patch("/me/profile", response_model=UserProfileResponse)
def update_profile(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provision_user_defaults(db, current_user)
    profile = current_user.profile
    assert profile is not None

    update_data = payload.model_dump(exclude_unset=True)
    if "fixed_commitments" in update_data and update_data["fixed_commitments"] is not None:
        update_data["fixed_commitments"] = [
            c.model_dump() if hasattr(c, "model_dump") else c for c in payload.fixed_commitments or []
        ]

    start_h = update_data.get("work_start_hour", profile.work_start_hour)
    end_h = update_data.get("work_end_hour", profile.work_end_hour)
    if end_h <= start_h:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="work_end_hour must be later than work_start_hour",
        )

    for key, value in update_data.items():
        setattr(profile, key, value)

    db.commit()
    db.refresh(profile)
    return UserProfileResponse.model_validate(profile)


@router.patch("/me/preferences", response_model=UserPreferenceResponse)
def update_preferences(
    payload: UserPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provision_user_defaults(db, current_user)
    prefs = current_user.preferences
    assert prefs is not None

    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(prefs, key, value)

    db.commit()
    db.refresh(prefs)
    return UserPreferenceResponse.model_validate(prefs)


@router.post("/me/onboarding", response_model=MeResponse)
def complete_onboarding(
    payload: OnboardingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.work_end_hour <= payload.work_start_hour:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Preferred work end hour must be after start hour",
        )

    provision_user_defaults(db, current_user, display_name=payload.display_name)
    profile = current_user.profile
    assert profile is not None

    profile.display_name = payload.display_name.strip()
    profile.timezone = payload.timezone
    profile.lifestyle_role = payload.lifestyle_role
    profile.daily_available_hours = payload.daily_available_hours
    profile.preferred_time = payload.preferred_time
    profile.life_categories = payload.life_categories
    profile.work_start_hour = payload.work_start_hour
    profile.work_end_hour = payload.work_end_hour
    profile.fixed_commitments = [c.model_dump() for c in payload.fixed_commitments]
    profile.planning_style = payload.planning_style
    profile.onboarding_completed = True
    profile.onboarding_completed_at = datetime.now(timezone.utc)

    # Add user-defined activity categories if not already present
    existing_names = {
        name.lower()
        for name in db.scalars(select(Category.name).where(Category.user_id == current_user.id)).all()
    }
    for cat in payload.custom_categories:
        if cat.name.strip().lower() not in existing_names:
            db.add(
                Category(
                    user_id=current_user.id,
                    name=cat.name.strip(),
                    color=cat.color,
                    icon=cat.icon,
                    kind=cat.kind,
                    is_default=False,
                )
            )
            existing_names.add(cat.name.strip().lower())

    # Create initial personal goals
    for goal_in in payload.personal_goals:
        db.add(
            Goal(
                user_id=current_user.id,
                title=goal_in.title.strip(),
                target_date=goal_in.target_date,
                target_hours_per_week=goal_in.target_hours_per_week,
                priority=2,
            )
        )

    db.add(
        AuditLog(
            user_id=current_user.id,
            action="onboarding_completed",
            resource_type="user_profile",
            resource_id=str(profile.id),
        )
    )
    db.commit()
    db.refresh(current_user)

    return MeResponse(
        id=current_user.id,
        email=current_user.email,
        auth_provider=current_user.auth_provider,
        is_verified=current_user.is_verified,
        created_at=current_user.created_at,
        profile=UserProfileResponse.model_validate(current_user.profile),
        preferences=UserPreferenceResponse.model_validate(current_user.preferences),
        plan_tier=current_user.subscription.plan_tier if current_user.subscription else "free_beta",
    )


@router.get("/me/export")
def export_user_data(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    categories = db.scalars(select(Category).where(Category.user_id == current_user.id)).all()
    activities = db.scalars(select(Activity).where(Activity.user_id == current_user.id)).all()
    tasks = db.scalars(select(Task).where(Task.user_id == current_user.id)).all()
    goals = db.scalars(select(Goal).where(Goal.user_id == current_user.id)).all()

    db.add(
        AuditLog(
            user_id=current_user.id,
            action="user_data_exported",
            resource_type="user",
            resource_id=str(current_user.id),
        )
    )
    db.commit()

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {"id": str(current_user.id), "email": current_user.email},
        "profile": UserProfileResponse.model_validate(current_user.profile).model_dump()
        if current_user.profile
        else None,
        "categories": [{"id": str(c.id), "name": c.name, "color": c.color, "kind": c.kind} for c in categories],
        "goals": [{"id": str(g.id), "title": g.title, "status": g.status, "progress_pct": g.progress_pct} for g in goals],
        "tasks": [
            {
                "id": str(t.id),
                "title": t.title,
                "status": t.status,
                "priority": t.priority,
                "estimated_minutes": t.estimated_minutes,
            }
            for t in tasks
        ],
        "activities": [
            {
                "id": str(a.id),
                "title": a.title,
                "start_time": a.start_time.isoformat(),
                "end_time": a.end_time.isoformat(),
                "duration_minutes": a.duration_minutes,
                "completion_status": a.completion_status,
            }
            for a in activities
        ],
    }
