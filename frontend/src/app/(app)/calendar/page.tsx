"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import type { DailyPlan, Task } from "@/lib/types";

export default function CalendarPage() {
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [selectedDay, setSelectedDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [plans, setPlans] = useState<DailyPlan[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Quick-add on clicked date
  const [addKind, setAddKind] = useState<"activity" | "task">("activity");
  const [newTitle, setNewTitle] = useState("");
  const [newTime, setNewTime] = useState("10:00");

  const rangeBounds = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const start = new Date(year, month, 1);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(year, month + 1, 0);
    end.setDate(end.getDate() + (6 - end.getDay()));
    return { start, end };
  }, [cursorDate]);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const startIso = rangeBounds.start.toISOString().slice(0, 10);
      const endIso = rangeBounds.end.toISOString().slice(0, 10);
      const [plansRes, tasksRes] = await Promise.all([
        apiFetch<DailyPlan[]>(`/plans?start_date=${startIso}&end_date=${endIso}`),
        apiFetch<{ items: Task[] }>("/tasks?limit=200"),
      ]);
      setPlans(plansRes);
      setTasks(tasksRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load calendar");
    } finally {
      setLoading(false);
    }
  }, [rangeBounds]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  const daysList = useMemo(() => {
    if (viewMode === "week") {
      const base = new Date(selectedDay);
      const start = new Date(base);
      start.setDate(base.getDate() - base.getDay());
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d;
      });
    }
    const list: Date[] = [];
    const cur = new Date(rangeBounds.start);
    while (cur <= rangeBounds.end) {
      list.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return list;
  }, [viewMode, selectedDay, rangeBounds]);

  const handleAddEventOnDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const startDt = new Date(`${selectedDay}T${newTime}:00`);
    if (addKind === "task") {
      await apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          priority: 3,
          estimated_minutes: 45,
          deadline: startDt.toISOString(),
        }),
      });
    } else {
      const endDt = new Date(startDt.getTime() + 60 * 60000);
      await apiFetch(`/plans/${selectedDay}/items`, {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          item_type: "task",
          start_time: startDt.toISOString(),
          end_time: endDt.toISOString(),
        }),
      });
    }
    setNewTitle("");
    await loadCalendar();
  };

  if (loading) return <LoadingState label="Loading Calendar..." />;
  if (error) return <ErrorState message={error} onRetry={loadCalendar} />;

  const planMap = new Map(plans.map((p) => [p.plan_date, p]));
  const selectedPlan = planMap.get(selectedDay);
  const selectedDeadlines = tasks.filter((t) => t.deadline && t.deadline.slice(0, 10) === selectedDay);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <CalendarIcon className="w-6 h-6 text-[#6366F1]" /> Calendar
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            View tasks, deadlines, and scheduled events. Click any date to inspect or add activities.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            {(["month", "week"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                  viewMode === m ? "bg-[#6366F1] text-white" : "text-[var(--text-secondary)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-medium px-2 min-w-[110px] text-center">
            {cursorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </span>
          <button
            type="button"
            onClick={() => setCursorDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 tempo-card p-4">
          <div className="grid grid-cols-7 gap-1 mb-2 text-center text-[11px] font-mono text-[var(--text-muted)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {daysList.map((d) => {
              const iso = d.toISOString().slice(0, 10);
              const dayPlan = planMap.get(iso);
              const dayDeadlines = tasks.filter((t) => t.deadline && t.deadline.slice(0, 10) === iso);
              const isSelected = iso === selectedDay;
              const isCurrentMonth = d.getMonth() === cursorDate.getMonth();

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDay(iso)}
                  className={`min-h-[82px] p-2 rounded-lg border text-left flex flex-col justify-between cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#6366F1]/15 border-[#6366F1]"
                      : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#6366F1]/50"
                  } ${!isCurrentMonth && viewMode === "month" ? "opacity-45" : ""}`}
                >
                  <span className="text-xs font-mono font-medium">{d.getDate()}</span>
                  <div className="space-y-1 w-full">
                    {dayPlan && dayPlan.items.slice(0, 2).map((item) => (
                      <div key={item.id} className="text-[10px] px-1.5 py-0.5 rounded bg-[#6366F1]/20 text-[var(--text-primary)] truncate">
                        {item.title}
                      </div>
                    ))}
                    {dayDeadlines.slice(0, 1).map((dl) => (
                      <div key={dl.id} className="text-[10px] px-1.5 py-0.5 rounded bg-[#F59E0B]/20 text-[#F59E0B] truncate">
                        Due: {dl.title}
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Date Inspector & Quick Add */}
        <div className="lg:col-span-4 tempo-card p-5 space-y-4 h-fit">
          <div>
            <p className="text-xs font-mono text-[#6366F1]">{selectedDay}</p>
            <h2 className="text-base font-semibold mt-0.5">Day Details</h2>
          </div>

          <form onSubmit={handleAddEventOnDay} className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[var(--text-secondary)]">Add to {selectedDay}</p>
              <div className="inline-flex rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAddKind("activity")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    addKind === "activity" ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
                  }`}
                >
                  Activity
                </button>
                <button
                  type="button"
                  onClick={() => setAddKind("task")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    addKind === "task" ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
                  }`}
                >
                  Task
                </button>
              </div>
            </div>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={addKind === "task" ? "Task title with deadline" : "Scheduled activity title"}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            />
            <div className="flex gap-2">
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              />
              <button type="submit" className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#6366F1] text-white text-xs font-medium cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>

          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-xs font-semibold">Scheduled Events ({selectedPlan?.items.length || 0})</p>
            {selectedPlan?.items.map((item) => (
              <div key={item.id} className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs">
                <p className="font-medium">{item.title}</p>
                <p className="font-mono text-[11px] text-[var(--text-muted)]">
                  {new Date(item.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                  {new Date(item.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
            ))}
            <p className="text-xs font-semibold pt-2">Deadlines Due ({selectedDeadlines.length})</p>
            {selectedDeadlines.map((t) => (
              <div key={t.id} className="p-2.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs">
                {t.title}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
