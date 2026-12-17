# TEMPO AI — *Your Life, Understood.*

An AI-powered **Personal Intelligence & Life Operating System** built with Next.js (App Router), TypeScript, Tailwind CSS, FastAPI, PostgreSQL (Supabase compatible), Redis, Google Gemini API, Pandas, NumPy, Scikit-learn, and Google OR-Tools.

## Core Loop

`LEARN → UNDERSTAND → PREDICT → OPTIMIZE → IMPROVE`

## Quick Start

1. Copy `.env.example` to `.env` (and `frontend/.env.local`).
2. Start PostgreSQL and Redis via Docker:
   ```bash
   docker compose up -d postgres redis
   ```
3. Backend setup:
   ```bash
   cd backend
   python -m venv .venv
   # Activate venv, then:
   pip install -r requirements.txt
   alembic upgrade head
   uvicorn app.main:app --reload
   ```
4. Frontend setup:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

See `DEVELOPMENT_PLAN.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, and `docs/DESIGN_SYSTEM.md` for full specifications.
