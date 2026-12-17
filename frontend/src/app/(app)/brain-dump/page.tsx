"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Loader2,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { EmptyState } from "@/components/ui/StateViews";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import { sortCategoriesForRole } from "@/lib/tasks-service";
import type { BrainDumpExtractedItem, Category } from "@/lib/types";

interface EditableBrainItem extends BrainDumpExtractedItem {
  selected: boolean;
}

const STUDENT_EXAMPLES = [
  "Need to finish Linear Algebra homework by tomorrow (45m). Also email Prof. Lee about lab partner, study 2 hours for biology quiz on Friday, and buy notebook.",
  "Prepare slides for capstone group meeting today 30m; review lecture 6 notes tonight; pay library fine.",
];

const PRO_EXAMPLES = [
  "Urgent: send Q4 budget deck before Friday (60m). Schedule 1:1 with Sarah tomorrow 30m, review PR #142 today, and book dentist appointment next week.",
  "Draft client onboarding checklist 45m; reply to Alex about API keys 15m; plan sprint retrospective for Monday.",
];

export default function BrainDumpPage() {
  const { user } = useAuth();
  const isStudent = user?.profile.lifestyle_role === "student";

  const [rawText, setRawText] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<EditableBrainItem[]>([]);
  const [extractSource, setExtractSource] = useState<string | null>(null);
  const [geminiConnected, setGeminiConnected] = useState<boolean>(false);

  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    tasks: number;
    planItems: number;
    planDate: string;
  } | null>(null);

  useEffect(() => {
    apiFetch<Category[]>("/categories")
      .then((cats) => setCategories(sortCategoriesForRole(cats, user?.profile.lifestyle_role)))
      .catch(() => {});
  }, [user?.profile.lifestyle_role]);

  const handleExtract = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccessInfo(null);
    const trimmed = rawText.trim();
    if (trimmed.length < 3) {
      setError("Write a few thoughts, reminders, or tasks first so TEMPO can organize them.");
      return;
    }

    setExtracting(true);
    try {
      const res = await apiFetch<{
        source: string;
        gemini_connected: boolean;
        items: BrainDumpExtractedItem[];
      }>("/ai/brain-dump/extract", {
        method: "POST",
        body: JSON.stringify({ raw_text: trimmed }),
      });

      setExtractSource(res.source);
      setGeminiConnected(res.gemini_connected);
      setItems(
        res.items.map((item) => ({
          ...item,
          selected: true,
        }))
      );
      if (res.items.length === 0) {
        setError("No clear actionable items found. Try adding verbs or deadlines, or add an item manually below.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze your brain dump.");
    } finally {
      setExtracting(false);
    }
  };

  const updateItem = (tempId: string, patch: Partial<EditableBrainItem>) => {
    setItems((prev) => prev.map((it) => (it.temp_id === tempId ? { ...it, ...patch } : it)));
  };

  const removeItem = (tempId: string) => {
    setItems((prev) => prev.filter((it) => it.temp_id !== tempId));
  };

  const addBlankRow = () => {
    const defaultCat = categories[0];
    setItems((prev) => [
      ...prev,
      {
        temp_id: `manual-${Date.now()}`,
        title: "",
        description: null,
        priority: 3,
        category_id: defaultCat?.id || null,
        category_name: defaultCat?.name || "Other",
        suggested_deadline: null,
        estimated_minutes: 30,
        save_to_tasks: true,
        save_to_planner: false,
        reason: "Added manually during review",
        selected: true,
      },
    ]);
  };

  const selectedItems = items.filter((i) => i.selected && i.title.trim() && (i.save_to_tasks || i.save_to_planner));

  const handleConfirmSave = async () => {
    setError(null);
    if (selectedItems.length === 0) {
      setError("Select at least one valid item with a title and destination (My Tasks or My Planner).");
      return;
    }

    setSaving(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const res = await apiFetch<{
        created_tasks_count: number;
        added_plan_items_count: number;
        plan_date: string;
      }>("/ai/brain-dump/commit", {
        method: "POST",
        body: JSON.stringify({
          plan_date: todayIso,
          items: selectedItems.map((it) => ({
            title: it.title.trim(),
            description: it.description || null,
            priority: it.priority,
            category_id: it.category_id || null,
            suggested_deadline: it.suggested_deadline || null,
            estimated_minutes: it.estimated_minutes,
            save_to_tasks: it.save_to_tasks,
            save_to_planner: it.save_to_planner,
          })),
        }),
      });

      setSuccessInfo({
        tasks: res.created_tasks_count,
        planItems: res.added_plan_items_count,
        planDate: res.plan_date,
      });
      setItems([]);
      setRawText("");
      setExtractSource(null);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("tempo:tasks-updated"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save confirmed items.");
    } finally {
      setSaving(false);
    }
  };

  const examples = isStudent ? STUDENT_EXAMPLES : PRO_EXAMPLES;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#7C3AED]/12 text-[#7C3AED] inline-flex items-center justify-center">
                <NotebookPen className="w-4 h-4" />
              </span>
              Brain Dump
            </h1>
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24]">
              Review before saving
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Dump unstructured thoughts, reminders, and deadlines — TEMPO extracts actionable tasks for you to review and confirm.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium hover:border-[var(--primary)]/40"
          >
            <CheckSquare className="w-3.5 h-3.5 text-[var(--primary)]" /> My Tasks
          </Link>
          <Link
            href="/planner"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium hover:border-[var(--primary)]/40"
          >
            <CalendarClock className="w-3.5 h-3.5 text-[var(--primary)]" /> My Planner
          </Link>
        </div>
      </div>

      {error && (
        <div className="tempo-card p-3.5 border-[#E45B66]/40 bg-[#E45B66]/10 text-xs text-[#E45B66] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {successInfo && (
        <div className="tempo-card p-4 border-[#16A36A]/40 bg-[#16A36A]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#16A36A] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Saved {successInfo.tasks} task(s) to My Tasks
              {successInfo.planItems > 0 ? ` and ${successInfo.planItems} block(s) to My Planner (${successInfo.planDate})` : ""}.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/tasks"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16A36A] text-white text-xs font-medium"
            >
              Open My Tasks <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            {successInfo.planItems > 0 && (
              <Link
                href="/planner"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium"
              >
                View Planner
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Capture Box */}
      <form onSubmit={handleExtract} className="tempo-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <label htmlFor="brain-dump-input" className="text-sm font-semibold">
            What&apos;s on your mind?
          </label>
          <span className="text-[11px] text-[var(--text-muted)]">
            Nothing is saved automatically until you confirm below.
          </span>
        </div>

        <textarea
          id="brain-dump-input"
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            isStudent
              ? "e.g., Finish calculus problem set by tomorrow 45m, email TA about lab report, study 1.5h for Friday midterm..."
              : "e.g., Urgent send Q4 proposal before Friday 60m, follow up with marketing today 15m, review sprint backlog..."
          }
          className="w-full px-4 py-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm leading-relaxed focus:outline-none focus:border-[var(--primary)] resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--text-muted)]">Try an example:</span>
            {examples.map((ex, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setRawText(ex)}
                className="text-[11px] px-2.5 py-1 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--primary)]/50 hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                Example {idx + 1}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {rawText && (
              <button
                type="button"
                onClick={() => setRawText("")}
                className="px-3 py-2 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={extracting || rawText.trim().length < 3}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg tempo-cta text-xs font-medium shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-[#F59E0B]" />}
              {extracting ? "Extracting Tasks..." : "Extract Actionable Tasks"}
            </button>
          </div>
        </div>
      </form>

      {/* Review & Confirmation Panel */}
      {items.length > 0 ? (
        <div className="tempo-card p-5 space-y-4 border-[var(--primary)]/35">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">Review Extracted Items ({items.length})</h2>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
                  {extractSource === "gemini" && geminiConnected ? "Gemini AI" : "Smart Fallback"}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Edit titles, categories, priorities, deadlines, or choose whether to place items in today&apos;s Planner.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const allSelected = items.every((i) => i.selected);
                  setItems((prev) => prev.map((i) => ({ ...i, selected: !allSelected })));
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
              >
                {items.every((i) => i.selected) ? "Deselect All" : "Select All"}
              </button>
              <button
                type="button"
                onClick={addBlankRow}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Row
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.temp_id}
                className={`p-4 rounded-xl border transition-colors ${
                  item.selected
                    ? "bg-[var(--bg-canvas)] border-[var(--border-subtle)]"
                    : "bg-[var(--bg-canvas)]/50 border-[var(--border-subtle)] opacity-60"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.title || "task"}`}
                    checked={item.selected}
                    onChange={(e) => updateItem(item.temp_id, { selected: e.target.checked })}
                    className="mt-2 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                  />
                  <div className="flex-1 space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => updateItem(item.temp_id, { title: e.target.value })}
                        placeholder="Task title..."
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm font-medium focus:outline-none focus:border-[var(--primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => removeItem(item.temp_id)}
                        className="self-start sm:self-center p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[#E45B66] hover:bg-[#E45B66]/10 cursor-pointer"
                        aria-label="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">Category</label>
                        <select
                          value={item.category_id || ""}
                          onChange={(e) => updateItem(item.temp_id, { category_id: e.target.value || null })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                        >
                          <option value="">Uncategorized</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">Priority</label>
                        <select
                          value={item.priority}
                          onChange={(e) => updateItem(item.temp_id, { priority: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                        >
                          <option value={1}>High</option>
                          <option value={3}>Medium</option>
                          <option value={4}>Low</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">Est. Minutes</label>
                        <input
                          type="number"
                          min={5}
                          max={480}
                          value={item.estimated_minutes}
                          onChange={(e) =>
                            updateItem(item.temp_id, { estimated_minutes: Math.max(5, Number(e.target.value) || 15) })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-[var(--text-muted)] mb-1">Deadline</label>
                        <input
                          type="date"
                          value={item.suggested_deadline || ""}
                          onChange={(e) => updateItem(item.temp_id, { suggested_deadline: e.target.value || null })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-[var(--text-secondary)]">{item.reason}</p>
                      <div className="flex items-center gap-3 text-xs">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.save_to_tasks}
                            onChange={(e) => updateItem(item.temp_id, { save_to_tasks: e.target.checked })}
                            className="accent-[#635BFF]"
                          />
                          <span>My Tasks</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.save_to_planner}
                            onChange={(e) => updateItem(item.temp_id, { save_to_planner: e.target.checked })}
                            className="accent-[#635BFF]"
                          />
                          <span>Today&apos;s Planner</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setExtractSource(null);
              }}
              className="px-4 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
            >
              Discard Draft
            </button>
            <button
              type="button"
              onClick={handleConfirmSave}
              disabled={saving || selectedItems.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#16A36A] hover:bg-[#138A58] text-white text-xs font-medium disabled:opacity-50 cursor-pointer transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Confirm &amp; Save ({selectedItems.length})
            </button>
          </div>
        </div>
      ) : (
        !extracting &&
        !successInfo && (
          <EmptyState
            title="Clear your head in seconds"
            description="Paste messy class notes, Slack reminders, or to-dos above. TEMPO extracts tasks with priorities, categories, and deadlines for your approval."
          />
        )
      )}
    </div>
  );
}
