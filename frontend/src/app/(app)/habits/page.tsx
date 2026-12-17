"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Edit3, Flame, Plus, Trash2, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import type { Habit } from "@/lib/types";

export default function HabitsPage() {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [summary, setSummary] = useState({ total_habits: 0, completed_today: 0, weekly_consistency_pct: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [targetDays, setTargetDays] = useState(7);
  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editFrequency, setEditFrequency] = useState<"daily" | "weekly">("daily");
  const [editTargetDays, setEditTargetDays] = useState(7);

  const loadHabits = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ habits: Habit[]; summary: typeof summary }>("/habits");
      setHabits(res.habits);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load habits");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHabits();
  }, [loadHabits]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await apiFetch("/habits", {
      method: "POST",
      body: JSON.stringify({
        title: title.trim(),
        frequency,
        target_days_per_week: frequency === "daily" ? 7 : targetDays,
      }),
    });
    setTitle("");
    await loadHabits();
  };

  const toggleDate = async (habitId: string, targetDate?: string) => {
    const query = targetDate ? `?target_date=${targetDate}` : "";
    await apiFetch(`/habits/${habitId}/toggle${query}`, { method: "POST" });
    await loadHabits();
  };

  const deleteHabit = async (habitId: string) => {
    await apiFetch(`/habits/${habitId}`, { method: "DELETE" });
    await loadHabits();
  };

  const startEdit = (h: Habit) => {
    setEditingHabitId(h.id);
    setEditTitle(h.title);
    setEditFrequency(h.frequency);
    setEditTargetDays(h.target_days_per_week);
  };

  const saveEdit = async (habitId: string) => {
    if (!editTitle.trim()) return;
    await apiFetch(`/habits/${habitId}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: editTitle.trim(),
        frequency: editFrequency,
        target_days_per_week: editFrequency === "daily" ? 7 : editTargetDays,
      }),
    });
    setEditingHabitId(null);
    await loadHabits();
  };

  if (loading) return <LoadingState label="Loading Habit Tracker..." />;
  if (error) return <ErrorState message={error} onRetry={loadHabits} />;

  const chartData = habits.map((h) => ({
    name: h.title.length > 14 ? `${h.title.slice(0, 14)}…` : h.title,
    consistency: h.weekly_consistency_pct,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Flame className="w-6 h-6 text-[#F59E0B]" /> Habit Tracker
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Build daily consistency, track streaks, and review your weekly completion rhythm.
        </p>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="tempo-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Completed Today</p>
          <p className="text-2xl font-bold font-mono mt-1">
            {summary.completed_today} / {summary.total_habits}
          </p>
        </div>
        <div className="tempo-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Weekly Consistency</p>
          <p className="text-2xl font-bold font-mono mt-1 text-[#10B981]">{summary.weekly_consistency_pct}%</p>
        </div>
        <div className="tempo-card p-4">
          <p className="text-xs text-[var(--text-secondary)]">Best Active Streak</p>
          <p className="text-2xl font-bold font-mono mt-1 text-[#F59E0B]">
            {habits.length > 0 ? Math.max(...habits.map((h) => h.current_streak)) : 0}d
          </p>
        </div>
      </div>

      {/* Create Habit Form */}
      <form onSubmit={handleCreate} className="tempo-card p-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New habit (e.g. 30m Reading, Evening Workout, Review Notes)"
          className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
        />
        <select
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}
          className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
        >
          <option value="daily">Daily (7d/wk)</option>
          <option value="weekly">Custom Weekly Target</option>
        </select>
        {frequency === "weekly" && (
          <input
            type="number"
            min={1}
            max={7}
            value={targetDays}
            onChange={(e) => setTargetDays(Number(e.target.value))}
            className="w-20 px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
            title="Target days per week"
          />
        )}
        <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg tempo-cta text-xs font-medium cursor-pointer">
          <Plus className="w-3.5 h-3.5 text-[#EA580C]" /> Add Habit
        </button>
      </form>

      {habits.length === 0 ? (
        <EmptyState title="No habits created yet" description="Add your first habit above to start tracking streaks and weekly consistency." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {habits.map((h) => (
              <div key={h.id} className="tempo-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleDate(h.id)}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                        h.completed_today
                          ? "bg-[#10B981] border-[#10B981] text-white"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-transparent hover:border-[#6366F1]"
                      }`}
                      aria-label={`Mark ${h.title} complete today`}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <div>
                      <p className="text-sm font-semibold">{h.title}</p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                        Streak: {h.current_streak}d (Best {h.best_streak}d) • {h.weekly_consistency_pct}% this week
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(h)}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--primary)] cursor-pointer"
                      aria-label={`Edit ${h.title}`}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHabit(h.id)}
                      className="p-1 text-[var(--text-muted)] hover:text-[#F43F5E] cursor-pointer"
                      aria-label={`Delete ${h.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {editingHabitId === h.id && (
                  <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                    />
                    <select
                      value={editFrequency}
                      onChange={(e) => setEditFrequency(e.target.value as "daily" | "weekly")}
                      className="px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                    </select>
                    {editFrequency === "weekly" && (
                      <input
                        type="number"
                        min={1}
                        max={7}
                        value={editTargetDays}
                        onChange={(e) => setEditTargetDays(Number(e.target.value))}
                        className="w-16 px-2 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
                      />
                    )}
                    <button type="button" onClick={() => saveEdit(h.id)} className="px-3 py-1.5 rounded bg-[#635BFF] text-white text-xs font-medium cursor-pointer">
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingHabitId(null)} className="p-1.5 text-[var(--text-muted)] cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* 7-Day Consistency Row */}
                <div className="grid grid-cols-7 gap-1.5 pt-1">
                  {h.weekly_completions.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => toggleDate(h.id, day.date)}
                      className={`py-1.5 rounded text-[10px] font-mono border cursor-pointer ${
                        day.completed
                          ? "bg-[#EA580C]/18 border-[#EA580C] text-[var(--text-primary)] font-semibold"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {new Date(day.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" })}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 tempo-card p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Weekly Consistency (%)</h2>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-primary)",
                      borderRadius: "10px",
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="consistency" name="Consistency %" fill="#10B981" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
