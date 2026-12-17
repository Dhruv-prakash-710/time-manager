import type {
  Activity,
  Category,
  DailyPlan,
  DistractionItem,
  Goal,
  PlanItem,
  RoutinePattern,
  Task,
  UserPreferences,
  UserProfile,
} from "@/lib/types";

export interface StandaloneFocusSession {
  id: string;
  title: string;
  task_id?: string | null;
  category_id?: string | null;
  planned_minutes: number;
  actual_minutes: number;
  break_minutes: number;
  interruption_count: number;
  status: string;
  started_at: string;
  ended_at?: string | null;
}

export interface StandaloneHabit {
  id: string;
  title: string;
  description?: string | null;
  category_id?: string | null;
  frequency: "daily" | "weekly";
  target_days_per_week: number;
  color: string;
  is_active: boolean;
  completion_dates: string[];
}

export interface StandaloneConversation {
  id: string;
  title: string;
  updated_at: string;
  messages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    tool_calls?: unknown[];
    citations?: unknown[];
    created_at: string;
  }>;
}

export interface StandaloneRecommendation {
  id: string;
  action_type: string;
  title: string;
  explanation: string;
  status: "pending" | "approved" | "rejected";
  proposed_changes_json: Record<string, unknown>;
}

export interface StandaloneUserRecord {
  id: string;
  email: string;
  password: string;
  created_at: string;
  profile: UserProfile;
  preferences: UserPreferences;
  categories: Category[];
  tasks: Task[];
  goals: Goal[];
  plans: DailyPlan[];
  habits: StandaloneHabit[];
  focus_sessions: StandaloneFocusSession[];
  distractions: DistractionItem[];
  activities: Activity[];
  patterns: RoutinePattern[];
  conversations: StandaloneConversation[];
  recommendations: StandaloneRecommendation[];
  notifications: Array<{
    id: string;
    notification_type: string;
    title: string;
    body: string;
    is_read: boolean;
    created_at: string;
  }>;
  simulations: Array<Record<string, unknown>>;
  automation_runs: Array<{
    id: string;
    job_type: string;
    status: string;
    started_at: string;
    summary: Record<string, unknown>;
  }>;
}

export interface StandaloneDB {
  version: number;
  users: Record<string, StandaloneUserRecord>;
  sessions: Record<string, string>; // access_token -> user_id
}

const STORE_KEY = "tempo_standalone_store_v1";

