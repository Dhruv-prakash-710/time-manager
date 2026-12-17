from __future__ import annotations

import json
import re
import time as py_time
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import ensure_utc
from app.models.life import Category, Task
from app.models.planning import PlanItem
from app.models.system import AgentRun
from app.models.user import User
from app.services.ai.advisor_service import get_llm_provider
from app.services.scheduler_service import get_or_create_daily_plan, recalculate_plan_metrics


def _user_tz(user: User) -> ZoneInfo:
    tz_name = user.profile.timezone if user.profile else "UTC"
    try:
        return ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def _match_category(name_hint: Optional[str], text: str, categories: List[Category]) -> Optional[Category]:
    if name_hint:
        hint = name_hint.strip().lower()
        for c in categories:
            if c.name.lower() == hint or hint in c.name.lower():
                return c

    lower = text.lower()
    keyword_map = [
        (["exam", "quiz", "lecture", "chapter", "study", "read", "flashcard", "notes", "course"], "Study"),
        (["assignment", "homework", "essay", "lab", "paper", "submit", "problem set"], "Assignment"),
        (["meeting", "sync", "call", "standup", "1:1", "interview", "review with"], "Meeting"),
        (["project", "build", "feature", "prototype", "repo", "presentation", "deck"], "Project"),
        (["client", "report", "email", "invoice", "sprint", "deploy", "ticket", "work"], "Work"),
        (["gym", "doctor", "dentist", "groceries", "clean", "mom", "dad", "pay ", "rent", "errand"], "Personal"),
    ]
    for keywords, target in keyword_map:
        if any(kw in lower for kw in keywords):
            for c in categories:
                if c.name.lower() == target.lower():
                    return c
    for c in categories:
        if c.name.lower() == "other":
            return c
    return categories[0] if categories else None


def _parse_deadline_from_text(text: str, today_local: date) -> Optional[date]:
    lower = text.lower()
    if "today" in lower or "tonight" in lower or "eod" in lower:
        return today_local
    if "tomorrow" in lower or "tmrw" in lower:
        return today_local + timedelta(days=1)
    if "next week" in lower:
        return today_local + timedelta(days=7)

    weekdays = {
        "monday": 0,
        "tuesday": 1,
        "wednesday": 2,
        "thursday": 3,
        "friday": 4,
        "saturday": 5,
        "sunday": 6,
    }
    for name, idx in weekdays.items():
        if re.search(rf"\b{name}\b", lower):
            delta = (idx - today_local.weekday()) % 7
            if delta == 0:
                delta = 7
            return today_local + timedelta(days=delta)

    iso_match = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", text)
    if iso_match:
        try:
            return date.fromisoformat(iso_match.group(1))
        except ValueError:
            pass
    return None


def _estimate_minutes_from_text(text: str) -> int:
    lower = text.lower()
    hr_match = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b", lower)
    if hr_match:
        mins = int(float(hr_match.group(1)) * 60)
        return max(15, min(240, mins))
    min_match = re.search(r"\b(\d+)\s*(?:m|min|mins|minute|minutes)\b", lower)
    if min_match:
        return max(10, min(240, int(min_match.group(1))))
    if any(w in lower for w in ("quick", "email", "text", "reply", "call", "remind")):
        return 15
    if any(w in lower for w in ("project", "essay", "report", "prepare", "build", "deep")):
        return 60
    return 30


def _infer_priority(text: str) -> int:
    lower = text.lower()
    if any(w in lower for w in ("urgent", "asap", "immediately", "must", "critical", "exam", "deadline", "overdue", "due today", "due tomorrow")):
        return 1
    if any(w in lower for w in ("maybe", "someday", "later", "whenever", "low priority", "optional")):
        return 4
    return 3


def _clean_chunk_title(chunk: str) -> str:
    cleaned = re.sub(r"^[\s\-*•\d.)]+", "", chunk).strip()
    prefixes = [
        "i need to ",
        "need to ",
        "have to ",
        "i have to ",
        "remember to ",
        "don't forget to ",
        "dont forget to ",
        "make sure to ",
        "also ",
        "todo: ",
        "to-do: ",
    ]
    lower = cleaned.lower()
    for p in prefixes:
        if lower.startswith(p):
            cleaned = cleaned[len(p) :].strip()
            break
    if not cleaned:
        return ""
    return (cleaned[0].upper() + cleaned[1:])[:180]


