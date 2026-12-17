from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import ensure_utc
from app.models.intelligence import AIInsight, RoutineObservation, RoutinePattern
from app.models.life import Activity, Category, Task
from app.models.planning import DailyPlan
from app.models.user import User

MIN_PATTERN_SAMPLES = 3
MIN_DRIFT_SAMPLES = 6


def _user_tz(user: User) -> ZoneInfo:
    tz_name = user.profile.timezone if user.profile else "UTC"
    try:
        return ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def _slot_label(hour: int) -> str:
    if hour < 12:
        return "morning"
    if hour < 17:
        return "afternoon"
    return "evening"


def analyze_user_routine(db: Session, user: User, period_days: int = 30) -> Dict[str, Any]:
    """Deterministically discovers routine patterns from authenticated user's manual records."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=period_days)
    tz = _user_tz(user)

    activities = db.scalars(
        select(Activity)
        .where(Activity.user_id == user.id, Activity.start_time >= cutoff)
        .order_by(Activity.start_time.asc())
    ).all()

    tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
    categories = {c.id: c.name for c in db.scalars(select(Category).where(Category.user_id == user.id)).all()}

    # Preserve user-dismissed/corrected patterns so we do not resurface them verbatim
    dismissed_titles = {
        p.title
        for p in db.scalars(
            select(RoutinePattern).where(
                RoutinePattern.user_id == user.id,
                RoutinePattern.status.in_(["dismissed", "corrected"]),
            )
        ).all()
    }

    # Remove previously active computed patterns before recomputing fresh deterministic snapshot
    old_active = db.scalars(
        select(RoutinePattern).where(RoutinePattern.user_id == user.id, RoutinePattern.status == "active")
    ).all()
    for p in old_active:
        db.delete(p)
    db.flush()

    if len(activities) < MIN_PATTERN_SAMPLES:
        db.commit()
        return {
            "sufficient_data": False,
            "sample_size": len(activities),
            "minimum_required": MIN_PATTERN_SAMPLES,
            "period_days": period_days,
            "routine_consistency_score": None,
            "patterns": [],
            "message": (
                f"Recorded {len(activities)} activit{'y' if len(activities) == 1 else 'ies'} in the last {period_days} days. "
                f"Log at least {MIN_PATTERN_SAMPLES} activities so TEMPO can statistically verify routine patterns."
            ),
        }

    records = []
    for a in activities:
        st_local = ensure_utc(a.start_time).astimezone(tz)
        records.append(
            {
                "id": a.id,
                "title": a.title.strip(),
                "title_key": " ".join(a.title.lower().split()),
                "category": categories.get(a.category_id, "Uncategorized") if a.category_id else "Uncategorized",
                "start_local": st_local,
                "date": st_local.date(),
                "weekday": st_local.weekday(),
                "hour": st_local.hour + st_local.minute / 60.0,
                "slot": _slot_label(st_local.hour),
                "duration": float(a.duration_minutes),
                "mood": float(a.mood_score) if a.mood_score is not None else np.nan,
                "energy": float(a.energy_score) if a.energy_score is not None else np.nan,
                "completed": 1.0 if a.completion_status == "completed" else 0.0,
                "interruptions": float(a.interruption_count),
            }
        )

    df = pd.DataFrame(records)
    created_patterns: List[RoutinePattern] = []

    def _register_pattern(
        pattern_type: str,
        title: str,
        description: str,
        confidence: float,
        sample_size: int,
        metrics: Dict[str, Any],
        obs_rows: List[Dict[str, Any]],
        category_name: str | None = None,
    ) -> None:
        if title in dismissed_titles:
            return
        pat = RoutinePattern(
            user_id=user.id,
            pattern_type=pattern_type,
            title=title,
            description=description,
            category_name=category_name,
            confidence=round(float(min(0.98, max(0.35, confidence))), 2),
            sample_size=int(sample_size),
            observation_period_days=period_days,
            status="active",
            metrics_json=metrics,
            last_computed_at=now,
        )
        db.add(pat)
        db.flush()
        for ob in obs_rows[:6]:
            db.add(
                RoutineObservation(
                    user_id=user.id,
                    pattern_id=pat.id,
                    activity_id=ob.get("activity_id"),
                    observation_summary=ob["summary"],
                    observed_at=ob["observed_at"],
                    evidence_json=ob.get("evidence", {}),
                )
            )
        created_patterns.append(pat)

    # 1. Recurring activity detection
    for title_key, grp in df.groupby("title_key"):
        if len(grp) >= MIN_PATTERN_SAMPLES:
            avg_hour = float(grp["hour"].mean())
            std_hour = float(grp["hour"].std(ddof=0))
            avg_dur = float(grp["duration"].mean())
            std_dur = float(grp["duration"].std(ddof=0))
            display_title = str(grp["title"].iloc[0])
            cat_name = str(grp["category"].mode().iloc[0])
            hh = int(avg_hour)
            mm = int(round((avg_hour - hh) * 60)) % 60
            conf = min(0.95, 0.55 + (len(grp) * 0.04) - min(0.25, std_hour * 0.04))
            _register_pattern(
                pattern_type="recurring_activity",
                title=f"Recurring Rhythm: {display_title}",
                description=(
                    f"Logged {len(grp)} times over {period_days} days, typically around {hh:02d}:{mm:02d} "
                    f"(±{round(std_hour * 60)}m) for ~{round(avg_dur)}m."
                ),
                confidence=conf,
                sample_size=len(grp),
                category_name=cat_name,
                metrics={
                    "mean_start_hour": round(avg_hour, 2),
                    "std_start_minutes": round(std_hour * 60, 1),
                    "mean_duration_minutes": round(avg_dur, 1),
                    "std_duration_minutes": round(std_dur, 1),
                },
                obs_rows=[
                    {
                        "activity_id": row["id"],
                        "summary": f"{row['title']} on {row['date']} at {row['start_local'].strftime('%H:%M')} ({int(row['duration'])}m)",
                        "observed_at": row["start_local"].astimezone(timezone.utc),
                        "evidence": {"duration": row["duration"], "slot": row["slot"]},
                    }
                    for _, row in grp.tail(5).iterrows()
                ],
            )

    # 2. Preferred time-slot & energy/completion performance
    slot_stats = (
        df.groupby("slot")
        .agg(count=("id", "count"), completion_rate=("completed", "mean"), avg_energy=("energy", "mean"))
        .reset_index()
    )
    valid_slots = slot_stats[slot_stats["count"] >= 2]
    if not valid_slots.empty:
        best_slot = valid_slots.sort_values(["completion_rate", "count"], ascending=[False, False]).iloc[0]
        slot_name = str(best_slot["slot"])
        comp_pct = round(float(best_slot["completion_rate"]) * 100, 1)
        sub = df[df["slot"] == slot_name]
        _register_pattern(
            pattern_type="preferred_slot",
            title=f"Peak Execution Window: {slot_name.title()}",
            description=(
                f"Your {slot_name} sessions achieve a {comp_pct}% full-completion rate across "
                f"{int(best_slot['count'])} recorded activities."
            ),
            confidence=min(0.92, 0.52 + int(best_slot["count"]) * 0.04),
            sample_size=int(best_slot["count"]),
            metrics={"slot": slot_name, "completion_rate_pct": comp_pct},
            obs_rows=[
                {
                    "activity_id": row["id"],
                    "summary": f"{row['title']} ({slot_name}, {int(row['duration'])}m)",
                    "observed_at": row["start_local"].astimezone(timezone.utc),
                }
                for _, row in sub.tail(5).iterrows()
            ],
        )

    # 3. Planned vs actual duration bias across tasks
    tasks_with_actual = [t for t in tasks if t.actual_minutes > 0 and t.estimated_minutes > 0]
    if len(tasks_with_actual) >= MIN_PATTERN_SAMPLES:
        ratios = [t.actual_minutes / t.estimated_minutes for t in tasks_with_actual]
        mean_ratio = float(np.mean(ratios))
        bias_pct = round((mean_ratio - 1.0) * 100, 1)
        direction = "longer" if bias_pct > 0 else "shorter"
        _register_pattern(
            pattern_type="duration_bias",
            title="Task Duration Estimation Calibration",
            description=(
                f"Across {len(tasks_with_actual)} tracked tasks, actual durations average "
                f"{abs(bias_pct)}% {direction} than initial estimates (ratio {mean_ratio:.2f}x)."
            ),
            confidence=min(0.92, 0.58 + len(tasks_with_actual) * 0.04),
            sample_size=len(tasks_with_actual),
            metrics={"mean_actual_to_estimated_ratio": round(mean_ratio, 3), "bias_pct": bias_pct},
            obs_rows=[
                {
                    "activity_id": None,
                    "summary": f"{t.title}: est {t.estimated_minutes}m vs actual {t.actual_minutes}m",
                    "observed_at": ensure_utc(t.updated_at),
                }
                for t in tasks_with_actual[-5:]
            ],
        )

    # 4. Routine drift detection (recent half vs earlier half)
    if len(df) >= MIN_DRIFT_SAMPLES:
        mid = now - timedelta(days=max(7, period_days // 2))
        recent = df[df["start_local"].apply(lambda d: d.astimezone(timezone.utc) >= mid)]
        earlier = df[df["start_local"].apply(lambda d: d.astimezone(timezone.utc) < mid)]
        if len(recent) >= 3 and len(earlier) >= 3:
            shift_hours = float(recent["hour"].mean() - earlier["hour"].mean())
            if abs(shift_hours) >= 1.0:
                dir_txt = "later" if shift_hours > 0 else "earlier"
                _register_pattern(
                    pattern_type="routine_drift",
                    title=f"Routine Drift Detected ({abs(shift_hours):.1f}h {dir_txt})",
                    description=(
                        f"Your average activity start shifted {abs(shift_hours):.1f} hours {dir_txt} "
                        f"in the most recent period ({len(recent)} vs {len(earlier)} earlier sessions)."
                    ),
                    confidence=min(0.88, 0.55 + min(len(recent), len(earlier)) * 0.03),
                    sample_size=len(df),
                    metrics={
                        "earlier_mean_hour": round(float(earlier["hour"].mean()), 2),
                        "recent_mean_hour": round(float(recent["hour"].mean()), 2),
                        "shift_hours": round(shift_hours, 2),
                    },
                    obs_rows=[
                        {
                            "activity_id": row["id"],
                            "summary": f"Recent shift sample: {row['title']} at {row['start_local'].strftime('%H:%M')}",
                            "observed_at": row["start_local"].astimezone(timezone.utc),
                        }
                        for _, row in recent.tail(4).iterrows()
                    ],
                )

    # 5. Habit correlation (energy/mood vs interruptions or duration)
    energy_df = df.dropna(subset=["energy"])
    if len(energy_df) >= 5 and energy_df["interruptions"].std(ddof=0) > 0 and energy_df["energy"].std(ddof=0) > 0:
        corr = float(energy_df["energy"].corr(energy_df["interruptions"]))
        if not np.isnan(corr) and abs(corr) >= 0.35:
            _register_pattern(
                pattern_type="habit_correlation",
                title="Interruption-Energy Correlation",
                description=(
                    f"Recorded energy scores show a {corr:+.2f} statistical correlation with interruptions "
                    f"across {len(energy_df)} self-reported sessions."
                ),
                confidence=min(0.85, 0.48 + len(energy_df) * 0.03),
                sample_size=len(energy_df),
                metrics={"pearson_r": round(corr, 3)},
                obs_rows=[
                    {
                        "activity_id": row["id"],
                        "summary": f"{row['title']}: energy {int(row['energy'])}/5, {int(row['interruptions'])} interruptions",
                        "observed_at": row["start_local"].astimezone(timezone.utc),
                    }
                    for _, row in energy_df.tail(4).iterrows()
                ],
            )

    # 6. Routine consistency score
    active_days = df["date"].nunique()
    day_coverage = min(1.0, active_days / max(1, min(period_days, 14)))
    first_starts = df.groupby("date")["hour"].min()
    start_std = float(first_starts.std(ddof=0)) if len(first_starts) > 1 else 0.0
    time_stability = max(0.0, 1.0 - (start_std / 4.0))
    consistency_score = round((0.55 * day_coverage + 0.45 * time_stability) * 100.0, 1)

    # Sync statistical AIInsights from discovered patterns
    old_stat_insights = db.scalars(
        select(AIInsight).where(
            AIInsight.user_id == user.id,
            AIInsight.source == "statistical",
            AIInsight.status == "active",
        )
    ).all()
    for ins in old_stat_insights:
        db.delete(ins)
    db.flush()

    for pat in created_patterns[:5]:
        db.add(
            AIInsight(
                user_id=user.id,
                insight_type=pat.pattern_type,
                title=pat.title,
                summary=pat.description,
                evidence_summary=f"Sample size: {pat.sample_size} observations over {period_days} days.",
                confidence=pat.confidence,
                sample_size=pat.sample_size,
                observation_period=f"last_{period_days}_days",
                status="active",
                source="statistical",
                supporting_data=pat.metrics_json,
            )
        )

    db.commit()
    for pat in created_patterns:
        db.refresh(pat)

    return {
        "sufficient_data": True,
        "sample_size": len(activities),
        "period_days": period_days,
        "routine_consistency_score": consistency_score,
        "active_days_count": int(active_days),
        "patterns": created_patterns,
        "message": f"Analyzed {len(activities)} activities across {active_days} active day(s).",
    }
