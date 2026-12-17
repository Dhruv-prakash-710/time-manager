"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Clock, History } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import { formatMinutes } from "@/lib/utils";

interface LifeReplayData {
  date: string;
  has_records: boolean;
  planned_blocks: Array<{
    id: string;
    title: string;
    item_type: string;
    status: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
  }>;
  actual_blocks: Array<{
    id: string;
    title: string;
    category: string;
    color: string;
    completion_status: string;
    interruption_count: number;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    notes?: string | null;
  }>;
  unplanned_gaps: Array<{ start_time: string; end_time: string; duration_minutes: number }>;
  summary: {
    planned_minutes: number;
    actual_minutes: number;
    deviation_minutes: number;
    unfinished_planned_count: number;
    total_interruptions: number;
  };
}

export default function LifeReplayPage() {
  const [targetDate, setTargetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<LifeReplayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReplay = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<LifeReplayData>(`/simulations/life-replay?target_date=${targetDate}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Life Replay");
    } finally {
      setLoading(false);
    }
  }, [targetDate]);

  useEffect(() => {
    loadReplay();
  }, [loadReplay]);

  if (loading) return <LoadingState label="Reconstructing daily timeline..." />;
  if (error) return <ErrorState message={error} onRetry={loadReplay} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <History className="w-6 h-6 text-[#38BDF8]" /> Life Replay
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Visual daily reconstruction comparing planned blocks against actual logged activities—never inventing missing records.
          </p>
        </div>
        <input
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
        />
      </div>

      {!data.has_records ? (
        <EmptyState
          title={`No recorded timeline for ${data.date}`}
          description="TEMPO never fabricates missing activity records. Switch to another day or log activities for this date."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Planned</p>
              <p className="text-xl font-bold font-mono mt-1">{formatMinutes(data.summary.planned_minutes)}</p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Actual Logged</p>
              <p className="text-xl font-bold font-mono mt-1 text-[#38BDF8]">{formatMinutes(data.summary.actual_minutes)}</p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Schedule Deviation</p>
              <p className="text-xl font-bold font-mono mt-1 text-[#F59E0B]">
                {data.summary.deviation_minutes >= 0 ? "+" : ""}
                {data.summary.deviation_minutes}m
              </p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Recorded Interruptions</p>
              <p className="text-xl font-bold font-mono mt-1 text-[#F43F5E]">{data.summary.total_interruptions}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="tempo-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Planned Schedule</h2>
              {data.planned_blocks.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No planned blocks recorded for this day.</p>
              ) : (
                data.planned_blocks.map((b) => (
                  <div key={b.id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold">{b.title}</p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                        {new Date(b.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                        {new Date(b.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ({formatMinutes(b.duration_minutes)})
                      </p>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--bg-surface-elevated)] h-fit">{b.status}</span>
                  </div>
                ))
              )}
            </div>

            <div className="tempo-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Actual Activity Reconstruction</h2>
              {data.actual_blocks.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No activities logged for this day.</p>
              ) : (
                data.actual_blocks.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="text-xs font-semibold">{a.title}</span>
                      <span className="text-[10px] font-mono text-[#10B981]">{a.completion_status}</span>
                    </div>
                    <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                      {new Date(a.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                      {new Date(a.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} • {a.category} • {formatMinutes(a.duration_minutes)}
                    </p>
                    {a.interruption_count > 0 && (
                      <p className="text-[11px] text-[#F43F5E] flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {a.interruption_count} interruption(s)
                      </p>
                    )}
                  </div>
                ))
              )}

              {data.unplanned_gaps.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Unplanned Time Gaps (&ge; 15m)
                  </p>
                  {data.unplanned_gaps.map((g, i) => (
                    <p key={i} className="text-[11px] font-mono text-[var(--text-muted)]">
                      {new Date(g.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                      {new Date(g.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ({formatMinutes(g.duration_minutes)} unrecorded)
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
