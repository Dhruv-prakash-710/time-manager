from __future__ import annotations

import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import ensure_utc
from app.models.intelligence import AIConversation, AIMessage, RoutinePattern
from app.models.life import Activity, Category, Goal, Task
from app.models.system import AgentRun
from app.models.user import User
from app.services.ai.base import AIProviderError, LLMGenerationResult, LLMProvider, ToolExecutionTrace, ToolSpec
from app.services.ai.gemini_provider import GeminiProvider
from app.services.analytics_service import compute_time_analytics
from app.services.scheduler_service import propose_adaptive_reschedule

ADVISOR_SYSTEM_INSTRUCTION = """You are TEMPO AI, an evidence-based Personal Intelligence and Life Operating System advisor.
Rules:
1. NEVER invent personal statistics, hours, percentages, or patterns. Always call tools to retrieve the user's actual records.
2. If the user has zero or insufficient records for a question, state honestly what data is missing and invite them to log activities or tasks.
3. Always cite concrete counts, durations, or confidence values observed from tool results.
4. When proposing schedule changes, use propose_schedule_adjustment so the user can review and approve changes explicitly."""


def get_llm_provider() -> LLMProvider:
    return GeminiProvider()


def _build_tool_specs() -> List[ToolSpec]:
    return [
        ToolSpec(
            name="get_activity_summary",
            description="Retrieve the authenticated user's logged activities and category totals over the last N days.",
            parameters_schema={
                "type": "object",
                "properties": {"days": {"type": "integer", "description": "Lookback window in days (1-90)"}},
                "required": ["days"],
            },
        ),
        ToolSpec(
            name="get_task_and_goal_status",
            description="Retrieve the user's goals, open/completed tasks, deadlines, and postponements.",
            parameters_schema={"type": "object", "properties": {}},
        ),
        ToolSpec(
            name="get_routine_patterns",
            description="Retrieve discovered deterministic routine patterns with sample size and confidence.",
            parameters_schema={"type": "object", "properties": {}},
        ),
        ToolSpec(
            name="get_analytics_metrics",
            description="Retrieve time distribution, estimation accuracy, leakage, and interruption metrics.",
            parameters_schema={
                "type": "object",
                "properties": {"days": {"type": "integer", "description": "Lookback days (default 30)"}},
            },
        ),
        ToolSpec(
            name="create_task_tool",
            description="Create a new task in the user's workspace when explicitly requested.",
            parameters_schema={
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "estimated_minutes": {"type": "integer"},
                    "priority": {"type": "integer"},
                    "deadline_iso": {"type": "string"},
                },
                "required": ["title"],
            },
        ),
        ToolSpec(
            name="propose_schedule_adjustment",
            description="Create a pending adaptive schedule proposal requiring user approval.",
            parameters_schema={
                "type": "object",
                "properties": {
                    "plan_date_iso": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "required": ["reason"],
            },
        ),
    ]