export function uid(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function isoDateTimeOffset(daysOffset: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function createDefaultCategories(userId: string): Category[] {
  const defs: Array<[string, string, string, string]> = [
    ["Study", "#0D9488", "book-open", "learning"],
    ["Assignment", "#E05A47", "file-text", "learning"],
    ["Project", "#7C3AED", "folder-kanban", "work"],
    ["Work", "#18181B", "briefcase", "work"],
    ["Meeting", "#D97706", "users", "work"],
    ["Personal", "#16A36A", "sparkles", "personal"],
    ["Other", "#64748B", "tag", "general"],
    ["Deep Work", "#0F766E", "brain", "work"],
  ];
  return defs.map(([name, color, icon, kind], idx) => ({
    id: `cat-${userId}-${idx}`,
    name,
    color,
    icon,
    kind,
    is_default: true,
  }));
}

export function createDefaultPreferences(): UserPreferences {
  return {
    theme: "light",
    default_focus_minutes: 25,
    default_break_minutes: 5,
    buffer_minutes_between_tasks: 10,
    auto_daily_briefing: true,
    auto_weekly_report: true,
    auto_deadline_reminders: true,
    auto_routine_analysis: true,
    require_approval_for_schedule_changes: true,
    ai_personalization_enabled: true,
    notification_channels: { in_app: true, email: false },
  };
}

function buildStudentRecord(): StandaloneUserRecord {
  const userId = "11111111-1111-4111-8111-111111111111";
  const cats = createDefaultCategories(userId);
  const studyCat = cats[0].id;
  const assignCat = cats[1].id;
  const projectCat = cats[2].id;
  const personalCat = cats[5].id;

  const today = isoDateOffset(0);
  const yesterday = isoDateOffset(-1);
  const now = new Date();
  const pastHour = Math.max(8, now.getHours() - 2);
  const pastEndHour = Math.min(22, pastHour + 1);

  const tasks: Task[] = [
    {
      id: "task-stu-1",
      title: "Finish Linear Algebra Problem Set",
      description: "Chapters 4.2 & 4.3 eigenvalue proofs before tutorial.",
      category_id: assignCat,
      goal_id: "goal-stu-1",
      priority: 1,
      status: "todo",
      estimated_minutes: 45,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(1, 17, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "morning",
      postponement_count: 0,
      tags: ["math", "homework"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-2, 10, 0),
      updated_at: isoDateTimeOffset(-1, 14, 0),
    },
    {
      id: "task-stu-2",
      title: "ML Lecture 6 Notes & Flashcards",
      description: "Summarize gradient descent & regularization trade-offs.",
      category_id: studyCat,
      goal_id: "goal-stu-1",
      priority: 2,
      status: "in_progress",
      estimated_minutes: 50,
      actual_minutes: 25,
      deadline: isoDateTimeOffset(2, 18, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "morning",
      postponement_count: 0,
      tags: ["ml", "study"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-3, 9, 0),
      updated_at: isoDateTimeOffset(0, 9, 0),
    },
    {
      id: "task-stu-3",
      title: "Email Prof. Khan about Lab Report",
      description: "Confirm dataset formatting guidelines for Friday submission.",
      category_id: assignCat,
      priority: 3,
      status: "todo",
      estimated_minutes: 15,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(0, 19, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "afternoon",
      postponement_count: 0,
      tags: ["email"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-1, 11, 0),
      updated_at: isoDateTimeOffset(-1, 11, 0),
    },
    {
      id: "task-stu-4",
      title: "Capstone Prototype Demo Slides",
      description: "Prepare 6-slide architecture walkthrough for team sync.",
      category_id: projectCat,
      priority: 1,
      status: "scheduled",
      estimated_minutes: 60,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(3, 15, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "afternoon",
      postponement_count: 0,
      tags: ["capstone"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-2, 15, 0),
      updated_at: isoDateTimeOffset(0, 8, 0),
    },
    {
      id: "task-stu-5",
      title: "Submit Physics Lab Observation Log",
      category_id: assignCat,
      goal_id: "goal-stu-1",
      priority: 1,
      status: "completed",
      estimated_minutes: 35,
      actual_minutes: 35,
      deadline: isoDateTimeOffset(0, 12, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "morning",
      postponement_count: 0,
      completed_at: isoDateTimeOffset(0, 10, 30),
      tags: ["lab"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-2, 8, 0),
      updated_at: isoDateTimeOffset(0, 10, 30),
    },
    {
      id: "task-stu-6",
      title: "Organize Desk & Digital Syllabus",
      category_id: personalCat,
      priority: 4,
      status: "completed",
      estimated_minutes: 20,
      actual_minutes: 20,
      is_flexible: true,
      is_recurring: false,
      postponement_count: 0,
      completed_at: isoDateTimeOffset(-1, 17, 30),
      tags: ["routine"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-3, 12, 0),
      updated_at: isoDateTimeOffset(-1, 17, 30),
    },
  ];

  const todayPlanId = "plan-stu-today";
  const todayItems: PlanItem[] = [
    {
      id: "pi-stu-1",
      daily_plan_id: todayPlanId,
      task_id: "task-stu-5",
      category_id: assignCat,
      title: "Submit Physics Lab Observation Log",
      item_type: "task",
      start_time: isoDateTimeOffset(0, 9, 0),
      end_time: isoDateTimeOffset(0, 9, 45),
      is_locked: false,
      status: "completed",
      rationale: "Morning focus block",
    },
    {
      id: "pi-stu-2",
      daily_plan_id: todayPlanId,
      task_id: "task-stu-2",
      category_id: studyCat,
      title: "ML Lecture 6 Notes & Flashcards",
      item_type: "task",
      start_time: isoDateTimeOffset(0, pastHour, 0),
      end_time: isoDateTimeOffset(0, pastEndHour, 0),
      is_locked: false,
      status: "missed",
      rationale: "Flagged for Plan Recovery demo",
    },
    {
      id: "pi-stu-3",
      daily_plan_id: todayPlanId,
      title: "Research Lab Seminar",
      item_type: "fixed_commitment",
      start_time: isoDateTimeOffset(0, 14, 0),
      end_time: isoDateTimeOffset(0, 15, 30),
      is_locked: true,
      status: "planned",
      rationale: "Fixed class seminar",
    },
  ];

  return {
    id: userId,
    email: "student@tempo.ai",
    password: "TempoDemo123!",
    created_at: isoDateTimeOffset(-14, 9, 0),
    profile: {
      id: "prof-stu-1",
      user_id: userId,
      display_name: "Tasmiya Noor",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      lifestyle_role: "student",
      daily_available_hours: 6,
      preferred_time: "morning",
      planning_style: "balanced",
      work_start_hour: 8,
      work_end_hour: 20,
      life_categories: ["Study", "Assignment", "Project", "Personal"],
      fixed_commitments: [
        { title: "Research Lab Seminar", days: [1, 3], start_hour: 14, start_minute: 0, end_hour: 15, end_minute: 30 },
      ],
      onboarding_completed: true,
      onboarding_completed_at: isoDateTimeOffset(-14, 9, 5),
    },
    preferences: createDefaultPreferences(),
    categories: cats,
    tasks,
    goals: [
      {
        id: "goal-stu-1",
        title: "Ace Fall Semester Midterms",
        description: "Consistent daily study blocks and on-time lab submissions.",
        category_id: studyCat,
        target_date: isoDateOffset(21),
        priority: 1,
        status: "active",
        target_hours_per_week: 10,
        progress_pct: 60,
        invested_minutes_this_week: 195,
        total_invested_minutes: 420,
        linked_task_count: 3,
        completed_task_count: 1,
        milestones: [
          { id: "ms-1", goal_id: "goal-stu-1", title: "Finish Chapters 1–4 Problem Sets", is_completed: true, sort_order: 0 },
          { id: "ms-2", goal_id: "goal-stu-1", title: "Complete ML Mock Quiz", is_completed: false, sort_order: 1 },
        ],
        created_at: isoDateTimeOffset(-14, 9, 0),
      },
    ],
    plans: [
      {
        id: todayPlanId,
        plan_date: today,
        total_planned_minutes: 195,
        feasibility_score: 0.92,
        status: "active",
        conflicts: [],
        items: todayItems,
      },
    ],
    habits: [
      {
        id: "hab-stu-1",
        title: "30m Active Recall Study",
        frequency: "daily",
        target_days_per_week: 7,
        color: "#0D9488",
        is_active: true,
        completion_dates: [today, yesterday, isoDateOffset(-2), isoDateOffset(-3), isoDateOffset(-4)],
      },
      {
        id: "hab-stu-2",
        title: "Review Lecture Notes Same Day",
        frequency: "daily",
        target_days_per_week: 5,
        color: "#EA580C",
        is_active: true,
        completion_dates: [yesterday, isoDateOffset(-2), isoDateOffset(-4), isoDateOffset(-5)],
      },
      {
        id: "hab-stu-3",
        title: "Evening Walk & Stretch",
        frequency: "weekly",
        target_days_per_week: 4,
        color: "#16A36A",
        is_active: true,
        completion_dates: [today, isoDateOffset(-2), isoDateOffset(-4), isoDateOffset(-6)],
      },
    ],
    focus_sessions: [
      {
        id: "fs-stu-1",
        title: "Submit Physics Lab Observation Log",
        task_id: "task-stu-5",
        category_id: assignCat,
        planned_minutes: 25,
        actual_minutes: 30,
        break_minutes: 5,
        interruption_count: 0,
        status: "completed",
        started_at: isoDateTimeOffset(0, 9, 0),
        ended_at: isoDateTimeOffset(0, 9, 30),
      },
      {
        id: "fs-stu-2",
        title: "ML Lecture 6 Notes",
        task_id: "task-stu-2",
        category_id: studyCat,
        planned_minutes: 25,
        actual_minutes: 25,
        break_minutes: 5,
        interruption_count: 1,
        status: "completed",
        started_at: isoDateTimeOffset(-1, 10, 0),
        ended_at: isoDateTimeOffset(-1, 10, 25),
      },
    ],
    distractions: [
      {
        id: "dist-stu-1",
        content: "Check library room booking for group study",
        status: "parked",
        focus_session_id: "fs-stu-1",
        created_at: isoDateTimeOffset(0, 9, 14),
      },
    ],
    activities: [
      {
        id: "act-stu-1",
        title: "Physics Lab Observation Log",
        category_id: assignCat,
        category_name: "Assignment",
        category_color: "#E05A47",
        task_id: "task-stu-5",
        start_time: isoDateTimeOffset(0, 9, 0),
        end_time: isoDateTimeOffset(0, 9, 35),
        duration_minutes: 35,
        completion_status: "completed",
        source: "focus_timer",
        interruption_count: 0,
        tags: ["lab"],
        created_at: isoDateTimeOffset(0, 9, 35),
      },
      {
        id: "act-stu-2",
        title: "ML Lecture Review",
        category_id: studyCat,
        category_name: "Study",
        category_color: "#0D9488",
        task_id: "task-stu-2",
        start_time: isoDateTimeOffset(-1, 9, 0),
        end_time: isoDateTimeOffset(-1, 10, 5),
        duration_minutes: 65,
        completion_status: "completed",
        source: "manual",
        interruption_count: 0,
        tags: ["ml"],
        created_at: isoDateTimeOffset(-1, 10, 5),
      },
      {
        id: "act-stu-3",
        title: "Algorithms Practice Problems",
        category_id: studyCat,
        category_name: "Study",
        category_color: "#0D9488",
        start_time: isoDateTimeOffset(-2, 10, 0),
        end_time: isoDateTimeOffset(-2, 11, 15),
        duration_minutes: 75,
        completion_status: "completed",
        source: "manual",
        interruption_count: 1,
        tags: ["algorithms"],
        created_at: isoDateTimeOffset(-2, 11, 15),
      },
    ],
    patterns: [
      {
        id: "pat-stu-1",
        pattern_type: "preferred_time_slot",
        title: "Peak Study Window: 09:00 – 11:30",
        description: "3 of your recent deep study sessions started between 09:00 and 10:00 with minimal interruptions.",
        category_name: "Study",
        confidence: 0.84,
        sample_size: 4,
        observation_period_days: 14,
        status: "active",
        metrics_json: { peak_hour: 9 },
        last_computed_at: isoDateTimeOffset(0, 8, 0),
        observations: [
          {
            id: "obs-1",
            observation_summary: "Morning sessions averaged 58m uninterrupted.",
            observed_at: isoDateTimeOffset(0, 8, 0),
            evidence_json: {},
          },
        ],
      },
    ],
    conversations: [],
    recommendations: [],
    notifications: [
      {
        id: "notif-1",
        notification_type: "deadline",
        title: "Upcoming deadline tomorrow",
        body: "Finish Linear Algebra Problem Set is due tomorrow at 17:00.",
        is_read: false,
        created_at: isoDateTimeOffset(0, 8, 0),
      },
    ],
    simulations: [],
    automation_runs: [
      {
        id: "run-1",
        job_type: "daily_briefing",
        status: "completed",
        started_at: isoDateTimeOffset(0, 8, 0),
        summary: { message: "Daily briefing ready for Tasmiya Noor." },
      },
    ],
  };
}

function buildProRecord(): StandaloneUserRecord {
  const userId = "22222222-2222-4222-8222-222222222222";
  const cats = createDefaultCategories(userId);
  const workCat = cats[3].id;
  const meetingCat = cats[4].id;
  const projectCat = cats[2].id;
  const deepCat = cats[7].id;

  const today = isoDateOffset(0);
  const yesterday = isoDateOffset(-1);

  const tasks: Task[] = [
    {
      id: "task-pro-1",
      title: "Finalize Q4 Architecture Spec",
      description: "Add database scaling benchmarks and sign-off notes.",
      category_id: deepCat,
      goal_id: "goal-pro-1",
      priority: 1,
      status: "todo",
      estimated_minutes: 60,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(1, 16, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "morning",
      postponement_count: 0,
      tags: ["architecture"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-2, 9, 0),
      updated_at: isoDateTimeOffset(-1, 15, 0),
    },
    {
      id: "task-pro-2",
      title: "Reply to Security Audit Thread",
      category_id: workCat,
      priority: 2,
      status: "todo",
      estimated_minutes: 20,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(0, 18, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "afternoon",
      postponement_count: 0,
      tags: ["security"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-1, 10, 0),
      updated_at: isoDateTimeOffset(-1, 10, 0),
    },
    {
      id: "task-pro-3",
      title: "Sprint Planning Agenda & Estimates",
      category_id: projectCat,
      priority: 2,
      status: "scheduled",
      estimated_minutes: 45,
      actual_minutes: 0,
      deadline: isoDateTimeOffset(2, 11, 0),
      is_flexible: true,
      is_recurring: false,
      preferred_time_window: "morning",
      postponement_count: 0,
      tags: ["sprint"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-2, 14, 0),
      updated_at: isoDateTimeOffset(0, 8, 30),
    },
    {
      id: "task-pro-4",
      title: "Review PR #142 Auth Middleware",
      category_id: workCat,
      goal_id: "goal-pro-1",
      priority: 1,
      status: "completed",
      estimated_minutes: 30,
      actual_minutes: 30,
      is_flexible: true,
      is_recurring: false,
      completed_at: isoDateTimeOffset(0, 10, 0),
      postponement_count: 0,
      tags: ["code-review"],
      depends_on_task_ids: [],
      created_at: isoDateTimeOffset(-1, 9, 0),
      updated_at: isoDateTimeOffset(0, 10, 0),
    },
  ];

  const todayPlanId = "plan-pro-today";
  return {
    id: userId,
    email: "demo@tempo.ai",
    password: "TempoDemo123!",
    created_at: isoDateTimeOffset(-20, 9, 0),
    profile: {
      id: "prof-pro-1",
      user_id: userId,
      display_name: "Alex Mercer",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      lifestyle_role: "professional",
      daily_available_hours: 7,
      preferred_time: "morning",
      planning_style: "balanced",
      work_start_hour: 9,
      work_end_hour: 18,
      life_categories: ["Work", "Deep Work", "Project", "Meeting"],
      fixed_commitments: [
        { title: "Daily Engineering Standup", days: [0, 1, 2, 3, 4], start_hour: 10, start_minute: 0, end_hour: 10, end_minute: 30 },
      ],
      onboarding_completed: true,
      onboarding_completed_at: isoDateTimeOffset(-20, 9, 5),
    },
    preferences: createDefaultPreferences(),
    categories: cats,
    tasks,
    goals: [
      {
        id: "goal-pro-1",
        title: "Ship TEMPO Platform v1.5",
        description: "Finalize architecture spec, auth hardening, and team rollout.",
        category_id: projectCat,
        target_date: isoDateOffset(14),
        priority: 1,
        status: "active",
        target_hours_per_week: 12,
        progress_pct: 65,
        invested_minutes_this_week: 240,
        total_invested_minutes: 620,
        linked_task_count: 2,
        completed_task_count: 1,
        milestones: [
          { id: "ms-pro-1", goal_id: "goal-pro-1", title: "Security Middleware Sign-off", is_completed: true, sort_order: 0 },
          { id: "ms-pro-2", goal_id: "goal-pro-1", title: "Q4 Architecture Review", is_completed: false, sort_order: 1 },
        ],
        created_at: isoDateTimeOffset(-20, 9, 0),
      },
    ],
    plans: [
      {
        id: todayPlanId,
        plan_date: today,
        total_planned_minutes: 105,
        feasibility_score: 0.95,
        status: "active",
        conflicts: [],
        items: [
          {
            id: "pi-pro-1",
            daily_plan_id: todayPlanId,
            task_id: "task-pro-4",
            category_id: workCat,
            title: "Review PR #142 Auth Middleware",
            item_type: "task",
            start_time: isoDateTimeOffset(0, 9, 0),
            end_time: isoDateTimeOffset(0, 9, 30),
            is_locked: false,
            status: "completed",
          },
          {
            id: "pi-pro-2",
            daily_plan_id: todayPlanId,
            category_id: meetingCat,
            title: "Daily Engineering Standup",
            item_type: "fixed_commitment",
            start_time: isoDateTimeOffset(0, 10, 0),
            end_time: isoDateTimeOffset(0, 10, 30),
            is_locked: true,
            status: "planned",
          },
          {
            id: "pi-pro-3",
            daily_plan_id: todayPlanId,
            task_id: "task-pro-3",
            category_id: projectCat,
            title: "Sprint Planning Agenda & Estimates",
            item_type: "task",
            start_time: isoDateTimeOffset(0, 11, 0),
            end_time: isoDateTimeOffset(0, 11, 45),
            is_locked: false,
            status: "planned",
          },
        ],
      },
    ],
    habits: [
      {
        id: "hab-pro-1",
        title: "Zero-Inbox Morning Triage",
        frequency: "daily",
        target_days_per_week: 5,
        color: "#0D9488",
        is_active: true,
        completion_dates: [today, yesterday, isoDateOffset(-2), isoDateOffset(-3)],
      },
      {
        id: "hab-pro-2",
        title: "60m No-Meeting Deep Work",
        frequency: "daily",
        target_days_per_week: 5,
        color: "#E05A47",
        is_active: true,
        completion_dates: [yesterday, isoDateOffset(-2), isoDateOffset(-4)],
      },
    ],
    focus_sessions: [
      {
        id: "fs-pro-1",
        title: "PR #142 Code Review",
        task_id: "task-pro-4",
        category_id: workCat,
        planned_minutes: 25,
        actual_minutes: 30,
        break_minutes: 5,
        interruption_count: 0,
        status: "completed",
        started_at: isoDateTimeOffset(0, 9, 0),
        ended_at: isoDateTimeOffset(0, 9, 30),
      },
    ],
    distractions: [
      {
        id: "dist-pro-1",
        content: "Book flight for next month offsite",
        status: "parked",
        focus_session_id: "fs-pro-1",
        created_at: isoDateTimeOffset(0, 9, 18),
      },
    ],
    activities: [
      {
        id: "act-pro-1",
        title: "Review PR #142 Auth Middleware",
        category_id: workCat,
        category_name: "Work",
        category_color: "#18181B",
        task_id: "task-pro-4",
        start_time: isoDateTimeOffset(0, 9, 0),
        end_time: isoDateTimeOffset(0, 9, 30),
        duration_minutes: 30,
        completion_status: "completed",
        source: "focus_timer",
        interruption_count: 0,
        tags: ["code-review"],
        created_at: isoDateTimeOffset(0, 9, 30),
      },
      {
        id: "act-pro-2",
        title: "Architecture Design Doc",
        category_id: deepCat,
        category_name: "Deep Work",
        category_color: "#0F766E",
        start_time: isoDateTimeOffset(-1, 10, 30),
        end_time: isoDateTimeOffset(-1, 12, 0),
        duration_minutes: 90,
        completion_status: "completed",
        source: "manual",
        interruption_count: 1,
        tags: ["architecture"],
        created_at: isoDateTimeOffset(-1, 12, 0),
      },
    ],
    patterns: [
      {
        id: "pat-pro-1",
        pattern_type: "preferred_time_slot",
        title: "Deep Work Window: 09:00 – 12:00",
        description: "Morning blocks show highest completion before afternoon meetings.",
        category_name: "Deep Work",
        confidence: 0.86,
        sample_size: 4,
        observation_period_days: 14,
        status: "active",
        metrics_json: {},
        last_computed_at: isoDateTimeOffset(0, 8, 0),
        observations: [],
      },
    ],
    conversations: [],
    recommendations: [],
    notifications: [
      {
        id: "notif-pro-1",
        notification_type: "deadline",
        title: "Q4 Spec due tomorrow",
        body: "Finalize Q4 Architecture Spec has a deadline tomorrow at 16:00.",
        is_read: false,
        created_at: isoDateTimeOffset(0, 8, 30),
      },
    ],
    simulations: [],
    automation_runs: [],
  };
}

export function loadStandaloneDB(): StandaloneDB {
  if (typeof window === "undefined") {
    return { version: 1, users: {}, sessions: {} };
  }
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StandaloneDB;
      if (parsed && parsed.users) return parsed;
    }
  } catch {
    // fallback to clean seed
  }
  const stu = buildStudentRecord();
  const pro = buildProRecord();
  const seeded: StandaloneDB = {
    version: 1,
    users: {
      [stu.id]: stu,
      [pro.id]: pro,
    },
    sessions: {},
  };
  saveStandaloneDB(seeded);
  return seeded;
}

export function saveStandaloneDB(db: StandaloneDB): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch {
    // ignore storage quota errors
  }
}
