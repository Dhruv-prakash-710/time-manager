"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  Gauge,
  NotebookPen,
  Plus,
  Sparkles,
  Timer,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MomentumScoreCard } from "@/components/analytics/MomentumScoreCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import { getRoleLabels, type Category, type DashboardSummary, type PlanItem, type Task } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

function timeOfDayGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

function scheduleStatusStyle(status: PlanItem["status"]): { label: string; cls: string } {
  switch (status) {
    case "completed":
      return { label: "Completed", cls: "bg-[#10B981]/15 text-[#059669] dark:text-[#10B981]" };
    case "missed":
      return { label: "Missed", cls: "bg-[#F43F5E]/15 text-[#E11D48] dark:text-[#F43F5E]" };
    case "rescheduled":
      return { label: "Rescheduled", cls: "bg-[#F59E0B]/15 text-[#D97706] dark:text-[#F59E0B]" };
    default:
      return { label: "Planned", cls: "bg-[var(--primary)]/12 text-[var(--primary)]" };
  }
}

const DURATION_PRESETS = [15, 30, 45, 60];

export default function DashboardPage() {
  const { user } = useAuth();
  const labels = getRoleLabels(user?.profile.lifestyle_role);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Quick-add task state & feedback
  const [quickTitle, setQuickTitle] = useState("");
  const [quickPriority, setQuickPriority] = useState(3); // Medium default
  const [quickMins, setQuickMins] = useState(30);
  const [addingTask, setAddingTask] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSuccess, setQuickSuccess] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, taskRes, catRes] = await Promise.all([
        apiFetch<DashboardSummary>("/dashboard/summary"),
        apiFetch<{ items: Task[] }>("/tasks?limit=25"),
        apiFetch<Category[]>("/categories"),
      ]);
      setSummary(sumRes);
      setTasks(taskRes.items);
      setCategories(catRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    const onUpdated = () => loadDashboard();
    window.addEventListener("tempo:tasks-updated", onUpdated);
    return () => window.removeEventListener("tempo:tasks-updated", onUpdated);
  }, [loadDashboard]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickError(null);
    setQuickSuccess(null);

    const trimmed = quickTitle.trim();
    if (!trimmed) {
      setQuickError("Please enter a task title before adding.");
      return;
    }
    if (!Number.isFinite(quickMins) || quickMins < 5 || quickMins > 480) {
      setQuickError("Estimated duration must be between 5 and 480 minutes.");
      return;
    }

    setAddingTask(true);
    try {
      await apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: trimmed,
          priority: quickPriority,
          estimated_minutes: quickMins,
          category_id: categories[0]?.id || null,
        }),
      });
      setQuickTitle("");
      setQuickSuccess(`Added "${trimmed}" to ${labels.tasksLabel}.`);
      await loadDashboard();
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : "Could not add task.");
    } finally {
      setAddingTask(false);
    }
  };

  const toggleTask = async (task: Task) => {
    const nextStatus = task.status === "completed" ? "todo" : "completed";
    await apiFetch(`/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadDashboard();
  };

  const toggleScheduleItem = async (item: PlanItem) => {
    const nextStatus = item.status === "completed" ? "planned" : "completed";
    await apiFetch(`/plans/items/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadDashboard();
  };

  if (loading) return <LoadingState label="Loading your TEMPO workspace..." />;
  if (error) return <ErrorState message={error} onRetry={loadDashboard} />;
  if (!summary) return null;

  const displayName = user?.profile.display_name || summary.greeting_name;
  const totalTasks = summary.completed_tasks_count + summary.pending_tasks_count;
  const taskCompletionPct = totalTasks > 0 ? Math.round((summary.completed_tasks_count / totalTasks) * 100) : 0;
  const habitsTodayPct =
    summary.habit_summary.total_habits > 0
      ? Math.round((summary.habit_summary.completed_today / summary.habit_summary.total_habits) * 100)
      : 0;
  const openTasks = tasks.filter((t) => t.status !== "completed" && t.status !== "cancelled").slice(0, 6);
  const progressBasisLabel =
    summary.daily_progress_basis === "today_schedule_and_habits"
      ? "Based on today's schedule & habits"
      : summary.daily_progress_basis === "overall_tasks"
        ? "Based on task completion"
        : "No blocks or habits scheduled today";

  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.min(100, summary.daily_progress_pct) / 100) * circumference;

  return (
    <div className="space-y-6">
      {/* Compact Personalized Welcome Header + Animated Daily Progress Ring */}
      <div className="tempo-hero-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
            <svg className="w-16 h-16 -rotate-90" viewBox="0 0 68 68" aria-label="Daily progress ring">
              <defs>
                <linearGradient id="dashRingGrad" x1="0" y1="0" x2="68" y2="68" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#E05A47" />
                  <stop offset="50%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#0D9488" />
                </linearGradient>
              </defs>
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="5.5"
              />
              <motion.circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="url(#dashRingGrad)"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset }}
                transition={{ duration: 0.7, ease: "easeOut" }}
              />
            </svg>
            <span className="absolute text-xs font-bold font-mono tabular-nums">
              {Math.round(summary.daily_progress_pct)}%
            </span>
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {timeOfDayGreeting()}, {displayName}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {progressBasisLabel}
              {user?.profile.daily_available_hours ? ` • ${user.profile.daily_available_hours}h daily target` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/brain-dump"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[#7C3AED]/25 text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:bg-[#7C3AED]/8 transition-colors"
          >
            <NotebookPen className="w-4 h-4" /> Brain Dump
          </Link>
          <Link
            href="/focus"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[#0D9488]/25 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#0D9488]/8 transition-colors"
          >
            <Timer className="w-4 h-4" /> Start {labels.focusLabel}
          </Link>
          <Link
            href="/assistant"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg tempo-cta text-xs font-medium shadow-xs"
          >
            <Sparkles className="w-4 h-4 text-[#F59E0B]" /> Plan My Day
          </Link>
        </div>
      </div>

      {/* 4 Consistent Compact Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Tasks */}
        <div className="tempo-card p-4 flex flex-col justify-between border-t-2 border-t-[#16A36A]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--text-secondary)]">Tasks Completed</p>
            <span className="w-7 h-7 rounded-lg bg-[#16A36A]/12 text-[#16A36A] inline-flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <p className="text-2xl font-bold font-mono tabular-nums">
              {summary.completed_tasks_count}
              <span className="text-sm font-normal text-[var(--text-muted)]"> / {totalTasks}</span>
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden">
              <div className="h-full bg-[#16A36A] transition-all" style={{ width: `${taskCompletionPct}%` }} />
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-2">
            {summary.completed_tasks_today} done today • {summary.pending_tasks_count} pending
          </p>
        </div>

        {/* Card 2: Focus & Study/Work Hours */}
        <div className="tempo-card p-4 flex flex-col justify-between border-t-2 border-t-[#0D9488]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--text-secondary)]">Focus Time Today</p>
            <span className="w-7 h-7 rounded-lg bg-[#0D9488]/12 text-[#0D9488] inline-flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <p className="text-2xl font-bold font-mono tabular-nums text-[#0D9488]">
              {formatMinutes(summary.focus_minutes_today || summary.logged_minutes_today)}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] font-mono mt-1">
              {labels.hoursLabel}: {formatMinutes(summary.logged_minutes_today)} • Planned: {formatMinutes(summary.planned_minutes_today)}
            </p>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-2">
            7-day recorded: {formatMinutes(summary.logged_minutes_week)}
          </p>
        </div>

        {/* Card 3: Habits Today */}
        <div className="tempo-card p-4 flex flex-col justify-between border-t-2 border-t-[#EA580C]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--text-secondary)]">Habits Today</p>
            <span className="w-7 h-7 rounded-lg bg-[#EA580C]/12 text-[#EA580C] inline-flex items-center justify-center">
              <Flame className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <p className="text-2xl font-bold font-mono tabular-nums">
              {summary.habit_summary.completed_today || 0}
              <span className="text-sm font-normal text-[var(--text-muted)]">
                {" "}
                / {summary.habit_summary.total_habits || 0}
              </span>
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden">
              <div className="h-full bg-[#EA580C] transition-all" style={{ width: `${habitsTodayPct}%` }} />
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-2">
            7-day consistency: {summary.habit_summary.weekly_consistency_pct || 0}%
          </p>
        </div>

        {/* Card 4: Daily Progress */}
        <div className="tempo-card p-4 flex flex-col justify-between border-t-2 border-t-[#E05A47]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[var(--text-secondary)]">Daily Progress</p>
            <span className="w-7 h-7 rounded-lg bg-[#E05A47]/12 text-[#E05A47] inline-flex items-center justify-center">
              <Gauge className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <p className="text-2xl font-bold font-mono tabular-nums text-[#E05A47]">
              {summary.daily_progress_pct}%
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#E05A47] via-[#F59E0B] to-[#0D9488] transition-all"
                style={{ width: `${summary.daily_progress_pct}%` }}
              />
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-2">{progressBasisLabel}</p>
        </div>
      </div>

      {/* Quick-Add Task with Validation & Feedback */}
      <div className="space-y-2">
        <form onSubmit={handleQuickAdd} noValidate className="tempo-card p-3.5 flex flex-wrap items-center gap-2.5">
          <Plus className="w-4 h-4 text-[var(--primary)] ml-1 shrink-0" />
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => {
              setQuickTitle(e.target.value);
              if (quickError) setQuickError(null);
            }}
            placeholder={`Quick-add to ${labels.tasksLabel.toLowerCase()}...`}
            className="flex-1 min-w-[200px] bg-transparent text-sm focus:outline-none placeholder:text-[var(--text-muted)]"
          />
          <select
            aria-label="Task priority"
            value={quickPriority}
            onChange={(e) => setQuickPriority(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs cursor-pointer"
          >
            <option value={1}>High Priority</option>
            <option value={3}>Medium Priority</option>
            <option value={4}>Low Priority</option>
          </select>

          <div className="flex items-center gap-1 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg p-0.5">
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuickMins(preset)}
                className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  quickMins === preset
                    ? "bg-[var(--primary)] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {preset}m
              </button>
            ))}
            <input
              type="number"
              aria-label="Custom duration minutes"
              min={5}
              max={480}
              value={quickMins}
              onChange={(e) => setQuickMins(Number(e.target.value))}
              className="w-12 px-1.5 py-1 bg-transparent text-[11px] font-mono text-center focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={addingTask}
            className="px-4 py-1.5 rounded-lg tempo-cta text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            {addingTask ? "Adding..." : "Add Task"}
          </button>
        </form>

        {quickError && (
          <div className="px-3.5 py-2 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/30 text-xs text-[#E11D48] dark:text-[#F43F5E] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" /> {quickError}
            </span>
            <button type="button" onClick={() => setQuickError(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}
        {quickSuccess && (
          <div className="px-3.5 py-2 rounded-lg bg-[#10B981]/10 border border-[#10B981]/30 text-xs text-[#059669] dark:text-[#10B981] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" /> {quickSuccess}
            </span>
            <button type="button" onClick={() => setQuickSuccess(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Main Layout: Today's Schedule (Large) + AI Suggestion & Deadlines */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 tempo-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--primary)]" /> {labels.scheduleLabel}
            </h2>
            <Link href="/planner" className="text-xs font-medium text-[var(--primary)] hover:underline">
              Open Planner
            </Link>
          </div>
          {summary.today_plan_items.length === 0 ? (
            <EmptyState
              title={labels.scheduleEmptyTitle}
              description="Add time blocks in Planner or ask the AI Assistant to propose a balanced schedule."
              action={
                <Link href="/planner" className="px-3.5 py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-medium">
                  Plan Today
                </Link>
              }
            />
          ) : (
            <div className="space-y-2">
              {summary.today_plan_items.map((item) => {
                const st = scheduleStatusStyle(item.status);
                const startD = new Date(item.start_time);
                const endD = new Date(item.end_time);
                const durMins = Math.max(5, Math.round((endD.getTime() - startD.getTime()) / 60000));
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--primary)]/35 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleScheduleItem(item)}
                        className="shrink-0 cursor-pointer"
                        aria-label={`Toggle ${item.title} completion`}
                      >
                        {item.status === "completed" ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--text-muted)] hover:text-[var(--primary)]" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            item.status === "completed" ? "line-through text-[var(--text-muted)]" : ""
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs font-mono text-[var(--text-secondary)]">
                          {startD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                          {endD.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} • {formatMinutes(durMins)}
                        </p>
                      </div>
                    </div>
                    <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full shrink-0 ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          {/* AI Daily Briefing Card */}
          <div className="tempo-card p-5 space-y-3 border-[#E05A47]/30 bg-gradient-to-br from-[#FFF8F5] to-white dark:from-[#1F1A1D] dark:to-[#171A23]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E05A47]">
                <Sparkles className="w-4 h-4" /> AI Daily Briefing
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                {summary.ai_status?.gemini_connected ? "Gemini AI" : "Rule-based Demo"}
              </span>
            </div>
            <p className="text-sm font-semibold">
              {summary.recommended_next_action?.title || "Review your priorities"}
            </p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {summary.recommended_next_action?.reason || "Add tasks or log focus sessions for personalized recommendations."}
            </p>
            <div className="flex items-center justify-between pt-1">
              <Link
                href={summary.recommended_next_action?.action_href || "/tasks"}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E05A47]/12 text-[#C84736] dark:text-[#F08A7B] hover:bg-[#E05A47]/20 text-xs font-medium transition-colors"
              >
                {summary.recommended_next_action?.action_label || "Take Action"} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link href="/assistant" className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                Open Assistant →
              </Link>
            </div>
          </div>

          {/* Upcoming Deadlines */}
          <div className="tempo-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--warning)]" /> {labels.deadlinesLabel}
              </h2>
              <Link href="/calendar" className="text-xs font-medium text-[var(--primary)] hover:underline">
                Calendar
              </Link>
            </div>
            {summary.upcoming_deadlines.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No upcoming deadlines.</p>
            ) : (
              <div className="space-y-2">
                {summary.upcoming_deadlines.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-subtle)] last:border-0"
                  >
                    <span className="font-medium truncate pr-2">{d.title}</span>
                    <span className="font-mono text-[var(--text-secondary)] shrink-0">
                      {d.deadline ? new Date(d.deadline).toLocaleDateString() : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Task List + Weekly Productivity Chart + Habits Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 tempo-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{labels.tasksLabel}</h2>
            <Link href="/tasks" className="text-xs font-medium text-[var(--primary)] hover:underline">
              View all
            </Link>
          </div>
          {openTasks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">All caught up! Add a task above.</p>
          ) : (
            <div className="space-y-1.5">
              {openTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTask(t)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-lg hover:bg-[var(--bg-canvas)] text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {t.status === "completed" ? (
                      <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                    )}
                    <span className="text-xs font-medium truncate">{t.title}</span>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                    {formatMinutes(t.estimated_minutes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 tempo-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Weekly Task Completion</h2>
            <Link href="/analytics" className="text-xs font-medium text-[var(--primary)] hover:underline">
              Analytics
            </Link>
          </div>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.weekly_productivity_series}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.14)" />
                <XAxis dataKey="day" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                <YAxis tick={{ fill: "#94A3B8", fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                    borderRadius: "10px",
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="completed_tasks" name="Completed Tasks" fill="#0D9488" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-3 tempo-card p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[var(--warning)]" /> Habits
              </h2>
              <Link href="/habits" className="text-xs font-medium text-[var(--primary)] hover:underline">
                Manage
              </Link>
            </div>

            {summary.habit_summary.total_habits === 0 ? (
              <div className="py-2 space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">No habits configured yet.</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Create daily habits to track streaks and weekly consistency.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold font-mono">
                      {summary.habit_summary.completed_today} / {summary.habit_summary.total_habits}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">{habitsTodayPct}% today</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden">
                    <div className="h-full bg-[var(--warning)] transition-all" style={{ width: `${habitsTodayPct}%` }} />
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">7-day consistency</span>
                  <span className="font-mono font-semibold text-[var(--success)]">
                    {summary.habit_summary.weekly_consistency_pct}%
                  </span>
                </div>
              </>
            )}
          </div>

          <Link
            href="/habits"
            className="w-full py-2 rounded-lg bg-[var(--bg-surface-elevated)] hover:opacity-90 text-center text-xs font-medium transition-opacity"
          >
            {summary.habit_summary.total_habits === 0 ? "Create First Habit" : "Check Off Habits"}
          </Link>
        </div>
      </div>

      {/* Transparent Daily Momentum Score */}
      {summary.momentum && <MomentumScoreCard momentum={summary.momentum} compact />}
    </div>
  );
}
