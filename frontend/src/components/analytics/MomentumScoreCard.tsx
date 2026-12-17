"use client";

import React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Activity, Info, TrendingUp } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MomentumScoreData } from "@/lib/types";

interface MomentumScoreCardProps {
  momentum: MomentumScoreData;
  showTrend?: boolean;
  compact?: boolean;
}

export function MomentumScoreCard({
  momentum,
  showTrend = false,
  compact = false,
}: MomentumScoreCardProps) {
  const radius = compact ? 36 : 44;
  const size = compact ? 88 : 108;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, momentum.score || 0));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const ringColor =
    !momentum.has_data
      ? "var(--text-muted)"
      : clamped >= 80
        ? "#0D9488"
        : clamped >= 55
          ? "#E05A47"
          : "#D97706";

  const pillarColors: Record<string, { bar: string; badge: string }> = {
    tasks: { bar: "bg-[#16A36A]", badge: "text-[#16A36A]" },
    focus: { bar: "bg-[#0D9488]", badge: "text-[#0D9488]" },
    habits: { bar: "bg-[#D97706]", badge: "text-[#D97706]" },
    plan_adherence: { bar: "bg-[#E05A47]", badge: "text-[#E05A47]" },
  };

  const chartData = momentum.weekly_trend.map((pt) => ({
    day: pt.day,
    date: pt.date,
    score: pt.score,
    label: pt.is_rest_day ? "Rest day" : pt.score === null ? "No activity" : `${pt.score} / 100`,
  }));

  return (
    <div className="tempo-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-[#E05A47]/12 text-[#E05A47] inline-flex items-center justify-center">
              <Activity className="w-3.5 h-3.5" />
            </span>
            Momentum Score
          </h2>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Transparent 0–100 score from your tasks, focus sessions, habits, and planned blocks. Rest days are never penalized.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
              momentum.is_rest_day
                ? "bg-[#16A36A]/12 text-[#16A36A]"
                : !momentum.has_data
                  ? "bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                  : "bg-[var(--primary-soft)] text-[var(--primary)]"
            }`}
          >
            {momentum.status_label}
          </span>
          {!showTrend && (
            <Link href="/analytics" className="text-xs font-medium text-[var(--primary)] hover:underline">
              7-day trend
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Animated Ring + Average */}
        <div className="md:col-span-4 flex items-center gap-4">
          <div className="relative shrink-0 flex items-center justify-center" style={{ width: size, height: size }}>
            <svg className="-rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label="Momentum score ring">
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="7"
              />
              <motion.circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset }}
                transition={{ duration: 0.75, ease: "easeOut" }}
              />
            </svg>
            <div className="absolute text-center">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {momentum.has_data ? momentum.score : "—"}
              </span>
              <span className="block text-[10px] font-mono text-[var(--text-muted)]">/ 100</span>
            </div>
          </div>

          <div className="space-y-1">
            {!momentum.has_data ? (
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {momentum.is_rest_day
                  ? "Rest day detected — no scheduled blocks or overdue penalties today."
                  : "Complete a task, focus session, or habit to calculate today's real score."}
              </p>
            ) : (
              <>
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  7-day average:{" "}
                  <span className="font-mono font-semibold text-[var(--primary)]">{momentum.weekly_average}</span>
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Normalized across active pillars for {momentum.date}.
                </p>
              </>
            )}
          </div>
        </div>

        {/* Transparent 4-Factor Breakdown */}
        <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {momentum.breakdown.map((p) => {
            const fillPct = p.applicable && p.pct !== null ? Math.min(100, Math.max(0, p.pct)) : 0;
            return (
              <div
                key={p.key}
                className={`p-3 rounded-xl border ${
                  p.applicable
                    ? "bg-[var(--bg-canvas)] border-[var(--border-subtle)]"
                    : "bg-[var(--bg-canvas)]/50 border-[var(--border-subtle)] opacity-75"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-primary)]">{p.label}</span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {p.applicable ? `${p.earned_points} / ${p.max_points} pts` : "Excluded"}
                  </span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${(pillarColors[p.key] || { bar: "bg-[#0D9488]" }).bar}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">{p.value_label}</span>
                  <span title={p.explanation} className="text-[var(--text-muted)] cursor-help">
                    <Info className="w-3 h-3" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {showTrend && (
        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold flex items-center gap-1.5 text-[var(--text-secondary)]">
              <TrendingUp className="w-3.5 h-3.5 text-[var(--primary)]" /> 7-Day Momentum Trend
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Rest days with no scheduled work are omitted rather than dropped to 0
            </span>
          </div>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="momentumGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#E05A47" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#0D9488" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(120,113,108,0.14)" />
                <XAxis dataKey="day" tick={{ fill: "#78716C", fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: "#78716C", fontSize: 11 }} />
                <Tooltip
                  formatter={(value: number | string) => [`${value} / 100`, "Momentum"]}
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-primary)",
                    borderRadius: "10px",
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="score"
                  connectNulls
                  stroke="#E05A47"
                  fill="url(#momentumGrad)"
                  strokeWidth={2.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
