import {
  createDefaultCategories,
  createDefaultPreferences,
  loadStandaloneDB,
  saveStandaloneDB,
  uid,
  type StandaloneDB,
  type StandaloneHabit,
  type StandaloneUserRecord,
} from "@/lib/standalone-seed";
import type {
  DailyPlan,
  Habit,
  MomentumPillar,
  MomentumScoreData,
  PlanItem,
  Task,
} from "@/lib/types";

export class StandaloneHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function parseJsonBody(body?: BodyInit | null): Record<string, unknown> {
  if (!body || typeof body !== "string") return {};
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isoDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function recalculatePlan(plan: DailyPlan): DailyPlan {
  const ordered = [...plan.items].sort(
    (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
  );
  const conflicts: Array<{ item_a: string; item_b: string; overlap_minutes: number }> = [];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const aEnd = new Date(ordered[i].end_time).getTime();
      const bStart = new Date(ordered[j].start_time).getTime();
      const bEnd = new Date(ordered[j].end_time).getTime();
      if (bStart >= aEnd) break;
      const overlap = Math.floor((Math.min(aEnd, bEnd) - bStart) / 60000);
      if (overlap > 0) {
        conflicts.push({ item_a: ordered[i].title, item_b: ordered[j].title, overlap_minutes: overlap });
      }
    }
  }
  const totalMins = ordered
    .filter((i) => i.item_type === "task" || i.item_type === "fixed_commitment")
    .reduce((acc, i) => acc + Math.max(0, Math.round((new Date(i.end_time).getTime() - new Date(i.start_time).getTime()) / 60000)), 0);

  plan.items = ordered;
  plan.total_planned_minutes = totalMins;
  plan.conflicts = conflicts;
  plan.feasibility_score = Math.max(0.1, Number((1 - Math.min(0.5, conflicts.length * 0.15)).toFixed(2)));
  return plan;
}

function getOrCreatePlan(user: StandaloneUserRecord, planDate: string): DailyPlan {
  let plan = user.plans.find((p) => p.plan_date === planDate);
  if (!plan) {
    plan = {
      id: uid("plan"),
      plan_date: planDate,
      total_planned_minutes: 0,
      feasibility_score: 1.0,
      status: "active",
      conflicts: [],
      items: [],
    };
    user.plans.push(plan);
  }
  return recalculatePlan(plan);
}

function serializeHabit(h: StandaloneHabit): Habit {
  const today = new Date();
  const todayStr = isoDay(today);
  const doneSet = new Set(h.completion_dates);
  const weekly: Array<{ date: string; completed: boolean }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(today.getTime() - offset * 86400000);
    const ds = isoDay(d);
    weekly.push({ date: ds, completed: doneSet.has(ds) });
  }
  let streak = 0;
  for (let offset = 0; offset < 60; offset++) {
    const d = new Date(today.getTime() - offset * 86400000);
    const ds = isoDay(d);
    if (doneSet.has(ds)) streak++;
    else if (offset > 0) break;
  }
  const last7 = weekly.filter((w) => w.completed).length;
  return {
    id: h.id,
    title: h.title,
    description: h.description || null,
    category_id: h.category_id || null,
    frequency: h.frequency,
    target_days_per_week: h.target_days_per_week,
    color: h.color,
    is_active: h.is_active,
    completed_today: doneSet.has(todayStr),
    current_streak: streak,
    best_streak: Math.max(streak, last7),
    weekly_completions: weekly,
    completed_last_7_days: last7,
    weekly_consistency_pct: Math.min(100, Number(((last7 / Math.max(1, h.target_days_per_week)) * 100).toFixed(1))),
    total_completions: h.completion_dates.length,
  };
}

function computeMomentum(user: StandaloneUserRecord, targetDateStr?: string): MomentumScoreData {
  const baseDate = targetDateStr ? new Date(`${targetDateStr}T12:00:00`) : new Date();
  const focusTarget = Math.min(60, Math.max(25, Math.round((user.profile.daily_available_hours || 6) * 10)));
  const anyHist =
    user.tasks.some((t) => t.status === "completed") ||
    user.focus_sessions.some((f) => f.status === "completed") ||
    user.habits.some((h) => h.completion_dates.length > 0) ||
    user.activities.length > 0 ||
    user.plans.length > 0;

  const dayResults = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(baseDate.getTime() - offset * 86400000);
    const ds = isoDay(d);
    const dayLabel = d.toLocaleDateString(undefined, { weekday: "short" });
    const plan = user.plans.find((p) => p.plan_date === ds);
    const taskPlanItems = (plan?.items || []).filter((i) => i.item_type === "task");

    const completedTasksD = user.tasks.filter(
      (t) => t.status === "completed" && t.completed_at && t.completed_at.slice(0, 10) === ds
    ).length;
    const dueOrPlannedIds = new Set<string>();
    for (const t of user.tasks) {
      if (t.deadline && t.deadline.slice(0, 10) === ds) dueOrPlannedIds.add(t.id);
    }
    for (const pi of taskPlanItems) {
      if (pi.task_id) dueOrPlannedIds.add(pi.task_id);
    }

    const focusMinsD = user.focus_sessions
      .filter((f) => f.status === "completed" && f.started_at.slice(0, 10) === ds)
      .reduce((acc, f) => acc + f.actual_minutes, 0);
    const loggedActsD = user.activities.filter((a) => a.start_time.slice(0, 10) === ds).length;

    const weekStartMs = d.getTime() - 6 * 86400000;
    let habitsDone = 0;
    let habitsExpected = 0;
    for (const h of user.habits.filter((hb) => hb.is_active)) {
      const doneOnD = h.completion_dates.includes(ds);
      const weekCnt = h.completion_dates.filter((cd) => {
        const ms = new Date(`${cd}T12:00:00`).getTime();
        return ms >= weekStartMs && ms <= d.getTime();
      }).length;
      if (doneOnD) {
        habitsDone++;
        habitsExpected++;
      } else if (weekCnt < h.target_days_per_week) {
        habitsExpected++;
      }
    }

    const completedBlocks = taskPlanItems.filter((i) => i.status === "completed").length;

    const taskApp = dueOrPlannedIds.size > 0 || completedTasksD > 0;
    const taskRatio =
      dueOrPlannedIds.size > 0 ? Math.min(1, completedTasksD / dueOrPlannedIds.size) : completedTasksD > 0 ? 1 : 0;

    const focusApp = focusMinsD > 0 || taskPlanItems.length > 0;
    const focusRatio = focusMinsD > 0 ? Math.min(1, focusMinsD / focusTarget) : 0;

    const habitApp = habitsExpected > 0;
    const habitRatio = habitsExpected > 0 ? Math.min(1, habitsDone / habitsExpected) : 0;

    const planApp = taskPlanItems.length > 0 || loggedActsD > 0;
    const planRatio = taskPlanItems.length > 0 ? Math.min(1, completedBlocks / taskPlanItems.length) : loggedActsD > 0 ? 1 : 0;

    const pillars: MomentumPillar[] = [
      {
        key: "tasks",
        label: "Task Completion",
        max_points: 30,
        earned_points: taskApp ? Number((30 * taskRatio).toFixed(1)) : 0,
        applicable: taskApp,
        pct: taskApp ? Number((taskRatio * 100).toFixed(1)) : null,
        value_label:
          dueOrPlannedIds.size > 0
            ? `${completedTasksD} / ${dueOrPlannedIds.size} due or planned`
            : completedTasksD > 0
              ? `${completedTasksD} completed`
              : "No tasks scheduled",
        explanation: "Completed tasks vs tasks due or scheduled for the day.",
      },
      {
        key: "focus",
        label: "Focus Sessions",
        max_points: 25,
        earned_points: focusApp ? Number((25 * focusRatio).toFixed(1)) : 0,
        applicable: focusApp,
        pct: focusApp ? Number((focusRatio * 100).toFixed(1)) : null,
        value_label: focusApp ? `${focusMinsD}m / ${focusTarget}m` : "Rest / unscheduled",
        explanation: `Focus minutes toward a ${focusTarget}m daily goal.`,
      },
      {
        key: "habits",
        label: "Habit Consistency",
        max_points: 25,
        earned_points: habitApp ? Number((25 * habitRatio).toFixed(1)) : 0,
        applicable: habitApp,
        pct: habitApp ? Number((habitRatio * 100).toFixed(1)) : null,
        value_label: habitApp ? `${habitsDone} / ${habitsExpected} due` : user.habits.length ? "Weekly target met" : "No habits set",
        explanation: "Active habits completed today (weekly rest days respected).",
      },
      {
        key: "plan_adherence",
        label: "Planned vs Completed",
        max_points: 20,
        earned_points: planApp ? Number((20 * planRatio).toFixed(1)) : 0,
        applicable: planApp,
        pct: planApp ? Number((planRatio * 100).toFixed(1)) : null,
        value_label:
          taskPlanItems.length > 0
            ? `${completedBlocks} / ${taskPlanItems.length} blocks`
            : loggedActsD > 0
              ? `${loggedActsD} logged`
              : "No blocks planned",
        explanation: "Scheduled planner blocks marked completed.",
      },
    ];

    const appWeight = pillars.filter((p) => p.applicable).reduce((acc, p) => acc + p.max_points, 0);
    const hasActions = completedTasksD > 0 || focusMinsD > 0 || habitsDone > 0 || loggedActsD > 0 || completedBlocks > 0;
    const isRestDay = appWeight === 0 && !hasActions && anyHist;
    const score =
      appWeight > 0
        ? Math.min(100, Math.max(0, Math.round((pillars.reduce((a, p) => a + (p.applicable ? p.earned_points : 0), 0) / appWeight) * 100)))
        : 0;

    dayResults.push({ date: ds, day: dayLabel, score, has_data: appWeight > 0, is_rest_day: isRestDay, pillars });
  }

  const todayRes = dayResults[dayResults.length - 1];
  const activeScores = dayResults.filter((d) => d.has_data).map((d) => d.score);
  const weeklyAvg = activeScores.length ? Number((activeScores.reduce((a, b) => a + b, 0) / activeScores.length).toFixed(1)) : 0;

  const statusLabel = !todayRes.has_data
    ? todayRes.is_rest_day
      ? "Rest Day"
      : "Ready to Start"
    : todayRes.score >= 80
      ? "Strong Momentum"
      : todayRes.score >= 55
        ? "Steady Progress"
        : "Building Up";

  return {
    date: todayRes.date,
    score: todayRes.score,
    has_data: todayRes.has_data,
    is_rest_day: todayRes.is_rest_day,
    status_label: statusLabel,
    weekly_average: weeklyAvg,
    breakdown: todayRes.pillars,
    weekly_trend: dayResults.map((d) => ({
      date: d.date,
      day: d.day,
      score: d.has_data ? d.score : null,
      is_rest_day: d.is_rest_day,
    })),
  };
}

