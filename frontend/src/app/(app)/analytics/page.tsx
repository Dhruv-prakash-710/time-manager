"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MomentumScoreCard } from "@/components/analytics/MomentumScoreCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import { getRoleLabels, type MomentumScoreData } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

interface AnalyticsResponse {
  sufficient_data: boolean;
  date_range: { start: string; end: string };
  summary: {
    total_logged_minutes: number;
    total_focus_minutes: number;
    completed_tasks_count: number;
    habit_consistency_pct: number;
  };
  daily_task_completion: Array<{
    date: string;
    day: string;
    completed_tasks: number;
    logged_hours: number;
    focus_minutes: number;
  }>;
  category_distribution: Array<{ name: string; color: string; minutes: number }>;
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const labels = getRoleLabels(user?.profile.lifestyle_role);

  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [momentum, setMomentum] = useState<MomentumScoreData | null>(null);
  const [days, setDays] = useState<7 | 30>(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const end = new Date();
      const start = new Date(end.getTime() - (days - 1) * 86400000);
      const [res, mom] = await Promise.all([
        apiFetch<AnalyticsResponse>(
          `/analytics/overview?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}`
        ),
        apiFetch<MomentumScoreData>("/analytics/momentum"),
      ]);
      setData(res);
      setMomentum(mom);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  if (loading) return <LoadingState label="Loading Analytics..." />;
  if (error) return <ErrorState message={error} onRetry={loadAnalytics} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#E05A47]/12 text-[#E05A47] inline-flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </span>
            Analytics
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Clear view of task completion, {labels.hoursLabel.toLowerCase()}, focus time, and habit consistency.
          </p>
        </div>
        <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          {[7, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d as 7 | 30)}
              className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                days === d ? "tempo-cta" : "text-[var(--text-secondary)]"
              }`}
            >
              Last {d} Days
            </button>
          ))}
        </div>
      </div>

      {momentum && <MomentumScoreCard momentum={momentum} showTrend />}

      {!data.sufficient_data ? (
        <EmptyState
          title="No productivity data yet"
          description="Complete tasks, log focus sessions, or check off habits to see real analytics here."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Tasks Completed</p>
              <p className="text-2xl font-bold font-mono mt-1">{data.summary.completed_tasks_count}</p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">{labels.hoursLabel}</p>
              <p className="text-2xl font-bold font-mono mt-1 text-[#E05A47]">
                {formatMinutes(data.summary.total_logged_minutes)}
              </p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Focus Time</p>
              <p className="text-2xl font-bold font-mono mt-1 text-[#0D9488]">
                {formatMinutes(data.summary.total_focus_minutes)}
              </p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Habit Consistency</p>
              <p className="text-2xl font-bold font-mono mt-1 text-[#10B981]">
                {data.summary.habit_consistency_pct}%
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="tempo-card p-5">
              <h2 className="text-sm font-semibold mb-4">Daily Task Completion</h2>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.daily_task_completion}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                    <XAxis dataKey="day" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#94A3B8", fontSize: 11 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                        borderRadius: "10px",
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="completed_tasks" name="Completed Tasks" fill="#16A36A" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="tempo-card p-5">
              <h2 className="text-sm font-semibold mb-4">{labels.hoursLabel} &amp; Focus Trend</h2>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.daily_task_completion}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                    <XAxis dataKey="day" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                        borderRadius: "10px",
                        fontSize: 12,
                      }}
                    />
                    <Area type="monotone" dataKey="logged_hours" name={labels.hoursLabel} stroke="#0D9488" fill="#0D9488" fillOpacity={0.18} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {data.category_distribution.length > 0 && (
            <div className="tempo-card p-5">
              <h2 className="text-sm font-semibold mb-4">Time by Category</h2>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.category_distribution} layout="vertical" margin={{ left: 10 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={120} tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <Tooltip
                      formatter={(v: number) => formatMinutes(v)}
                      contentStyle={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                        borderRadius: "10px",
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="minutes" radius={[0, 6, 6, 0]}>
                      {data.category_distribution.map((c) => <Cell key={c.name} fill={c.color || "#6366F1"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
