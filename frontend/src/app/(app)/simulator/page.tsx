"use client";

import React, { useCallback, useEffect, useState } from "react";
import { BookmarkPlus, GitBranch, Loader2, Play } from "lucide-react";
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";

interface SimResult {
  id: string;
  title: string;
  scenario_prompt: string;
  baseline: {
    weekly_window_hours: number;
    weekly_committed_hours: number;
    weekly_free_capacity_hours: number;
    feasibility_pct: number;
  };
  alternative: {
    weekly_window_hours: number;
    weekly_committed_hours: number;
    weekly_free_capacity_hours: number;
    capacity_deficit_hours: number;
    conflicts: string[];
    feasibility_pct: number;
    estimated_consequence: string;
  };
  tradeoffs: string[];
  is_saved_plan: boolean;
  created_at: string;
}

export default function SimulatorPage() {
  const [prompt, setPrompt] = useState("What if I add two hours of learning every weekday?");
  const [simulations, setSimulations] = useState<SimResult[]>([]);
  const [activeSim, setActiveSim] = useState<SimResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSims = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ simulations: SimResult[] }>("/simulations");
      setSimulations(res.simulations);
      if (res.simulations.length > 0 && !activeSim) {
        setActiveSim(res.simulations[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scenarios");
    } finally {
      setLoading(false);
    }
  }, [activeSim]);

  useEffect(() => {
    loadSims();
  }, [loadSims]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const sim = await apiFetch<SimResult>("/simulations", {
        method: "POST",
        body: JSON.stringify({ scenario_prompt: prompt.trim() }),
      });
      setActiveSim(sim);
      await loadSims();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Simulation failed");
    } finally {
      setRunning(false);
    }
  };

  const handleSavePlan = async (id: string) => {
    const res = await apiFetch<{ simulation: SimResult }>(`/simulations/${id}/save-plan`, { method: "POST" });
    setActiveSim(res.simulation);
    await loadSims();
  };

  if (loading) return <LoadingState label="Loading What-If Simulator..." />;

  const comparisonData = activeSim
    ? [
        { metric: "Window (h)", Baseline: activeSim.baseline.weekly_window_hours, Alternative: activeSim.alternative.weekly_window_hours },
        { metric: "Committed (h)", Baseline: activeSim.baseline.weekly_committed_hours, Alternative: activeSim.alternative.weekly_committed_hours },
        { metric: "Free Capacity (h)", Baseline: activeSim.baseline.weekly_free_capacity_hours, Alternative: activeSim.alternative.weekly_free_capacity_hours },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <GitBranch className="w-6 h-6 text-[#38BDF8]" /> What-If Simulator
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Test natural-language schedule changes against your Digital Twin constraints and review exact trade-offs.
        </p>
      </div>

      {error && <ErrorState message={error} onRetry={loadSims} />}

      <form onSubmit={handleRun} className="tempo-card p-5 flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="e.g. What if I add two hours of learning every weekday?"
          className="flex-1 px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
        />
        <button
          type="submit"
          disabled={running}
          className="px-5 py-2.5 rounded-lg bg-[#6366F1] hover:bg-[#4F46E5] text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          Simulate Scenario
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 tempo-card p-4 space-y-2.5 h-fit">
          <h2 className="text-sm font-semibold">Saved &amp; Recent Scenarios ({simulations.length})</h2>
          {simulations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Run a scenario above to compare baseline vs. alternative.</p>
          ) : (
            simulations.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSim(s)}
                className={`w-full p-3 rounded-lg border text-left text-xs cursor-pointer ${
                  activeSim?.id === s.id
                    ? "bg-[#6366F1]/15 border-[#6366F1]"
                    : "bg-[var(--bg-canvas)] border-[var(--border-subtle)]"
                }`}
              >
                <p className="font-semibold truncate">{s.title}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{s.scenario_prompt}</p>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8">
          {!activeSim ? (
            <EmptyState title="No simulation selected" description="Enter a what-if question above to inspect trade-offs and feasibility." />
          ) : (
            <div className="tempo-card p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{activeSim.title}</h2>
                  <p className="text-xs text-[var(--text-secondary)]">{activeSim.scenario_prompt}</p>
                </div>
                <button
                  type="button"
                  disabled={activeSim.is_saved_plan}
                  onClick={() => handleSavePlan(activeSim.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  {activeSim.is_saved_plan ? "Saved as Proposed Plan" : "Save as Proposed Plan"}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-muted)]">Baseline Feasibility</p>
                  <p className="text-lg font-mono font-bold mt-1">{activeSim.baseline.feasibility_pct}%</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-muted)]">Alternative Feasibility</p>
                  <p className="text-lg font-mono font-bold mt-1 text-[#38BDF8]">{activeSim.alternative.feasibility_pct}%</p>
                </div>
                <div className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-muted)]">Estimated Consequence</p>
                  <p className="text-xs font-semibold mt-1.5">{activeSim.alternative.estimated_consequence}</p>
                </div>
              </div>

              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonData}>
                    <XAxis dataKey="metric" tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#94A3B8", fontSize: 11 }} />
                    <Tooltip contentStyle={{ backgroundColor: "#0F172A", borderColor: "#334155", fontSize: 12 }} />
                    <Legend />
                    <Bar dataKey="Baseline" fill="#64748B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Alternative" fill="#6366F1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Trade-offs &amp; Conflicts</h3>
                {activeSim.alternative.conflicts.map((c, idx) => (
                  <p key={idx} className="text-xs text-[#F43F5E] bg-[#F43F5E]/10 p-2.5 rounded-lg">{c}</p>
                ))}
                {activeSim.tradeoffs.map((t, idx) => (
                  <p key={idx} className="text-xs text-[var(--text-secondary)] bg-[var(--bg-canvas)] p-2.5 rounded-lg border border-[var(--border-subtle)]">
                    {t}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