function smartFallbackExtract(rawText: string, user: StandaloneUserRecord) {
  const today = isoDay();
  const tomorrow = isoDay(new Date(Date.now() + 86400000));
  const chunks = rawText
    .split(/[\n;]+|(?<=[.!?])\s+/)
    .map((c) => c.replace(/^[\s\-*•\d.)]+/, "").trim())
    .filter((c) => c.length >= 3)
    .slice(0, 12);

  return chunks.map((chunk) => {
    const lower = chunk.toLowerCase();
    const prio = /urgent|asap|exam|deadline|must|critical|today|tomorrow/.test(lower)
      ? 1
      : /maybe|later|someday|optional/.test(lower)
        ? 4
        : 3;
    let est = 30;
    const hrM = lower.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)/);
    const minM = lower.match(/(\d+)\s*(?:m|min|mins|minute|minutes)/);
    if (hrM) est = Math.max(15, Math.min(240, Math.round(Number(hrM[1]) * 60)));
    else if (minM) est = Math.max(10, Math.min(240, Number(minM[1])));

    let cat = user.categories.find((c) => c.name === "Other") || user.categories[0];
    if (/study|exam|quiz|lecture|notes/.test(lower)) cat = user.categories.find((c) => c.name === "Study") || cat;
    else if (/assignment|homework|lab|essay|submit/.test(lower)) cat = user.categories.find((c) => c.name === "Assignment") || cat;
    else if (/meeting|sync|call|1:1/.test(lower)) cat = user.categories.find((c) => c.name === "Meeting") || cat;
    else if (/project|slides|deck|build/.test(lower)) cat = user.categories.find((c) => c.name === "Project") || cat;
    else if (/work|client|report|email|pr/.test(lower)) cat = user.categories.find((c) => c.name === "Work") || cat;
    else if (/gym|buy|clean|doctor|personal/.test(lower)) cat = user.categories.find((c) => c.name === "Personal") || cat;

    const dl = /tomorrow|tmrw/.test(lower) ? tomorrow : /today|tonight/.test(lower) ? today : null;
    const title = chunk.charAt(0).toUpperCase() + chunk.slice(1, 160);
    return {
      temp_id: uid("bd"),
      title,
      description: null,
      priority: prio,
      category_id: cat?.id || null,
      category_name: cat?.name || "Other",
      suggested_deadline: dl,
      estimated_minutes: est,
      save_to_tasks: true,
      save_to_planner: /today|tonight/.test(lower),
      reason: `Smart fallback extracted (${cat?.name || "General"}, ${est}m)`,
    };
  });
}

