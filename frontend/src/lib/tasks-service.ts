import { apiFetch } from "@/lib/api-client";
import type { Category, Task } from "@/lib/types";

export interface TaskPayload {
  title: string;
  description?: string | null;
  category_id?: string | null;
  priority: number; // 1=High, 3=Medium, 4=Low
  status: "todo" | "in_progress" | "completed" | "scheduled" | "deferred" | "cancelled";
  estimated_minutes: number;
  deadline?: string | null;
  tags?: string[];
}

export async function fetchAllTasks(): Promise<Task[]> {
  const res = await apiFetch<{ items: Task[] }>("/tasks?limit=300&sort_by=created_at");
  return res.items;
}

export async function createTaskRecord(payload: TaskPayload): Promise<Task> {
  return apiFetch<Task>("/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateTaskRecord(taskId: string, payload: Partial<TaskPayload>): Promise<Task> {
  return apiFetch<Task>(`/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteTaskRecord(taskId: string): Promise<void> {
  await apiFetch<void>(`/tasks/${taskId}`, { method: "DELETE" });
}

export function getTaskPriorityMeta(priority: number): {
  key: "high" | "medium" | "low";
  label: "High" | "Medium" | "Low";
  badgeCls: string;
} {
  if (priority <= 2) {
    return {
      key: "high",
      label: "High",
      badgeCls: "bg-[#F43F5E]/12 text-[#E11D48] dark:text-[#F43F5E] border border-[#F43F5E]/25",
    };
  }
  if (priority === 3) {
    return {
      key: "medium",
      label: "Medium",
      badgeCls: "bg-[#F59E0B]/12 text-[#D97706] dark:text-[#F59E0B] border border-[#F59E0B]/25",
    };
  }
  return {
    key: "low",
    label: "Low",
    badgeCls: "bg-[#10B981]/12 text-[#059669] dark:text-[#10B981] border border-[#10B981]/25",
  };
}

export function getTaskStatusMeta(status: Task["status"]): {
  boardColumn: "todo" | "in_progress" | "completed";
  label: string;
  badgeCls: string;
} {
  if (status === "completed") {
    return {
      boardColumn: "completed",
      label: "Completed",
      badgeCls: "bg-[#10B981]/12 text-[#059669] dark:text-[#10B981] border border-[#10B981]/25",
    };
  }
  if (status === "in_progress") {
    return {
      boardColumn: "in_progress",
      label: "In Progress",
      badgeCls: "bg-[#0EA5E9]/12 text-[#0284C7] dark:text-[#38BDF8] border border-[#0EA5E9]/25",
    };
  }
  return {
    boardColumn: "todo",
    label: "To Do",
    badgeCls: "bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]",
  };
}

export function isTaskOverdue(task: Task, now = new Date()): boolean {
  if (!task.deadline || task.status === "completed" || task.status === "cancelled") return false;
  return new Date(task.deadline).getTime() < now.getTime();
}

export function isTaskDueToday(task: Task, now = new Date()): boolean {
  if (!task.deadline) return false;
  const d = new Date(task.deadline);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function isTaskUpcoming(task: Task, now = new Date()): boolean {
  if (!task.deadline || task.status === "completed" || task.status === "cancelled") return false;
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  return new Date(task.deadline).getTime() > endOfToday.getTime();
}

export function sortCategoriesForRole(categories: Category[], role?: string): Category[] {
  const preferredOrder =
    role === "student"
      ? ["Assignment", "Study", "Project", "Personal", "Meeting", "Work", "Other"]
      : ["Work", "Meeting", "Project", "Personal", "Study", "Assignment", "Other"];

  return [...categories].sort((a, b) => {
    const idxA = preferredOrder.findIndex((p) => p.toLowerCase() === a.name.toLowerCase());
    const idxB = preferredOrder.findIndex((p) => p.toLowerCase() === b.name.toLowerCase());
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.name.localeCompare(b.name);
  });
}
