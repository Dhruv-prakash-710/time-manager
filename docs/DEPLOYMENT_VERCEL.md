# Deploying TEMPO AI to Vercel

TEMPO AI supports **two deployment options**:

## Option A: Frontend-Only on Vercel (Fastest — Zero Backend / Zero Database Required)
Deploy **only `frontend/`** on Vercel! When `BACKEND_INTERNAL_URL` and `NEXT_PUBLIC_API_URL` are not set, TEMPO AI automatically runs in **Standalone Demo Mode**:
- Pre-seeded accounts ready out of the box:
  - **Student Demo (`Tasmiya Noor`)**: `student@tempo.ai` / `TempoDemo123!`
  - **Pro Demo (`Alex Mercer`)**: `demo@tempo.ai` / `TempoDemo123!`
  - Plus creating/onboarding new accounts in the browser
- Persisted locally in each visitor's browser `localStorage`
- **Optional Gemini AI on Vercel**: Add `GEMINI_API_KEY` in Vercel Environment Variables and Brain Dump & AI Assistant will use Gemini securely via Next.js `/api/gemini` (without exposing keys to the browser). If omitted, Smart Fallback runs automatically.

### Vercel Setup (Option A)
1. In **Vercel Dashboard → Add New Project**, import **`Dhruv-prakash-710/time-manager`**.
2. Set **Root Directory** to `frontend`.
3. Leave `BACKEND_INTERNAL_URL` unset (and optionally add `GEMINI_API_KEY`).
4. Click **Deploy** — your live app works immediately!

---

## Option B: Full-Stack Production (Vercel + Render + Supabase PostgreSQL)
For multi-device database persistence, OR-Tools scheduling, and Scikit-learn predictions:
1. Create a **Supabase PostgreSQL** database and copy `DATABASE_URL`.
2. Deploy **`backend/`** on Render using [render.yaml](../render.yaml) and [backend/Dockerfile](../backend/Dockerfile).
3. In Vercel (`Root Directory = frontend`), set `BACKEND_INTERNAL_URL=https://<your-render-service>.onrender.com`.
4. Update `FRONTEND_URL` and `CORS_ORIGINS` on Render to your live `https://<your-app>.vercel.app` domain.
