"use client";

import React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Flame,
  Moon,
  Sparkles,
  Sun,
  Timer,
} from "lucide-react";
import { TempoLogo } from "@/components/brand/TempoLogo";
import { useAuth } from "@/hooks/useAuth";

const FEATURES = [
  {
    icon: CheckSquare,
    title: "My Tasks & Brain Dump",
    desc: "Dump messy thoughts with AI extraction or organize assignments, deliverables, priorities, and deadlines cleanly.",
    badgeCls: "bg-[#16A36A]/12 text-[#16A36A]",
  },
  {
    icon: Calendar,
    title: "Smart Energy Planner & Recovery",
    desc: "Match tasks to Low, Medium, or High energy and recover missed blocks without losing existing commitments.",
    badgeCls: "bg-[#D97706]/12 text-[#D97706]",
  },
  {
    icon: Flame,
    title: "Habit Tracker",
    desc: "Build daily consistency with streaks, one-click check-ins, and weekly progress charts.",
    badgeCls: "bg-[#EA580C]/12 text-[#EA580C]",
  },
  {
    icon: Timer,
    title: "Focus Mode & Parking Lot",
    desc: "Stay locked in with a custom Pomodoro timer and capture distracting thoughts without pausing your flow.",
    badgeCls: "bg-[#0D9488]/12 text-[#0D9488]",
  },
  {
    icon: BarChart3,
    title: "Momentum Score & Analytics",
    desc: "See a transparent 0–100 Momentum Score, study or work hours, and rest-day friendly weekly trends.",
    badgeCls: "bg-[#E05A47]/12 text-[#E05A47]",
  },
  {
    icon: Bot,
    title: "AI Assistant",
    desc: "Prioritize tasks, break down big assignments, and generate realistic schedules with confirmation.",
    badgeCls: "bg-[#7C3AED]/12 text-[#7C3AED]",
  },
];

export default function LandingPage() {
  const { theme, toggleTheme } = useAuth();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] bg-[radial-gradient(ellipse_at_top,_rgba(224,90,71,0.08),_transparent_55%)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] tempo-glass">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/">
            <TempoLogo size={30} />
          </Link>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#E05A47]" />
              )}
              <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <Link href="/login" className="px-3 py-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              Sign in
            </Link>
            <Link
              href="/register"
              className="px-4 py-2 rounded-lg tempo-cta text-sm font-medium shadow-sm"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="pt-20 pb-16 px-4 sm:px-6">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="max-w-3xl mx-auto text-center"
          >
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full border border-[#E05A47]/25 bg-[#E05A47]/10 text-xs font-medium text-[#C84736] dark:text-[#F08A7B] mb-6">
              <Sparkles className="w-3.5 h-3.5" /> For College Students &amp; Working Professionals
            </span>
            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight">
              Simplify Your Day.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed">
              TEMPO AI brings your tasks, Brain Dump, Smart Energy Planner, habits, Focus Mode, Momentum Score, and AI
              assistant together in one warm, focused workspace.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/register"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg tempo-cta text-sm font-medium shadow-sm"
              >
                Start Free <ArrowRight className="w-4 h-4 text-[#F59E0B]" />
              </Link>
              <Link
                href="/login"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-sm font-medium"
              >
                Try Demo Accounts
              </Link>
            </div>
          </motion.div>

          {/* Clean Dashboard Preview */}
          <div className="max-w-5xl mx-auto mt-14 tempo-hero-card p-5 sm:p-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
              {[
                { label: "Tasks Completed", val: "6 / 8", cls: "text-[#16A36A]" },
                { label: "Focus Time", val: "2h 15m", cls: "text-[#0D9488]" },
                { label: "Habit Streak", val: "12 days", cls: "text-[#EA580C]" },
                { label: "Momentum Score", val: "86 / 100", cls: "text-[#E05A47]" },
              ].map((stat) => (
                <div key={stat.label} className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <p className="text-[11px] text-[var(--text-secondary)]">{stat.label}</p>
                  <p className={`text-lg font-semibold font-mono mt-1 ${stat.cls}`}>{stat.val}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                <p className="text-xs font-semibold">Today&apos;s Schedule</p>
                {[
                  "09:00 – 10:30 • Deep Focus: System Architecture",
                  "11:00 – 12:00 • Algorithms Assignment",
                  "14:00 – 15:00 • Team Sync & Review",
                ].map((row) => (
                  <div key={row} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
                    <span>{row}</span>
                  </div>
                ))}
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#E05A47]">AI Daily Suggestion</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                    You have two high-priority deadlines tomorrow. Tackle &ldquo;Algorithms Assignment&rdquo; during your
                    preferred morning window before afternoon meetings.
                  </p>
                </div>
                <span className="text-[11px] text-[var(--text-muted)] mt-3">Grounded in your real task &amp; schedule data</span>
              </div>
            </div>
          </div>
        </section>

        <section className="py-16 px-4 sm:px-6 border-t border-[var(--border-subtle)]">
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-xl mx-auto mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold">Everything you need, nothing you don&apos;t</h2>
              <p className="text-sm text-[var(--text-secondary)] mt-2">
                Designed with the clarity of Linear and the warmth of Notion — crafted with balanced coral, amber, sage, and charcoal tones.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <div key={f.title} className="tempo-card p-5">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${f.badgeCls}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="mt-3 text-base font-semibold">{f.title}</h3>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">{f.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="py-8 px-4 sm:px-6 border-t border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
        TEMPO AI — Simplify Your Day.
      </footer>
    </div>
  );
}
