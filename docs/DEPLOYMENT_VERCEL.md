# Deploying TEMPO AI to Vercel

TEMPO AI uses a split architecture:
- **Frontend (`frontend/`)**: Next.js 15 App Router → deploys on **Vercel**
- **Database**: PostgreSQL → **Supabase PostgreSQL**
- **Backend (`backend/`)**: Python FastAPI (`ortools`, `scikit-learn`, `pandas`, `google-genai`) → **Render / Railway / Fly.io** *(hosted separately because scientific/optimization Python wheels exceed Vercel's 250 MB serverless function limit)*

---

## Step 1: Set Up Database (Supabase PostgreSQL)
1. Create a free project in **Supabase** and copy the **Postgres Connection String (URI)**.
2. Use it as `DATABASE_URL` (the backend automatically normalizes `postgresql://` to `postgresql+psycopg://`).

---

## Step 2: Deploy Backend (`backend/`) to Render or Railway
A ready-to-use `render.yaml` Blueprint and `backend/Dockerfile` are included in the repository root.

Set these environment variables on your backend host:
- `APP_ENV=production`
- `DEBUG=false`
- `SECRET_KEY=<long random hex string>`
- `DATABASE_URL=<your Supabase Postgres URI>`
- `AUTH_MODE=local` *(or `supabase` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`)*
- `GEMINI_API_KEY=<your Gemini API key>` *(optional; Smart Fallback works without it)*
- `FRONTEND_URL=https://your-app.vercel.app`
- `CORS_ORIGINS=https://your-app.vercel.app`

Note: `backend/Dockerfile` runs `alembic upgrade head` automatically before starting `uvicorn`.
To seed the two demo accounts (`demo@tempo.ai` and `student@tempo.ai` / `Tasmiya Noor`) in production Postgres, run once inside your backend shell:
```bash
python seed_demo.py
```

---

## Step 3: Push to GitHub & Deploy Frontend (`frontend/`) on Vercel
1. Initialize/push your repository to GitHub (`.gitignore` already excludes `.env`, `.env.local`, `.venv`, `node_modules`, and `*.db`).
2. In **Vercel Dashboard → Add New Project**, import your GitHub repository.
3. Set **Root Directory** to `frontend`.
4. Add Environment Variables in Vercel:
   - `BACKEND_INTERNAL_URL=https://your-backend-url.onrender.com` *(used by `frontend/next.config.ts` to proxy `/api/v1/*` cleanly)*
   - `NEXT_PUBLIC_AUTH_MODE=local` *(or `supabase`)*
   - *(Optional if using Supabase Auth)* `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Click **Deploy**.
6. After Vercel gives you your live `https://<project>.vercel.app` domain, update `FRONTEND_URL` and `CORS_ORIGINS` on your backend host to match it.
