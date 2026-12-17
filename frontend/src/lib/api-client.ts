const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

const ACCESS_TOKEN_KEY = "tempo_access_token";
const REFRESH_TOKEN_KEY = "tempo_refresh_token";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code = "api_error", details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function setStoredTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    const err = body?.error;
    if (err) {
      return new ApiError(err.message || "Request failed", res.status, err.code || "api_error", err.details);
    }
    return new ApiError(body?.detail || "Request failed", res.status);
  } catch {
    return new ApiError(`HTTP ${res.status}`, res.status);
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredAccessToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    const isLocal =
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
    throw new ApiError(
      isLocal
        ? "Cannot reach TEMPO backend on port 8000. Verify uvicorn is running (backend\\.venv\\Scripts\\uvicorn.exe app.main:app --reload --port 8000)."
        : "Cannot reach TEMPO backend API. Verify BACKEND_INTERNAL_URL (or NEXT_PUBLIC_API_URL) and backend CORS_ORIGINS are configured.",
      503,
      "backend_unreachable"
    );
  }

  if (!res.ok) {
    throw await parseError(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}
