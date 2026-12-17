export interface UserSummary {
  id: string;
  email: string;
  auth_provider: string;
  is_verified: boolean;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: UserSummary;
  onboarding_completed: boolean;
}

export interface FixedCommitment {
  title: string;
  days: number[];
  start_hour: number;
  start_minute: number;
  end_hour: number;
  end_minute: number;
}

export interface UserProfile {
  id: string;
  user_id: string;
  display_name: string;
  timezone: string;
  lifestyle_role: string;
  daily_available_hours: number;
  preferred_time: string;
  planning_style: string;
  work_start_hour: number;
  work_end_hour: number;
  life_categories: string[];
  fixed_commitments: FixedCommitment[];
  onboarding_completed: boolean;
  onboarding_completed_at?: string | null;
}

export function getRoleLabels(role?: string) {
  const isStudent = role === "student";
  return {
    isStudent,
    roleBadge: isStudent ? "College Student" : "Working Professional",
    hoursLabel: isStudent ? "Study Hours" : "Work Hours",
    deadlinesLabel: isStudent ? "Assignments & Deadlines" : "Deliverables & Deadlines",
    focusLabel: isStudent ? "Study Focus" : "Deep Focus",
    scheduleLabel: isStudent ? "Classes & Study Schedule" : "Today's Schedule",
    scheduleEmptyTitle: isStudent ? "No classes or study blocks scheduled today" : "No meetings or work blocks scheduled today",
    tasksLabel: isStudent ? "Assignments & Tasks" : "Tasks & Deliverables",
  };
}

export interface UserPreferences {
  theme: "dark" | "light";
  default_focus_minutes: number;
  default_break_minutes: number;
  buffer_minutes_between_tasks: number;
  auto_daily_briefing: boolean;
  auto_weekly_report: boolean;
  auto_deadline_reminders: boolean;
  auto_routine_analysis: boolean;
  require_approval_for_schedule_changes: boolean;
  ai_personalization_enabled: boolean;
  notification_channels: Record<string, boolean>;
}

export interface MeResponse {
  id: string;
  email: string;
  auth_provider: string;
  is_verified: boolean;
  created_at: string;
  profile: UserProfile;
  preferences: UserPreferences;
  plan_tier: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  icon: string;
  kind: string;
  is_default: boolean;
}

export interface Activity {
  id: string;
  title: string;
  category_id?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  task_id?: string | null;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  notes?: string | null;
  mood_score?: number | null;
  energy_score?: number | null;
  completion_status: "completed" | "partial" | "interrupted";
  source: string;
  interruption_count: number;
  tags: string[];
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  category_id?: string | null;
  goal_id?: string | null;
  priority: number;
  status: "todo" | "scheduled" | "in_progress" | "completed" | "deferred" | "cancelled";
  estimated_minutes: number;
  actual_minutes: number;
  deadline?: string | null;
  is_flexible: boolean;
  is_recurring: boolean;
  recurrence_rule?: string | null;
  preferred_time_window?: "morning" | "afternoon" | "evening" | null;
  postponement_count: number;
  completed_at?: string | null;
  tags: string[];
  depends_on_task_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  goal_id: string;
  title: string;
  due_date?: string | null;
  is_completed: boolean;
  completed_at?: string | null;
  sort_order: number;
}

export interface Goal {
  id: string;
  title: string;
  description?: string | null;
  category_id?: string | null;
  target_date?: string | null;
  priority: number;
  status: "active" | "paused" | "completed" | "archived";
  target_hours_per_week: number;
  progress_pct: number;
  invested_minutes_this_week: number;
  total_invested_minutes: number;
  linked_task_count: number;
  completed_task_count: number;
  milestones: Milestone[];
  created_at: string;
}

export interface PlanItem {
  id: string;
  daily_plan_id: string;
  task_id?: string | null;
  category_id?: string | null;
  title: string;
  item_type: "task" | "fixed_commitment" | "break" | "buffer";
  start_time: string;
  end_time: string;
  is_locked: boolean;
  status: "planned" | "completed" | "missed" | "rescheduled";
  rationale?: string | null;
}

export interface DailyPlan {
  id: string;
  plan_date: string;
  total_planned_minutes: number;
  feasibility_score: number;
  status: string;
  notes?: string | null;
  conflicts: Array<{ item_a: string; item_b: string; overlap_minutes: number }>;
  items: PlanItem[];
}

