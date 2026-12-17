from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ortools.sat.python import cp_model
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import ensure_utc as _ensure_utc
from app.models.intelligence import RecommendationAction
from app.models.life import Category, Task, TaskDependency
from app.models.planning import DailyPlan, PlanItem
from app.models.user import User
from app.schemas.planning import ScheduleConflict


def _get_tz(tz_name: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def detect_conflicts(items: List[PlanItem]) -> List[ScheduleConflict]:
    ordered = sorted(items, key=lambda x: _ensure_utc(x.start_time))
    conflicts: List[ScheduleConflict] = []
    for i in range(len(ordered)):
        for j in range(i + 1, len(ordered)):
            a, b = ordered[i], ordered[j]
            a_end = _ensure_utc(a.end_time)
            b_start = _ensure_utc(b.start_time)
            b_end = _ensure_utc(b.end_time)
            if b_start >= a_end:
                break
            overlap_end = min(a_end, b_end)
            overlap_mins = int((overlap_end - b_start).total_seconds() // 60)
            if overlap_mins > 0:
                conflicts.append(ScheduleConflict(item_a=a.title, item_b=b.title, overlap_minutes=overlap_mins))
    return conflicts


def get_or_create_daily_plan(db: Session, user: User, target_date: date) -> DailyPlan:
    plan = db.scalar(select(DailyPlan).where(DailyPlan.user_id == user.id, DailyPlan.plan_date == target_date))
    if not plan:
        plan = DailyPlan(user_id=user.id, plan_date=target_date, total_planned_minutes=0, feasibility_score=1.0)
        db.add(plan)
        db.flush()
    return plan


def recalculate_plan_metrics(plan: DailyPlan) -> List[ScheduleConflict]:
    items = list(plan.items)
    total_mins = sum(
        max(0, int((_ensure_utc(item.end_time) - _ensure_utc(item.start_time)).total_seconds() // 60))
        for item in items
        if item.item_type in ("task", "fixed_commitment")
    )
    conflicts = detect_conflicts(items)
    conflict_penalty = min(0.5, len(conflicts) * 0.15)
    overload_penalty = max(0.0, (total_mins - 600) / 600.0) * 0.35
    plan.total_planned_minutes = total_mins
    plan.feasibility_score = round(max(0.1, 1.0 - conflict_penalty - overload_penalty), 2)
    return conflicts


def generate_schedule_with_ortools(
    db: Session,
    user: User,
    target_date: date,
    include_breaks: bool = True,
    respect_preferences: bool = True,
    only_task_ids: Optional[List[uuid.UUID]] = None,
) -> Tuple[DailyPlan, List[Task], str]:
    """Schedules candidate tasks into free windows using Google OR-Tools CP-SAT."""
    profile = user.profile
    prefs = user.preferences
    tz = _get_tz(profile.timezone if profile else "UTC")

    work_start_h = profile.work_start_hour if profile else 9
    work_end_h = profile.work_end_hour if profile else 17
    buffer_mins = prefs.buffer_minutes_between_tasks if prefs else 10
    break_mins = prefs.default_break_minutes if prefs else 10

    day_start_local = datetime.combine(target_date, time(work_start_h, 0), tzinfo=tz)
    day_end_local = datetime.combine(target_date, time(min(work_end_h, 23), 59 if work_end_h >= 24 else 0), tzinfo=tz)
    horizon_mins = max(60, int((day_end_local - day_start_local).total_seconds() // 60))

    plan = get_or_create_daily_plan(db, user, target_date)

    # Remove previously unlocked auto-scheduled task/break items for clean regeneration
    for existing_item in list(plan.items):
        if not existing_item.is_locked and existing_item.item_type in ("task", "break", "buffer"):
            db.delete(existing_item)
    db.flush()
    db.refresh(plan)

    # Inject fixed commitments from profile if not already present as locked items
    weekday = target_date.weekday()
    existing_titles = {i.title for i in plan.items}
    if profile and profile.fixed_commitments:
        for fc in profile.fixed_commitments:
            days = fc.get("days", [0, 1, 2, 3, 4])
            if weekday in days and fc.get("title") not in existing_titles:
                fc_start = datetime.combine(
                    target_date, time(int(fc["start_hour"]), int(fc.get("start_minute", 0))), tzinfo=tz
                )
                fc_end = datetime.combine(
                    target_date, time(int(fc["end_hour"]), int(fc.get("end_minute", 0))), tzinfo=tz
                )
                if fc_end > fc_start:
                    db.add(
                        PlanItem(
                            user_id=user.id,
                            daily_plan_id=plan.id,
                            title=fc["title"],
                            item_type="fixed_commitment",
                            start_time=fc_start.astimezone(timezone.utc),
                            end_time=fc_end.astimezone(timezone.utc),
                            is_locked=True,
                            status="planned",
                            rationale="Fixed commitment from user profile",
                        )
                    )
        db.flush()
        db.refresh(plan)

    # Candidate tasks
    task_query = select(Task).where(
        Task.user_id == user.id,
        Task.status.in_(["todo", "scheduled", "in_progress", "deferred"]),
    )
    if only_task_ids:
        task_query = task_query.where(Task.id.in_(only_task_ids))
    candidates = list(db.scalars(task_query.order_by(Task.priority.asc(), Task.deadline.asc().nullslast())).all())

    if not candidates:
        recalculate_plan_metrics(plan)
        db.commit()
        db.refresh(plan)
        return plan, [], "No pending tasks to schedule."

    # Fetch dependencies among candidates
    cand_ids = {t.id for t in candidates}
    deps = db.scalars(select(TaskDependency).where(TaskDependency.user_id == user.id)).all()
    dep_edges = [(d.task_id, d.depends_on_task_id) for d in deps if d.task_id in cand_ids and d.depends_on_task_id in cand_ids]

    model = cp_model.CpModel()
    intervals = []

    # Fixed intervals from locked plan items
    fixed_windows: List[Tuple[datetime, datetime]] = []
    for idx, item in enumerate(plan.items):
        s_utc = _ensure_utc(item.start_time)
        e_utc = _ensure_utc(item.end_time)
        fixed_windows.append((s_utc, e_utc))
        s_local = s_utc.astimezone(tz)
        e_local = e_utc.astimezone(tz)
        s_min = max(0, int((s_local - day_start_local).total_seconds() // 60))
        e_min = min(horizon_mins, int((e_local - day_start_local).total_seconds() // 60))
        if e_min > s_min:
            intervals.append(model.NewFixedSizeIntervalVar(s_min, e_min - s_min, f"fixed_{idx}"))

    task_vars: Dict[uuid.UUID, Tuple[cp_model.IntVar, cp_model.IntVar, cp_model.IntVar, Task]] = {}
    objective_terms = []

    for idx, task in enumerate(candidates):
        eff_duration = min(horizon_mins, task.estimated_minutes + (buffer_mins if include_breaks else 0))
        if eff_duration <= 0:
            continue
        presence = model.NewBoolVar(f"pres_{idx}")
        start_var = model.NewIntVar(0, max(0, horizon_mins - eff_duration), f"start_{idx}")
        end_var = model.NewIntVar(eff_duration, horizon_mins, f"end_{idx}")
        opt_interval = model.NewOptionalIntervalVar(start_var, eff_duration, end_var, presence, f"task_{idx}")
        intervals.append(opt_interval)
        task_vars[task.id] = (presence, start_var, end_var, task)

        # Priority weight: priority 1 => highest score
        priority_score = (6 - task.priority) * 120
        deadline_bonus = 0
        if task.deadline:
            dl = task.deadline if task.deadline.tzinfo else task.deadline.replace(tzinfo=timezone.utc)
            days_left = max(0, (dl.date() - target_date).days)
            deadline_bonus = max(0, 150 - days_left * 25)

        pref_bonus = 0
        if respect_preferences and task.preferred_time_window:
            window_ok = model.NewBoolVar(f"win_{idx}")
            morning_cutoff = max(0, (12 - work_start_h) * 60)
            evening_start = max(0, (17 - work_start_h) * 60)
            if task.preferred_time_window == "morning":
                model.Add(start_var < morning_cutoff).OnlyEnforceIf(window_ok)
            elif task.preferred_time_window == "afternoon":
                model.Add(start_var >= morning_cutoff).OnlyEnforceIf(window_ok)
                model.Add(start_var < evening_start).OnlyEnforceIf(window_ok)
            elif task.preferred_time_window == "evening":
                model.Add(start_var >= evening_start).OnlyEnforceIf(window_ok)
            objective_terms.append(window_ok * 45)
            pref_bonus = 1

        # Reward scheduling + slight bias to pack earlier in available day
        objective_terms.append(presence * (priority_score + deadline_bonus + pref_bonus))
        objective_terms.append(-start_var)

    model.AddNoOverlap(intervals)

    # Dependency constraints
    for task_id, dep_id in dep_edges:
        if task_id in task_vars and dep_id in task_vars:
            p_t, s_t, _, _ = task_vars[task_id]
            p_d, _, e_d, _ = task_vars[dep_id]
            model.AddImplication(p_t, p_d)
            model.Add(s_t >= e_d).OnlyEnforceIf([p_t, p_d])

    model.Maximize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 2.0
    status = solver.Solve(model)

    unscheduled: List[Task] = []
    scheduled_count = 0

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        placed = []
        for task_id, (pres, s_var, _, task) in task_vars.items():
            if solver.Value(pres) == 1:
                start_offset = solver.Value(s_var)
                s_dt = (day_start_local + timedelta(minutes=start_offset)).astimezone(timezone.utc)
                e_dt = s_dt + timedelta(minutes=task.estimated_minutes)
                placed.append((s_dt, e_dt, task))
            else:
                unscheduled.append(task)

        placed.sort(key=lambda x: x[0])
        for s_dt, e_dt, task in placed:
            rationale_parts = [f"Priority P{task.priority}"]
            if task.preferred_time_window:
                rationale_parts.append(f"aligned with {task.preferred_time_window} preference")
            if task.deadline:
                rationale_parts.append(f"due {task.deadline.date().isoformat()}")
            db.add(
                PlanItem(
                    user_id=user.id,
                    daily_plan_id=plan.id,
                    task_id=task.id,
                    category_id=task.category_id,
                    title=task.title,
                    item_type="task",
                    start_time=s_dt,
                    end_time=e_dt,
                    is_locked=False,
                    status="planned",
                    rationale="Scheduled by OR-Tools (" + ", ".join(rationale_parts) + ")",
                )
            )
            if task.status == "todo":
                task.status = "scheduled"
            scheduled_count += 1

            if include_breaks and task.estimated_minutes >= 45:
                b_end = e_dt + timedelta(minutes=min(break_mins, buffer_mins or break_mins))
                overlaps_fixed = any(e_dt < f_end and b_end > f_start for f_start, f_end in fixed_windows)
                if b_end <= day_end_local.astimezone(timezone.utc) and not overlaps_fixed:
                    db.add(
                        PlanItem(
                            user_id=user.id,
                            daily_plan_id=plan.id,
                            title="Recovery Break",
                            item_type="break",
                            start_time=e_dt,
                            end_time=b_end,
                            is_locked=False,
                            status="planned",
                            rationale="Automatic recovery buffer after focus block",
                        )
                    )
    else:
        unscheduled = candidates

    db.flush()
    db.refresh(plan)
    recalculate_plan_metrics(plan)
    db.commit()
    db.refresh(plan)

    summary = f"Scheduled {scheduled_count} task(s) within {work_start_h:02d}:00–{work_end_h:02d}:00; {len(unscheduled)} deferred due to capacity/constraints."
    return plan, unscheduled, summary


def propose_adaptive_reschedule(
    db: Session,
    user: User,
    target_date: date,
    missed_item_id: Optional[uuid.UUID],
    reason: str,
) -> RecommendationAction:
    """Generates a proposed revised schedule when a block is missed, requiring user approval."""
    plan = get_or_create_daily_plan(db, user, target_date)
    profile = user.profile
    tz = _get_tz(profile.timezone if profile else "UTC")
    work_end_h = profile.work_end_hour if profile else 17

    missed_item = None
    if missed_item_id:
        missed_item = db.scalar(
            select(PlanItem).where(PlanItem.id == missed_item_id, PlanItem.daily_plan_id == plan.id, PlanItem.user_id == user.id)
        )

    now_local = datetime.now(tz)
    anchor_start = max(
        now_local.replace(second=0, microsecond=0) + timedelta(minutes=15),
        datetime.combine(target_date, time(profile.work_start_hour if profile else 9, 0), tzinfo=tz),
    )

    items_to_move = []
    if missed_item:
        items_to_move.append(missed_item)
    else:
        items_to_move = [
            i for i in plan.items if not i.is_locked and i.item_type == "task" and i.status in ("planned", "missed")
        ]

    proposed_moves = []
    cursor = anchor_start
    day_end = datetime.combine(target_date, time(min(work_end_h, 23), 0), tzinfo=tz)

    for item in items_to_move:
        dur = max(15, int((_ensure_utc(item.end_time) - _ensure_utc(item.start_time)).total_seconds() // 60))
        if cursor + timedelta(minutes=dur) <= day_end:
            new_start = cursor
            new_end = cursor + timedelta(minutes=dur)
            target_day = target_date.isoformat()
            cursor = new_end + timedelta(minutes=10)
        else:
            next_day = target_date + timedelta(days=1)
            new_start = datetime.combine(next_day, time(profile.work_start_hour if profile else 9, 0), tzinfo=tz)
            new_end = new_start + timedelta(minutes=dur)
            target_day = next_day.isoformat()

        proposed_moves.append(
            {
                "plan_item_id": str(item.id),
                "task_id": str(item.task_id) if item.task_id else None,
                "title": item.title,
                "previous_start": item.start_time.isoformat(),
                "proposed_start": new_start.astimezone(timezone.utc).isoformat(),
                "proposed_end": new_end.astimezone(timezone.utc).isoformat(),
                "target_date": target_day,
                "why": f"Shifted to preserve feasibility after '{reason}' without violating work-hour bounds.",
            }
        )

    rec = RecommendationAction(
        user_id=user.id,
        action_type="reschedule_proposal",
        title=f"Adaptive Reschedule for {target_date.isoformat()}",
        explanation=f"Proposed adjusting {len(proposed_moves)} item(s) due to: {reason}. Approval required before modifying schedule.",
        proposed_changes_json={"plan_date": target_date.isoformat(), "moves": proposed_moves},
        evidence_json={"missed_item_id": str(missed_item_id) if missed_item_id else None, "reason": reason},
        status="pending",
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


def _free_slots_for_day(
    occupied: List[Tuple[datetime, datetime]],
    window_start: datetime,
    window_end: datetime,
) -> List[Tuple[datetime, datetime]]:
    if window_end <= window_start:
        return []
    clipped = sorted(
        [(max(window_start, s), min(window_end, e)) for s, e in occupied if e > window_start and s < window_end],
        key=lambda x: x[0],
    )
    slots: List[Tuple[datetime, datetime]] = []
    cursor = window_start
    for s, e in clipped:
        if s > cursor:
            slots.append((cursor, s))
        if e > cursor:
            cursor = e
    if cursor < window_end:
        slots.append((cursor, window_end))
    return slots


def suggest_tasks_by_energy(
    db: Session,
    user: User,
    energy_level: str,
    target_date: Optional[date] = None,
    available_minutes: Optional[int] = None,
) -> dict:
    """Recommends pending tasks matched to the user's current energy, deadlines, priority, and open time."""
    profile = user.profile
    tz = _get_tz(profile.timezone if profile else "UTC")
    now_local = datetime.now(tz).replace(second=0, microsecond=0)
    plan_date = target_date or now_local.date()

    work_start_h = profile.work_start_hour if profile else 9
    work_end_h = profile.work_end_hour if profile else 17
    day_start = datetime.combine(plan_date, time(work_start_h, 0), tzinfo=tz)
    day_end = datetime.combine(plan_date, time(min(23, work_end_h), 59 if work_end_h >= 24 else 0), tzinfo=tz)
    anchor_start = max(day_start, now_local + timedelta(minutes=5)) if plan_date == now_local.date() else day_start
    if anchor_start >= day_end:
        # Late evening fallback: allow evening window until 23:30 for planning
        anchor_start = max(day_start, now_local + timedelta(minutes=5)) if plan_date == now_local.date() else day_start
        day_end = max(day_end, datetime.combine(plan_date, time(23, 30), tzinfo=tz))

    plan = get_or_create_daily_plan(db, user, plan_date)
    occupied_utc = [(_ensure_utc(i.start_time), _ensure_utc(i.end_time)) for i in plan.items]
    free_slots = _free_slots_for_day(
        occupied_utc,
        anchor_start.astimezone(timezone.utc),
        day_end.astimezone(timezone.utc),
    )
    computed_free_mins = sum(int((e - s).total_seconds() // 60) for s, e in free_slots)
    budget_mins = available_minutes if available_minutes is not None else max(30, computed_free_mins)

    categories = {c.id: c for c in db.scalars(select(Category).where(Category.user_id == user.id)).all()}
    open_tasks = list(
        db.scalars(
            select(Task).where(
                Task.user_id == user.id,
                Task.status.in_(["todo", "scheduled", "in_progress", "deferred"]),
            )
        ).all()
    )

    energy = energy_level.lower()
    scored = []
    for t in open_tasks:
        cat = categories.get(t.category_id) if t.category_id else None
        cat_name = cat.name if cat else "General"
        est = max(5, t.estimated_minutes)
        score = (6 - t.priority) * 10
        reasons: List[str] = []

        # Energy match scoring
        if energy == "low":
            if est <= 30:
                score += 36
                reasons.append(f"short {est}m quick win suited for low energy")
            elif est <= 45:
                score += 16
                reasons.append(f"manageable {est}m block")
            else:
                score -= 22
                reasons.append(f"long {est}m block — consider splitting while energy is low")
            if cat and cat.kind in ("personal", "general"):
                score += 10
        elif energy == "medium":
            if 20 <= est <= 60:
                score += 30
                reasons.append(f"steady {est}m scope fits moderate focus")
            elif est < 20:
                score += 18
                reasons.append(f"easy {est}m momentum builder")
            else:
                score += 6
            if t.priority in (2, 3):
                score += 12
        else:  # high
            if t.priority <= 2:
                score += 32
                reasons.append("high-priority impact task")
            if est >= 45:
                score += 24
                reasons.append(f"{est}m deep-focus block leverages peak energy")
            elif est >= 25:
                score += 10
            if cat and cat.kind in ("work", "learning"):
                score += 10

        # Deadline urgency
        if t.deadline:
            dl_utc = _ensure_utc(t.deadline)
            days_left = (dl_utc.astimezone(tz).date() - plan_date).days
            if days_left <= 0:
                score += 38
                reasons.append("due today or overdue")
            elif days_left <= 2:
                score += 24
                reasons.append(f"due in {days_left} day(s)")
            elif days_left <= 5:
                score += 12
                reasons.append(f"upcoming deadline ({dl_utc.date().isoformat()})")

        fits_time = est <= budget_mins
        if fits_time:
            score += 16
        else:
            score -= 28
            reasons.append(f"exceeds your {budget_mins}m available window")

        # Find earliest non-overlapping slot on plan_date
        sug_start: Optional[datetime] = None
        sug_end: Optional[datetime] = None
        for s, e in free_slots:
            if int((e - s).total_seconds() // 60) >= est:
                sug_start = s
                sug_end = s + timedelta(minutes=est)
                break

        if not reasons:
            reasons.append(f"Priority P{t.priority} task ({est}m)")

        match_label = (
            "Quick Win"
            if energy == "low" and est <= 30
            else "Deep Focus Match"
            if energy == "high" and (t.priority <= 2 or est >= 45)
            else "Balanced Fit"
        )

        scored.append(
            {
                "score": score,
                "task_id": str(t.id),
                "title": t.title,
                "priority": t.priority,
                "estimated_minutes": est,
                "deadline": _ensure_utc(t.deadline).isoformat() if t.deadline else None,
                "category_id": str(cat.id) if cat else None,
                "category_name": cat_name,
                "category_color": cat.color if cat else "#64748B",
                "energy_match_label": match_label,
                "fits_available_time": fits_time,
                "suggested_start": sug_start.isoformat() if sug_start else None,
                "suggested_end": sug_end.isoformat() if sug_end else None,
                "reason": "; ".join(reasons[:3]).capitalize() + ".",
            }
        )

    scored.sort(key=lambda x: x["score"], reverse=True)
    return {
        "energy_level": energy,
        "plan_date": plan_date.isoformat(),
        "available_minutes": budget_mins,
        "open_task_count": len(open_tasks),
        "suggestions": scored[:6],
    }


def preview_plan_recovery(
    db: Session,
    user: User,
    target_date: Optional[date] = None,
) -> dict:
    """Detects missed/past-due incomplete activities and proposes non-destructive recovery slots."""
    profile = user.profile
    tz = _get_tz(profile.timezone if profile else "UTC")
    now_local = datetime.now(tz).replace(second=0, microsecond=0)
    now_utc = now_local.astimezone(timezone.utc)
    plan_date = target_date or now_local.date()

    plan = get_or_create_daily_plan(db, user, plan_date)
    work_start_h = profile.work_start_hour if profile else 9
    work_end_h = profile.work_end_hour if profile else 17

    recoverable: List[Tuple[PlanItem, str]] = []
    intact_items: List[PlanItem] = []

    for item in sorted(plan.items, key=lambda x: _ensure_utc(x.start_time)):
        is_recoverable_type = item.item_type == "task" and not item.is_locked
        end_utc = _ensure_utc(item.end_time)
        if is_recoverable_type and item.status == "missed":
            recoverable.append((item, "Marked as missed"))
        elif is_recoverable_type and item.status in ("planned", "rescheduled") and end_utc < now_utc:
            recoverable.append((item, "Scheduled window already passed"))
        else:
            intact_items.append(item)

    if not recoverable:
        db.commit()
        return {
            "recommendation_id": None,
            "plan_date": plan_date.isoformat(),
            "missed_count": 0,
            "remaining_available_minutes_today": 0,
            "summary": "No missed or past-due uncompleted blocks detected for this date.",
            "moves": [],
            "requires_confirmation": False,
        }

    # Fetch linked tasks for priority & deadline-aware ordering
    task_ids = [i.task_id for i, _ in recoverable if i.task_id is not None]
    task_map: Dict[uuid.UUID, Task] = {}
    if task_ids:
        for t in db.scalars(select(Task).where(Task.id.in_(task_ids), Task.user_id == user.id)).all():
            task_map[t.id] = t

    def _recovery_sort_key(pair: Tuple[PlanItem, str]) -> Tuple[float, int, int]:
        itm, _ = pair
        t = task_map.get(itm.task_id) if itm.task_id else None
        dl_ts = _ensure_utc(t.deadline).timestamp() if (t and t.deadline) else float("inf")
        prio = t.priority if t else 3
        dur = max(15, int((_ensure_utc(itm.end_time) - _ensure_utc(itm.start_time)).total_seconds() // 60))
        return (dl_ts, prio, dur)

    recoverable.sort(key=_recovery_sort_key)

    # Remaining available window on plan_date
    today_start_local = datetime.combine(plan_date, time(work_start_h, 0), tzinfo=tz)
    today_end_local = datetime.combine(plan_date, time(min(23, work_end_h), 59 if work_end_h >= 24 else 0), tzinfo=tz)
    anchor_today_local = max(today_start_local, now_local + timedelta(minutes=10))
    if anchor_today_local > today_end_local:
        # Allow evening recovery up to 22:00 if user triggers recovery after work_end_hour
        evening_cap = datetime.combine(plan_date, time(22, 0), tzinfo=tz)
        if anchor_today_local < evening_cap:
            today_end_local = evening_cap

    occupied_today = [(_ensure_utc(i.start_time), _ensure_utc(i.end_time)) for i in intact_items]
    today_slots = _free_slots_for_day(
        occupied_today,
        anchor_today_local.astimezone(timezone.utc),
        today_end_local.astimezone(timezone.utc),
    )
    remaining_today_mins = sum(int((e - s).total_seconds() // 60) for s, e in today_slots)

    # Tomorrow fallback slots
    next_date = plan_date + timedelta(days=1)
    next_plan = db.scalar(select(DailyPlan).where(DailyPlan.user_id == user.id, DailyPlan.plan_date == next_date))
    occupied_tomorrow = [(_ensure_utc(i.start_time), _ensure_utc(i.end_time)) for i in next_plan.items] if next_plan else []
    tomorrow_start = datetime.combine(next_date, time(work_start_h, 0), tzinfo=tz).astimezone(timezone.utc)
    tomorrow_end = datetime.combine(next_date, time(min(23, work_end_h), 59 if work_end_h >= 24 else 0), tzinfo=tz).astimezone(timezone.utc)

    proposed_moves: List[dict] = []
    for item, detection_reason in recoverable:
        dur = max(15, int((_ensure_utc(item.end_time) - _ensure_utc(item.start_time)).total_seconds() // 60))
        t = task_map.get(item.task_id) if item.task_id else None

        placed_start: Optional[datetime] = None
        placed_end: Optional[datetime] = None
        dest_date = plan_date
        fits_today = False

        # Try remaining slots today first
        cur_today_slots = _free_slots_for_day(
            occupied_today,
            anchor_today_local.astimezone(timezone.utc),
            today_end_local.astimezone(timezone.utc),
        )
        for s, e in cur_today_slots:
            if int((e - s).total_seconds() // 60) >= dur:
                placed_start = s
                placed_end = s + timedelta(minutes=dur)
                occupied_today.append((placed_start, placed_end + timedelta(minutes=10)))
                fits_today = True
                break

        # Fallback to tomorrow's open slots if today doesn't have enough time
        if placed_start is None:
            dest_date = next_date
            cur_tom_slots = _free_slots_for_day(occupied_tomorrow, tomorrow_start, tomorrow_end)
            for s, e in cur_tom_slots:
                if int((e - s).total_seconds() // 60) >= dur:
                    placed_start = s
                    placed_end = s + timedelta(minutes=dur)
                    occupied_tomorrow.append((placed_start, placed_end + timedelta(minutes=10)))
                    break
            if placed_start is None:
                # Place after last block tomorrow morning
                last_end = max([e for _, e in occupied_tomorrow], default=tomorrow_start)
                placed_start = max(tomorrow_start, last_end + timedelta(minutes=10))
                placed_end = placed_start + timedelta(minutes=dur)
                occupied_tomorrow.append((placed_start, placed_end + timedelta(minutes=10)))

        reason_bits = []
        if t and t.priority <= 2:
            reason_bits.append("high priority")
        if t and t.deadline:
            reason_bits.append(f"deadline {t.deadline.date().isoformat()}")
        reason_bits.append("fits remaining open window today" if fits_today else f"moved to {dest_date.isoformat()} because today has {remaining_today_mins}m free")

        proposed_moves.append(
            {
                "plan_item_id": str(item.id),
                "task_id": str(item.task_id) if item.task_id else None,
                "title": item.title,
                "detection_reason": detection_reason,
                "previous_start": _ensure_utc(item.start_time).isoformat(),
                "previous_end": _ensure_utc(item.end_time).isoformat(),
                "proposed_start": placed_start.isoformat(),
                "proposed_end": placed_end.isoformat(),
                "duration_minutes": dur,
                "target_date": dest_date.isoformat(),
                "fits_today": fits_today,
                "priority": t.priority if t else 3,
                "deadline": _ensure_utc(t.deadline).isoformat() if (t and t.deadline) else None,
                "why": "; ".join(reason_bits).capitalize() + ".",
            }
        )

    rec = RecommendationAction(
        user_id=user.id,
        action_type="plan_recovery",
        title=f"Plan Recovery for {plan_date.isoformat()}",
        explanation=(
            f"Detected {len(proposed_moves)} missed or unfinished block(s). "
            f"Review proposed times before applying — existing commitments are preserved."
        ),
        proposed_changes_json={"plan_date": plan_date.isoformat(), "moves": proposed_moves},
        evidence_json={"missed_count": len(proposed_moves), "remaining_today_minutes": remaining_today_mins},
        status="pending",
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    return {
        "recommendation_id": str(rec.id),
        "plan_date": plan_date.isoformat(),
        "missed_count": len(proposed_moves),
        "remaining_available_minutes_today": remaining_today_mins,
        "summary": rec.explanation,
        "moves": proposed_moves,
        "requires_confirmation": True,
    }
