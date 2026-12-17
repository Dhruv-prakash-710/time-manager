"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, clearStoredTokens, getStoredAccessToken, setStoredTokens } from "@/lib/api-client";
import type { AuthResponse, MeResponse } from "@/lib/types";

interface AuthContextValue {
  user: MeResponse | null;
  loading: boolean;
  error: string | null;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthResponse>;
  register: (email: string, password: string, displayName?: string, timezone?: string) => Promise<AuthResponse>;
  logout: () => Promise<void>;
  theme: "dark" | "light";
  toggleTheme: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("light");

  const applyTheme = useCallback((nextTheme: "dark" | "light") => {
    setTheme(nextTheme);
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("light", nextTheme === "light");
      localStorage.setItem("tempo_theme", nextTheme);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getStoredAccessToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<MeResponse>("/users/me");
      setUser(me);
      setError(null);
      if (me.preferences?.theme === "light" || me.preferences?.theme === "dark") {
        applyTheme(me.preferences.theme);
      }
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("tempo_theme") : null;
    if (saved === "light" || saved === "dark") {
      applyTheme(saved);
    } else {
      applyTheme("light");
    }
    refreshUser();
  }, [applyTheme, refreshUser]);

  const login = async (email: string, password: string): Promise<AuthResponse> => {
    const res = await apiFetch<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredTokens(res.access_token, res.refresh_token);
    await refreshUser();
    return res;
  };

  const register = async (
    email: string,
    password: string,
    displayName?: string,
    timezone?: string
  ): Promise<AuthResponse> => {
    const res = await apiFetch<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        display_name: displayName,
        timezone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      }),
    });
    setStoredTokens(res.access_token, res.refresh_token);
    await refreshUser();
    return res;
  };

  const logout = async () => {
    try {
      if (getStoredAccessToken()) {
        await apiFetch("/auth/logout", { method: "POST" });
      }
    } catch {
      // ignore network error on logout
    } finally {
      clearStoredTokens();
      setUser(null);
    }
  };

  const toggleTheme = async () => {
    const next = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    if (user) {
      try {
        await apiFetch("/users/me/preferences", {
          method: "PATCH",
          body: JSON.stringify({ theme: next }),
        });
      } catch {
        // non-blocking preference sync
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, error, refreshUser, login, register, logout, theme, toggleTheme }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
