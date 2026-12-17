"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Lightbulb, ThumbsUp, X } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";

interface InsightItem {
  id: string;
  insight_type: string;
  title: string;
  summary: string;
  evidence_summary: string;
  confidence: number;
  sample_size: number;
  observation_period: string;
  source: string;
}

interface PendingRec {
  id: string;
  title: string;
  explanation: string;
  status: string;
}

export default function InsightsPage() {
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [recommendations, setRecommendations] = useState<PendingRec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ insights: InsightItem[]; pending_recommendations: PendingRec[] }>("/insights");
      setInsights(res.insights);
      setRecommendations(res.pending_recommendations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load insights");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInsights();
  }, [loadInsights]);

  const sendFeedback = async (id: string, action: "helpful" | "dismiss" | "correct") => {
    await apiFetch(`/insights/${id}/feedback`, { method: "POST", body: JSON.stringify({ action }) });
    await loadInsights();
  };

  const decideRec = async (id: string, approve: boolean) => {
    await apiFetch(`/plans/recommendations/${id}/decide?approve=${approve}`, { method: "POST" });
    await loadInsights();
  };

  if (loading) return <LoadingState label="Loading AI Insights & Recommendations..." />;
  if (error) return <ErrorState message={error} onRetry={loadInsights} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Lightbulb className="w-6 h-6 text-[#F59E0B]" /> AI Insights &amp; Recommendations
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Every insight is backed by observed records, confidence level, and sample size. Dismiss or approve anytime.
        </p>
      </div>

      {recommendations.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[#F59E0B]">Pending Schedule Recommendations</h2>
          {recommendations.map((r) => (
            <div key={r.id} className="tempo-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[#F59E0B]/40">
              <div>
                <h3 className="text-sm font-semibold">{r.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{r.explanation}</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button type="button" onClick={() => decideRec(r.id, true)} className="px-3 py-1.5 rounded-lg bg-[#10B981] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
                  <Check className="w-3.5 h-3.5" /> Approve
                </button>
                <button type="button" onClick={() => decideRec(r.id, false)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer">
                  <X className="w-3.5 h-3.5" /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {insights.length === 0 ? (
        <EmptyState
          title="No active insights yet"
          description="Log activities in My Routine and run Routine Analysis to surface evidence-based insights."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {insights.map((ins) => (
            <div key={ins.id} className="tempo-card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#6366F1]/15 text-[#38BDF8]">
                    {ins.source} • {ins.insight_type.replace("_", " ")}
                  </span>
                  <h3 className="text-base font-semibold mt-1.5">{ins.title}</h3>
                </div>
                <div className="flex gap-1">
                  <button type="button" onClick={() => sendFeedback(ins.id, "helpful")} className="p-1.5 rounded hover:bg-[#10B981]/15 text-[#10B981] cursor-pointer" title="Mark helpful">
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => sendFeedback(ins.id, "dismiss")} className="p-1.5 rounded hover:bg-[#F43F5E]/15 text-[#F43F5E] cursor-pointer" title="Dismiss">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">{ins.summary}</p>
              <div className="text-[11px] font-mono text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-3">
                <span>{ins.evidence_summary}</span>
                <span>Confidence: {Math.round(ins.confidence * 100)}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
