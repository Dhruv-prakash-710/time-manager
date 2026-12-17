"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Briefcase, GraduationCap, Loader2, Moon, Sparkles, Sun } from "lucide-react";
import { TempoLogo } from "@/components/brand/TempoLogo";
import { useAuth } from "@/hooks/useAuth";

const DEMO_ACCOUNTS = [
  {
    id: "student",
    label: "Fill Student Demo",
    sublabel: "Tasmiya Noor • Student",
    email: "student@tempo.ai",
    password: "TempoDemo123!",
    icon: GraduationCap,
  },
  {
    id: "professional",
    label: "Fill Pro Demo",
    sublabel: "Alex Mercer • Professional",
    email: "demo@tempo.ai",
    password: "TempoDemo123!",
    icon: Briefcase,
  },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const { login, theme, toggleTheme } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [filledDemo, setFilledDemo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const performLogin = async (loginEmail: string, loginPassword: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await login(loginEmail, loginPassword);
      router.push(res.onboarding_completed ? "/dashboard" : "/onboarding");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in");
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(email, password);
  };

  const handleFillDemo = (acc: (typeof DEMO_ACCOUNTS)[number]) => {
    setEmail(acc.email);
    setPassword(acc.password);
    setFilledDemo(acc.id);
    setError(null);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10 bg-[var(--bg-canvas)] bg-[radial-gradient(ellipse_at_top_left,_rgba(224,90,71,0.09),_transparent_50%),radial-gradient(ellipse_at_bottom_right,_rgba(13,148,136,0.09),_transparent_50%)] relative">
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-5 right-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shadow-sm cursor-pointer"
        aria-label="Toggle color theme"
      >
        {theme === "dark" ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-[#E05A47]" />}
        <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
      </button>

      <div className="w-full max-w-md tempo-card p-8">
        <Link href="/" className="inline-block mb-6">
          <TempoLogo size={32} />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">Sign in to TEMPO AI — Simplify Your Day.</p>

        {/* Quick Fill Demo Credentials */}
        <div className="mt-5 p-3.5 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#E05A47]">
              <Sparkles className="w-3.5 h-3.5" /> Quick Demo Credentials
            </span>
            {filledDemo && (
              <span className="text-[11px] text-[var(--success)] font-medium">Credentials filled!</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => {
              const Icon = acc.icon;
              const active = filledDemo === acc.id;
              const iconColor = acc.id === "student" ? "text-[#0D9488]" : "text-[#E05A47]";
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => handleFillDemo(acc)}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    active
                      ? "bg-[var(--bg-surface)] border-[#E05A47] ring-1 ring-[#E05A47]/25"
                      : "bg-[var(--bg-surface)]/85 border-[var(--border-subtle)] hover:border-[#D97706]/50"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Icon className={`w-3.5 h-3.5 ${iconColor} shrink-0`} />
                    <span className="truncate">{acc.label}</span>
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)] mt-0.5 truncate">{acc.sublabel}</p>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/40 text-xs text-[#F43F5E]">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="password" className="block text-xs font-medium text-[var(--text-secondary)]">
                Password
              </label>
              <Link href="/reset-password" className="text-xs text-[var(--primary)] hover:underline">
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-lg tempo-cta text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-sm"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Sign in <ArrowRight className="w-4 h-4" /></>}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
          New to TEMPO?{" "}
          <Link href="/register" className="text-[var(--primary)] font-medium hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