def _make_tool_executor(db: Session, user: User):
    def execute(name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        if name == "get_activity_summary":
            days = max(1, min(90, int(args.get("days", 14))))
            cutoff = datetime.now(timezone.utc) - timedelta(days=days)
            cats = {c.id: c.name for c in db.scalars(select(Category).where(Category.user_id == user.id)).all()}
            acts = db.scalars(
                select(Activity)
                .where(Activity.user_id == user.id, Activity.start_time >= cutoff)
                .order_by(Activity.start_time.desc())
            ).all()
            by_cat: Dict[str, int] = {}
            for a in acts:
                cn = cats.get(a.category_id, "Uncategorized") if a.category_id else "Uncategorized"
                by_cat[cn] = by_cat.get(cn, 0) + a.duration_minutes
            return {
                "lookback_days": days,
                "activity_count": len(acts),
                "total_minutes": sum(a.duration_minutes for a in acts),
                "minutes_by_category": by_cat,
                "recent_titles": [
                    {"title": a.title, "minutes": a.duration_minutes, "status": a.completion_status}
                    for a in acts[:8]
                ],
            }

        if name == "get_task_and_goal_status":
            tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
            goals = db.scalars(select(Goal).where(Goal.user_id == user.id)).all()
            return {
                "goals": [
                    {
                        "title": g.title,
                        "status": g.status,
                        "progress_pct": g.progress_pct,
                        "target_hours_per_week": g.target_hours_per_week,
                    }
                    for g in goals
                ],
                "open_tasks": [
                    {
                        "title": t.title,
                        "priority": t.priority,
                        "status": t.status,
                        "estimated_minutes": t.estimated_minutes,
                        "postponement_count": t.postponement_count,
                        "deadline": t.deadline.isoformat() if t.deadline else None,
                    }
                    for t in tasks
                    if t.status in ("todo", "scheduled", "in_progress", "deferred")
                ][:20],
                "completed_count": sum(1 for t in tasks if t.status == "completed"),
            }

        if name == "get_routine_patterns":
            patterns = db.scalars(
                select(RoutinePattern).where(RoutinePattern.user_id == user.id, RoutinePattern.status == "active")
            ).all()
            return {
                "pattern_count": len(patterns),
                "patterns": [
                    {
                        "title": p.title,
                        "description": p.description,
                        "confidence": p.confidence,
                        "sample_size": p.sample_size,
                    }
                    for p in patterns
                ],
            }

        if name == "get_analytics_metrics":
            days = max(7, min(90, int(args.get("days", 30))))
            end_d = datetime.now(timezone.utc).date()
            start_d = end_d - timedelta(days=days - 1)
            data = compute_time_analytics(db, user, start_date=start_d, end_date=end_d)
            return {"summary": data["summary"], "category_distribution": data["category_distribution"][:6]}

        if name == "create_task_tool":
            title = str(args.get("title", "")).strip()
            if not title:
                return {"error": "Task title is required"}
            dl = None
            if args.get("deadline_iso"):
                try:
                    dl = datetime.fromisoformat(str(args["deadline_iso"]))
                except ValueError:
                    dl = None
            task = Task(
                user_id=user.id,
                title=title[:200],
                estimated_minutes=max(5, min(720, int(args.get("estimated_minutes", 45)))),
                priority=max(1, min(5, int(args.get("priority", 3)))),
                deadline=dl,
            )
            db.add(task)
            db.commit()
            db.refresh(task)
            return {"created_task_id": str(task.id), "title": task.title, "estimated_minutes": task.estimated_minutes}

        if name == "propose_schedule_adjustment":
            target_d = datetime.now(timezone.utc).date()
            if args.get("plan_date_iso"):
                try:
                    target_d = date.fromisoformat(str(args["plan_date_iso"]))
                except ValueError:
                    pass
            rec = propose_adaptive_reschedule(
                db=db,
                user=user,
                target_date=target_d,
                missed_item_id=None,
                reason=str(args.get("reason", "Advisor recommendation")),
            )
            return {"recommendation_id": str(rec.id), "status": rec.status, "explanation": rec.explanation}

        return {"error": f"Unknown tool: {name}"}

    return execute


def _grounded_deterministic_fallback(
    user_prompt: str,
    tool_executor,
) -> LLMGenerationResult:
    """Used when Gemini API key is not configured: answers strictly from real DB tools without inventing metrics."""
    traces: List[ToolExecutionTrace] = []
    lower = user_prompt.lower()

    # Handle explicit task creation command deterministically
    if lower.startswith("create task ") or lower.startswith("add task "):
        title = user_prompt.split("task", 1)[1].strip(" :")
        if title:
            res = tool_executor("create_task_tool", {"title": title})
            traces.append(ToolExecutionTrace(name="create_task_tool", arguments={"title": title}, result=res))
            return LLMGenerationResult(
                text=f"Created task \"{res['title']}\" (estimated {res['estimated_minutes']}m).",
                provider="grounded-deterministic",
                model_name="tempo-local-synthesizer",
                tool_traces=traces,
            )

    act_summary = tool_executor("get_activity_summary", {"days": 14})
    traces.append(ToolExecutionTrace(name="get_activity_summary", arguments={"days": 14}, result=act_summary))
    task_status = tool_executor("get_task_and_goal_status", {})
    traces.append(ToolExecutionTrace(name="get_task_and_goal_status", arguments={}, result=task_status))
    patterns = tool_executor("get_routine_patterns", {})
    traces.append(ToolExecutionTrace(name="get_routine_patterns", arguments={}, result=patterns))

    if act_summary["activity_count"] == 0 and not task_status["open_tasks"]:
        reply = (
            "I don't have enough logged activities or tasks yet to analyze your personal patterns. "
            "Record a few activities or add your active tasks and goals, and I will give you grounded recommendations based on your real history."
        )
    else:
        lines = [
            f"Based on your recorded data over the last 14 days ({act_summary['activity_count']} activities, {act_summary['total_minutes']}m logged):"
        ]
        if act_summary["minutes_by_category"]:
            top_cat = max(act_summary["minutes_by_category"].items(), key=lambda kv: kv[1])
            lines.append(f"- Top time allocation: {top_cat[0]} ({top_cat[1]}m).")
        if task_status["open_tasks"]:
            top_open = sorted(task_status["open_tasks"], key=lambda t: t["priority"])[:3]
            lines.append(
                "- Top open priorities: "
                + "; ".join(f"{t['title']} (P{t['priority']}, {t['estimated_minutes']}m)" for t in top_open)
                + "."
            )
        if patterns["patterns"]:
            p0 = patterns["patterns"][0]
            lines.append(f"- Routine evidence: {p0['title']} — {p0['description']} (n={p0['sample_size']}, conf={int(p0['confidence']*100)}%).")
        else:
            lines.append("- Routine patterns: Log at least 3 activities and run Routine Analysis to unlock statistical pattern evidence.")
        lines.append("\n(Note: GEMINI_API_KEY is not configured on the backend; synthesized deterministically from your verified database records.)")
        reply = "\n".join(lines)

    return LLMGenerationResult(
        text=reply,
        provider="grounded-deterministic",
        model_name="tempo-local-synthesizer",
        tool_traces=traces,
    )


def _check_daily_ai_quota(db: Session, user: User) -> None:
    settings = get_settings()
    today_start = datetime.combine(datetime.now(timezone.utc).date(), datetime.min.time(), tzinfo=timezone.utc)
    count = (
        db.scalar(
            select(func.count(AgentRun.id)).where(
                AgentRun.user_id == user.id,
                AgentRun.job_type == "advisor_chat",
                AgentRun.started_at >= today_start,
            )
        )
        or 0
    )
    if count >= settings.ai_daily_request_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Daily AI request quota ({settings.ai_daily_request_limit}) reached.",
        )


