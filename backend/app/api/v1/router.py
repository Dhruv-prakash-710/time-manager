from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import (
    activities,
    ai,
    analytics,
    auth,
    categories,
    dashboard,
    focus,
    goals,
    habits,
    insights,
    notifications,
    plans,
    reports,
    routine,
    simulations,
    tasks,
    users,
)

api_router = APIRouter(prefix="/api/v1")

api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(categories.router)
api_router.include_router(dashboard.router)
api_router.include_router(activities.router)
api_router.include_router(tasks.router)
api_router.include_router(goals.router)
api_router.include_router(habits.router)
api_router.include_router(plans.router)
api_router.include_router(routine.router)
api_router.include_router(analytics.router)
api_router.include_router(insights.router)
api_router.include_router(ai.router)
api_router.include_router(simulations.router)
api_router.include_router(focus.router)
api_router.include_router(reports.router)
api_router.include_router(notifications.router)
