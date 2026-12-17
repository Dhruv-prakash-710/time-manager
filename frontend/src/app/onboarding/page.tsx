"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Briefcase, CheckCircle2, GraduationCap, Loader2, Plus, Trash2 } from "lucide-react";
import { TempoLogo } from "@/components/brand/TempoLogo";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";

const PREFERRED_WINDOWS = [
  { id: "morning", label: "Morning (07:00 – 12:00)", start: 8, end: 16 },
  { id: "afternoon", label: "Afternoon (12:00 – 17:00)", start: 10, end: 18 },
  { id: "evening", label: "Evening (17:00 – 22:00)", start: 13, end: 21 },
  { id: "flexible", label: "Flexible throughout day", start: 9, end: 17 },
];

export default function OnboardingPage() {
  const router = useRouter();
  const { user, loading, refreshUser } = useAuth();
  const [role, setRole] = useState<"student" | "professional">("student");
  const [name, setName] = useState("");
  const [dailyHours, setDailyHours] = useState(6);
  const [preferredTime, setPreferredTime] = useState("morning");
  const [goals, setGoals] = useState<string[]>(["Stay on top of weekly priorities"]);
  const [newGoal, setNewGoal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    } else if (user) {
      setName(user.profile.display_name || "");
      if (user.profile.lifestyle_role === "professional") setRole("professional");
    }
  }, [loading, user, router]);

  const addGoal = () => {
    const trimmed = newGoal.trim();
    if (!trimmed) return;
    setGoals((prev) => [...prev, trimmed]);
    setNewGoal("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const windowSpec = PREFERRED_WINDOWS.find((w) => w.id === preferredTime) || PREFERRED_WINDOWS[0];
    try {
      await apiFetch("/users/me/onboarding", {
        method: "POST",
        body: JSON.stringify({
          display_name: name.trim() || "TEMPO User",
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          lifestyle_role: role,
          daily_available_hours: dailyHours,
          preferred_time: preferredTime,
          work_start_hour: windowSpec.start,
          work_end_hour: windowSpec.end,
          life_categories:
            role === "student"
              ? ["Coursework", "Assignments", "Projects", "Health"]
              : ["Deep Work", "Meetings", "Projects", "Personal"],
          personal_goals: goals.filter((g) => g.trim()).map((title) => ({ title, target_hours_per_week: 5 })),
          planning_style: "balanced",
        }),
      });
      await refreshUser();
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete onboarding");
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) return null;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 flex items-center justify-center">
      <form onSubmit={handleSubmit} className="w-full max-w-xl tempo-card p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <TempoLogo size={28} />
          <span className="text-xs text-[var(--text-muted)]">Quick Setup</span>
        </div>

        <div>
          <h1 className="text-2xl font-bold tracking-tight">Personalize your workspace</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Tell TEMPO how you work or study so we can tailor your dashboard and schedule suggestions.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/40 text-xs text-[#F43F5E]">
            {error}
          </div>
        )}

        {/* User Type */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">I am a...</label>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRole("student")}
              className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                role === "student"
                  ? "bg-[#6366F1]/15 border-[#6366F1]"
                  : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#6366F1]/40"
              }`}
            >
              <GraduationCap className="w-5 h-5 text-[#6366F1] mb-2" />
              <p className="text-sm font-semibold">College Student</p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">Classes, assignments &amp; study blocks</p>
            </button>
            <button
              type="button"
              onClick={() => setRole("professional")}
              className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                role === "professional"
                  ? "bg-[#6366F1]/15 border-[#6366F1]"
                  : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#6366F1]/40"
              }`}
            >
              <Briefcase className="w-5 h-5 text-[#6366F1] mb-2" />
              <p className="text-sm font-semibold">Working Professional</p>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">Projects, meetings &amp; deep focus</p>
            </button>
          </div>
        </div>

        {/* Name & Available Hours */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Your name
            </label>
            <input
              id="name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex"
              className="w-full px-3.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="dailyHours" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Daily available hours
            </label>
            <input
              id="dailyHours"
              type="number"
              min={1}
              max={16}
              step={0.5}
              value={dailyHours}
              onChange={(e) => setDailyHours(Number(e.target.value))}
              className="w-full px-3.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm font-mono"
            />
          </div>
        </div>

        {/* Preferred working/studying time */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Preferred {role === "student" ? "studying" : "working"} time
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {PREFERRED_WINDOWS.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setPreferredTime(w.id)}
                className={`px-3 py-2 rounded-lg border text-xs text-left cursor-pointer ${
                  preferredTime === w.id
                    ? "bg-[#6366F1]/15 border-[#6366F1] text-[var(--text-primary)] font-medium"
                    : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main productivity goals */}
        <div className="space-y-2.5">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">Main productivity goals</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={newGoal}
              onChange={(e) => setNewGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addGoal();
                }
              }}
              placeholder={role === "student" ? "e.g. Finish Data Structures project early" : "e.g. Ship Q1 roadmap cleanly"}
              className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            <button
              type="button"
              onClick={addGoal}
              className="px-3 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div className="space-y-1.5">
            {goals.map((g, i) => (
              <div key={i} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs">
                <span>{g}</span>
                <button
                  type="button"
                  onClick={() => setGoals((prev) => prev.filter((_, idx) => idx !== i))}
                  className="text-[var(--text-muted)] hover:text-[#F43F5E] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full py-2.5 rounded-lg bg-[#6366F1] hover:bg-[#4F46E5] text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          Enter TEMPO Dashboard
        </button>
      </form>
    </div>
  );
}
