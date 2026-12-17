"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Plus, Tag, X } from "lucide-react";
import type { Category, Task } from "@/lib/types";
import type { TaskPayload } from "@/lib/tasks-service";

interface TaskFormDrawerProps {
  open: boolean;
  editingTask: Task | null;
  categories: Category[];
  isStudent: boolean;
  onClose: () => void;
  onSubmit: (payload: TaskPayload, taskId?: string) => Promise<void>;
}

const DURATION_CHIPS = [15, 30, 45, 60, 90];

export function TaskFormDrawer({
  open,
  editingTask,
  categories,
  isStudent,
  onClose,
  onSubmit,
}: TaskFormDrawerProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [priority, setPriority] = useState<number>(3);
  const [status, setStatus] = useState<"todo" | "in_progress" | "completed">("todo");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(45);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    setTagInput("");

    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description || "");
      setCategoryId(editingTask.category_id || "");
      setPriority(editingTask.priority <= 2 ? 1 : editingTask.priority === 3 ? 3 : 4);
      setStatus(
        editingTask.status === "completed"
          ? "completed"
          : editingTask.status === "in_progress"
            ? "in_progress"
            : "todo"
      );
      setEstimatedMinutes(editingTask.estimated_minutes || 45);
      setTags(editingTask.tags || []);
      if (editingTask.deadline) {
        const d = new Date(editingTask.deadline);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        const hh = String(d.getHours()).padStart(2, "0");
        const mi = String(d.getMinutes()).padStart(2, "0");
        setDueDate(`${yyyy}-${mm}-${dd}`);
        setDueTime(`${hh}:${mi}`);
      } else {
        setDueDate("");
        setDueTime("");
      }
    } else {
      const defaultCat =
        categories.find((c) => c.name.toLowerCase() === (isStudent ? "assignment" : "work")) || categories[0];
      setTitle("");
      setDescription("");
      setCategoryId(defaultCat?.id || "");
      setPriority(3);
      setStatus("todo");
      setDueDate("");
      setDueTime("17:00");
      setEstimatedMinutes(45);
      setTags([]);
    }
  }, [open, editingTask, categories, isStudent]);

  if (!open) return null;

  const addTag = () => {
    const clean = tagInput.trim().toLowerCase().replace(/^#/, "");
    if (!clean || tags.includes(clean)) {
      setTagInput("");
      return;
    }
    setTags((prev) => [...prev, clean.slice(0, 32)]);
    setTagInput("");
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setValidationError("Task title is required.");
      return;
    }
    if (cleanTitle.length > 200) {
      setValidationError("Task title must be 200 characters or fewer.");
      return;
    }
    if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 5 || estimatedMinutes > 720) {
      setValidationError("Estimated duration must be between 5 and 720 minutes.");
      return;
    }
    if (!dueDate && dueTime && editingTask?.deadline) {
      // ignore orphaned time if user cleared date
    }

    let deadlineIso: string | null = null;
    if (dueDate) {
      const timeStr = dueTime || "17:00";
      const parsed = new Date(`${dueDate}T${timeStr}:00`);
      if (Number.isNaN(parsed.getTime())) {
        setValidationError("Please provide a valid due date and time.");
        return;
      }
      deadlineIso = parsed.toISOString();
    }

    setValidationError(null);
    setSaving(true);
    try {
      await onSubmit(
        {
          title: cleanTitle,
          description: description.trim() || null,
          category_id: categoryId || null,
          priority,
          status,
          estimated_minutes: Math.round(estimatedMinutes),
          deadline: deadlineIso,
          tags,
        },
        editingTask?.id
      );
      onClose();
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : "Failed to save task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="task-drawer-title">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 id="task-drawer-title" className="text-base font-semibold">
              {editingTask ? "Edit Task" : "Add New Task"}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isStudent
                ? "Track assignments, exams, study sessions, and deadlines."
                : "Capture deliverables, meetings, projects, and focus blocks."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} noValidate className="flex-1 overflow-y-auto p-6 space-y-5">
          {validationError && (
            <div className="p-3 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/35 text-xs text-[#E11D48] dark:text-[#F43F5E]">
              {validationError}
            </div>
          )}

          {/* Title */}
          <div>
            <label htmlFor="task-title-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Task title <span className="text-[#F43F5E]">*</span>
            </label>
            <input
              id="task-title-input"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={isStudent ? "e.g. Complete Algorithms Problem Set 4" : "e.g. Finalize Q2 Architecture Proposal"}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="task-desc-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Description
            </label>
            <textarea
              id="task-desc-input"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes, submission details, or subtasks..."
              className="w-full px-3.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>

          {/* Category & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="task-cat-select" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Category
              </label>
              <select
                id="task-cat-select"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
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
              <label htmlFor="task-status-select" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Status
              </label>
              <select
                id="task-status-select"
                value={status}
                onChange={(e) => setStatus(e.target.value as "todo" | "in_progress" | "completed")}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          {/* Priority */}
          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Priority</span>
            <div className="grid grid-cols-3 gap-2">
              {[
                { val: 4, label: "Low" },
                { val: 3, label: "Medium" },
                { val: 1, label: "High" },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => setPriority(p.val)}
                  className={`py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    priority === p.val
                      ? "bg-[var(--primary)] border-[var(--primary)] text-white"
                      : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Due Date & Due Time */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-due-date" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Due date
              </label>
              <input
                id="task-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="task-due-time" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Due time
              </label>
              <input
                id="task-due-time"
                type="time"
                value={dueTime}
                disabled={!dueDate}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono disabled:opacity-50"
              />
            </div>
          </div>

          {/* Estimated Duration */}
          <div>
            <label htmlFor="task-est-mins" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Estimated duration (minutes)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {DURATION_CHIPS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setEstimatedMinutes(m)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono cursor-pointer ${
                    estimatedMinutes === m
                      ? "bg-[var(--primary)]/15 border-[var(--primary)] text-[var(--primary)] font-semibold"
                      : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {m}m
                </button>
              ))}
              <input
                id="task-est-mins"
                type="number"
                min={5}
                max={720}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
          </div>

          {/* Tags */}
          <div>
            <label htmlFor="task-tag-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Tags
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="task-tag-input"
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder="Type tag & press Enter (e.g. midterm, sprint)"
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                />
              </div>
              <button
                type="button"
                onClick={addTag}
                className="px-3 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {tags.map((tg) => (
                  <span
                    key={tg}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] text-[11px]"
                  >
                    #{tg}
                    <button
                      type="button"
                      onClick={() => setTags((prev) => prev.filter((item) => item !== tg))}
                      className="hover:text-[#F43F5E] cursor-pointer"
                      aria-label={`Remove tag ${tg}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingTask ? "Save Changes" : "Create Task"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
