"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileBarChart2, Play } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import { formatMinutes } from "@/lib/utils";

interface PeriodicReport {
  period: string;
  date_range: { start: string; end: string };
  sufficient_data: boolean;
  metrics: {
    total_logged_minutes: number;
    total_planned_minutes: number;
    activity_count: number;
    estimation_accuracy_pct: number | null;
    time_leakage_minutes: number;
  };
  goals_snapshot: Array<{ title: string; status: string; progress_pct: number }>;
}

interface AutomationRun {
  id: string;
  job_type: string;
  status: string;
  started_at: string;
  summary: Record<string, unknown>;
}

export default function ReportsPage() {
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const [report, setReport] = useState<PeriodicReport | null>(null);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jobMessage, setJobMessage] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, hist] = await Promise.all([
        apiFetch<PeriodicReport>(`/reports/periodic?period=${period}`),
        apiFetch<{ runs: AutomationRun[] }>("/reports/automation/history"),
      ]);
      setReport(rep);
      setRuns(hist.runs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reports");
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const runJob = async (jobType: string) => {
    const res = await apiFetch<{ title: string; body: string }>(`/reports/automation/run?job_type=${jobType}`, {
      method: "POST",
    });
    setJobMessage(`${res.title}: ${res.body}`);
    await loadReports();
  };

  if (loading) return <LoadingState label="Generating TEMPO Reports..." />;
  if (error) return <ErrorState message={error} onRetry={loadReports} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <FileBarChart2 className="w-6 h-6 text-[#6366F1]" /> Reports &amp; Automation
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Weekly and monthly reviews plus background intelligence execution logs.
          </p>
        </div>
        <div className="inline-flex p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          {(["weekly", "monthly"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                period === p ? "bg-[#6366F1] text-white" : "text-[var(--text-secondary)]"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {jobMessage && (
        <div className="tempo-card p-3.5 border-[#10B981]/40 bg-[#10B981]/10 text-xs text-[#10B981]">{jobMessage}</div>
      )}

      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="tempo-card p-4">
            <p className="text-xs text-[var(--text-secondary)]">Logged ({period})</p>
            <p className="text-xl font-bold font-mono mt-1">{formatMinutes(report.metrics.total_logged_minutes)}</p>
          </div>
          <div className="tempo-card p-4">
            <p className="text-xs text-[var(--text-secondary)]">Planned ({period})</p>
            <p className="text-xl font-bold font-mono mt-1">{formatMinutes(report.metrics.total_planned_minutes)}</p>
          </div>
          <div className="tempo-card p-4">
            <p className="text-xs text-[var(--text-secondary)]">Estimation Accuracy</p>
            <p className="text-xl font-bold font-mono mt-1 text-[#10B981]">
              {report.metrics.estimation_accuracy_pct !== null ? `${report.metrics.estimation_accuracy_pct}%` : "N/A"}
            </p>
          </div>
          <div className="tempo-card p-4">
            <p className="text-xs text-[var(--text-secondary)]">Time Leakage</p>
            <p className="text-xl font-bold font-mono mt-1 text-[#F59E0B]">{formatMinutes(report.metrics.time_leakage_minutes)}</p>
          </div>
        </div>
      )}

      <div className="tempo-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Run Automation Jobs Now</h2>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "daily_briefing", label: "Daily Briefing" },
              { id: "weekly_report", label: "Weekly Report" },
              { id: "deadline_reminders", label: "Deadline Check" },
              { id: "routine_analysis", label: "Routine Analysis" },
            ].map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => runJob(j.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] hover:border-[#6366F1] border border-[var(--border-subtle)] text-xs cursor-pointer"
              >
                <Play className="w-3 h-3 text-[#38BDF8]" /> {j.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-[var(--text-secondary)]">Execution History</h3>
          {runs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No background jobs executed yet.</p>
          ) : (
            runs.map((r) => (
              <div key={r.id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-[#38BDF8]">{r.job_type}</span>
                  <span className="text-[var(--text-muted)] ml-2">{new Date(r.started_at).toLocaleString()}</span>
                </div>
                <span className={`font-mono ${r.status === "completed" ? "text-[#10B981]" : "text-[#F43F5E]"}`}>{r.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
