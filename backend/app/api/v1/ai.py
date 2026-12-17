from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import ensure_utc, get_db
from app.core.rate_limit import rate_limit_dependency
from app.core.security import get_current_user
from app.models.intelligence import AIConversation, RecommendationAction
from app.models.life import FocusSession, Habit, Task
from app.models.planning import DailyPlan, PlanItem
from app.models.system import AgentRun
from app.models.user import User
from app.services.ai.advisor_service import get_llm_provider, run_advisor_turn
from app.services.brain_dump_service import commit_brain_dump_items, extract_brain_dump_items
from app.services.scheduler_service import get_or_create_daily_plan, propose_adaptive_reschedule, recalculate_plan_metrics

router = APIRouter(prefix="/ai", tags=["AI Personal Advisor"])


class ChatRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    conversation_id: Optional[uuid.UUID] = None


class CommandRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)


class BreakDownTaskRequest(BaseModel):
    task_title: str = Field(min_length=2, max_length=200)
    estimated_minutes: int = Field(default=120, ge=15, le=720)
    create_subtasks: bool = False


class SuggestScheduleRequest(BaseModel):
    plan_date: Optional[date] = None
    notes: str = Field(default="Prioritize high-impact open tasks within preferred hours", max_length=300)


class PlanMyDayRequest(BaseModel):
    plan_date: Optional[date] = None


class PlannedBlockInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    task_id: Optional[uuid.UUID] = None
    start_time: datetime
    end_time: datetime
    reason: Optional[str] = None


class ApplyPlanMyDayRequest(BaseModel):
    plan_date: date
    recommendation_id: Optional[uuid.UUID] = None
    blocks: List[PlannedBlockInput] = Field(default_factory=list)


class BrainDumpExtractRequest(BaseModel):
    raw_text: str = Field(min_length=3, max_length=6000)


class BrainDumpItemInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    priority: int = Field(default=3, ge=1, le=5)
    category_id: Optional[uuid.UUID] = None
    suggested_deadline: Optional[str] = None
    estimated_minutes: int = Field(default=30, ge=5, le=720)
    save_to_tasks: bool = True
    save_to_planner: bool = False


class BrainDumpCommitRequest(BaseModel):
    plan_date: Optional[date] = None
    items: List[BrainDumpItemInput] = Field(min_length=1, max_length=25)