def _fallback_extract_items(raw_text: str, categories: List[Category], today_local: date) -> List[Dict[str, Any]]:
    # Split on newlines, semicolons, periods followed by space, or ', and '
    raw_chunks = re.split(r"[\n;]+|(?<=[.!?])\s+|\s+and\s+(?=(?:i\s+need|need|finish|submit|email|call|study|prepare|buy|review|write|schedule|book))", raw_text, flags=re.IGNORECASE)
    items: List[Dict[str, Any]] = []
    seen_titles = set()

    for chunk in raw_chunks:
        title = _clean_chunk_title(chunk)
        if len(title) < 3:
            continue
        key = title.lower()
        if key in seen_titles:
            continue
        seen_titles.add(key)

        cat = _match_category(None, title, categories)
        dl = _parse_deadline_from_text(chunk, today_local)
        prio = _infer_priority(chunk)
        est = _estimate_minutes_from_text(chunk)
        dest = "planner" if (dl == today_local or "today" in chunk.lower() or "tonight" in chunk.lower()) else "task"

        reason_bits = []
        if prio == 1:
            reason_bits.append("urgency cues detected")
        if dl:
            reason_bits.append(f"deadline {dl.isoformat()}")
        if cat:
            reason_bits.append(f"matched {cat.name}")

        items.append(
            {
                "temp_id": str(uuid.uuid4()),
                "title": title,
                "description": None,
                "priority": prio,
                "category_id": str(cat.id) if cat else None,
                "category_name": cat.name if cat else "Other",
                "suggested_deadline": dl.isoformat() if dl else None,
                "estimated_minutes": est,
                "save_to_tasks": True,
                "save_to_planner": dest == "planner",
                "reason": "Extracted via smart parser (" + (", ".join(reason_bits) if reason_bits else "actionable phrase") + ")",
            }
        )
    return items[:12]


def _extract_json_array(text: str) -> Optional[List[Dict[str, Any]]]:
    fenced = re.search(r"```(?:json)?\s*(\[.*?\])\s*```", text, flags=re.DOTALL)
    candidate = fenced.group(1) if fenced else None
    if not candidate:
        start = text.find("[")
        end = text.rfind("]")
        if start != -1 and end > start:
            candidate = text[start : end + 1]
    if not candidate:
        return None
    try:
        parsed = json.loads(candidate)
        if isinstance(parsed, list):
            return [x for x in parsed if isinstance(x, dict)]
    except Exception:
        return None
    return None


