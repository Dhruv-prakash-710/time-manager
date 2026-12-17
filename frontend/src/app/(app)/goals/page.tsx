"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, Kanban, List, Plus, Target, Trash2 } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import type { Goal, Task } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

export default function GoalsPage() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [view, setView] = useState<"list" | "board" | "timeline">("list");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Goal form
  const [goalTitle, setGoalTitle] = useState("");
  const [goalTargetDate, setGoalTargetDate] = useState("");
  const [goalHoursWeek, setGoalHoursWeek] = useState(6);
  const [milestoneTitle, setMilestoneTitle] = useState("");

  // Create Task form
  const [taskTitle, setTaskTitle] = useState("");
  const [taskGoalId, setTaskGoalId] = useState("");
  const [taskPriority, setTaskPriority] = useState(2);
  const [taskEstMins, setTaskEstMins] = useState(45);
  const [taskDeadline, setTaskDeadline] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gRes, tRes] = await Promise.all([
        apiFetch<Goal[]>("/goals"),
        apiFetch<{ items: Task[] }>("/tasks?limit=150"),
      ]);
      setGoals(gRes);
      setTasks(tRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load goals & projects");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    await apiFetch("/goals", {
      method: "POST",
      body: JSON.stringify({
        title: goalTitle.trim(),
        target_date: goalTargetDate || null,
        target_hours_per_week: goalHoursWeek,
        milestones: milestoneTitle.trim() ? [{ title: milestoneTitle.trim(), sort_order: 0 }] : [],
      }),
    });
    setGoalTitle("");
    setMilestoneTitle("");
    await loadAll();
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await apiFetch("/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: taskTitle.trim(),
        goal_id: taskGoalId || null,
        priority: taskPriority,
        estimated_minutes: taskEstMins,
        deadline: taskDeadline ? new Date(taskDeadline).toISOString() : null,
      }),
    });
    setTaskTitle("");
    await loadAll();
  };

  const toggleMilestone = async (goalId: string, msId: string) => {
    await apiFetch(`/goals/${goalId}/milestones/${msId}/toggle`, { method: "POST" });
    await loadAll();
  };

  const updateTaskStatus = async (taskId: string, status: Task["status"]) => {
    await apiFetch(`/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status }) });
    await loadAll();
  };

  const deleteGoal = async (goalId: string) => {
    await apiFetch(`/goals/${goalId}`, { method: "DELETE" });
    await loadAll();
  };

  if (loading) return <LoadingState label="Loading Goals & Projects..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Goals &amp; Projects</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Break high-level goals into milestones and executable tasks, tracking real invested time.
          </p>
        </div>
        <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          {[
            { id: "list", label: "List", icon: List },
            { id: "board", label: "Board", icon: Kanban },
            { id: "timeline", label: "Timeline", icon: Target },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id as "list" | "board" | "timeline")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                  view === v.id ? "bg-[#6366F1] text-white" : "text-[var(--text-secondary)]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadAll} />}

      {/* Creation Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreateGoal} className="tempo-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#6366F1]" /> New Goal
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Goal title"
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            />
            <input
              type="number"
              min={1}
              max={60}
              value={goalHoursWeek}
              onChange={(e) => setGoalHoursWeek(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              title="Target hours/week"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={milestoneTitle}
              onChange={(e) => setMilestoneTitle(e.target.value)}
              placeholder="First milestone (optional)"
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            />
            <input
              type="date"
              value={goalTargetDate}
              onChange={(e) => setGoalTargetDate(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#6366F1] text-white text-xs font-medium cursor-pointer">
            Create Goal
          </button>
        </form>

        <form onSubmit={handleCreateTask} className="tempo-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#38BDF8]" /> New Task
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title"
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            />
            <select
              value={taskGoalId}
              onChange={(e) => setTaskGoalId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            >
              <option value="">No linked goal</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>{g.title}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
            >
              <option value={1}>P1 Critical</option>
              <option value={2}>P2 High</option>
              <option value={3}>P3 Medium</option>
              <option value={4}>P4 Low</option>
            </select>
            <input
              type="number"
              min={5}
              max={480}
              value={taskEstMins}
              onChange={(e) => setTaskEstMins(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              placeholder="Est mins"
            />
            <input
              type="datetime-local"
              value={taskDeadline}
              onChange={(e) => setTaskDeadline(e.target.value)}
              className="px-2 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#38BDF8] text-[#0B1220] text-xs font-semibold cursor-pointer">
            Add Task
          </button>
        </form>
      </div>

      {/* Views */}
      {view === "list" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <h2 className="text-sm font-semibold">Active Goals ({goals.length})</h2>
            {goals.length === 0 ? (
              <EmptyState title="No goals yet" description="Create your first goal above to connect tasks and measure invested hours." />
            ) : (
              goals.map((g) => (
                <div key={g.id} className="tempo-card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold">{g.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] font-mono mt-0.5">
                        {g.progress_pct}% complete • {formatMinutes(g.invested_minutes_this_week)} this week / {g.target_hours_per_week}h target
                      </p>
                    </div>
                    <button type="button" onClick={() => deleteGoal(g.id)} className="text-[var(--text-muted)] hover:text-[#F43F5E] cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                    <div className="h-full bg-[#10B981]" style={{ width: `${Math.min(100, g.progress_pct)}%` }} />
                  </div>
                  {g.milestones.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {g.milestones.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMilestone(g.id, m.id)}
                          className="w-full flex items-center gap-2 text-left text-xs py-1 cursor-pointer"
                        >
                          {m.is_completed ? (
                            <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                          ) : (
                            <Circle className="w-4 h-4 text-[var(--text-muted)]" />
                          )}
                          <span className={m.is_completed ? "line-through text-[var(--text-muted)]" : ""}>{m.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Tasks ({tasks.length})</h2>
            {tasks.length === 0 ? (
              <EmptyState title="No tasks yet" description="Add tasks above to start building your execution pipeline." />
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="tempo-card p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`text-sm font-medium truncate ${t.status === "completed" ? "line-through text-[var(--text-muted)]" : ""}`}>
                      {t.title}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                      P{t.priority} • Est {formatMinutes(t.estimated_minutes)} • Actual {formatMinutes(t.actual_minutes)}
                      {t.deadline ? ` • Due ${new Date(t.deadline).toLocaleDateString()}` : ""}
                    </p>
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) => updateTaskStatus(t.id, e.target.value as Task["status"])}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value="todo">To Do</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="deferred">Deferred</option>
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {view === "board" && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {(["todo", "scheduled", "in_progress", "completed"] as const).map((col) => (
            <div key={col} className="tempo-card p-4 space-y-3">
              <h3 className="text-xs font-mono uppercase tracking-wider text-[#38BDF8]">
                {col.replace("_", " ")} ({tasks.filter((t) => t.status === col).length})
              </h3>
              <div className="space-y-2">
                {tasks
                  .filter((t) => t.status === col)
                  .map((t) => (
                    <div key={t.id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                      <p className="text-xs font-semibold">{t.title}</p>
                      <p className="text-[10px] font-mono text-[var(--text-muted)]">P{t.priority} • {formatMinutes(t.estimated_minutes)}</p>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {view === "timeline" && (
        <div className="tempo-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Goal &amp; Deadline Timeline</h2>
          {goals.length === 0 ? (
            <EmptyState title="No goal milestones" description="Add goals with target dates to view your roadmap." />
          ) : (
            goals.map((g) => (
              <div key={g.id} className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{g.title}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Target date: {g.target_date || "Unscheduled"} • {g.linked_task_count} linked tasks
                  </p>
                </div>
                <span className="text-xs font-mono text-[#10B981]">{g.progress_pct}%</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