@router.get("/conversations")
def list_conversations(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    convs = db.scalars(
        select(AIConversation)
        .where(AIConversation.user_id == current_user.id)
        .order_by(AIConversation.updated_at.desc())
    ).all()
    return {
        "conversations": [
            {"id": str(c.id), "title": c.title, "updated_at": c.updated_at.isoformat()} for c in convs
        ]
    }


@router.get("/conversations/{conversation_id}")
def get_conversation(
    conversation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv = db.scalar(
        select(AIConversation)
        .options(joinedload(AIConversation.messages))
        .where(AIConversation.id == conversation_id, AIConversation.user_id == current_user.id)
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    return {
        "id": str(conv.id),
        "title": conv.title,
        "messages": [
            {
                "id": str(m.id),
                "role": m.role,
                "content": m.content,
                "tool_calls": m.tool_calls_json,
                "citations": m.citations_json,
                "created_at": m.created_at.isoformat(),
            }
            for m in conv.messages
        ],
    }


@router.post(
    "/chat",
    dependencies=[rate_limit_dependency("ai_chat", limit=25, window_seconds=60)],
)
def chat_with_advisor(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return run_advisor_turn(
        db=db,
        user=current_user,
        prompt=payload.prompt.strip(),
        conversation_id=payload.conversation_id,
    )


@router.post(
    "/command",
    dependencies=[rate_limit_dependency("ai_command", limit=25, window_seconds=60)],
)
def global_ai_command(
    payload: CommandRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = run_advisor_turn(db=db, user=current_user, prompt=payload.prompt.strip(), conversation_id=None)
    return {
        "reply": res["message"]["content"],
        "conversation_id": res["conversation_id"],
        "tool_calls": res["message"]["tool_calls"],
        "provider": res["provider"],
    }


@router.post("/break-down-task")
def break_down_task(
    payload: BreakDownTaskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provider = get_llm_provider()
    steps: List[dict] = []
    source = "fallback"

    if provider.is_configured():
        try:
            res = provider.generate_with_tools(
                system_instruction=(
                    "Break the user's large task into 4 concrete, actionable steps separated by newlines. "
                    "Format each line strictly as: STEP_TITLE | MINUTES"
                ),
                history=[],
                user_prompt=f"Task: {payload.task_title} (Total estimate: {payload.estimated_minutes} minutes)",
                tools=[],
                tool_executor=lambda *_: {},
            )
            for line in res.text.splitlines():
                if "|" in line:
                    title_part, mins_part = line.split("|", 1)
                    clean_title = title_part.strip(" -0123456789.)")
                    digits = "".join(ch for ch in mins_part if ch.isdigit())
                    mins = max(15, min(180, int(digits))) if digits else max(15, payload.estimated_minutes // 4)
                    if clean_title:
                        steps.append({"title": clean_title[:180], "estimated_minutes": mins})
            if steps:
                source = "gemini"
        except Exception:
            steps = []

    if not steps:
        chunk = max(15, round(payload.estimated_minutes / 4 / 5) * 5)
        steps = [
            {"title": f"Define scope & outline for: {payload.task_title}", "estimated_minutes": max(15, chunk // 2)},
            {"title": f"Core execution part 1: {payload.task_title}", "estimated_minutes": chunk},
            {"title": f"Core execution part 2: {payload.task_title}", "estimated_minutes": chunk},
            {"title": f"Review, test & polish: {payload.task_title}", "estimated_minutes": max(15, chunk // 2)},
        ]

    created_ids: List[str] = []
    if payload.create_subtasks:
        for s in steps:
            t = Task(
                user_id=current_user.id,
                title=s["title"],
                estimated_minutes=s["estimated_minutes"],
                priority=2,
            )
            db.add(t)
            db.flush()
            created_ids.append(str(t.id))
        db.commit()

    return {"task_title": payload.task_title, "steps": steps, "source": source, "created_task_ids": created_ids}


@router.post("/suggest-schedule")
def suggest_daily_schedule(
    payload: SuggestScheduleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_d = payload.plan_date or datetime.now(timezone.utc).date()
    rec = propose_adaptive_reschedule(
        db=db,
        user=current_user,
        target_date=target_d,
        missed_item_id=None,
        reason=payload.notes,
    )
    return {
        "recommendation_id": str(rec.id),
        "title": rec.title,
        "explanation": rec.explanation,
        "status": rec.status,
        "requires_confirmation": True,
        "proposed_changes": rec.proposed_changes_json,
    }


@router.post("/plan-my-day")
def plan_my_day(
    payload: PlanMyDayRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_d = payload.plan_date or datetime.now(timezone.utc).date()
    profile = current_user.profile
    work_start = profile.work_start_hour if profile else 9
    work_end = profile.work_end_hour if profile else 17
    available_hours = profile.daily_available_hours if profile else 6.0

    open_tasks = db.scalars(
        select(Task)
        .where(Task.user_id == current_user.id, Task.status.in_(["todo", "scheduled", "in_progress", "deferred"]))
        .order_by(Task.priority.asc(), Task.deadline.asc().nullslast())
    ).all()

    existing_plan = db.scalar(
        select(DailyPlan)
        .options(joinedload(DailyPlan.items))
        .where(DailyPlan.user_id == current_user.id, DailyPlan.plan_date == target_d)
    )
    existing_blocks = (
        [
            (ensure_utc(i.start_time), ensure_utc(i.end_time))
            for i in existing_plan.items
        ]
        if existing_plan
        else []
    )

    cursor = datetime.combine(target_d, time(work_start, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(target_d, time(min(23, work_end), 0), tzinfo=timezone.utc)
    max_minutes = int(available_hours * 60)
    allocated_minutes = 0

    proposed_blocks: List[dict] = []
    for t in open_tasks:
        if allocated_minutes >= max_minutes:
            break
        dur = min(120, max(15, t.estimated_minutes))
        # Advance cursor past existing scheduled intervals without overlap
        placed = False
        while cursor + timedelta(minutes=dur) <= day_end:
            cand_end = cursor + timedelta(minutes=dur)
            conflict = next(((bs, be) for bs, be in existing_blocks if cursor < be and cand_end > bs), None)
            if conflict:
                cursor = conflict[1] + timedelta(minutes=10)
                continue
            reason_parts = [f"Priority {'High' if t.priority <= 2 else 'Medium' if t.priority == 3 else 'Low'}"]
            if t.deadline:
                reason_parts.append(f"due {t.deadline.date().isoformat()}")
            proposed_blocks.append(
                {
                    "title": t.title,
                    "task_id": str(t.id),
                    "start_time": cursor.isoformat(),
                    "end_time": cand_end.isoformat(),
                    "duration_minutes": dur,
                    "reason": " • ".join(reason_parts),
                }
            )
            existing_blocks.append((cursor, cand_end))
            cursor = cand_end + timedelta(minutes=10)
            allocated_minutes += dur
            placed = True
            break
        if not placed:
            break

    provider = get_llm_provider()
    source = "rule_based_fallback"
    summary_text = (
        f"Proposed {len(proposed_blocks)} block(s) totaling {allocated_minutes}m within your {available_hours}h daily target."
        if proposed_blocks
        else "No unscheduled open tasks fit into remaining free hours for this date."
    )

    if provider.is_configured() and proposed_blocks:
        try:
            res = provider.generate_with_tools(
                system_instruction="Summarize this proposed daily schedule in two clear, encouraging plain-English sentences without inventing extra numbers.",
                history=[],
                user_prompt=f"Blocks: {proposed_blocks}",
                tools=[],
                tool_executor=lambda *_: {},
            )
            if res.text:
                summary_text = res.text.strip()
                source = "gemini"
        except Exception:
            source = "rule_based_fallback"

    rec = RecommendationAction(
        user_id=current_user.id,
        action_type="plan_my_day",
        title=f"Suggested Schedule for {target_d.isoformat()}",
        explanation=summary_text,
        proposed_changes_json={"plan_date": target_d.isoformat(), "blocks": proposed_blocks},
        evidence_json={"open_task_count": len(open_tasks), "existing_block_count": len(existing_plan.items) if existing_plan else 0},
        status="pending",
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    return {
        "recommendation_id": str(rec.id),
        "plan_date": target_d.isoformat(),
        "summary": summary_text,
        "blocks": proposed_blocks,
        "source": source,
        "requires_confirmation": True,
    }


@router.post("/plan-my-day/apply")
def apply_plan_my_day(
    payload: ApplyPlanMyDayRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = get_or_create_daily_plan(db, current_user, payload.plan_date)
    added = 0
    for b in payload.blocks:
        if b.end_time <= b.start_time:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="End time must be after start time")
        if b.task_id:
            t = db.scalar(select(Task).where(Task.id == b.task_id, Task.user_id == current_user.id))
            if t and t.status == "todo":
                t.status = "scheduled"
        db.add(
            PlanItem(
                user_id=current_user.id,
                daily_plan_id=plan.id,
                task_id=b.task_id,
                title=b.title.strip(),
                item_type="task",
                start_time=b.start_time,
                end_time=b.end_time,
                is_locked=False,
                status="planned",
                rationale=b.reason or "Accepted from AI Plan My Day",
            )
        )
        added += 1

    if payload.recommendation_id:
        rec = db.scalar(
            select(RecommendationAction).where(
                RecommendationAction.id == payload.recommendation_id,
                RecommendationAction.user_id == current_user.id,
            )
        )
        if rec:
            rec.status = "approved"
            rec.decided_at = datetime.now(timezone.utc)

    db.flush()
    db.refresh(plan)
    recalculate_plan_metrics(plan)
    db.commit()
    return {"status": "applied", "added_blocks": added, "plan_date": payload.plan_date.isoformat()}


@router.get("/insights-summary")
def get_ai_insights_summary(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    today = datetime.now(timezone.utc).date()
    week_ago = today - timedelta(days=6)
    week_start_dt = datetime.combine(week_ago, time.min, tzinfo=timezone.utc)

    tasks = db.scalars(select(Task).where(Task.user_id == current_user.id)).all()
    open_tasks = [t for t in tasks if t.status in ("todo", "scheduled", "in_progress", "deferred")]
    completed_week = [
        t for t in tasks if t.completed_at is not None and ensure_utc(t.completed_at) >= week_start_dt
    ]

    plan = db.scalar(
        select(DailyPlan)
        .options(joinedload(DailyPlan.items))
        .where(DailyPlan.user_id == current_user.id, DailyPlan.plan_date == today)
    )
    focus_week = db.scalars(
        select(FocusSession).where(
            FocusSession.user_id == current_user.id,
            FocusSession.status == "completed",
            FocusSession.started_at >= week_start_dt,
        )
    ).all()
    habits = (
        db.scalars(
            select(Habit)
            .options(joinedload(Habit.completions))
            .where(Habit.user_id == current_user.id, Habit.is_active.is_(True))
        )
        .unique()
        .all()
    )
    habit_consistency = 0.0
    if habits:
        rates = [
            min(100.0, (sum(1 for c in h.completions if week_ago <= c.completed_date <= today) / max(1, h.target_days_per_week)) * 100.0)
            for h in habits
        ]
        habit_consistency = round(sum(rates) / len(rates), 1)

    # Task Prioritization
    top_priority = None
    if open_tasks:
        ordered = sorted(
            open_tasks,
            key=lambda t: (
                t.priority,
                ensure_utc(t.deadline).timestamp() if t.deadline else float("inf"),
            ),
        )
        best = ordered[0]
        reasons = [f"marked {'High' if best.priority <= 2 else 'Medium' if best.priority == 3 else 'Low'} priority"]
        if best.deadline:
            reasons.append(f"due {best.deadline.date().isoformat()}")
        reasons.append(f"estimated at {best.estimated_minutes} minutes")
        top_priority = {
            "task_id": str(best.id),
            "title": best.title,
            "reason": f"Recommended first because it is {', '.join(reasons)}.",
        }

    scheduled_count = len(plan.items) if plan else 0
    focus_minutes_week = sum(f.actual_minutes for f in focus_week)

    provider = get_llm_provider()
    gemini_connected = provider.is_configured()

    daily_briefing = (
        f"You have {len(open_tasks)} open task(s) and {scheduled_count} scheduled block(s) for today."
        if (open_tasks or scheduled_count)
        else "Your schedule and task queue are clear today. Add a task or click Plan My Day to get started."
    )
    weekly_recap = (
        f"Over the last 7 days you completed {len(completed_week)} task(s), logged {len(focus_week)} focus session(s) "
        f"({focus_minutes_week}m), and maintained {habit_consistency}% habit consistency."
    )

    return {
        "gemini_connected": gemini_connected,
        "source": "gemini" if gemini_connected else "rule_based_fallback",
        "prioritization": top_priority,
        "daily_briefing": daily_briefing,
        "weekly_recap": {
            "summary": weekly_recap,
            "completed_tasks_week": len(completed_week),
            "focus_sessions_week": len(focus_week),
            "focus_minutes_week": focus_minutes_week,
            "habit_consistency_pct": habit_consistency,
        },
    }


@router.get("/usage")
def get_ai_usage(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    runs = db.scalars(
        select(AgentRun)
        .where(AgentRun.user_id == current_user.id)
        .order_by(AgentRun.started_at.desc())
        .limit(50)
    ).all()
    return {
        "total_runs": len(runs),
        "total_tokens": sum(r.prompt_tokens + r.completion_tokens for r in runs),
        "recent_runs": [
            {
                "id": str(r.id),
                "job_type": r.job_type,
                "provider": r.provider,
                "model_name": r.model_name,
                "status": r.status,
                "tokens": r.prompt_tokens + r.completion_tokens,
                "latency_ms": r.latency_ms,
                "error_message": r.error_message,
                "started_at": r.started_at.isoformat(),
            }
            for r in runs
        ],
    }


@router.post(
    "/brain-dump/extract",
    dependencies=[rate_limit_dependency("ai_brain_dump", limit=25, window_seconds=60)],
)
def brain_dump_extract(
    payload: BrainDumpExtractRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extract_brain_dump_items(db=db, user=current_user, raw_text=payload.raw_text.strip())


@router.post("/brain-dump/commit")
def brain_dump_commit(
    payload: BrainDumpCommitRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commit_brain_dump_items(
        db=db,
        user=current_user,
        items=[item.model_dump() for item in payload.items],
        plan_date=payload.plan_date,
    )