def extract_brain_dump_items(db: Session, user: User, raw_text: str) -> Dict[str, Any]:
    tz = _user_tz(user)
    today_local = datetime.now(tz).date()
    categories = list(db.scalars(select(Category).where(Category.user_id == user.id)).all())
    cat_names = [c.name for c in categories] or ["Study", "Assignment", "Project", "Work", "Meeting", "Personal", "Other"]

    provider = get_llm_provider()
    gemini_connected = provider.is_configured()
    extracted: List[Dict[str, Any]] = []
    source = "smart_fallback"

    if gemini_connected:
        started = py_time.perf_counter()
        system_prompt = (
            "You are TEMPO AI's Brain Dump parser. Extract concrete, actionable tasks from messy human thoughts. "
            "Do NOT invent tasks that aren't in the user's text. "
            f"Today's local date is {today_local.isoformat()}. Available categories: {', '.join(cat_names)}. "
            "Return ONLY a valid JSON array where each element has: "
            '{"title": string (max 140 chars), "description": string|null, "priority": 1|3|4 (1=High, 3=Medium, 4=Low), '
            '"category_name": string, "suggested_deadline": "YYYY-MM-DD"|null, "estimated_minutes": integer (15-240), '
            '"schedule_today": boolean, "reason": string (brief 1-sentence reason)}.'
        )
        run = AgentRun(
            user_id=user.id,
            job_type="brain_dump_extract",
            provider="gemini",
            model_name="gemini",
            status="running",
            input_summary=raw_text[:250],
        )
        db.add(run)
        db.flush()

        try:
            res = provider.generate_with_tools(
                system_instruction=system_prompt,
                history=[],
                user_prompt=raw_text,
                tools=[],
                tool_executor=lambda *_: {},
            )
            parsed = _extract_json_array(res.text)
            if parsed is not None:
                for row in parsed[:12]:
                    title = str(row.get("title") or "").strip()[:180]
                    if not title:
                        continue
                    prio = int(row.get("priority", 3))
                    if prio not in (1, 2, 3, 4, 5):
                        prio = 3
                    est = max(10, min(240, int(row.get("estimated_minutes", 30))))
                    cat = _match_category(row.get("category_name"), title, categories)
                    dl_raw = row.get("suggested_deadline")
                    dl_str: Optional[str] = None
                    if isinstance(dl_raw, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", dl_raw.strip()):
                        dl_str = dl_raw.strip()
                    extracted.append(
                        {
                            "temp_id": str(uuid.uuid4()),
                            "title": title,
                            "description": str(row["description"]).strip()[:500] if row.get("description") else None,
                            "priority": prio,
                            "category_id": str(cat.id) if cat else None,
                            "category_name": cat.name if cat else (str(row.get("category_name") or "Other")),
                            "suggested_deadline": dl_str,
                            "estimated_minutes": est,
                            "save_to_tasks": True,
                            "save_to_planner": bool(row.get("schedule_today", False)),
                            "reason": str(row.get("reason") or "Extracted by Gemini AI")[:220],
                        }
                    )
                source = "gemini"
                run.status = "completed"
                run.model_name = res.model_name
                run.prompt_tokens = res.prompt_tokens
                run.completion_tokens = res.completion_tokens
                run.output_summary = f"Extracted {len(extracted)} actionable item(s)."
            else:
                run.status = "failed"
                run.error_message = "Could not parse structured JSON from Gemini output"
        except Exception as exc:
            run.status = "failed"
            run.error_message = str(exc)[:300]
        finally:
            run.latency_ms = int((py_time.perf_counter() - started) * 1000)
            run.completed_at = datetime.now(timezone.utc)
            db.commit()

    if not extracted and source != "gemini":
        extracted = _fallback_extract_items(raw_text, categories, today_local)

    return {
        "source": source,
        "gemini_connected": gemini_connected,
        "items": extracted,
        "requires_confirmation": True,
    }


def commit_brain_dump_items(
    db: Session,
    user: User,
    items: List[Dict[str, Any]],
    plan_date: Optional[date] = None,
) -> Dict[str, Any]:
    tz = _user_tz(user)
    target_date = plan_date or datetime.now(tz).date()
    profile = user.profile
    work_start_h = profile.work_start_hour if profile else 9
    work_end_h = profile.work_end_hour if profile else 17

    created_tasks: List[Task] = []
    added_plan_items = 0
    plan = None
    occupied: List[tuple[datetime, datetime]] = []

    needs_planner = any(bool(item.get("save_to_planner")) for item in items)
    if needs_planner:
        plan = get_or_create_daily_plan(db, user, target_date)
        occupied = [(ensure_utc(p.start_time), ensure_utc(p.end_time)) for p in plan.items]
        now_local = datetime.now(tz).replace(second=0, microsecond=0)
        start_anchor = datetime.combine(target_date, time(work_start_h, 0), tzinfo=tz)
        if target_date == now_local.date() and now_local > start_anchor:
            start_anchor = now_local + timedelta(minutes=10)
        cursor = start_anchor.astimezone(timezone.utc)
        day_end = datetime.combine(target_date, time(min(23, work_end_h), 59 if work_end_h >= 24 else 0), tzinfo=tz).astimezone(timezone.utc)
    else:
        cursor = datetime.now(timezone.utc)
        day_end = cursor

    for raw in items:
        title = str(raw.get("title") or "").strip()[:200]
        if not title:
            continue
        save_to_tasks = bool(raw.get("save_to_tasks", True))
        save_to_planner = bool(raw.get("save_to_planner", False))
        if not save_to_tasks and not save_to_planner:
            continue

        cat_id = raw.get("category_id")
        valid_cat_id: Optional[uuid.UUID] = None
        if cat_id:
            try:
                cid = uuid.UUID(str(cat_id))
                if db.scalar(select(Category.id).where(Category.id == cid, Category.user_id == user.id)):
                    valid_cat_id = cid
            except ValueError:
                valid_cat_id = None

        deadline_dt: Optional[datetime] = None
        dl_val = raw.get("suggested_deadline")
        if dl_val:
            try:
                dl_d = date.fromisoformat(str(dl_val)[:10])
                deadline_dt = datetime.combine(dl_d, time(17, 0), tzinfo=tz).astimezone(timezone.utc)
            except ValueError:
                deadline_dt = None

        est = max(5, min(720, int(raw.get("estimated_minutes") or 30)))
        prio = max(1, min(5, int(raw.get("priority") or 3)))

        task: Optional[Task] = None
        if save_to_tasks:
            task = Task(
                user_id=user.id,
                category_id=valid_cat_id,
                title=title,
                description=raw.get("description"),
                priority=prio,
                status="scheduled" if save_to_planner else "todo",
                estimated_minutes=est,
                deadline=deadline_dt,
                metadata_json={"source": "brain_dump"},
            )
            db.add(task)
            db.flush()
            created_tasks.append(task)

        if save_to_planner and plan is not None:
            # Find next non-overlapping slot on target_date
            slot_start = cursor
            placed = False
            while slot_start + timedelta(minutes=est) <= day_end:
                slot_end = slot_start + timedelta(minutes=est)
                conflict = next(((bs, be) for bs, be in occupied if slot_start < be and slot_end > bs), None)
                if conflict:
                    slot_start = conflict[1] + timedelta(minutes=10)
                    continue
                placed = True
                break
            if not placed:
                # Place cleanly at current cursor if workday already full, so user sees it on timeline
                slot_start = cursor
                slot_end = slot_start + timedelta(minutes=est)
            else:
                slot_end = slot_start + timedelta(minutes=est)

            db.add(
                PlanItem(
                    user_id=user.id,
                    daily_plan_id=plan.id,
                    task_id=task.id if task else None,
                    category_id=valid_cat_id,
                    title=title,
                    item_type="task",
                    start_time=slot_start,
                    end_time=slot_end,
                    is_locked=False,
                    status="planned",
                    rationale="Saved from Brain Dump",
                )
            )
            occupied.append((slot_start, slot_end))
            cursor = slot_end + timedelta(minutes=10)
            added_plan_items += 1

    if plan is not None:
        db.flush()
        db.refresh(plan)
        recalculate_plan_metrics(plan)

    db.commit()
    return {
        "created_tasks_count": len(created_tasks),
        "created_task_ids": [str(t.id) for t in created_tasks],
        "added_plan_items_count": added_plan_items,
        "plan_date": target_date.isoformat(),
    }