def run_advisor_turn(
    db: Session,
    user: User,
    prompt: str,
    conversation_id: Optional[uuid.UUID] = None,
    provider_override: Optional[LLMProvider] = None,
) -> Dict[str, Any]:
    _check_daily_ai_quota(db, user)

    conv: Optional[AIConversation] = None
    if conversation_id:
        conv = db.scalar(
            select(AIConversation).where(AIConversation.id == conversation_id, AIConversation.user_id == user.id)
        )
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    else:
        conv = AIConversation(user_id=user.id, title=prompt[:60] + ("..." if len(prompt) > 60 else ""))
        db.add(conv)
        db.flush()

    history_rows = db.scalars(
        select(AIMessage)
        .where(AIMessage.conversation_id == conv.id)
        .order_by(AIMessage.created_at.asc())
    ).all()
    history = [{"role": m.role, "content": m.content} for m in history_rows if m.role in ("user", "assistant")]

    user_msg = AIMessage(user_id=user.id, conversation_id=conv.id, role="user", content=prompt)
    db.add(user_msg)
    db.flush()

    provider = provider_override or get_llm_provider()
    tool_executor = _make_tool_executor(db, user)
    tools = _build_tool_specs()

    t0 = time.perf_counter()
    run = AgentRun(
        user_id=user.id,
        job_type="advisor_chat",
        provider="gemini" if provider.is_configured() else "grounded-deterministic",
        model_name=get_settings().gemini_model if provider.is_configured() else "tempo-local-synthesizer",
        status="running",
    )
    db.add(run)
    db.flush()

    try:
        if provider.is_configured():
            result = provider.generate_with_tools(
                system_instruction=ADVISOR_SYSTEM_INSTRUCTION,
                history=history,
                user_prompt=prompt,
                tools=tools,
                tool_executor=tool_executor,
            )
        else:
            result = _grounded_deterministic_fallback(prompt, tool_executor)

        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        run.status = "completed"
        run.provider = result.provider
        run.model_name = result.model_name
        run.prompt_tokens = result.prompt_tokens
        run.completion_tokens = result.completion_tokens
        run.latency_ms = elapsed_ms
        run.finished_at = datetime.now(timezone.utc)
        run.summary_json = {"tools_called": [t.name for t in result.tool_traces]}
    except AIProviderError as exc:
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        run.status = "failed"
        run.latency_ms = elapsed_ms
        run.error_message = str(exc)
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI service failed cleanly without fabricating data: {exc}",
        ) from exc

    citations = [
        {"tool": t.name, "arguments": t.arguments, "result_preview": t.result}
        for t in result.tool_traces
    ]
    assistant_msg = AIMessage(
        user_id=user.id,
        conversation_id=conv.id,
        role="assistant",
        content=result.text,
        tool_calls_json=[t.name for t in result.tool_traces],
        citations_json=citations,
        token_count=result.prompt_tokens + result.completion_tokens,
    )
    db.add(assistant_msg)
    db.commit()
    db.refresh(assistant_msg)

    return {
        "conversation_id": str(conv.id),
        "message": {
            "id": str(assistant_msg.id),
            "role": assistant_msg.role,
            "content": assistant_msg.content,
            "tool_calls": assistant_msg.tool_calls_json,
            "citations": assistant_msg.citations_json,
            "created_at": ensure_utc(assistant_msg.created_at).isoformat(),
        },
        "provider": result.provider,
        "model_name": result.model_name,
        "usage": {
            "prompt_tokens": result.prompt_tokens,
            "completion_tokens": result.completion_tokens,
            "latency_ms": run.latency_ms,
        },
    }
