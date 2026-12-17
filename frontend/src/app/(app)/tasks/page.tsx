"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Kanban,
  List,
  ListTodo,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { TaskDeleteModal } from "@/components/tasks/TaskDeleteModal";
import { TaskDetailsDrawer } from "@/components/tasks/TaskDetailsDrawer";
import { TaskFormDrawer } from "@/components/tasks/TaskFormDrawer";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import {
  createTaskRecord,
  deleteTaskRecord,
  fetchAllTasks,
  getTaskPriorityMeta,
  getTaskStatusMeta,
  isTaskDueToday,
  isTaskOverdue,
  isTaskUpcoming,
  sortCategoriesForRole,
  updateTaskRecord,
  type TaskPayload,
} from "@/lib/tasks-service";
import type { Category, Task } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

type QuickScope = "all" | "today" | "upcoming" | "overdue" | "completed" | "in_progress";
type SortOption = "newest" | "due_date" | "priority" | "alphabetical";

export default function TasksPage() {
  const { user } = useAuth();
  const isStudent = user?.profile.lifestyle_role === "student";

  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Views & Filters
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [scope, setScope] = useState<QuickScope>("all");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | "high" | "medium" | "low">("all");
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  // Drawers, Menus & Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [detailsTask, setDetailsTask] = useState<Task | null>(null);
  const [deletingTask, setDeletingTask] = useState<Task | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskList, catList] = await Promise.all([
        fetchAllTasks(),
        apiFetch<Category[]>("/categories"),
      ]);
      setTasks(taskList);
      setCategories(sortCategoriesForRole(catList, user?.profile.lifestyle_role));
      setDetailsTask((prev) => (prev ? taskList.find((x) => x.id === prev.id) || null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks.");
    } finally {
      setLoading(false);
    }
  }, [user?.profile.lifestyle_role]);

  useEffect(() => {
    loadData();
    const onUpdated = () => loadData();
    window.addEventListener("tempo:tasks-updated", onUpdated);
    return () => window.removeEventListener("tempo:tasks-updated", onUpdated);
  }, [loadData]);

  // Statistics computed strictly from real stored tasks
  const stats = useMemo(() => {
    const now = new Date();
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === "completed").length;
    const inProgress = tasks.filter((t) => t.status === "in_progress").length;
    const overdue = tasks.filter((t) => isTaskOverdue(t, now)).length;
    return { total, completed, inProgress, overdue };
  }, [tasks]);

  // Combined search, scope, category, priority & sort
  const filteredTasks = useMemo(() => {
    const now = new Date();
    const q = search.trim().toLowerCase();

    const list = tasks.filter((t) => {
      if (q) {
        const hay = `${t.title} ${t.description || ""} ${(t.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (scope === "today" && !isTaskDueToday(t, now)) return false;
      if (scope === "upcoming" && !isTaskUpcoming(t, now)) return false;
      if (scope === "overdue" && !isTaskOverdue(t, now)) return false;
      if (scope === "completed" && t.status !== "completed") return false;
      if (scope === "in_progress" && t.status !== "in_progress") return false;

      if (categoryFilter !== "all" && t.category_id !== categoryFilter) return false;
      if (priorityFilter !== "all" && getTaskPriorityMeta(t.priority).key !== priorityFilter) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "newest") {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === "due_date") {
        if (!a.deadline && !b.deadline) return a.priority - b.priority;
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
      }
      if (sortBy === "priority") {
        return a.priority - b.priority || new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      return a.title.localeCompare(b.title);
    });
  }, [tasks, search, scope, categoryFilter, priorityFilter, sortBy]);

  // Grouped sections for List View
  const groupedSections = useMemo(() => {
    const active = filteredTasks.filter((t) => t.status !== "completed" && t.status !== "cancelled");
    const completed = filteredTasks.filter((t) => t.status === "completed");
    return [
      { key: "active", label: `Active (${active.length})`, items: active },
      ...(completed.length > 0 ? [{ key: "completed", label: `Completed (${completed.length})`, items: completed }] : []),
    ].filter((s) => s.items.length > 0);
  }, [filteredTasks]);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const hasActiveFilters =
    scope !== "all" || search.trim() !== "" || categoryFilter !== "all" || priorityFilter !== "all";

  const clearFilters = () => {
    setScope("all");
    setSearch("");
    setCategoryFilter("all");
    setPriorityFilter("all");
  };

  const handleCreateOrUpdate = async (payload: TaskPayload, taskId?: string) => {
    if (taskId) {
      await updateTaskRecord(taskId, payload);
      showToast(`Updated "${payload.title}".`);
    } else {
      await createTaskRecord(payload);
      showToast(`Created "${payload.title}".`);
    }
    await loadData();
  };

  const handleDetailsUpdate = async (taskId: string, payload: Partial<TaskPayload>) => {
    await updateTaskRecord(taskId, payload);
    showToast("Task details updated.");
    await loadData();
  };

  const handleToggleComplete = async (task: Task) => {
    const nextStatus = task.status === "completed" ? "todo" : "completed";
    await updateTaskRecord(task.id, { status: nextStatus });
    showToast(nextStatus === "completed" ? `Completed "${task.title}".` : `Reopened "${task.title}".`);
    await loadData();
  };

  const handleStatusChange = async (task: Task, nextStatus: "todo" | "in_progress" | "completed") => {
    if (getTaskStatusMeta(task.status).boardColumn === nextStatus) return;
    await updateTaskRecord(task.id, { status: nextStatus });
    showToast(`Moved "${task.title}" to ${getTaskStatusMeta(nextStatus).label}.`);
    await loadData();
  };

  const handleConfirmDelete = async (task: Task) => {
    await deleteTaskRecord(task.id);
    setDeletingTask(null);
    if (detailsTask?.id === task.id) setDetailsTask(null);
    showToast(`Deleted "${task.title}".`);
    await loadData();
  };

  if (loading) return <LoadingState label="Loading My Tasks..." />;

  return (
    <div className="space-y-6" onClick={() => openMenuId && setOpenMenuId(null)}>
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Tasks</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Organize your work and stay on top of your priorities.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "list" ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
              }`}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                viewMode === "board" ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
              }`}
            >
              <Kanban className="w-3.5 h-3.5" /> Board
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingTask(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg tempo-cta text-xs font-medium shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#16A36A]" /> Add Task
          </button>
        </div>
      </div>

      {/* Success & Error Notifications */}
      {toast && (
        <div className="p-3 rounded-lg bg-[#10B981]/10 border border-[#10B981]/30 text-xs text-[#059669] dark:text-[#10B981] flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 cursor-pointer" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {error && <ErrorState message={error} onRetry={loadData} />}

      {/* 2. Four Compact Statistics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tempo-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Total Tasks</span>
            <ListTodo className="w-4 h-4 text-[var(--primary)]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1.5">{stats.total}</p>
        </div>
        <div className="tempo-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Completed</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1.5 text-[var(--success)]">{stats.completed}</p>
        </div>
        <div className="tempo-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">In Progress</span>
            <Clock className="w-4 h-4 text-[var(--secondary)]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1.5 text-[var(--secondary)]">
            {stats.inProgress}
          </p>
        </div>
        <div className="tempo-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Overdue</span>
            <AlertTriangle className="w-4 h-4 text-[var(--danger)]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1.5 text-[var(--danger)]">{stats.overdue}</p>
        </div>
      </div>

      {/* 3. Search, Scope Tabs & Filter Controls */}
      <div className="tempo-card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "All Tasks" },
            { id: "today", label: "Today" },
            { id: "upcoming", label: "Upcoming" },
            { id: "overdue", label: "Overdue" },
            { id: "in_progress", label: "In Progress" },
            { id: "completed", label: "Completed" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScope(tab.id as QuickScope)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                scope === tab.id
                  ? "tempo-cta"
                  : "bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title or description..."
              className="w-full pl-8 pr-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs cursor-pointer"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
            className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs cursor-pointer"
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </select>

          <select
            aria-label="Sort tasks"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs cursor-pointer"
          >
            <option value="newest">Sort: Newest</option>
            <option value="due_date">Sort: Due Date</option>
            <option value="priority">Sort: Priority</option>
            <option value="alphabetical">Sort: Alphabetical</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* 4. Empty States or Active Views */}
      {tasks.length === 0 ? (
        <EmptyState
          title="Your task list is clear. Add your first task and get started."
          description={
            isStudent
              ? "Add your assignments, readings, or upcoming exams to organize your week."
              : "Add your deliverables, meetings, or deep-work priorities to structure your day."
          }
          action={
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-medium cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Task
            </button>
          }
        />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          title="No tasks match your active filters"
          description="Try adjusting your search query, status tab, category, or priority filter."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear Filters
            </button>
          }
        />
      ) : viewMode === "list" ? (
        <div className="space-y-5">
          {groupedSections.map((section) => (
            <div key={section.key} className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] px-1">
                {section.label}
              </h2>
              <div className="tempo-card divide-y divide-[var(--border-subtle)]">
                {section.items.map((t) => {
                  const p = getTaskPriorityMeta(t.priority);
                  const st = getTaskStatusMeta(t.status);
                  const cat = t.category_id ? catMap.get(t.category_id) : undefined;
                  const isDone = t.status === "completed";
                  const overdue = isTaskOverdue(t);

                  return (
                    <div
                      key={t.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:bg-[var(--bg-canvas)]/60 ${
                        isDone ? "opacity-80" : ""
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleComplete(t)}
                          className="mt-0.5 shrink-0 cursor-pointer"
                          aria-label={isDone ? `Mark ${t.title} incomplete` : `Mark ${t.title} complete`}
                          title={isDone ? "Mark incomplete" : "Mark complete"}
                        >
                          {isDone ? (
                            <CheckCircle2 className="w-4 h-4 text-[var(--success)]" />
                          ) : (
                            <Circle className="w-4 h-4 text-[var(--text-muted)] hover:text-[var(--primary)]" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDetailsTask(t)}
                          className="min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <p
                            className={`text-sm font-medium truncate group-hover:text-[var(--primary)] transition-colors ${
                              isDone ? "line-through text-[var(--text-secondary)]" : "text-[var(--text-primary)]"
                            }`}
                          >
                            {t.title}
                          </p>
                          {t.description && (
                            <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{t.description}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px]">
                            {cat && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                                {cat.name}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-full font-medium ${p.badgeCls}`}>{p.label}</span>
                            <span className={`px-2 py-0.5 rounded-full font-medium ${st.badgeCls}`}>{st.label}</span>
                            <span className="font-mono text-[var(--text-muted)]">{formatMinutes(t.estimated_minutes)}</span>
                            {t.deadline && (
                              <span
                                className={`font-mono ${
                                  overdue ? "text-[#E11D48] dark:text-[#F43F5E] font-semibold" : "text-[var(--text-secondary)]"
                                }`}
                              >
                                {overdue ? "Overdue: " : "Due: "}
                                {new Date(t.deadline).toLocaleDateString()}
                              </span>
                            )}
                            {t.tags?.slice(0, 3).map((tg) => (
                              <span key={tg} className="text-[var(--primary)] font-mono">
                                #{tg}
                              </span>
                            ))}
                          </div>
                        </button>
                      </div>

                      {/* More Actions Menu */}
                      <div className="relative shrink-0 self-end sm:self-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((cur) => (cur === t.id ? null : t.id))}
                          className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] cursor-pointer"
                          aria-label={`More actions for ${t.title}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {openMenuId === t.id && (
                          <div className="absolute right-0 mt-1 w-44 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-1 z-30">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setEditingTask(t);
                                setFormOpen(true);
                              }}
                              className="w-full px-3 py-2 text-left text-xs hover:bg-[var(--bg-surface-elevated)] flex items-center gap-2 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                handleToggleComplete(t);
                              }}
                              className="w-full px-3 py-2 text-left text-xs hover:bg-[var(--bg-surface-elevated)] flex items-center gap-2 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isDone ? "Mark incomplete" : "Mark complete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDeletingTask(t);
                              }}
                              className="w-full px-3 py-2 text-left text-xs text-[#E11D48] dark:text-[#F43F5E] hover:bg-[#F43F5E]/10 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Board View: To Do | In Progress | Completed */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              { col: "todo", title: "To Do" },
              { col: "in_progress", title: "In Progress" },
              { col: "completed", title: "Completed" },
            ] as const
          ).map((column) => {
            const colTasks = filteredTasks.filter((t) => getTaskStatusMeta(t.status).boardColumn === column.col);
            return (
              <div
                key={column.col}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (!draggingId) return;
                  const found = tasks.find((x) => x.id === draggingId);
                  setDraggingId(null);
                  if (found) handleStatusChange(found, column.col);
                }}
                className="tempo-card p-4 space-y-3 min-h-[340px]"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    {column.title}
                  </h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[var(--bg-surface-elevated)]">
                    {colTasks.length}
                  </span>
                </div>

                {colTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                    Drop a task here or change status
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((t) => {
                      const p = getTaskPriorityMeta(t.priority);
                      const cat = t.category_id ? catMap.get(t.category_id) : undefined;
                      return (
                        <div
                          key={t.id}
                          draggable
                          onDragStart={() => setDraggingId(t.id)}
                          className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--primary)]/40 space-y-2.5 cursor-grab active:cursor-grabbing"
                        >
                          <button
                            type="button"
                            onClick={() => setDetailsTask(t)}
                            className="w-full text-left cursor-pointer"
                          >
                            <p
                              className={`text-sm font-medium leading-snug ${
                                t.status === "completed" ? "line-through text-[var(--text-secondary)]" : ""
                              }`}
                            >
                              {t.title}
                            </p>
                          </button>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className={`px-2 py-0.5 rounded-full font-medium ${p.badgeCls}`}>{p.label}</span>
                            {cat && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                                {cat.name}
                              </span>
                            )}
                            <span className="font-mono text-[var(--text-muted)]">{formatMinutes(t.estimated_minutes)}</span>
                          </div>

                          <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-subtle)]">
                            <select
                              aria-label={`Move ${t.title} status`}
                              value={column.col}
                              onChange={(e) =>
                                handleStatusChange(t, e.target.value as "todo" | "in_progress" | "completed")
                              }
                              className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] cursor-pointer"
                            >
                              <option value="todo">To Do</option>
                              <option value="in_progress">In Progress</option>
                              <option value="completed">Completed</option>
                            </select>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTask(t);
                                  setFormOpen(true);
                                }}
                                className="p-1 text-[var(--text-muted)] hover:text-[var(--primary)] cursor-pointer"
                                aria-label={`Edit ${t.title}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingTask(t)}
                                className="p-1 text-[var(--text-muted)] hover:text-[#F43F5E] cursor-pointer"
                                aria-label={`Delete ${t.title}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Drawers & Confirmation Modal */}
      <TaskFormDrawer
        open={formOpen}
        editingTask={editingTask}
        categories={categories}
        isStudent={isStudent}
        onClose={() => setFormOpen(false)}
        onSubmit={handleCreateOrUpdate}
      />

      <TaskDetailsDrawer
        task={detailsTask}
        categories={categories}
        onClose={() => setDetailsTask(null)}
        onUpdate={handleDetailsUpdate}
        onRequestDelete={(task) => setDeletingTask(task)}
      />

      <TaskDeleteModal
        task={deletingTask}
        onCancel={() => setDeletingTask(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
