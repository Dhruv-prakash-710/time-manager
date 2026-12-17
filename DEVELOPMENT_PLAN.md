# TEMPO AI — Development Plan ("Simplify Your Day.")

> **Product:** TEMPO AI — AI Productivity Platform for College Students & Working Professionals  
> **Tagline:** *Simplify Your Day.*  
> **Design Inspiration:** Linear & Notion (deep navy `#0B1220`, slate surface `#151F30`, subtle indigo `#6366F1` accents, clean dark-first & light mode).

---

## 1. Streamlined Product Architecture

TEMPO AI focuses on 9 core, distraction-free workspaces in the primary sidebar:

1. **Dashboard** (`/dashboard`) — Personalized greeting, role-adapted labels (Student vs. Working Professional), compact KPI cards, daily progress bar, today's schedule, quick-add task, weekly productivity chart, habit summary, upcoming deadlines, and AI daily suggestion.
2. **My Tasks** (`/tasks`) — Full CRUD with Low / Medium / High priorities, due date, category, estimated duration, completion toggle, search, filtering, and sorting.
3. **Planner** (`/planner`) — Daily & weekly visual timeline, add/edit/delete schedule blocks, conflict detection, and easy block rearrangement.
4. **Calendar** (`/calendar`) — Monthly & weekly calendar displaying tasks, deadlines, and schedule events; click any date to view or add activities.
5. **Habits** (`/habits`) — Custom daily/weekly habits, one-click completion, streak tracking, weekly consistency matrix, and progress charts.
6. **Focus Mode** (`/focus`) — Pomodoro timer with custom focus & break durations, start/pause/reset, task linking, and saved session history.
7. **Analytics** (`/analytics`) — Daily & weekly task completion, study/work hours, focus minutes, habit consistency, and productivity trends.
8. **AI Assistant** (`/assistant`) — Suggest priorities, recommend next task, break large tasks into smaller steps, summarize weekly productivity, and propose realistic daily schedules (requiring user confirmation before modifying the schedule, with graceful fallback if Gemini API is unavailable).
9. **Settings** (`/settings`) — Profile, Student/Professional role switch, daily available hours, preferred time window, theme toggle, and data export.

---

## 2. Database Tables

- `users`, `user_profiles` (`lifestyle_role`: `student` | `professional`, `daily_available_hours`, `preferred_time`, `main_goals`), `user_preferences`
- `categories`, `tasks`, `daily_plans`, `plan_items` (schedule events)
- `habits`, `habit_completions`
- `focus_sessions`, `ai_insights` (AI suggestions), `ai_conversations`, `ai_messages`, `recommendation_actions`

---

## 3. Phase-by-Phase Execution Checklist

- [x] **Phase 1:** Inspect existing project, update `DEVELOPMENT_PLAN.md`, add `daily_available_hours` / `preferred_time` / `habits` / `habit_completions` models & Alembic migration, refine onboarding & Linear-inspired sidebar.
- [x] **Phase 2:** Role-adapted Dashboard (`/dashboard`) + full My Tasks workspace (`/tasks` with search, filter, sort, Low/Medium/High priority, CRUD).
- [x] **Phase 3:** Daily & Weekly Planner (`/planner`), Monthly & Weekly Calendar (`/calendar`), and Habits Tracker (`/habits` with streaks & consistency charts).
- [x] **Phase 4:** Pomodoro Focus Mode (`/focus` with start/pause/reset & custom focus/break durations) + clean Analytics (`/analytics`).
- [x] **Phase 5:** Focused AI Assistant (`/assistant` with task breakdown, priority suggestions, weekly summary, next-task recommendation, schedule generation with confirmation, and Gemini fallback).
- [x] **Phase 6:** Settings (`/settings`), updated demo seed (`demo@tempo.ai` & `student@tempo.ai`), Pytest suite, and Next.js production build verification.
