# TEMPO AI — Database Schema & Entity Relationships

All tables use **UUID v4 primary keys**, **UTC timezone-aware timestamps** (`created_at`, `updated_at`), **explicit foreign key constraints**, **composite user-scoped indexes**, and **PostgreSQL JSONB** for extensible metadata.

## 1. Complete Table Inventory (25 Tables)

| # | Table | Ownership / Scope | Purpose |
|---|-------|-------------------|---------|
| 1 | `users` | Root identity | Account email, password hash (local mode), auth provider ID, active status |
| 2 | `user_profiles` | 1:1 `users` | Display name, timezone, planning style, working hours, onboarding state |
| 3 | `user_preferences` | 1:1 `users` | Theme, notification/automation toggles, break rules, privacy settings |
| 4 | `categories` | `user_id` | Life & activity categories (color, icon, type, fixed/flexible defaults) |
| 5 | `activities` | `user_id` | Manually logged historical time records (start, end, duration, mood, energy, status) |
| 6 | `activity_tags` | `user_id` + `activity_id` | Normalized tags attached to activities for granular filtering |
| 7 | `tasks` | `user_id` | Actionable tasks with priority, deadline, estimated duration, postponement count |
| 8 | `task_dependencies` | `user_id` | Directed acyclic dependency edges (`task_id` depends on `depends_on_task_id`) |
| 9 | `goals` | `user_id` | Long-term objectives with target dates, priority, status, target hours |
| 10 | `goal_milestones` | `user_id` + `goal_id` | Ordered milestones breaking down goals |
| 11 | `daily_plans` | `user_id` | Date-indexed schedule containers (`plan_date`, feasibility score, notes) |
| 12 | `plan_items` | `user_id` + `daily_plan_id` | Scheduled blocks (task, fixed commitment, break, buffer) with start/end |
| 13 | `routine_patterns` | `user_id` | Discovered deterministic routine patterns (confidence, sample size, period) |
| 14 | `routine_observations` | `user_id` + `pattern_id` | Traceable evidence linking patterns to underlying activity IDs & metrics |
| 15 | `focus_sessions` | `user_id` | Focus timer sessions linked to tasks, break counts, manual interruptions |
| 16 | `ai_insights` | `user_id` | Evidence-backed insights with status (`active`, `dismissed`, `corrected`) |
| 17 | `ai_conversations` | `user_id` | Persistent AI Personal Advisor chat threads |
| 18 | `ai_messages` | `user_id` + `conversation_id` | Individual user/assistant/tool messages with citations & token usage |
| 19 | `simulations` | `user_id` | Digital Twin & What-If scenarios (parameters, baseline vs alternative diff) |
| 20 | `feedback` | `user_id` | User corrections/ratings on insights, predictions, and recommendations |
| 21 | `recommendation_actions` | `user_id` | Proposed schedule/task mutations awaiting explicit user approval |
| 22 | `notifications` | `user_id` | In-app notifications (deadlines, briefings, weekly reports, conflicts) |
| 23 | `agent_runs` | `user_id` (nullable for system) | Execution history, latency, token usage, and errors for AI & background jobs |
| 24 | `audit_logs` | `user_id` | Immutable security & privacy audit trail (logins, exports, deletions, approvals) |
| 25 | `subscriptions` | `user_id` | SaaS plan tier (`free_beta`, `pro`, `executive`), status, period bounds |

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--|| user_profiles : has
    users ||--|| user_preferences : has
    users ||--|| subscriptions : holds
    users ||--o{ categories : defines
    users ||--o{ goals : owns
    goals ||--o{ goal_milestones : contains
    goals ||--o{ tasks : drives
    categories ||--o{ tasks : classifies
    categories ||--o{ activities : classifies
    tasks ||--o{ task_dependencies : depends_on
    tasks ||--o{ activities : logged_against
    tasks ||--o{ focus_sessions : focused_on
    activities ||--o{ activity_tags : tagged_with
    users ||--o{ daily_plans : plans
    daily_plans ||--o{ plan_items : schedules
    tasks ||--o{ plan_items : allocated_in
    users ||--o{ routine_patterns : exhibits
    routine_patterns ||--o{ routine_observations : evidenced_by
    users ||--o{ ai_insights : receives
    users ||--o{ ai_conversations : chats
    ai_conversations ||--o{ ai_messages : contains
    users ||--o{ simulations : runs
    users ||--o{ recommendation_actions : approves
    users ||--o{ feedback : submits
    users ||--o{ notifications : receives
    users ||--o{ agent_runs : triggers
    users ||--o{ audit_logs : records
```

## 3. Row-Level Security Strategy

In PostgreSQL (including Supabase):
- RLS is enabled on all 24 user-owned tables (`user_profiles` through `subscriptions`).
- Policies enforce `user_id = COALESCE(auth.uid(), NULLIF(current_setting('app.current_user_id', true), '')::uuid)`.
- Application queries also apply explicit `.where(Model.user_id == current_user.id)` filters for defense-in-depth.
