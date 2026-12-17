"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Battery,
  BatteryCharging,
  BatteryFull,
  Calendar,
  CheckCircle2,
  Circle,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Wand2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import type {
  DailyPlan,
  EnergySuggestion,
  PlanItem,
  PlanRecoveryPreview,
  Task,
} from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

export default function PlannerPage() {
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [viewMode, setViewMode] = useState<"daily" | "weekly">("daily");
  const [plan, setPlan] = useState<DailyPlan | null>(null);
  const [weekPlans, setWeekPlans] = useState<DailyPlan[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragTask, setDragTask] = useState<Task | null>(null);

  // Add / Edit block modal
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [editingItem, setEditingItem] = useState<PlanItem | null>(null);
  const [blockTitle, setBlockTitle] = useState("");
  const [blockTaskId, setBlockTaskId] = useState("");
  const [blockStart, setBlockStart] = useState("09:00");
  const [blockEnd, setBlockEnd] = useState("10:00");

  // Smart Energy Planner state
  const [energyLevel, setEnergyLevel] = useState<"low" | "medium" | "high">("medium");
  const [energyAvailMins, setEnergyAvailMins] = useState<string>("");
  const [energySuggestions, setEnergySuggestions] = useState<EnergySuggestion[]>([]);
  const [energyWindowMins, setEnergyWindowMins] = useState<number | null>(null);
  const [energyLoading, setEnergyLoading] = useState(false);
  const [addingSuggestionId, setAddingSuggestionId] = useState<string | null>(null);

  // Plan Recovery state
  const [recoveryPreview, setRecoveryPreview] = useState<PlanRecoveryPreview | null>(null);
  const [selectedRecoveryIds, setSelectedRecoveryIds] = useState<Record<string, boolean>>({});
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryApplying, setRecoveryApplying] = useState(false);

  const loadPlanner = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = new Date(selectedDate);
      const start = new Date(d);
      start.setDate(d.getDate() - d.getDay());
      const end = new Date(start);
      end.setDate(start.getDate() + 6);

      const [planRes, weekRes, taskRes] = await Promise.all([
        apiFetch<DailyPlan>(`/plans/${selectedDate}`),
        apiFetch<DailyPlan[]>(`/plans?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}`),
        apiFetch<{ items: Task[] }>("/tasks?limit=100"),
      ]);
      setPlan(planRes);
      setWeekPlans(weekRes);
      setTasks(taskRes.items.filter((t) => t.status !== "completed" && t.status !== "cancelled"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Planner");
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadPlanner();
    setRecoveryPreview(null);
  }, [loadPlanner]);

  const openAddBlock = (hour?: number) => {
    setEditingItem(null);
    setBlockTitle("");
    setBlockTaskId("");
    const h = hour !== undefined ? String(hour).padStart(2, "0") : "09";
    const hEnd = hour !== undefined ? String(Math.min(23, hour + 1)).padStart(2, "0") : "10";
    setBlockStart(`${h}:00`);
    setBlockEnd(`${hEnd}:00`);
    setShowBlockForm(true);
  };

  const openEditBlock = (item: PlanItem) => {
    setEditingItem(item);
    setBlockTitle(item.title);
    setBlockTaskId(item.task_id || "");
    const s = new Date(item.start_time);
    const e = new Date(item.end_time);
    setBlockStart(`${String(s.getHours()).padStart(2, "0")}:${String(s.getMinutes()).padStart(2, "0")}`);
    setBlockEnd(`${String(e.getHours()).padStart(2, "0")}:${String(e.getMinutes()).padStart(2, "0")}`);
    setShowBlockForm(true);
  };

  const saveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTitle.trim()) return;
    const sDt = new Date(`${selectedDate}T${blockStart}:00`);
    const eDt = new Date(`${selectedDate}T${blockEnd}:00`);
    if (eDt <= sDt) {
      setError("End time must be after start time.");
      return;
    }
    if (editingItem) {
      await apiFetch(`/plans/items/${editingItem.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: blockTitle.trim(),
          start_time: sDt.toISOString(),
          end_time: eDt.toISOString(),
        }),
      });
    } else {
      await apiFetch(`/plans/${selectedDate}/items`, {
        method: "POST",
        body: JSON.stringify({
          title: blockTitle.trim(),
          task_id: blockTaskId || null,
          item_type: "task",
          start_time: sDt.toISOString(),
          end_time: eDt.toISOString(),
        }),
      });
    }
    setShowBlockForm(false);
    await loadPlanner();
  };

  const toggleItemComplete = async (item: PlanItem) => {
    const next = item.status === "completed" ? "planned" : "completed";
    await apiFetch(`/plans/items/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    await loadPlanner();
  };

  const markItemMissed = async (item: PlanItem) => {
    const next = item.status === "missed" ? "planned" : "missed";
    await apiFetch(`/plans/items/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    await loadPlanner();
  };

  const shiftBlock = async (item: PlanItem, deltaMinutes: number) => {
    const s = new Date(new Date(item.start_time).getTime() + deltaMinutes * 60000);
    const e = new Date(new Date(item.end_time).getTime() + deltaMinutes * 60000);
    await apiFetch(`/plans/items/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ start_time: s.toISOString(), end_time: e.toISOString() }),
    });
    await loadPlanner();
  };

  const handleDropOnHour = async (hour: number) => {
    if (!dragTask) return;
    const startDt = new Date(`${selectedDate}T${String(hour).padStart(2, "0")}:00:00`);
    const endDt = new Date(startDt.getTime() + dragTask.estimated_minutes * 60000);
    await apiFetch(`/plans/${selectedDate}/items`, {
      method: "POST",
      body: JSON.stringify({
        task_id: dragTask.id,
        category_id: dragTask.category_id,
        title: dragTask.title,
        item_type: "task",
        start_time: startDt.toISOString(),
        end_time: endDt.toISOString(),
      }),
    });
    setDragTask(null);
    await loadPlanner();
  };

  const handleAutoSchedule = async () => {
    setGenerating(true);
    setNotice(null);
    try {
      await apiFetch("/plans/generate", {
        method: "POST",
        body: JSON.stringify({ plan_date: selectedDate, include_breaks: true, respect_preferences: true }),
      });
      setNotice("Generated optimized schedule for your open tasks.");
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate schedule");
    } finally {
      setGenerating(false);
    }
  };

  const deleteItem = async (id: string) => {
    await apiFetch(`/plans/items/${id}`, { method: "DELETE" });
    await loadPlanner();
  };

  // Smart Energy Planner handlers
  const handleEnergySuggest = async (level = energyLevel) => {
    setEnergyLevel(level);
    setEnergyLoading(true);
    setError(null);
    try {
      const parsedMins = energyAvailMins.trim() ? Number(energyAvailMins) : null;
      const res = await apiFetch<{
        available_minutes: number;
        suggestions: EnergySuggestion[];
      }>("/plans/energy-suggest", {
        method: "POST",
        body: JSON.stringify({
          energy_level: level,
          plan_date: selectedDate,
          available_minutes: parsedMins && parsedMins >= 15 ? parsedMins : null,
        }),
      });
      setEnergySuggestions(res.suggestions);
      setEnergyWindowMins(res.available_minutes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load energy suggestions.");
    } finally {
      setEnergyLoading(false);
    }
  };

  const addEnergySuggestionToPlan = async (sug: EnergySuggestion) => {
    setAddingSuggestionId(sug.task_id);
    setError(null);
    try {
      const startDt = sug.suggested_start
        ? new Date(sug.suggested_start)
        : new Date(`${selectedDate}T09:00:00`);
      const endDt = sug.suggested_end
        ? new Date(sug.suggested_end)
        : new Date(startDt.getTime() + sug.estimated_minutes * 60000);

      await apiFetch(`/plans/${selectedDate}/items`, {
        method: "POST",
        body: JSON.stringify({
          task_id: sug.task_id,
          category_id: sug.category_id || null,
          title: sug.title,
          item_type: "task",
          start_time: startDt.toISOString(),
          end_time: endDt.toISOString(),
          rationale: `Smart Energy (${energyLevel}): ${sug.reason}`,
        }),
      });
      setNotice(`Scheduled "${sug.title}" for ${startDt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`);
      setEnergySuggestions((prev) => prev.filter((x) => x.task_id !== sug.task_id));
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add task to planner.");
    } finally {
      setAddingSuggestionId(null);
    }
  };

  // Plan Recovery handlers
  const handlePreviewRecovery = async () => {
    setRecoveryLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<PlanRecoveryPreview>("/plans/recovery/preview", {
        method: "POST",
        body: JSON.stringify({ plan_date: selectedDate }),
      });
      setRecoveryPreview(res);
      const defaults: Record<string, boolean> = {};
      for (const m of res.moves) {
        defaults[m.plan_item_id] = true;
      }
      setSelectedRecoveryIds(defaults);
      if (res.moves.length === 0) {
        setNotice(res.summary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate recovery plan.");
    } finally {
      setRecoveryLoading(false);
    }
  };

  const handleApplyRecovery = async () => {
    if (!recoveryPreview) return;
    const confirmedMoves = recoveryPreview.moves.filter((m) => selectedRecoveryIds[m.plan_item_id]);
    if (confirmedMoves.length === 0) {
      setError("Select at least one proposed move or click Keep Current Schedule.");
      return;
    }
    setRecoveryApplying(true);
    setError(null);
    try {
      const res = await apiFetch<{ applied_moves: number }>("/plans/recovery/apply", {
        method: "POST",
        body: JSON.stringify({
          recommendation_id: recoveryPreview.recommendation_id || null,
          moves: confirmedMoves.map((m) => ({
            plan_item_id: m.plan_item_id,
            target_date: m.target_date,
            proposed_start: m.proposed_start,
            proposed_end: m.proposed_end,
            why: m.why,
          })),
        }),
      });
      setNotice(`Recovered ${res.applied_moves} block(s) into open slots without touching existing commitments.`);
      setRecoveryPreview(null);
      await loadPlanner();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply recovery plan.");
    } finally {
      setRecoveryApplying(false);
    }
  };

  const handleDiscardRecovery = async () => {
    if (recoveryPreview?.recommendation_id) {
      await apiFetch(`/plans/recommendations/${recoveryPreview.recommendation_id}/decide?approve=false`, {
        method: "POST",
      }).catch(() => {});
    }
    setRecoveryPreview(null);
    setNotice("Kept your current schedule untouched.");
  };

  if (loading) return <LoadingState label="Loading Planner..." />;

  const hours = Array.from({ length: 15 }, (_, idx) => idx + 7); // 07:00 .. 21:00
  const nowMs = Date.now();
  const recoverableBlocks = (plan?.items || []).filter(
    (item) =>
      item.item_type === "task" &&
      !item.is_locked &&
      (item.status === "missed" ||
        ((item.status === "planned" || item.status === "rescheduled") && new Date(item.end_time).getTime() < nowMs))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Planner</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Schedule blocks, match tasks to your current energy, and recover missed plans safely.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            {(["daily", "weekly"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                  viewMode === m ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
          />
          <button
            type="button"
            onClick={() => openAddBlock()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Block
          </button>
          <button
            type="button"
            onClick={handleAutoSchedule}
            disabled={generating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg tempo-cta text-xs font-medium cursor-pointer"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5 text-[#F59E0B]" />}
            Auto-Plan
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={loadPlanner} />}
      {notice && (
        <div className="tempo-card p-3 border-[#16A36A]/40 bg-[#16A36A]/10 text-xs text-[#16A36A] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Plan Recovery Alert Banner when missed/past-due blocks exist */}
      {recoverableBlocks.length > 0 && !recoveryPreview && (
        <div className="tempo-card p-4 border-[#E9A23B]/45 bg-[#E9A23B]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <RefreshCw className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {recoverableBlocks.length} missed or unfinished block(s) detected on {selectedDate}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Generate a revised recovery schedule using remaining open time — nothing changes until you review and approve.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handlePreviewRecovery}
            disabled={recoveryLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E9A23B] hover:bg-[#D9912A] text-[#172033] text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
          >
            {recoveryLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Recover My Plan
          </button>
        </div>
      )}

      {/* Plan Recovery Preview Diff */}
      {recoveryPreview && recoveryPreview.moves.length > 0 && (
        <div className="tempo-card p-5 space-y-4 border-[var(--primary)]/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--primary)]">
                Plan Recovery Preview — Approval Required
              </span>
              <h2 className="text-base font-semibold mt-0.5">{recoveryPreview.summary}</h2>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Remaining free time today: {formatMinutes(recoveryPreview.remaining_available_minutes_today)} • Existing commitments stay locked.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {recoveryPreview.moves.map((m) => {
              const checked = !!selectedRecoveryIds[m.plan_item_id];
              return (
                <label
                  key={m.plan_item_id}
                  className={`p-3.5 rounded-xl border flex items-start gap-3 cursor-pointer transition-colors ${
                    checked ? "bg-[var(--bg-canvas)] border-[var(--primary)]/30" : "bg-[var(--bg-canvas)]/50 border-[var(--border-subtle)] opacity-60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedRecoveryIds((prev) => ({ ...prev, [m.plan_item_id]: e.target.checked }))
                    }
                    className="mt-1 h-4 w-4 accent-[#635BFF]"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{m.title}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          m.fits_today
                            ? "bg-[#16A36A]/15 text-[#16A36A]"
                            : "bg-[#E9A23B]/15 text-[#D97706]"
                        }`}
                      >
                        {m.fits_today ? "Fits Today" : `Moves to ${m.target_date}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--text-secondary)]">
                      <span className="line-through text-[var(--text-muted)]">
                        {new Date(m.previous_start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[var(--primary)]" />
                      <span className="font-semibold text-[var(--primary)]">
                        {m.target_date} •{" "}
                        {new Date(m.proposed_start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                        {new Date(m.proposed_end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span>({formatMinutes(m.duration_minutes)})</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">{m.why}</p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={handleDiscardRecovery}
              className="px-4 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
            >
              Keep Current Schedule
            </button>
            <button
              type="button"
              onClick={handleApplyRecovery}
              disabled={recoveryApplying}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16A36A] hover:bg-[#138A58] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {recoveryApplying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Apply Selected Changes
            </button>
          </div>
        </div>
      )}

      {showBlockForm && (
        <form onSubmit={saveBlock} className="tempo-card p-5 space-y-3 border-[var(--primary)]/40">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{editingItem ? "Edit Schedule Block" : "Add Schedule Block"}</h2>
            <button type="button" onClick={() => setShowBlockForm(false)} className="text-[var(--text-muted)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              type="text"
              required
              value={blockTitle}
              onChange={(e) => setBlockTitle(e.target.value)}
              placeholder="Activity title (e.g. Study Linear Algebra)"
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            {!editingItem && (
              <select
                aria-label="Link to existing task"
                value={blockTaskId}
                onChange={(e) => {
                  const tid = e.target.value;
                  setBlockTaskId(tid);
                  const found = tasks.find((t) => t.id === tid);
                  if (found && !blockTitle.trim()) setBlockTitle(found.title);
                }}
                className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="">Link Task (optional)</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}
            <input type="time" value={blockStart} onChange={(e) => setBlockStart(e.target.value)} className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono" />
            <input type="time" value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowBlockForm(false)} className="px-3 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-[#635BFF] text-white text-xs font-medium cursor-pointer">
              Save Block
            </button>
          </div>
        </form>
      )}

      {viewMode === "daily" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Smart Energy Planner + Draggable Pending Tasks */}
          <div className="lg:col-span-4 space-y-5">
            {/* Smart Energy Planner */}
            <div className="tempo-card p-5 space-y-3.5 border-[var(--primary)]/25">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-[var(--primary)]" /> Smart Energy Planner
                </h2>
                {energyWindowMins !== null && (
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                    {formatMinutes(energyWindowMins)} open
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Match open tasks to your current energy level, deadlines, and available time.
              </p>

              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { key: "low", label: "Low", icon: Battery, activeCls: "bg-[#0D9488]/12 border-[#0D9488]/40 text-[#0F766E] dark:text-[#2DD4BF]" },
                  { key: "medium", label: "Medium", icon: BatteryCharging, activeCls: "bg-[#D97706]/12 border-[#D97706]/40 text-[#B45309] dark:text-[#FBBF24]" },
                  { key: "high", label: "High", icon: BatteryFull, activeCls: "bg-[#E05A47]/12 border-[#E05A47]/40 text-[#C84736] dark:text-[#F08A7B]" },
                ] as const).map((opt) => {
                  const Icon = opt.icon;
                  const active = energyLevel === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleEnergySuggest(opt.key)}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                        active
                          ? opt.activeCls
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={15}
                  max={720}
                  value={energyAvailMins}
                  onChange={(e) => setEnergyAvailMins(e.target.value)}
                  placeholder="Available mins (auto)"
                  aria-label="Available minutes override"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => handleEnergySuggest(energyLevel)}
                  disabled={energyLoading}
                  className="px-3 py-1.5 rounded-lg tempo-cta text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {energyLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Suggest"}
                </button>
              </div>

              {energySuggestions.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {energySuggestions.map((s) => (
                    <div key={s.task_id} className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{s.title}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                              {s.energy_match_label}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              {formatMinutes(s.estimated_minutes)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => addEnergySuggestionToPlan(s)}
                          disabled={addingSuggestionId === s.task_id}
                          className="px-2.5 py-1 rounded-lg bg-[#16A36A] hover:bg-[#138A58] text-white text-[11px] font-medium shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {addingSuggestionId === s.task_id ? "Adding..." : "Add to Planner"}
                        </button>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{s.reason}</p>
                      {s.suggested_start && (
                        <p className="text-[10px] font-mono text-[var(--text-muted)]">
                          Open slot:{" "}
                          {new Date(s.suggested_start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                !energyLoading && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Pick your energy level above to see ranked task recommendations.
                  </p>
                )
              )}
            </div>

            {/* Draggable Tasks */}
            <div className="tempo-card p-5 space-y-3 h-fit">
              <h2 className="text-sm font-semibold">Pending Tasks (Drag to Timeline)</h2>
              {tasks.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No open tasks. Create tasks in My Tasks.</p>
              ) : (
                <div className="space-y-2">
                  {tasks.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDragTask(t)}
                      className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-grab hover:border-[var(--primary)]"
                    >
                      <p className="text-xs font-medium truncate">{t.title}</p>
                      <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">{formatMinutes(t.estimated_minutes)}</p>
                    </div>
                  ))}
                </div>
              )}

              {plan && plan.conflicts.length > 0 && (
                <div className="p-3 rounded-lg bg-[#E45B66]/10 border border-[#E45B66]/40 space-y-1">
                  <p className="text-xs font-semibold text-[#E45B66] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Schedule Conflict Detected
                  </p>
                  {plan.conflicts.map((c, idx) => (
                    <p key={idx} className="text-[11px] text-[var(--text-secondary)]">
                      &ldquo;{c.item_a}&rdquo; overlaps &ldquo;{c.item_b}&rdquo; ({c.overlap_minutes}m)
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Hourly Timeline */}
          <div className="lg:col-span-8 tempo-card p-5 space-y-2 h-fit">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold">Visual Timeline — {selectedDate}</h2>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-[var(--text-secondary)]">
                  Total Planned: {formatMinutes(plan?.total_planned_minutes || 0)}
                </span>
                <button
                  type="button"
                  onClick={handlePreviewRecovery}
                  disabled={recoveryLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--primary)]/40 text-[11px] font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3 text-[var(--primary)]" /> Check Recovery
                </button>
              </div>
            </div>
            {hours.map((hr) => {
              const slotItems = (plan?.items || []).filter((i) => new Date(i.start_time).getHours() === hr);
              return (
                <div
                  key={hr}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnHour(hr)}
                  className="min-h-[48px] p-2 rounded-lg border border-dashed border-[var(--border-subtle)] hover:border-[var(--primary)]/60 flex items-start gap-3"
                >
                  <button
                    type="button"
                    onClick={() => openAddBlock(hr)}
                    className="text-xs font-mono text-[var(--text-muted)] hover:text-[var(--primary)] w-12 shrink-0 pt-1 text-left cursor-pointer"
                    title="Click to add block at this hour"
                  >
                    {String(hr).padStart(2, "0")}:00
                  </button>
                  <div className="flex-1 space-y-1.5">
                    {slotItems.map((item) => (
                      <div
                        key={item.id}
                        className={`p-2.5 rounded-lg border border-l-[3px] flex items-center justify-between gap-2 ${
                          item.status === "missed"
                            ? "bg-[#E45B66]/8 border-[#E45B66]/35 border-l-[#E11D48]"
                            : item.item_type === "fixed_commitment"
                              ? "bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] border-l-[#57534E]"
                              : item.item_type === "break"
                                ? "bg-[#16A36A]/8 border-[#16A36A]/25 border-l-[#16A36A]"
                                : "bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] border-l-[#0D9488]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleItemComplete(item)}
                            className="shrink-0 cursor-pointer"
                            aria-label={`Mark ${item.title} complete`}
                          >
                            {item.status === "completed" ? (
                              <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                            ) : (
                              <Circle className="w-4 h-4 text-[var(--text-muted)] hover:text-[var(--primary)]" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className={`text-xs font-semibold truncate ${item.status === "completed" ? "line-through text-[var(--text-muted)]" : ""}`}>
                                {item.title}
                              </p>
                              {item.status === "missed" && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#E45B66]/15 text-[#E45B66]">
                                  Missed
                                </span>
                              )}
                              {item.status === "rescheduled" && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#E9A23B]/15 text-[#D97706]">
                                  Recovered
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                              {new Date(item.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                              {new Date(item.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.item_type === "task" && item.status !== "completed" && (
                            <button
                              type="button"
                              onClick={() => markItemMissed(item)}
                              className={`p-1 cursor-pointer ${
                                item.status === "missed" ? "text-[#E45B66]" : "text-[var(--text-muted)] hover:text-[#E9A23B]"
                              }`}
                              title={item.status === "missed" ? "Unmark missed" : "Mark as missed"}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button type="button" onClick={() => shiftBlock(item, -30)} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer" title="Move 30m earlier">
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => shiftBlock(item, 30)} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer" title="Move 30m later">
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => openEditBlock(item)} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer" title="Edit block">
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => deleteItem(item.id)} className="p-1 text-[var(--text-muted)] hover:text-[#E45B66] cursor-pointer" title="Delete block">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="tempo-card p-5">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--primary)]" /> Weekly Schedule View
          </h2>
          {weekPlans.length === 0 ? (
            <EmptyState title="No weekly schedule blocks yet" description="Select a day and add schedule blocks or run Auto-Plan." />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {weekPlans.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => {
                    setSelectedDate(wp.plan_date);
                    setViewMode("daily");
                  }}
                  className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-left hover:border-[var(--primary)] cursor-pointer"
                >
                  <p className="text-xs font-mono text-[var(--primary)]">{wp.plan_date}</p>
                  <p className="text-sm font-semibold mt-1">{wp.items.length} block(s)</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{formatMinutes(wp.total_planned_minutes)}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