export interface RoutinePattern {
  id: string;
  pattern_type: string;
  title: string;
  description: string;
  category_name?: string | null;
  confidence: number;
  sample_size: number;
  observation_period_days: number;
  status: "active" | "dismissed" | "corrected";
  metrics_json: Record<string, unknown>;
  last_computed_at: string;
  observations: Array<{
    id: string;
    observation_summary: string;
    observed_at: string;
    evidence_json: Record<string, unknown>;
  }>;
}

export interface Habit {
  id: string;
  title: string;
  description?: string | null;
  category_id?: string | null;
  frequency: "daily" | "weekly";
  target_days_per_week: number;
  color: string;
  is_active: boolean;
  completed_today: boolean;
  current_streak: number;
  best_streak: number;
  weekly_completions: Array<{ date: string; completed: boolean }>;
  completed_last_7_days: number;
  weekly_consistency_pct: number;
  total_completions: number;
}

export interface DashboardSummary {
  date: string;
  greeting_name: string;
  planned_minutes_today: number;
  logged_minutes_today: number;
  logged_minutes_week: number;
  focus_minutes_today: number;
  completed_tasks_count: number;
  completed_tasks_today: number;
  pending_tasks_count: number;
  upcoming_deadlines: Task[];
  active_focus_session?: Record<string, unknown> | null;
  today_plan_items: PlanItem[];
  recent_activities: Activity[];
  time_distribution_week: Array<{ name: string; color: string; minutes: number }>;
  weekly_goal_progress: Array<{
    id: string;
    title: string;
    target_hours_per_week: number;
    invested_hours: number;
    progress_pct: number;
  }>;
  habit_summary: {
    total_habits: number;
    completed_today: number;
    weekly_consistency_pct: number;
  };
  weekly_productivity_series: Array<{
    date: string;
    day: string;
    hours: number;
    completed_tasks: number;
  }>;
  daily_progress_pct: number;
  daily_progress_basis: string;
  ai_insights: Array<{
    id: string;
    title: string;
    summary: string;
    confidence: number;
    sample_size: number;
    evidence_summary: string;
  }>;
  ai_status?: {
    gemini_connected: boolean;
    mode: string;
  };
  recommended_next_action?: {
    title: string;
    reason: string;
    action_href: string;
    action_label?: string;
    is_demo_fallback?: boolean;
  } | null;
  momentum?: MomentumScoreData;
}

export interface MomentumPillar {
  key: string;
  label: string;
  max_points: number;
  earned_points: number;
  applicable: boolean;
  pct: number | null;
  value_label: string;
  explanation: string;
}

export interface MomentumTrendPoint {
  date: string;
  day: string;
  score: number | null;
  is_rest_day: boolean;
}

export interface MomentumScoreData {
  date: string;
  score: number;
  has_data: boolean;
  is_rest_day: boolean;
  status_label: string;
  weekly_average: number;
  breakdown: MomentumPillar[];
  weekly_trend: MomentumTrendPoint[];
}

export interface BrainDumpExtractedItem {
  temp_id: string;
  title: string;
  description?: string | null;
  priority: number;
  category_id?: string | null;
  category_name: string;
  suggested_deadline?: string | null;
  estimated_minutes: number;
  save_to_tasks: boolean;
  save_to_planner: boolean;
  reason: string;
}

export interface EnergySuggestion {
  score: number;
  task_id: string;
  title: string;
  priority: number;
  estimated_minutes: number;
  deadline?: string | null;
  category_id?: string | null;
  category_name: string;
  category_color: string;
  energy_match_label: string;
  fits_available_time: boolean;
  suggested_start?: string | null;
  suggested_end?: string | null;
  reason: string;
}

export interface PlanRecoveryMove {
  plan_item_id: string;
  task_id?: string | null;
  title: string;
  detection_reason: string;
  previous_start: string;
  previous_end: string;
  proposed_start: string;
  proposed_end: string;
  duration_minutes: number;
  target_date: string;
  fits_today: boolean;
  priority: number;
  deadline?: string | null;
  why: string;
}

export interface PlanRecoveryPreview {
  recommendation_id?: string | null;
  plan_date: string;
  missed_count: number;
  remaining_available_minutes_today: number;
  summary: string;
  moves: PlanRecoveryMove[];
  requires_confirmation: boolean;
}

export interface DistractionItem {
  id: string;
  content: string;
  status: "parked" | "converted" | "dismissed";
  focus_session_id?: string | null;
  converted_task_id?: string | null;
  created_at: string;
}
