"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Cpu, GitBranch, TrendingUp } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";

interface DigitalTwinData {
  disclaimer: string;
  working_hours: { start_hour: number; end_hour: number; weekly_window_hours: number };
  fixed_weekly_hours: number;
  weekly_goal_demand_hours: number;
  open_task_backlog_hours: number;
  typical_task_duration_minutes: number;
  weekly_free_capacity_hours: number;
  historical_activities_30d: number;
  discovered_patterns_count: number;
  top_patterns: Array<{ title: string; confidence: number; sample_size: number }>;
}

interface PredictionData {
  disclaimer: string;
  model_status: { active_engine: string; completed_task_samples: number; sklearn_activation_threshold: number };
  capacity_forecast: {
    weekly_available_minutes: number;
    predicted_open_workload_minutes: number;
    utilization_ratio: number;
    workload_status: string;
  };
  task_predictions: Array<{
    task_id: string;
    title: string;
    estimated_minutes: number;
    predicted_minutes: number;
    confidence_interval_minutes: [number, number];
    deadline_risk: string;
    model_used: string;
  }>;
  postponement_alerts: Array<{ task_id: string; title: string; postponement_count: number; recommendation: string }>;
}

export default function DigitalTwinPage() {
  const [twin, setTwin] = useState<DigitalTwinData | null>(null);
  const [preds, setPreds] = useState<PredictionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, pRes] = await Promise.all([
        apiFetch<DigitalTwinData>("/simulations/digital-twin"),
        apiFetch<PredictionData>("/simulations/predictions"),
      ]);
      setTwin(tRes);
      setPreds(pRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Digital Twin");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) return <LoadingState label="Building Personal Digital Twin & Predictive Model..." />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;
  if (!twin || !preds) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Cpu className="w-6 h-6 text-[#6366F1]" /> Personal Digital Twin &amp; Predictions
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">{twin.disclaimer}</p>
        </div>
        <Link
          href="/simulator"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#6366F1] text-white text-xs font-medium"
        >
          <GitBranch className="w-4 h-4" /> Open What-If Simulator
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tempo-card p-5">
          <p className="text-xs text-[var(--text-secondary)]">Weekly Work Window</p>
          <p className="text-2xl font-bold font-mono mt-1">{twin.working_hours.weekly_window_hours}h</p>
          <p className="text-[11px] font-mono text-[var(--text-muted)]">
            {String(twin.working_hours.start_hour).padStart(2, "0")}:00–{String(twin.working_hours.end_hour).padStart(2, "0")}:00
          </p>
        </div>
        <div className="tempo-card p-5">
          <p className="text-xs text-[var(--text-secondary)]">Fixed + Goal Demand</p>
          <p className="text-2xl font-bold font-mono mt-1 text-[#F59E0B]">
            {(twin.fixed_weekly_hours + twin.weekly_goal_demand_hours).toFixed(1)}h
          </p>
        </div>
        <div className="tempo-card p-5">
          <p className="text-xs text-[var(--text-secondary)]">Free Weekly Capacity</p>
          <p className="text-2xl font-bold font-mono mt-1 text-[#10B981]">{twin.weekly_free_capacity_hours}h</p>
        </div>
        <div className="tempo-card p-5">
          <p className="text-xs text-[var(--text-secondary)]">Predictive Engine</p>
          <p className="text-sm font-bold font-mono mt-2 text-[#38BDF8]">{preds.model_status.active_engine}</p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            {preds.model_status.completed_task_samples}/{preds.model_status.sklearn_activation_threshold} samples for ML
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="tempo-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#38BDF8]" /> Task Duration &amp; Deadline Risk Forecasts
          </h2>
          {preds.task_predictions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No open tasks to forecast.</p>
          ) : (
            <div className="space-y-2">
              {preds.task_predictions.map((tp) => (
                <div key={tp.task_id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">{tp.title}</p>
                    <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                      Est {tp.estimated_minutes}m → Pred {tp.predicted_minutes}m (range {tp.confidence_interval_minutes[0]}–{tp.confidence_interval_minutes[1]}m)
                    </p>
                  </div>
                  <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full ${
                    tp.deadline_risk === "high"
                      ? "bg-[#F43F5E]/15 text-[#F43F5E]"
                      : tp.deadline_risk === "medium"
                        ? "bg-[#F59E0B]/15 text-[#F59E0B]"
                        : "bg-[#10B981]/15 text-[#10B981]"
                  }`}>
                    {tp.deadline_risk} risk
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="tempo-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#F59E0B]" /> Twin Patterns &amp; Postponement Signals
          </h2>
          {preds.postponement_alerts.map((pa) => (
            <div key={pa.task_id} className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs">
              <p className="font-semibold">{pa.title} (deferred {pa.postponement_count}×)</p>
              <p className="text-[var(--text-secondary)] mt-0.5">{pa.recommendation}</p>
            </div>
          ))}
          {twin.top_patterns.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Run Routine Analysis to enrich your Digital Twin.</p>
          ) : (
            twin.top_patterns.map((p) => (
              <div key={p.title} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex justify-between text-xs">
                <span>{p.title}</span>
                <span className="font-mono text-[#38BDF8]">{Math.round(p.confidence * 100)}% (n={p.sample_size})</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
