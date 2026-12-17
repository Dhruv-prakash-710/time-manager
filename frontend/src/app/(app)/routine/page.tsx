"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity as ActivityIcon, Brain, Check, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import type { Activity, Category, RoutinePattern, Task } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

export default function RoutinePage() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [patterns, setPatterns] = useState<RoutinePattern[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [consistency, setConsistency] = useState<number | null>(null);
  const [analysisMessage, setAnalysisMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [startLocal, setStartLocal] = useState(() => {
    const d = new Date(Date.now() - 45 * 60000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [endLocal, setEndLocal] = useState(() => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [mood, setMood] = useState(4);
  const [energy, setEnergy] = useState(4);
  const [completionStatus, setCompletionStatus] = useState<"completed" | "partial" | "interrupted">("completed");
  const [interruptions, setInterruptions] = useState(0);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [actRes, patRes, catRes, taskRes] = await Promise.all([
        apiFetch<{ items: Activity[] }>("/activities?limit=50"),
        apiFetch<{ patterns: RoutinePattern[] }>("/routine/patterns"),
        apiFetch<Category[]>("/categories"),
        apiFetch<{ items: Task[] }>("/tasks?limit=100"),
      ]);
      setActivities(actRes.items);
      setPatterns(patRes.patterns);
      setCategories(catRes);
      setTasks(taskRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load routine data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch("/activities", {
        method: "POST",
        body: JSON.stringify({
          title,
          category_id: categoryId || null,
          task_id: taskId || null,
          start_time: new Date(startLocal).toISOString(),
          end_time: new Date(endLocal).toISOString(),
          notes: notes || null,
          mood_score: mood,
          energy_score: energy,
          completion_status: completionStatus,
          interruption_count: interruptions,
          tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        }),
      });
      setTitle("");
      setNotes("");
      setTags("");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save activity");
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiFetch<{
        sufficient_data: boolean;
        routine_consistency_score: number | null;
        patterns: RoutinePattern[];
        message: string;
      }>("/routine/analyze?period_days=30", { method: "POST" });
      setPatterns(res.patterns);
      setConsistency(res.routine_consistency_score);
      setAnalysisMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Routine analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFeedback = async (id: string, action: "dismiss" | "correct" | "helpful") => {
    try {
      await apiFetch(`/routine/patterns/${id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Feedback submission failed");
    }
  };

  const handleDeleteActivity = async (id: string) => {
    await apiFetch(`/activities/${id}`, { method: "DELETE" });
    await loadAll();
  };

  if (loading) return <LoadingState label="Loading My Routine & Intelligence Engine..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Routine &amp; Activity Intelligence</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Manually record activities to teach TEMPO your authentic rhythms, duration bias, and peak energy windows.
          </p>
        </div>
        <button
          type="button"
          onClick={handleAnalyze}
          disabled={analyzing}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
        >
          {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Run Routine Analysis
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={loadAll} />}

      {analysisMessage && (
        <div className="tempo-card p-4 border-[#38BDF8]/40 bg-[#38BDF8]/5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>{analysisMessage}</span>
          {consistency !== null && (
            <span className="font-mono font-semibold text-[#10B981]">
              Routine Consistency Score: {consistency}%
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Log Activity Form */}
        <form onSubmit={handleLogActivity} className="lg:col-span-5 tempo-card p-5 space-y-4 h-fit">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#38BDF8]" /> Record Activity
          </h2>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Activity Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Deep Work: Backend APIs"
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Linked Task</label>
              <select
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="">None</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Start Time</label>
              <input
                type="datetime-local"
                required
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">End Time</label>
              <input
                type="datetime-local"
                required
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Status</label>
              <select
                value={completionStatus}
                onChange={(e) => setCompletionStatus(e.target.value as "completed" | "partial" | "interrupted")}
                className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="completed">Completed</option>
                <option value="partial">Partial</option>
                <option value="interrupted">Interrupted</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Mood (1–5)</label>
              <input type="number" min={1} max={5} value={mood} onChange={(e) => setMood(Number(e.target.value))} className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono" />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Energy (1–5)</label>
              <input type="number" min={1} max={5} value={energy} onChange={(e) => setEnergy(Number(e.target.value))} className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Interruptions</label>
              <input type="number" min={0} max={50} value={interruptions} onChange={(e) => setInterruptions(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Tags (comma-separated)</label>
              <input type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="coding, focus" className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional context or blockers..." className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs" />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-lg bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {saving ? "Recording..." : "Save Activity Record"}
          </button>
        </form>

        {/* Discovered Routine Patterns + Activity Log */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Brain className="w-4 h-4 text-[#6366F1]" /> Discovered Routine Patterns
            </h2>
            {patterns.length === 0 ? (
              <EmptyState
                title="No routine patterns computed yet"
                description="Log at least 3 activities and click Run Routine Analysis. TEMPO never invents patterns without statistical evidence."
              />
            ) : (
              patterns.map((p) => (
                <div key={p.id} className="tempo-card p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#6366F1]/15 text-[#38BDF8]">
                        {p.pattern_type.replace("_", " ")}
                      </span>
                      <h3 className="text-sm font-semibold mt-1.5">{p.title}</h3>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleFeedback(p.id, "helpful")}
                        title="Confirm pattern"
                        className="p-1.5 rounded-md hover:bg-[#10B981]/15 text-[#10B981] cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFeedback(p.id, "dismiss")}
                        title="Dismiss inaccurate pattern"
                        className="p-1.5 rounded-md hover:bg-[#F43F5E]/15 text-[#F43F5E] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">{p.description}</p>
                  <div className="flex flex-wrap gap-3 text-[11px] font-mono text-[var(--text-muted)]">
                    <span>Confidence: {Math.round(p.confidence * 100)}%</span>
                    <span>Sample size: n={p.sample_size}</span>
                    <span>Window: {p.observation_period_days}d</span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="tempo-card p-5 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ActivityIcon className="w-4 h-4 text-[#14B8A6]" /> Historical Activity Log ({activities.length})
            </h2>
            {activities.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No activities logged yet.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {activities.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: a.category_color || "#38BDF8" }} />
                        <p className="text-sm font-medium truncate">{a.title}</p>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] font-mono mt-0.5">
                        {new Date(a.start_time).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} •{" "}
                        {formatMinutes(a.duration_minutes)} • {a.completion_status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteActivity(a.id)}
                      className="p-1.5 rounded hover:bg-[#F43F5E]/15 text-[var(--text-muted)] hover:text-[#F43F5E] cursor-pointer"
                      aria-label={`Delete ${a.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
