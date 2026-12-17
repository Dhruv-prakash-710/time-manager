import { handleStandaloneRequest, StandaloneHttpError } from "@/lib/standalone-engine";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

const ACCESS_TOKEN_KEY = "tempo_access_token";
const REFRESH_TOKEN_KEY = "tempo_refresh_token";
const STANDALONE_ACTIVE_KEY = "tempo_standalone_active";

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
  if (accessToken.startsWith("local-")) {
    localStorage.setItem(STANDALONE_ACTIVE_KEY, "true");
  } else {
    localStorage.removeItem(STANDALONE_ACTIVE_KEY);
  }
}

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(STANDALONE_ACTIVE_KEY);
}

export function isStandaloneMode(): boolean {
  if (process.env.NEXT_PUBLIC_STANDALONE_DEMO === "true") return true;
  if (process.env.NEXT_PUBLIC_HAS_BACKEND === "false" && !process.env.NEXT_PUBLIC_API_URL) return true;
  if (typeof window !== "undefined") {
    const tok = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (tok?.startsWith("local-") || localStorage.getItem(STANDALONE_ACTIVE_KEY) === "true") {
      return true;
    }
  }
  return false;
}

async function runStandalone<T>(path: string, options: RequestInit, token: string | null): Promise<T> {
  if (typeof window !== "undefined") {
    localStorage.setItem(STANDALONE_ACTIVE_KEY, "true");
  }
  try {
    return await handleStandaloneRequest<T>(path, options, token);
  } catch (err) {
    if (err instanceof StandaloneHttpError) {
      throw new ApiError(err.message, err.status);
    }
    throw err;
  }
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
  const forceNoFallback = process.env.NEXT_PUBLIC_STANDALONE_DEMO === "false";

  if (
    process.env.NEXT_PUBLIC_STANDALONE_DEMO === "true" ||
    (process.env.NEXT_PUBLIC_HAS_BACKEND === "false" && !process.env.NEXT_PUBLIC_API_URL) ||
    (token && token.startsWith("local-") && !forceNoFallback)
  ) {
    return runStandalone<T>(path, options, token);
  }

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
    if (!forceNoFallback) {
      return runStandalone<T>(path, options, token);
    }
    throw new ApiError(
      "Cannot reach TEMPO backend API. Verify BACKEND_INTERNAL_URL (or NEXT_PUBLIC_API_URL) and CORS_ORIGINS.",
      503,
      "backend_unreachable"
    );
  }

  const contentType = res.headers.get("content-type") || "";
  const isProxyUnavailable =
    res.status === 502 ||
    res.status === 503 ||
    res.status === 504 ||
    (res.status === 500 && !contentType.includes("application/json"));

  if (isProxyUnavailable && !forceNoFallback) {
    return runStandalone<T>(path, options, token);
  }

  if (!res.ok) {
    throw await parseError(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}
