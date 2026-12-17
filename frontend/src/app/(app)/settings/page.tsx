"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Download, LogOut, Save, Settings as SettingsIcon, Shield } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";

export default function SettingsPage() {
  const router = useRouter();
  const { user, refreshUser, logout, theme, toggleTheme } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<"student" | "professional">("student");
  const [dailyHours, setDailyHours] = useState(6);
  const [preferredTime, setPreferredTime] = useState("morning");

  const [autoBriefing, setAutoBriefing] = useState(true);
  const [autoDeadlines, setAutoDeadlines] = useState(true);
  const [autoWeekly, setAutoWeekly] = useState(true);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.profile.display_name);
    setRole(user.profile.lifestyle_role === "professional" ? "professional" : "student");
    setDailyHours(user.profile.daily_available_hours || 6);
    setPreferredTime(user.profile.preferred_time || "morning");
    setAutoBriefing(user.preferences.auto_daily_briefing);
    setAutoDeadlines(user.preferences.auto_deadline_reminders);
    setAutoWeekly(user.preferences.auto_weekly_report);
  }, [user]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    await Promise.all([
      apiFetch("/users/me/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: displayName,
          lifestyle_role: role,
          daily_available_hours: dailyHours,
          preferred_time: preferredTime,
        }),
      }),
      apiFetch("/users/me/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          auto_daily_briefing: autoBriefing,
          auto_deadline_reminders: autoDeadlines,
          auto_weekly_report: autoWeekly,
        }),
      }),
    ]);
    await refreshUser();
    setSavedMsg("Profile, preferences, and notification settings saved.");
  };

  const handleExport = async () => {
    const data = await apiFetch<Record<string, unknown>>("/users/me/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tempo-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) return null;

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <SettingsIcon className="w-6 h-6 text-[var(--primary)]" /> Settings
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Manage your profile, role mode, notifications, appearance, and account.
        </p>
      </div>

      {savedMsg && (
        <div className="tempo-card p-3 border-[#16A36A]/40 bg-[#16A36A]/10 text-xs text-[#16A36A]">
          {savedMsg}
        </div>
      )}

      <form onSubmit={saveSettings} className="tempo-card p-6 space-y-6">
        <div className="space-y-4">
          <h2 className="text-sm font-semibold">Profile &amp; Productivity Mode</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Mode</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as "student" | "professional")}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
              >
                <option value="student">College Student</option>
                <option value="professional">Working Professional</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Daily Available Hours</label>
              <input
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={dailyHours}
                onChange={(e) => setDailyHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Preferred Productive Time</label>
              <select
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
              >
                <option value="morning">Morning</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening</option>
                <option value="flexible">Flexible</option>
              </select>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Bell className="w-4 h-4 text-[var(--primary)]" /> Notification Preferences
          </h2>
          {[
            { label: "Daily briefing summary", val: autoBriefing, set: setAutoBriefing },
            { label: "Upcoming deadline reminders", val: autoDeadlines, set: setAutoDeadlines },
            { label: "Weekly productivity recap", val: autoWeekly, set: setAutoWeekly },
          ].map((item) => (
            <label key={item.label} className="flex items-center justify-between text-xs py-1 cursor-pointer">
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                className="w-4 h-4 accent-[#635BFF]"
              />
            </label>
          ))}
        </div>

        <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={toggleTheme}
            className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer"
          >
            Theme: {theme === "dark" ? "Dark" : "Light"} (Switch)
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#635BFF] hover:bg-[#5146F5] text-white text-xs font-medium cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Settings
          </button>
        </div>
      </form>

      {/* Account Management */}
      <div className="tempo-card p-6 space-y-4">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#16A36A]" /> Account Management
        </h2>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <p className="text-[var(--text-secondary)]">Signed in email</p>
            <p className="font-mono font-medium mt-0.5">{user.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/reset-password"
              className="px-3.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium"
            >
              Reset Password
            </Link>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export JSON
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E45B66]/10 text-[#E45B66] text-xs font-medium cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