async function callVercelGemini(payload: Record<string, unknown>): Promise<{ configured: boolean; text: string | null }> {
  try {
    const res = await fetch("/api/gemini", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { configured: false, text: null };
    return (await res.json()) as { configured: boolean; text: string | null };
  } catch {
    return { configured: false, text: null };
  }
}

function getAuthUser(db: StandaloneDB, token: string | null): StandaloneUserRecord {
  if (!token || !db.sessions[token]) {
    throw new StandaloneHttpError("Not authenticated", 401);
  }
  const user = db.users[db.sessions[token]];
  if (!user) throw new StandaloneHttpError("Session expired", 401);
  return user;
}

export async function handleStandaloneRequest<T>(
  rawPath: string,
  options: RequestInit = {},
  token: string | null = null
): Promise<T> {
  const [pathname, queryStr] = rawPath.split("?");
  const params = new URLSearchParams(queryStr || "");
  const method = (options.method || "GET").toUpperCase();
  const body = parseJsonBody(options.body);
  const db = loadStandaloneDB();

  // --- AUTH ---
  if (pathname === "/auth/login" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const user = Object.values(db.users).find((u) => u.email.toLowerCase() === email);
    if (!user || user.password !== password) {
      throw new StandaloneHttpError("Invalid email or password", 401);
    }
    const access = `local-${uid("tok")}`;
    db.sessions[access] = user.id;
    saveStandaloneDB(db);
    return {
      access_token: access,
      refresh_token: `refresh-${uid("rt")}`,
      token_type: "bearer",
      user: {
        id: user.id,
        email: user.email,
        auth_provider: "standalone_demo",
        is_verified: true,
        created_at: user.created_at,
      },
      onboarding_completed: user.profile.onboarding_completed,
    } as T;
  }

  if (pathname === "/auth/register" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const displayName = String(body.display_name || email.split("@")[0] || "User").trim();
    if (!email || password.length < 6) {
      throw new StandaloneHttpError("Valid email and 6+ character password required", 422);
    }
    if (Object.values(db.users).some((u) => u.email.toLowerCase() === email)) {
      throw new StandaloneHttpError("An account with this email already exists", 409);
    }
    const userId = uid("usr");
    const newUser: StandaloneUserRecord = {
      id: userId,
      email,
      password,
      created_at: new Date().toISOString(),
      profile: {
        id: uid("prof"),
        user_id: userId,
        display_name: displayName,
        timezone: String(body.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
        lifestyle_role: "student",
        daily_available_hours: 6,
        preferred_time: "morning",
        planning_style: "balanced",
        work_start_hour: 9,
        work_end_hour: 17,
        life_categories: ["Study", "Assignment", "Project", "Personal"],
        fixed_commitments: [],
        onboarding_completed: false,
      },
      preferences: createDefaultPreferences(),
      categories: createDefaultCategories(userId),
      tasks: [],
      goals: [],
      plans: [],
      habits: [],
      focus_sessions: [],
      distractions: [],
      activities: [],
      patterns: [],
      conversations: [],
      recommendations: [],
      notifications: [],
      simulations: [],
      automation_runs: [],
    };
    db.users[userId] = newUser;
    const access = `local-${uid("tok")}`;
    db.sessions[access] = userId;
    saveStandaloneDB(db);
    return {
      access_token: access,
      refresh_token: `refresh-${uid("rt")}`,
      token_type: "bearer",
      user: {
        id: newUser.id,
        email: newUser.email,
        auth_provider: "standalone_demo",
        is_verified: true,
        created_at: newUser.created_at,
      },
      onboarding_completed: false,
    } as T;
  }

  if (pathname === "/auth/logout" && method === "POST") {
    if (token) {
      delete db.sessions[token];
      saveStandaloneDB(db);
    }
    return { message: "Signed out" } as T;
  }

  if (pathname.startsWith("/auth/password-reset/")) {
    return { message: "Password reset confirmed in standalone demo mode." } as T;
  }

  // --- AUTHENTICATED ROUTES ---
  const user = getAuthUser(db, token);

  // USERS
  if (pathname === "/users/me" && method === "GET") {
    return {
      id: user.id,
      email: user.email,
      auth_provider: "standalone_demo",
      is_verified: true,
      created_at: user.created_at,
      profile: user.profile,
      preferences: user.preferences,
      plan_tier: "beta_free",
    } as T;
  }

  if (pathname === "/users/me/onboarding" && method === "POST") {
    user.profile = {
      ...user.profile,
      display_name: String(body.display_name || user.profile.display_name),
      lifestyle_role: String(body.lifestyle_role || user.profile.lifestyle_role),
      daily_available_hours: Number(body.daily_available_hours || user.profile.daily_available_hours),
      preferred_time: String(body.preferred_time || user.profile.preferred_time),
      onboarding_completed: true,
      onboarding_completed_at: new Date().toISOString(),
    };
    const goalsList = Array.isArray(body.personal_goals) ? body.personal_goals : [];
    for (const g of goalsList) {
      const gg = g as { title?: string; target_hours_per_week?: number };
      if (gg.title) {
        user.goals.push({
          id: uid("goal"),
          title: gg.title,
          priority: 2,
          status: "active",
          target_hours_per_week: Number(gg.target_hours_per_week || 5),
          progress_pct: 0,
          invested_minutes_this_week: 0,
          total_invested_minutes: 0,
          linked_task_count: 0,
          completed_task_count: 0,
          milestones: [],
          created_at: new Date().toISOString(),
        });
      }
    }
    saveStandaloneDB(db);
    return {
      id: user.id,
      email: user.email,
      auth_provider: "standalone_demo",
      is_verified: true,
      created_at: user.created_at,
      profile: user.profile,
      preferences: user.preferences,
      plan_tier: "beta_free",
    } as T;
  }

  if (pathname === "/users/me/profile" && method === "PATCH") {
    user.profile = { ...user.profile, ...body };
    saveStandaloneDB(db);
    return user.profile as T;
  }

  if (pathname === "/users/me/preferences" && method === "PATCH") {
    user.preferences = { ...user.preferences, ...body };
    saveStandaloneDB(db);
    return user.preferences as T;
  }

  if (pathname === "/users/me/export" && method === "GET") {
    return {
      exported_at: new Date().toISOString(),
      mode: "standalone_demo",
      profile: user.profile,
      tasks: user.tasks,
      goals: user.goals,
      plans: user.plans,
      habits: user.habits,
      focus_sessions: user.focus_sessions,
    } as T;
  }

  // CATEGORIES
  if (pathname === "/categories" && method === "GET") {
    return user.categories as T;
  }

  // TASKS
  if (pathname === "/tasks" && method === "GET") {
    const statusFilter = params.get("status");
    const search = (params.get("search") || "").toLowerCase();
    let items = [...user.tasks];
    if (statusFilter) items = items.filter((t) => t.status === statusFilter);
    if (search) items = items.filter((t) => `${t.title} ${t.description || ""}`.toLowerCase().includes(search));
    items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return { items, total: items.length, limit: 300, offset: 0 } as T;
  }

  if (pathname === "/tasks" && method === "POST") {
    const title = String(body.title || "").trim();
    if (!title) throw new StandaloneHttpError("Task title is required", 422);
    const nowIso = new Date().toISOString();
    const newTask: Task = {
      id: uid("task"),
      title,
      description: (body.description as string) || null,
      category_id: (body.category_id as string) || null,
      goal_id: (body.goal_id as string) || null,
      priority: Number(body.priority || 3),
      status: (body.status as Task["status"]) || "todo",
      estimated_minutes: Number(body.estimated_minutes || 30),
      actual_minutes: 0,
      deadline: (body.deadline as string) || null,
      is_flexible: body.is_flexible !== undefined ? Boolean(body.is_flexible) : true,
      is_recurring: false,
      preferred_time_window: (body.preferred_time_window as Task["preferred_time_window"]) || null,
      postponement_count: 0,
      completed_at: body.status === "completed" ? nowIso : null,
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
      depends_on_task_ids: [],
      created_at: nowIso,
      updated_at: nowIso,
    };
    user.tasks.unshift(newTask);
    saveStandaloneDB(db);
    return newTask as T;
  }

  const taskIdMatch = pathname.match(/^\/tasks\/([^/]+)$/);
  if (taskIdMatch) {
    const tid = taskIdMatch[1];
    const idx = user.tasks.findIndex((t) => t.id === tid);
    if (idx === -1) throw new StandaloneHttpError("Task not found", 404);
    if (method === "PATCH") {
      const prev = user.tasks[idx];
      const nextStatus = (body.status as Task["status"]) || prev.status;
      const updated: Task = {
        ...prev,
        ...body,
        completed_at:
          nextStatus === "completed" && !prev.completed_at
            ? new Date().toISOString()
            : nextStatus !== "completed"
              ? null
              : prev.completed_at,
        updated_at: new Date().toISOString(),
      };
      user.tasks[idx] = updated;
      saveStandaloneDB(db);
      return updated as T;
    }
    if (method === "DELETE") {
      user.tasks.splice(idx, 1);
      saveStandaloneDB(db);
      return undefined as T;
    }
  }

  // PLANS + ENERGY + RECOVERY
  if (pathname === "/plans" && method === "GET") {
    const startD = params.get("start_date") || isoDay();
    const endD = params.get("end_date") || isoDay();
    const matched = user.plans
      .filter((p) => p.plan_date >= startD && p.plan_date <= endD)
      .map(recalculatePlan)
      .sort((a, b) => a.plan_date.localeCompare(b.plan_date));
    return matched as T;
  }

  if (pathname === "/plans/generate" && method === "POST") {
    const planDate = String(body.plan_date || isoDay());
    const plan = getOrCreatePlan(user, planDate);
    plan.items = plan.items.filter((i) => i.is_locked || i.item_type === "fixed_commitment" || i.status === "completed");
    const occupied = plan.items.map((i) => [new Date(i.start_time).getTime(), new Date(i.end_time).getTime()]);
    let cursorMs = new Date(`${planDate}T${String(user.profile.work_start_hour || 9).padStart(2, "0")}:00:00`).getTime();
    const dayEndMs = new Date(`${planDate}T${String(Math.min(23, user.profile.work_end_hour || 18)).padStart(2, "0")}:00:00`).getTime();

    const openTasks = user.tasks
      .filter((t) => ["todo", "scheduled", "in_progress", "deferred"].includes(t.status))
      .sort((a, b) => a.priority - b.priority);

    let scheduledCount = 0;
    for (const t of openTasks) {
      const durMs = Math.max(15, t.estimated_minutes) * 60000;
      while (cursorMs + durMs <= dayEndMs) {
        const candEnd = cursorMs + durMs;
        const hit = occupied.find(([bs, be]) => cursorMs < be && candEnd > bs);
        if (hit) {
          cursorMs = hit[1] + 10 * 60000;
          continue;
        }
        plan.items.push({
          id: uid("pi"),
          daily_plan_id: plan.id,
          task_id: t.id,
          category_id: t.category_id,
          title: t.title,
          item_type: "task",
          start_time: new Date(cursorMs).toISOString(),
          end_time: new Date(candEnd).toISOString(),
          is_locked: false,
          status: "planned",
          rationale: `Priority P${t.priority}`,
        });
        if (t.status === "todo") t.status = "scheduled";
        occupied.push([cursorMs, candEnd]);
        cursorMs = candEnd + 10 * 60000;
        scheduledCount++;
        break;
      }
    }
    recalculatePlan(plan);
    saveStandaloneDB(db);
    return { plan, unscheduled_task_ids: [], summary: `Scheduled ${scheduledCount} task(s).` } as T;
  }

  if (pathname === "/plans/energy-suggest" && method === "POST") {
    const energy = String(body.energy_level || "medium").toLowerCase();
    const planDate = String(body.plan_date || isoDay());
    const plan = getOrCreatePlan(user, planDate);
    const nowMs = Date.now();
    const startH = user.profile.work_start_hour || 9;
    const endH = Math.max(startH + 2, user.profile.work_end_hour || 20);
    const dayStart = new Date(`${planDate}T${String(startH).padStart(2, "0")}:00:00`).getTime();
    const dayEnd = new Date(`${planDate}T${String(Math.min(23, endH)).padStart(2, "0")}:30:00`).getTime();
    const anchor = planDate === isoDay() ? Math.max(dayStart, nowMs + 5 * 60000) : dayStart;

    const occupied = plan.items
      .map((i) => [new Date(i.start_time).getTime(), new Date(i.end_time).getTime()])
      .sort((a, b) => a[0] - b[0]);

    const slots: Array<[number, number]> = [];
    let c = anchor;
    for (const [s, e] of occupied) {
      if (s > c && e > anchor) slots.push([c, Math.min(s, dayEnd)]);
      if (e > c) c = e;
    }
    if (c < dayEnd) slots.push([c, dayEnd]);
    const freeMins = slots.reduce((acc, [s, e]) => acc + Math.max(0, Math.floor((e - s) / 60000)), 0);
    const budget = body.available_minutes ? Number(body.available_minutes) : Math.max(30, freeMins);

    const openTasks = user.tasks.filter((t) => ["todo", "scheduled", "in_progress", "deferred"].includes(t.status));
    const catMap = new Map(user.categories.map((cObj) => [cObj.id, cObj]));

    const suggestions = openTasks
      .map((t) => {
        const cat = t.category_id ? catMap.get(t.category_id) : undefined;
        const est = Math.max(5, t.estimated_minutes);
        let score = (6 - t.priority) * 10;
        const reasons: string[] = [];

        if (energy === "low") {
          if (est <= 30) {
            score += 36;
            reasons.push(`short ${est}m quick win suited for low energy`);
          } else if (est <= 45) {
            score += 16;
            reasons.push(`manageable ${est}m scope`);
          } else {
            score -= 22;
            reasons.push(`long ${est}m block — consider splitting while energy is low`);
          }
        } else if (energy === "medium") {
          if (est >= 20 && est <= 60) {
            score += 30;
            reasons.push(`steady ${est}m block fits moderate focus`);
          } else {
            score += 14;
          }
        } else {
          if (t.priority <= 2) {
            score += 32;
            reasons.push("high-priority impact task");
          }
          if (est >= 45) {
            score += 24;
            reasons.push(`${est}m deep-focus block leverages peak energy`);
          }
        }

        if (t.deadline) {
          const daysLeft = Math.round((new Date(t.deadline).getTime() - Date.now()) / 86400000);
          if (daysLeft <= 0) {
            score += 35;
            reasons.push("due today or overdue");
          } else if (daysLeft <= 2) {
            score += 20;
            reasons.push(`due in ${daysLeft} day(s)`);
          }
        }

        const fitsTime = est <= budget;
        score += fitsTime ? 15 : -25;
        const openSlot = slots.find(([s, e]) => Math.floor((e - s) / 60000) >= est);

        return {
          score,
          task_id: t.id,
          title: t.title,
          priority: t.priority,
          estimated_minutes: est,
          deadline: t.deadline || null,
          category_id: cat?.id || null,
          category_name: cat?.name || "General",
          category_color: cat?.color || "#64748B",
          energy_match_label:
            energy === "low" && est <= 30
              ? "Quick Win"
              : energy === "high" && (t.priority <= 2 || est >= 45)
                ? "Deep Focus Match"
                : "Balanced Fit",
          fits_available_time: fitsTime,
          suggested_start: openSlot ? new Date(openSlot[0]).toISOString() : null,
          suggested_end: openSlot ? new Date(openSlot[0] + est * 60000).toISOString() : null,
          reason: (reasons.join("; ") || `Priority P${t.priority} task (${est}m)`).replace(/^[a-z]/, (ch) => ch.toUpperCase()) + ".",
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    return {
      energy_level: energy,
      plan_date: planDate,
      available_minutes: budget,
      open_task_count: openTasks.length,
      suggestions,
    } as T;
  }

  if (pathname === "/plans/recovery/preview" && method === "POST") {
    const planDate = String(body.plan_date || isoDay());
    const plan = getOrCreatePlan(user, planDate);
    const nowMs = Date.now();
    const recoverable = plan.items.filter(
      (i) =>
        i.item_type === "task" &&
        !i.is_locked &&
        (i.status === "missed" || ((i.status === "planned" || i.status === "rescheduled") && new Date(i.end_time).getTime() < nowMs))
    );

    if (recoverable.length === 0) {
      return {
        recommendation_id: null,
        plan_date: planDate,
        missed_count: 0,
        remaining_available_minutes_today: 0,
        summary: "No missed or past-due uncompleted blocks detected for this date.",
        moves: [],
        requires_confirmation: false,
      } as T;
    }

    const intact = plan.items.filter((i) => !recoverable.some((r) => r.id === i.id));
    const occupiedToday = intact.map((i) => [new Date(i.start_time).getTime(), new Date(i.end_time).getTime()]);
    const anchorMs = Math.max(
      new Date(`${planDate}T${String(user.profile.work_start_hour || 9).padStart(2, "0")}:00:00`).getTime(),
      nowMs + 10 * 60000
    );
    const endTodayMs = Math.max(anchorMs + 120 * 60000, new Date(`${planDate}T22:00:00`).getTime());

    const moves = recoverable.map((item) => {
      const durMs = Math.max(15 * 60000, new Date(item.end_time).getTime() - new Date(item.start_time).getTime());
      let cursor = anchorMs;
      let fitsToday = false;
      while (cursor + durMs <= endTodayMs) {
        const hit = occupiedToday.find(([s, e]) => cursor < e && cursor + durMs > s);
        if (hit) {
          cursor = hit[1] + 10 * 60000;
          continue;
        }
        fitsToday = true;
        break;
      }
      const nextDay = isoDay(new Date(new Date(`${planDate}T12:00:00`).getTime() + 86400000));
      const destDate = fitsToday ? planDate : nextDay;
      const startMs = fitsToday ? cursor : new Date(`${nextDay}T09:00:00`).getTime();
      const endMs = startMs + durMs;
      if (fitsToday) occupiedToday.push([startMs, endMs + 10 * 60000]);

      return {
        plan_item_id: item.id,
        task_id: item.task_id || null,
        title: item.title,
        detection_reason: item.status === "missed" ? "Marked as missed" : "Scheduled window already passed",
        previous_start: item.start_time,
        previous_end: item.end_time,
        proposed_start: new Date(startMs).toISOString(),
        proposed_end: new Date(endMs).toISOString(),
        duration_minutes: Math.round(durMs / 60000),
        target_date: destDate,
        fits_today: fitsToday,
        priority: 2,
        deadline: null,
        why: fitsToday
          ? "Fits remaining open window today without disturbing locked commitments."
          : `Moved to ${destDate} to avoid crowding today's schedule.`,
      };
    });

    const recId = uid("rec");
    user.recommendations.unshift({
      id: recId,
      action_type: "plan_recovery",
      title: `Plan Recovery for ${planDate}`,
      explanation: `Detected ${moves.length} missed or unfinished block(s). Review before applying.`,
      status: "pending",
      proposed_changes_json: { moves },
    });
    saveStandaloneDB(db);

    return {
      recommendation_id: recId,
      plan_date: planDate,
      missed_count: moves.length,
      remaining_available_minutes_today: Math.max(0, Math.round((endTodayMs - anchorMs) / 60000)),
      summary: `Detected ${moves.length} missed or unfinished block(s). Review proposed times before applying.`,
      moves,
      requires_confirmation: true,
    } as T;
  }

  if (pathname === "/plans/recovery/apply" && method === "POST") {
    const moves = Array.isArray(body.moves) ? (body.moves as Array<Record<string, unknown>>) : [];
    let applied = 0;
    for (const m of moves) {
      const pid = String(m.plan_item_id || "");
      const targetDate = String(m.target_date || isoDay());
      let found: PlanItem | null = null;
      for (const p of user.plans) {
        const idx = p.items.findIndex((i) => i.id === pid);
        if (idx !== -1) {
          found = p.items.splice(idx, 1)[0];
          recalculatePlan(p);
          break;
        }
      }
      if (found) {
        const dest = getOrCreatePlan(user, targetDate);
        found.daily_plan_id = dest.id;
        found.start_time = String(m.proposed_start);
        found.end_time = String(m.proposed_end);
        found.status = "rescheduled";
        found.rationale = String(m.why || "Recovered via Plan Recovery");
        dest.items.push(found);
        recalculatePlan(dest);
        applied++;
      }
    }
    if (body.recommendation_id) {
      const rec = user.recommendations.find((r) => r.id === body.recommendation_id);
      if (rec) rec.status = "approved";
    }
    saveStandaloneDB(db);
    return { status: "applied", applied_moves: applied } as T;
  }

  const recDecideMatch = pathname.match(/^\/plans\/recommendations\/([^/]+)\/decide$/);
  if (recDecideMatch && method === "POST") {
    const rec = user.recommendations.find((r) => r.id === recDecideMatch[1]);
    if (rec) {
      rec.status = params.get("approve") === "true" ? "approved" : "rejected";
      saveStandaloneDB(db);
    }
    return { id: recDecideMatch[1], status: rec?.status || "rejected" } as T;
  }

  const planDateMatch = pathname.match(/^\/plans\/(\d{4}-\d{2}-\d{2})$/);
  if (planDateMatch && method === "GET") {
    const p = getOrCreatePlan(user, planDateMatch[1]);
    saveStandaloneDB(db);
    return p as T;
  }

  const addPlanItemMatch = pathname.match(/^\/plans\/(\d{4}-\d{2}-\d{2})\/items$/);
  if (addPlanItemMatch && method === "POST") {
    const plan = getOrCreatePlan(user, addPlanItemMatch[1]);
    const item: PlanItem = {
      id: uid("pi"),
      daily_plan_id: plan.id,
      task_id: (body.task_id as string) || null,
      category_id: (body.category_id as string) || null,
      title: String(body.title || "").trim(),
      item_type: (body.item_type as PlanItem["item_type"]) || "task",
      start_time: String(body.start_time),
      end_time: String(body.end_time),
      is_locked: Boolean(body.is_locked),
      status: "planned",
      rationale: (body.rationale as string) || "Manually placed on planner",
    };
    if (item.task_id) {
      const t = user.tasks.find((tk) => tk.id === item.task_id);
      if (t && t.status === "todo") t.status = "scheduled";
    }
    plan.items.push(item);
    recalculatePlan(plan);
    saveStandaloneDB(db);
    return plan as T;
  }

  const planItemMatch = pathname.match(/^\/plans\/items\/([^/]+)$/);
  if (planItemMatch) {
    const itemId = planItemMatch[1];
    for (const p of user.plans) {
      const idx = p.items.findIndex((i) => i.id === itemId);
      if (idx !== -1) {
        if (method === "PATCH") {
          p.items[idx] = { ...p.items[idx], ...body };
          recalculatePlan(p);
          saveStandaloneDB(db);
          return p as T;
        }
        if (method === "DELETE") {
          p.items.splice(idx, 1);
          recalculatePlan(p);
          saveStandaloneDB(db);
          return undefined as T;
        }
      }
    }
    throw new StandaloneHttpError("Plan item not found", 404);
  }

  // FOCUS + DISTRACTION PARKING LOT
  if (pathname === "/focus/sessions" && method === "GET") {
    const completed = user.focus_sessions.filter((s) => s.status === "completed");
    return {
      sessions: user.focus_sessions,
      stats: {
        total_sessions: user.focus_sessions.length,
        completed_sessions: completed.length,
        total_focus_minutes: completed.reduce((a, s) => a + s.actual_minutes, 0),
        total_interruptions: user.focus_sessions.reduce((a, s) => a + s.interruption_count, 0),
      },
    } as T;
  }

  if (pathname === "/focus/sessions" && method === "POST") {
    const s = {
      id: uid("fs"),
      title: String(body.title || "Focus Session"),
      task_id: (body.task_id as string) || null,
      category_id: (body.category_id as string) || null,
      planned_minutes: Number(body.planned_minutes || 25),
      actual_minutes: 0,
      break_minutes: 0,
      interruption_count: 0,
      status: "active",
      started_at: new Date().toISOString(),
      ended_at: null,
    };
    user.focus_sessions.unshift(s);
    saveStandaloneDB(db);
    return s as T;
  }

  const focusCompleteMatch = pathname.match(/^\/focus\/sessions\/([^/]+)\/complete$/);
  if (focusCompleteMatch && method === "POST") {
    const s = user.focus_sessions.find((x) => x.id === focusCompleteMatch[1]);
    if (!s) throw new StandaloneHttpError("Session not found", 404);
    const actual = Number(body.actual_minutes || s.planned_minutes);
    s.actual_minutes = actual;
    s.break_minutes = Number(body.break_minutes || 0);
    s.status = "completed";
    s.ended_at = new Date().toISOString();
    if (body.log_as_activity !== false) {
      const cat = s.category_id ? user.categories.find((c) => c.id === s.category_id) : undefined;
      user.activities.unshift({
        id: uid("act"),
        title: s.title,
        category_id: s.category_id || null,
        category_name: cat?.name || null,
        category_color: cat?.color || null,
        task_id: s.task_id || null,
        start_time: s.started_at,
        end_time: s.ended_at,
        duration_minutes: actual,
        completion_status: "completed",
        source: "focus_timer",
        interruption_count: s.interruption_count,
        tags: [],
        created_at: s.ended_at,
      });
    }
    saveStandaloneDB(db);
    return s as T;
  }

  if (pathname === "/focus/distractions" && method === "GET") {
    return { items: user.distractions.filter((d) => d.status === "parked") } as T;
  }

  if (pathname === "/focus/distractions" && method === "POST") {
    const item = {
      id: uid("dist"),
      content: String(body.content || "").trim(),
      status: "parked" as const,
      focus_session_id: (body.focus_session_id as string) || null,
      converted_task_id: null,
      created_at: new Date().toISOString(),
    };
    user.distractions.unshift(item);
    saveStandaloneDB(db);
    return item as T;
  }

  const distConvertMatch = pathname.match(/^\/focus\/distractions\/([^/]+)\/convert$/);
  if (distConvertMatch && method === "POST") {
    const d = user.distractions.find((x) => x.id === distConvertMatch[1]);
    if (!d) throw new StandaloneHttpError("Distraction not found", 404);
    const nowIso = new Date().toISOString();
    const newTask: Task = {
      id: uid("task"),
      title: String(body.title || d.content).slice(0, 200),
      priority: Number(body.priority || 3),
      status: "todo",
      estimated_minutes: Number(body.estimated_minutes || 30),
      actual_minutes: 0,
      is_flexible: true,
      is_recurring: false,
      postponement_count: 0,
      tags: [],
      depends_on_task_ids: [],
      created_at: nowIso,
      updated_at: nowIso,
    };
    user.tasks.unshift(newTask);
    d.status = "converted";
    d.converted_task_id = newTask.id;
    saveStandaloneDB(db);
    return { distraction: d, task_id: newTask.id, task_title: newTask.title } as T;
  }

  const distDismissMatch = pathname.match(/^\/focus\/distractions\/([^/]+)\/dismiss$/);
  if (distDismissMatch && method === "POST") {
    const d = user.distractions.find((x) => x.id === distDismissMatch[1]);
    if (!d) throw new StandaloneHttpError("Distraction not found", 404);
    d.status = "dismissed";
    saveStandaloneDB(db);
    return d as T;
  }

  // HABITS
  if (pathname === "/habits" && method === "GET") {
    const serialized = user.habits.filter((h) => h.is_active).map(serializeHabit);
    const completedToday = serialized.filter((h) => h.completed_today).length;
    const avgConsistency = serialized.length
      ? Number((serialized.reduce((a, h) => a + h.weekly_consistency_pct, 0) / serialized.length).toFixed(1))
      : 0;
    return {
      habits: serialized,
      summary: {
        total_habits: serialized.length,
        completed_today: completedToday,
        weekly_consistency_pct: avgConsistency,
      },
    } as T;
  }

  if (pathname === "/habits" && method === "POST") {
    const h: StandaloneHabit = {
      id: uid("hab"),
      title: String(body.title || "").trim(),
      frequency: (body.frequency as "daily" | "weekly") || "daily",
      target_days_per_week: Number(body.target_days_per_week || 7),
      color: "#EA580C",
      is_active: true,
      completion_dates: [],
    };
    user.habits.push(h);
    saveStandaloneDB(db);
    return serializeHabit(h) as T;
  }

  const habitToggleMatch = pathname.match(/^\/habits\/([^/]+)\/toggle$/);
  if (habitToggleMatch && method === "POST") {
    const h = user.habits.find((x) => x.id === habitToggleMatch[1]);
    if (!h) throw new StandaloneHttpError("Habit not found", 404);
    const targetD = params.get("target_date") || isoDay();
    if (h.completion_dates.includes(targetD)) {
      h.completion_dates = h.completion_dates.filter((d) => d !== targetD);
    } else {
      h.completion_dates.push(targetD);
    }
    saveStandaloneDB(db);
    return serializeHabit(h) as T;
  }

  const habitIdMatch = pathname.match(/^\/habits\/([^/]+)$/);
  if (habitIdMatch) {
    const idx = user.habits.findIndex((x) => x.id === habitIdMatch[1]);
    if (idx === -1) throw new StandaloneHttpError("Habit not found", 404);
    if (method === "PATCH") {
      user.habits[idx] = { ...user.habits[idx], ...body };
      saveStandaloneDB(db);
      return serializeHabit(user.habits[idx]) as T;
    }
    if (method === "DELETE") {
      user.habits.splice(idx, 1);
      saveStandaloneDB(db);
      return undefined as T;
    }
  }

  // GOALS
  if (pathname === "/goals" && method === "GET") {
    return user.goals as T;
  }
  if (pathname === "/goals" && method === "POST") {
    const goalId = uid("goal");
    const milestonesRaw = Array.isArray(body.milestones) ? body.milestones : [];
    const newGoal = {
      id: goalId,
      title: String(body.title || "").trim(),
      description: (body.description as string) || null,
      category_id: (body.category_id as string) || null,
      target_date: (body.target_date as string) || null,
      priority: Number(body.priority || 3),
      status: "active" as const,
      target_hours_per_week: Number(body.target_hours_per_week || 5),
      progress_pct: 0,
      invested_minutes_this_week: 0,
      total_invested_minutes: 0,
      linked_task_count: 0,
      completed_task_count: 0,
      milestones: milestonesRaw.map((m, idx) => ({
        id: uid("ms"),
        goal_id: goalId,
        title: String((m as { title?: string }).title || "Milestone"),
        is_completed: false,
        sort_order: idx,
      })),
      created_at: new Date().toISOString(),
    };
    user.goals.unshift(newGoal);
    saveStandaloneDB(db);
    return newGoal as T;
  }

  const msToggleMatch = pathname.match(/^\/goals\/([^/]+)\/milestones\/([^/]+)\/toggle$/);
  if (msToggleMatch && method === "POST") {
    const g = user.goals.find((x) => x.id === msToggleMatch[1]);
    if (g) {
      const ms = g.milestones.find((m) => m.id === msToggleMatch[2]);
      if (ms) ms.is_completed = !ms.is_completed;
      const done = g.milestones.filter((m) => m.is_completed).length;
      g.progress_pct = g.milestones.length ? Math.round((done / g.milestones.length) * 100) : g.progress_pct;
      saveStandaloneDB(db);
    }
    return g as T;
  }

  const goalDelMatch = pathname.match(/^\/goals\/([^/]+)$/);
  if (goalDelMatch && method === "DELETE") {
    user.goals = user.goals.filter((g) => g.id !== goalDelMatch[1]);
    saveStandaloneDB(db);
    return undefined as T;
  }

  // ACTIVITIES
  if (pathname === "/activities" && method === "GET") {
    return { items: user.activities, total: user.activities.length } as T;
  }
  if (pathname === "/activities" && method === "POST") {
    const start = new Date(String(body.start_time));
    const end = new Date(String(body.end_time));
    const cat = body.category_id ? user.categories.find((c) => c.id === body.category_id) : undefined;
    const act = {
      id: uid("act"),
      title: String(body.title || "").trim(),
      category_id: (body.category_id as string) || null,
      category_name: cat?.name || null,
      category_color: cat?.color || null,
      task_id: (body.task_id as string) || null,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      duration_minutes: Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000)),
      notes: (body.notes as string) || null,
      mood_score: body.mood_score ? Number(body.mood_score) : null,
      energy_score: body.energy_score ? Number(body.energy_score) : null,
      completion_status: (body.completion_status as "completed" | "partial" | "interrupted") || "completed",
      source: "manual",
      interruption_count: Number(body.interruption_count || 0),
      tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
      created_at: new Date().toISOString(),
    };
    user.activities.unshift(act);
    saveStandaloneDB(db);
    return act as T;
  }
  const actDelMatch = pathname.match(/^\/activities\/([^/]+)$/);
  if (actDelMatch && method === "DELETE") {
    user.activities = user.activities.filter((a) => a.id !== actDelMatch[1]);
    saveStandaloneDB(db);
    return undefined as T;
  }

  // DASHBOARD & ANALYTICS & MOMENTUM
  if (pathname === "/analytics/momentum" && method === "GET") {
    return computeMomentum(user, params.get("target_date") || undefined) as T;
  }

  if (pathname === "/analytics/overview" && method === "GET") {
    const today = new Date();
    const startD = params.get("start_date") || isoDay(new Date(today.getTime() - 6 * 86400000));
    const endD = params.get("end_date") || isoDay(today);
    const actsInRange = user.activities.filter((a) => a.start_time.slice(0, 10) >= startD && a.start_time.slice(0, 10) <= endD);
    const focusInRange = user.focus_sessions.filter(
      (f) => f.status === "completed" && f.started_at.slice(0, 10) >= startD && f.started_at.slice(0, 10) <= endD
    );
    const doneTasks = user.tasks.filter(
      (t) => t.status === "completed" && t.completed_at && t.completed_at.slice(0, 10) >= startD && t.completed_at.slice(0, 10) <= endD
    );
    const serializedHabits = user.habits.filter((h) => h.is_active).map(serializeHabit);
    const habitCons = serializedHabits.length
      ? Number((serializedHabits.reduce((a, h) => a + h.weekly_consistency_pct, 0) / serializedHabits.length).toFixed(1))
      : 0;

    const dailyTaskCompletion = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(today.getTime() - offset * 86400000);
      const ds = isoDay(d);
      const dayMins = user.activities.filter((a) => a.start_time.slice(0, 10) === ds).reduce((a, x) => a + x.duration_minutes, 0);
      const dayFocus = user.focus_sessions
        .filter((f) => f.status === "completed" && f.started_at.slice(0, 10) === ds)
        .reduce((a, x) => a + x.actual_minutes, 0);
      const dayDone = user.tasks.filter((t) => t.completed_at && t.completed_at.slice(0, 10) === ds).length;
      dailyTaskCompletion.push({
        date: ds,
        day: d.toLocaleDateString(undefined, { weekday: "short" }),
        completed_tasks: dayDone,
        logged_hours: Number((dayMins / 60).toFixed(2)),
        focus_minutes: dayFocus,
      });
    }

    const catTotals = new Map<string, { name: string; color: string; minutes: number }>();
    for (const a of actsInRange) {
      const key = a.category_name || "General";
      const cur = catTotals.get(key) || { name: key, color: a.category_color || "#0D9488", minutes: 0 };
      cur.minutes += a.duration_minutes;
      catTotals.set(key, cur);
    }

    return {
      sufficient_data: Boolean(actsInRange.length || doneTasks.length || focusInRange.length || serializedHabits.length),
      date_range: { start: startD, end: endD },
      summary: {
        total_logged_minutes: actsInRange.reduce((a, x) => a + x.duration_minutes, 0),
        total_focus_minutes: focusInRange.reduce((a, x) => a + x.actual_minutes, 0),
        completed_tasks_count: doneTasks.length,
        habit_consistency_pct: habitCons,
      },
      daily_task_completion: dailyTaskCompletion,
      category_distribution: Array.from(catTotals.values()).sort((a, b) => b.minutes - a.minutes),
    } as T;
  }

  if (pathname === "/dashboard/summary" && method === "GET") {
    const today = isoDay();
    const todayPlan = getOrCreatePlan(user, today);
    const pendingTasks = user.tasks.filter((t) => ["todo", "scheduled", "in_progress", "deferred"].includes(t.status));
    const completedCount = user.tasks.filter((t) => t.status === "completed").length;
    const completedToday = user.tasks.filter((t) => t.completed_at && t.completed_at.slice(0, 10) === today).length;
    const focusToday = user.focus_sessions
      .filter((f) => f.status === "completed" && f.started_at.slice(0, 10) === today)
      .reduce((a, f) => a + f.actual_minutes, 0);
    const loggedToday = user.activities
      .filter((a) => a.start_time.slice(0, 10) === today)
      .reduce((a, x) => a + x.duration_minutes, 0);
    const loggedWeek = user.activities.reduce((a, x) => a + x.duration_minutes, 0);

    const serializedHabits = user.habits.filter((h) => h.is_active).map(serializeHabit);
    const habitsDoneToday = serializedHabits.filter((h) => h.completed_today).length;
    const habitConsistency = serializedHabits.length
      ? Number((serializedHabits.reduce((a, h) => a + h.weekly_consistency_pct, 0) / serializedHabits.length).toFixed(1))
      : 0;

    const totalUnits = todayPlan.items.length + serializedHabits.length;
    const doneUnits = todayPlan.items.filter((i) => i.status === "completed").length + habitsDoneToday;
    const dailyPct =
      totalUnits > 0
        ? Number(((doneUnits / totalUnits) * 100).toFixed(1))
        : user.tasks.length > 0
          ? Number(((completedCount / user.tasks.length) * 100).toFixed(1))
          : 0;

    const deadlines = [...pendingTasks]
      .filter((t) => Boolean(t.deadline))
      .sort((a, b) => new Date(a.deadline!).getTime() - new Date(b.deadline!).getTime())
      .slice(0, 5);

    const nextTask = deadlines[0] || [...pendingTasks].sort((a, b) => a.priority - b.priority)[0];
    const weeklySeries = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(Date.now() - offset * 86400000);
      const ds = isoDay(d);
      const mins = user.activities.filter((a) => a.start_time.slice(0, 10) === ds).reduce((a, x) => a + x.duration_minutes, 0);
      const done = user.tasks.filter((t) => t.completed_at && t.completed_at.slice(0, 10) === ds).length;
      weeklySeries.push({
        date: ds,
        day: d.toLocaleDateString(undefined, { weekday: "short" }),
        hours: Number((mins / 60).toFixed(2)),
        completed_tasks: done,
      });
    }

    return {
      date: today,
      greeting_name: user.profile.display_name || user.email.split("@")[0],
      planned_minutes_today: todayPlan.total_planned_minutes,
      logged_minutes_today: loggedToday,
      logged_minutes_week: loggedWeek,
      focus_minutes_today: focusToday,
      completed_tasks_count: completedCount,
      completed_tasks_today: completedToday,
      pending_tasks_count: pendingTasks.length,
      upcoming_deadlines: deadlines,
      active_focus_session: null,
      today_plan_items: todayPlan.items,
      recent_activities: user.activities.slice(0, 6),
      time_distribution_week: [],
      weekly_goal_progress: user.goals.slice(0, 4).map((g) => ({
        id: g.id,
        title: g.title,
        target_hours_per_week: g.target_hours_per_week,
        invested_hours: Number((g.invested_minutes_this_week / 60).toFixed(1)),
        progress_pct: g.progress_pct,
      })),
      habit_summary: {
        total_habits: serializedHabits.length,
        completed_today: habitsDoneToday,
        weekly_consistency_pct: habitConsistency,
      },
      weekly_productivity_series: weeklySeries,
      daily_progress_pct: dailyPct,
      daily_progress_basis: totalUnits > 0 ? "today_schedule_and_habits" : user.tasks.length > 0 ? "overall_tasks" : "no_items",
      ai_insights: [],
      ai_status: { gemini_connected: false, mode: "standalone_demo" },
      recommended_next_action: nextTask
        ? {
            title: `Focus on: ${nextTask.title}`,
            reason: `Priority P${nextTask.priority} • est. ${nextTask.estimated_minutes}m.`,
            action_href: `/focus?taskId=${nextTask.id}`,
            action_label: "Start Focus Session",
            is_demo_fallback: true,
          }
        : {
            title: "Capture tasks with Brain Dump",
            reason: "Add tasks or paste quick notes so TEMPO can organize your day.",
            action_href: "/brain-dump",
            action_label: "Open Brain Dump",
            is_demo_fallback: true,
          },
      momentum: computeMomentum(user, today),
    } as T;
  }

  // AI BRAIN DUMP & ASSISTANT
  if (pathname === "/ai/brain-dump/extract" && method === "POST") {
    const rawText = String(body.raw_text || "").trim();
    const gemini = await callVercelGemini({
      mode: "brain_dump",
      prompt: rawText,
      categories: user.categories.map((c) => c.name),
      today: isoDay(),
    });
    if (gemini.configured && gemini.text) {
      const m = gemini.text.match(/\[[\s\S]*\]/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]) as Array<Record<string, unknown>>;
          const items = parsed
            .filter((r) => typeof r.title === "string" && r.title.trim())
            .slice(0, 12)
            .map((r) => {
              const hint = String(r.category_name || "").toLowerCase();
              const cat = user.categories.find((c) => c.name.toLowerCase() === hint) || user.categories[0];
              return {
                temp_id: uid("bd"),
                title: String(r.title).trim().slice(0, 180),
                description: r.description ? String(r.description) : null,
                priority: Number(r.priority || 3),
                category_id: cat?.id || null,
                category_name: cat?.name || String(r.category_name || "Other"),
                suggested_deadline: typeof r.suggested_deadline === "string" ? r.suggested_deadline : null,
                estimated_minutes: Math.max(10, Math.min(240, Number(r.estimated_minutes || 30))),
                save_to_tasks: true,
                save_to_planner: Boolean(r.schedule_today),
                reason: String(r.reason || "Extracted by Gemini AI"),
              };
            });
          return { source: "gemini", gemini_connected: true, items, requires_confirmation: true } as T;
        } catch {
          // fallback below
        }
      }
    }
    return {
      source: "smart_fallback",
      gemini_connected: gemini.configured,
      items: smartFallbackExtract(rawText, user),
      requires_confirmation: true,
    } as T;
  }

  if (pathname === "/ai/brain-dump/commit" && method === "POST") {
    const planDate = String(body.plan_date || isoDay());
    const items = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    let createdTasks = 0;
    let addedPlan = 0;
    const plan = getOrCreatePlan(user, planDate);
    let cursorMs = Math.max(Date.now() + 10 * 60000, new Date(`${planDate}T09:00:00`).getTime());

    for (const raw of items) {
      const title = String(raw.title || "").trim();
      if (!title) continue;
      const est = Math.max(5, Number(raw.estimated_minutes || 30));
      let taskId: string | null = null;
      if (raw.save_to_tasks !== false) {
        const t: Task = {
          id: uid("task"),
          title,
          description: (raw.description as string) || null,
          category_id: (raw.category_id as string) || null,
          priority: Number(raw.priority || 3),
          status: raw.save_to_planner ? "scheduled" : "todo",
          estimated_minutes: est,
          actual_minutes: 0,
          deadline: raw.suggested_deadline ? `${String(raw.suggested_deadline)}T17:00:00.000Z` : null,
          is_flexible: true,
          is_recurring: false,
          postponement_count: 0,
          tags: [],
          depends_on_task_ids: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        user.tasks.unshift(t);
        taskId = t.id;
        createdTasks++;
      }
      if (raw.save_to_planner) {
        const occupied = plan.items.map((i) => [new Date(i.start_time).getTime(), new Date(i.end_time).getTime()]);
        const durMs = est * 60000;
        while (occupied.some(([s, e]) => cursorMs < e && cursorMs + durMs > s)) {
          const hit = occupied.find(([s, e]) => cursorMs < e && cursorMs + durMs > s)!;
          cursorMs = hit[1] + 10 * 60000;
        }
        plan.items.push({
          id: uid("pi"),
          daily_plan_id: plan.id,
          task_id: taskId,
          category_id: (raw.category_id as string) || null,
          title,
          item_type: "task",
          start_time: new Date(cursorMs).toISOString(),
          end_time: new Date(cursorMs + durMs).toISOString(),
          is_locked: false,
          status: "planned",
          rationale: "Saved from Brain Dump",
        });
        cursorMs += durMs + 10 * 60000;
        addedPlan++;
      }
    }
    recalculatePlan(plan);
    saveStandaloneDB(db);
    return {
      created_tasks_count: createdTasks,
      created_task_ids: [],
      added_plan_items_count: addedPlan,
      plan_date: planDate,
    } as T;
  }

  if (pathname === "/ai/conversations" && method === "GET") {
    return { conversations: user.conversations.map((c) => ({ id: c.id, title: c.title, updated_at: c.updated_at })) } as T;
  }

  const convDetailMatch = pathname.match(/^\/ai\/conversations\/([^/]+)$/);
  if (convDetailMatch && method === "GET") {
    const conv = user.conversations.find((c) => c.id === convDetailMatch[1]);
    if (!conv) throw new StandaloneHttpError("Conversation not found", 404);
    return conv as T;
  }

  if ((pathname === "/ai/chat" || pathname === "/ai/command") && method === "POST") {
    const prompt = String(body.prompt || "").trim();
    let conv = body.conversation_id ? user.conversations.find((c) => c.id === body.conversation_id) : undefined;
    if (!conv) {
      conv = { id: uid("conv"), title: prompt.slice(0, 48), updated_at: new Date().toISOString(), messages: [] };
      user.conversations.unshift(conv);
    }
    const open = user.tasks.filter((t) => t.status !== "completed" && t.status !== "cancelled");
    const context = `User: ${user.profile.display_name} (${user.profile.lifestyle_role}). Open tasks (${open.length}): ${open.slice(0, 6).map((t) => `${t.title} [P${t.priority}, ${t.estimated_minutes}m]`).join("; ")}.`;
    const gemini = await callVercelGemini({ mode: "chat", prompt, context });

    const reply =
      gemini.configured && gemini.text
        ? gemini.text
        : open.length > 0
          ? `Based on your ${open.length} open task(s), start with "${[...open].sort((a, b) => a.priority - b.priority)[0].title}" (${[...open].sort((a, b) => a.priority - b.priority)[0].estimated_minutes}m). You can also run Plan My Day or Smart Energy Planner in My Planner.`
          : "Your task queue is clear! Add a task or use Brain Dump to capture what you want to work on.";

    const nowIso = new Date().toISOString();
    conv.messages.push({ id: uid("msg"), role: "user", content: prompt, created_at: nowIso });
    const aMsg = { id: uid("msg"), role: "assistant" as const, content: reply, created_at: nowIso };
    conv.messages.push(aMsg);
    conv.updated_at = nowIso;
    saveStandaloneDB(db);
    return pathname === "/ai/command"
      ? ({ reply, conversation_id: conv.id, tool_calls: [], provider: gemini.configured ? "gemini" : "fallback" } as T)
      : ({ conversation_id: conv.id, message: aMsg, provider: gemini.configured ? "gemini" : "fallback" } as T);
  }

  if (pathname === "/ai/insights-summary" && method === "GET") {
    const open = user.tasks.filter((t) => ["todo", "scheduled", "in_progress", "deferred"].includes(t.status));
    const best = [...open].sort((a, b) => a.priority - b.priority)[0];
    const doneWeek = user.tasks.filter((t) => t.status === "completed").length;
    const focusWeek = user.focus_sessions.filter((f) => f.status === "completed");
    const serializedHabits = user.habits.filter((h) => h.is_active).map(serializeHabit);
    const habPct = serializedHabits.length
      ? Number((serializedHabits.reduce((a, h) => a + h.weekly_consistency_pct, 0) / serializedHabits.length).toFixed(1))
      : 0;
    const todayPlan = getOrCreatePlan(user, isoDay());
    return {
      gemini_connected: false,
      source: "standalone_demo",
      prioritization: best
        ? { task_id: best.id, title: best.title, reason: `Priority P${best.priority} • estimated ${best.estimated_minutes}m.` }
        : null,
      daily_briefing: `You have ${open.length} open task(s) and ${todayPlan.items.length} scheduled block(s) for today.`,
      weekly_recap: {
        summary: `You completed ${doneWeek} task(s), logged ${focusWeek.length} focus session(s), and kept ${habPct}% habit consistency.`,
        completed_tasks_week: doneWeek,
        focus_sessions_week: focusWeek.length,
        focus_minutes_week: focusWeek.reduce((a, f) => a + f.actual_minutes, 0),
        habit_consistency_pct: habPct,
      },
    } as T;
  }

  if (pathname === "/ai/plan-my-day" && method === "POST") {
    const planDate = String(body.plan_date || isoDay());
    const open = user.tasks.filter((t) => ["todo", "scheduled", "in_progress", "deferred"].includes(t.status)).slice(0, 4);
    let cursor = Math.max(Date.now() + 10 * 60000, new Date(`${planDate}T09:00:00`).getTime());
    const blocks = open.map((t) => {
      const start = new Date(cursor);
      const end = new Date(cursor + t.estimated_minutes * 60000);
      cursor = end.getTime() + 10 * 60000;
      return {
        title: t.title,
        task_id: t.id,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        duration_minutes: t.estimated_minutes,
        reason: `Priority P${t.priority}`,
      };
    });
    const recId = uid("rec");
    user.recommendations.unshift({
      id: recId,
      action_type: "plan_my_day",
      title: `Suggested Schedule for ${planDate}`,
      explanation: `Proposed ${blocks.length} block(s) based on your open tasks.`,
      status: "pending",
      proposed_changes_json: { blocks },
    });
    saveStandaloneDB(db);
    return {
      recommendation_id: recId,
      plan_date: planDate,
      summary: `Proposed ${blocks.length} block(s) for ${planDate}. Confirm below to apply.`,
      blocks,
      source: "standalone_demo",
      requires_confirmation: true,
    } as T;
  }

  if (pathname === "/ai/plan-my-day/apply" && method === "POST") {
    const planDate = String(body.plan_date || isoDay());
    const blocks = Array.isArray(body.blocks) ? (body.blocks as Array<Record<string, unknown>>) : [];
    const plan = getOrCreatePlan(user, planDate);
    for (const b of blocks) {
      plan.items.push({
        id: uid("pi"),
        daily_plan_id: plan.id,
        task_id: (b.task_id as string) || null,
        title: String(b.title || "Focus Block"),
        item_type: "task",
        start_time: String(b.start_time),
        end_time: String(b.end_time),
        is_locked: false,
        status: "planned",
        rationale: (b.reason as string) || "Applied from Plan My Day",
      });
    }
    recalculatePlan(plan);
    saveStandaloneDB(db);
    return { status: "applied", added_blocks: blocks.length, plan_date: planDate } as T;
  }

  if (pathname === "/ai/break-down-task" && method === "POST") {
    const title = String(body.task_title || "Task");
    const mins = Number(body.estimated_minutes || 120);
    const chunk = Math.max(15, Math.round(mins / 4 / 5) * 5);
    const steps = [
      { title: `Outline scope for: ${title}`, estimated_minutes: Math.max(15, Math.round(chunk / 2)) },
      { title: `Core work part 1: ${title}`, estimated_minutes: chunk },
      { title: `Core work part 2: ${title}`, estimated_minutes: chunk },
      { title: `Review & finalize: ${title}`, estimated_minutes: Math.max(15, Math.round(chunk / 2)) },
    ];
    const createdIds: string[] = [];
    if (body.create_subtasks) {
      for (const s of steps) {
        const t: Task = {
          id: uid("task"),
          title: s.title,
          priority: 2,
          status: "todo",
          estimated_minutes: s.estimated_minutes,
          actual_minutes: 0,
          is_flexible: true,
          is_recurring: false,
          postponement_count: 0,
          tags: [],
          depends_on_task_ids: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        user.tasks.unshift(t);
        createdIds.push(t.id);
      }
      saveStandaloneDB(db);
    }
    return { task_title: title, steps, source: "smart_fallback", created_task_ids: createdIds } as T;
  }

  // ROUTINE, INSIGHTS, SIMULATIONS, REPORTS, NOTIFICATIONS
  if (pathname === "/routine/patterns") {
    return { patterns: user.patterns } as T;
  }
  if (pathname === "/routine/analyze") {
    return {
      sufficient_data: user.activities.length >= 3,
      patterns_discovered: user.patterns.length,
      message: "Analyzed local activity history.",
    } as T;
  }
  if (pathname.startsWith("/routine/patterns/")) {
    return { status: "updated" } as T;
  }

  if (pathname === "/insights") {
    return {
      insights: [
        {
          id: "ins-1",
          insight_type: "routine",
          title: "Morning sessions show steady completion",
          summary: "Tasks scheduled during your preferred morning window are completed most consistently.",
          evidence_summary: `${user.activities.length} logged activities`,
          confidence: 0.82,
          sample_size: Math.max(1, user.activities.length),
          observation_period: "Last 14 days",
          source: "deterministic",
        },
      ],
      pending_recommendations: user.recommendations.filter((r) => r.status === "pending"),
    } as T;
  }
  if (pathname.startsWith("/insights/")) {
    return { status: "recorded" } as T;
  }

  if (pathname === "/notifications" && method === "GET") {
    return { notifications: user.notifications } as T;
  }
  const notifMatch = pathname.match(/^\/notifications\/([^/]+)\/read$/);
  if (notifMatch && method === "POST") {
    const n = user.notifications.find((x) => x.id === notifMatch[1]);
    if (n) n.is_read = true;
    saveStandaloneDB(db);
    return { status: "ok" } as T;
  }

  if (pathname === "/reports/periodic") {
    const period = params.get("period") || "weekly";
    return {
      period,
      date_range: { start: isoDay(new Date(Date.now() - 6 * 86400000)), end: isoDay() },
      sufficient_data: user.activities.length > 0,
      metrics: {
        total_logged_minutes: user.activities.reduce((a, x) => a + x.duration_minutes, 0),
        total_planned_minutes: user.plans.reduce((a, p) => a + p.total_planned_minutes, 0),
        activity_count: user.activities.length,
        estimation_accuracy_pct: 86,
        time_leakage_minutes: 15,
      },
      goals_snapshot: user.goals.map((g) => ({ title: g.title, status: g.status, progress_pct: g.progress_pct })),
    } as T;
  }
  if (pathname === "/reports/automation/history") {
    return { runs: user.automation_runs } as T;
  }
  if (pathname === "/reports/automation/run") {
    const jt = params.get("job_type") || "daily_briefing";
    user.automation_runs.unshift({
      id: uid("run"),
      job_type: jt,
      status: "completed",
      started_at: new Date().toISOString(),
      summary: { note: "Executed in standalone browser mode" },
    });
    saveStandaloneDB(db);
    return { title: `Completed ${jt}`, body: "Summary updated from your workspace records." } as T;
  }

  if (pathname === "/simulations/digital-twin") {
    const weeklyWin = Math.max(1, (user.profile.work_end_hour - user.profile.work_start_hour) * 5);
    return {
      disclaimer: "Model reflects your stored commitments and activity history — not a guaranteed forecast.",
      working_hours: { start_hour: user.profile.work_start_hour, end_hour: user.profile.work_end_hour, weekly_window_hours: weeklyWin },
      fixed_weekly_hours: 3,
      weekly_goal_demand_hours: user.goals.reduce((a, g) => a + g.target_hours_per_week, 0),
      open_task_backlog_hours: Number((user.tasks.filter((t) => t.status !== "completed").reduce((a, t) => a + t.estimated_minutes, 0) / 60).toFixed(1)),
      typical_task_duration_minutes: 40,
      weekly_free_capacity_hours: Math.max(0, weeklyWin - 8),
      historical_activities_30d: user.activities.length,
      discovered_patterns_count: user.patterns.length,
      top_patterns: user.patterns.map((p) => ({ title: p.title, confidence: p.confidence, sample_size: p.sample_size })),
    } as T;
  }

  if (pathname === "/simulations/predictions") {
    const open = user.tasks.filter((t) => t.status !== "completed");
    return {
      disclaimer: "Estimates are statistical baselines with uncertainty ranges.",
      model_status: {
        active_engine: "Statistical Baseline",
        completed_task_samples: user.tasks.filter((t) => t.status === "completed").length,
        sklearn_activation_threshold: 15,
      },
      capacity_forecast: {
        weekly_available_minutes: Math.round((user.profile.daily_available_hours || 6) * 60 * 5),
        predicted_open_workload_minutes: open.reduce((a, t) => a + t.estimated_minutes, 0),
        utilization_ratio: 0.62,
        workload_status: "Balanced",
      },
      task_predictions: open.slice(0, 5).map((t) => ({
        task_id: t.id,
        title: t.title,
        estimated_minutes: t.estimated_minutes,
        predicted_minutes: Math.round(t.estimated_minutes * 1.1),
        confidence_interval_minutes: [Math.max(10, Math.round(t.estimated_minutes * 0.85)), Math.round(t.estimated_minutes * 1.3)],
        deadline_risk: t.priority === 1 ? "Moderate" : "Low",
        model_used: "baseline_median",
      })),
      postponement_alerts: [],
    } as T;
  }

  if (pathname === "/simulations/life-replay") {
    const td = params.get("target_date") || isoDay();
    const plan = user.plans.find((p) => p.plan_date === td);
    const acts = user.activities.filter((a) => a.start_time.slice(0, 10) === td);
    const plannedMins = plan?.total_planned_minutes || 0;
    const actualMins = acts.reduce((a, x) => a + x.duration_minutes, 0);
    return {
      date: td,
      has_records: Boolean((plan && plan.items.length > 0) || acts.length > 0),
      planned_blocks: (plan?.items || []).map((i) => ({
        id: i.id,
        title: i.title,
        item_type: i.item_type,
        status: i.status,
        start_time: i.start_time,
        end_time: i.end_time,
        duration_minutes: Math.max(5, Math.round((new Date(i.end_time).getTime() - new Date(i.start_time).getTime()) / 60000)),
      })),
      actual_blocks: acts.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category_name || "General",
        color: a.category_color || "#0D9488",
        completion_status: a.completion_status,
        interruption_count: a.interruption_count,
        start_time: a.start_time,
        end_time: a.end_time,
        duration_minutes: a.duration_minutes,
        notes: a.notes || null,
      })),
      unplanned_gaps: [],
      summary: {
        planned_minutes: plannedMins,
        actual_minutes: actualMins,
        deviation_minutes: actualMins - plannedMins,
        unfinished_planned_count: (plan?.items || []).filter((i) => i.status !== "completed").length,
        total_interruptions: acts.reduce((a, x) => a + x.interruption_count, 0),
      },
    } as T;
  }

  if (pathname === "/simulations" && method === "GET") {
    return { simulations: user.simulations } as T;
  }

  if (pathname === "/simulations" && method === "POST") {
    const prompt = String(body.scenario_prompt || "What if I add 2 hours of study every weekday?");
    const sim = {
      id: uid("sim"),
      title: prompt.slice(0, 60),
      scenario_prompt: prompt,
      baseline: { weekly_window_hours: 40, weekly_committed_hours: 18, weekly_free_capacity_hours: 22, feasibility_pct: 92 },
      alternative: {
        weekly_window_hours: 40,
        weekly_committed_hours: 28,
        weekly_free_capacity_hours: 12,
        capacity_deficit_hours: 0,
        conflicts: [],
        feasibility_pct: 78,
        estimated_consequence: "Adds 10h/week while preserving 12h buffer capacity.",
      },
      tradeoffs: ["Reduces unscheduled buffer by 10 hours per week."],
      is_saved_plan: false,
      created_at: new Date().toISOString(),
    };
    user.simulations.unshift(sim);
    saveStandaloneDB(db);
    return sim as T;
  }

  const simSaveMatch = pathname.match(/^\/simulations\/([^/]+)\/save-plan$/);
  if (simSaveMatch && method === "POST") {
    const sim = user.simulations.find((s) => s.id === simSaveMatch[1]);
    if (sim) (sim as { is_saved_plan: boolean }).is_saved_plan = true;
    saveStandaloneDB(db);
    return { simulation: sim } as T;
  }

  throw new StandaloneHttpError(`Endpoint ${method} ${pathname} not available in standalone mode`, 404);
}
