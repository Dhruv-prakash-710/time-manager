"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Clock, Edit3, Loader2, Tag, Trash2, X } from "lucide-react";
import type { Category, Task } from "@/lib/types";
import { getTaskPriorityMeta, getTaskStatusMeta, type TaskPayload } from "@/lib/tasks-service";
import { formatMinutes } from "@/lib/utils";

interface TaskDetailsDrawerProps {
  task: Task | null;
  categories: Category[];
  onClose: () => void;
  onUpdate: (taskId: string, payload: Partial<TaskPayload>) => Promise<void>;
  onRequestDelete: (task: Task) => void;
}

export function TaskDetailsDrawer({
  task,
  categories,
  onClose,
  onUpdate,
  onRequestDelete,
}: TaskDetailsDrawerProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [priority, setPriority] = useState(3);
  const [status, setStatus] = useState<"todo" | "in_progress" | "completed">("todo");
  const [estimatedMinutes, setEstimatedMinutes] = useState(45);
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!task) return;
    setEditing(false);
    setErr(null);
    setTitle(task.title);
    setDescription(task.description || "");
    setCategoryId(task.category_id || "");
    setPriority(task.priority <= 2 ? 1 : task.priority === 3 ? 3 : 4);
    setStatus(task.status === "completed" ? "completed" : task.status === "in_progress" ? "in_progress" : "todo");
    setEstimatedMinutes(task.estimated_minutes);
    if (task.deadline) {
      const d = new Date(task.deadline);
      setDueDate(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      );
      setDueTime(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
    } else {
      setDueDate("");
      setDueTime("");
    }
  }, [task]);

  if (!task) return null;

  const pMeta = getTaskPriorityMeta(task.priority);
  const sMeta = getTaskStatusMeta(task.status);
  const category = categories.find((c) => c.id === task.category_id);

  const handleSaveInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErr("Task title cannot be empty.");
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const deadlineIso = dueDate ? new Date(`${dueDate}T${dueTime || "17:00"}:00`).toISOString() : null;
      await onUpdate(task.id, {
        title: title.trim(),
        description: description.trim() || null,
        category_id: categoryId || null,
        priority,
        status,
        estimated_minutes: Math.max(5, Math.min(720, estimatedMinutes)),
        deadline: deadlineIso,
      });
      setEditing(false);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not update task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Task details">
      <div className="fixed inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Task Details
          </span>
          <div className="flex items-center gap-1.5">
            {!editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium hover:text-[var(--primary)] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => onRequestDelete(task)}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[#F43F5E] hover:bg-[#F43F5E]/10 cursor-pointer"
              aria-label="Delete task"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Close details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {err && (
            <div className="p-3 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/35 text-xs text-[#E11D48]">
              {err}
            </div>
          )}

          {editing ? (
            <form onSubmit={handleSaveInline} className="space-y-4">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "todo" | "in_progress" | "completed")}
                    className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value={1}>High</option>
                    <option value={3}>Medium</option>
                    <option value={4}>Low</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1">Duration (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={720}
                    value={estimatedMinutes}
                    onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
                />
                <input
                  type="time"
                  value={dueTime}
                  disabled={!dueDate}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono disabled:opacity-50"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save
                </button>
              </div>
            </form>
          ) : (
            <>
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${sMeta.badgeCls}`}>
                    {sMeta.label}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${pMeta.badgeCls}`}>
                    {pMeta.label} Priority
                  </span>
                  {category && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      {category.name}
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold leading-snug">{task.title}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed whitespace-pre-wrap">
                  {task.description || "No description provided."}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Due Date
                  </span>
                  <span className="font-mono font-medium">
                    {task.deadline ? new Date(task.deadline).toLocaleString() : "No due date"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Estimated Duration
                  </span>
                  <span className="font-mono font-medium">{formatMinutes(task.estimated_minutes)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Created</span>
                  <span className="font-mono text-[var(--text-muted)]">
                    {new Date(task.created_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-secondary)]">Last Updated</span>
                  <span className="font-mono text-[var(--text-muted)]">
                    {new Date(task.updated_at || task.created_at).toLocaleString()}
                  </span>
                </div>
                {task.completed_at && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Completed At</span>
                    <span className="font-mono text-[#059669] dark:text-[#10B981]">
                      {new Date(task.completed_at).toLocaleString()}
                    </span>
                  </div>
                )}
              </div>

              {task.tags && task.tags.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" /> Tags
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {task.tags.map((t) => (
                      <span
                        key={t}
                        className="px-2.5 py-0.5 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] text-[11px]"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
