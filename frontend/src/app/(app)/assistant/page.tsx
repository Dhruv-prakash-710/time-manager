"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Check, Edit3, ListChecks, Loader2, Send, Sparkles, X } from "lucide-react";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";
import { formatMinutes } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
}

interface ProposedBlock {
  title: string;
  task_id?: string | null;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  reason?: string;
}

interface PlanMyDayProposal {
  recommendation_id: string;
  plan_date: string;
  summary: string;
  blocks: ProposedBlock[];
  source: string;
}

interface InsightsSummary {
  gemini_connected: boolean;
  source: string;
  prioritization?: { task_id: string; title: string; reason: string } | null;
  daily_briefing: string;
  weekly_recap: {
    summary: string;
    completed_tasks_week: number;
    focus_sessions_week: number;
    focus_minutes_week: number;
    habit_consistency_pct: number;
  };
}

const QUICK_PROMPTS = [
  "What should I work on next?",
  "Prioritize my open tasks",
  "Summarize my weekly productivity",
];

export default function AssistantPage() {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [insights, setInsights] = useState<InsightsSummary | null>(null);

  // Plan My Day state (Accept / Edit / Reject)
  const [planProposal, setPlanProposal] = useState<PlanMyDayProposal | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planningBusy, setPlanningBusy] = useState(false);
  const [applyingPlan, setApplyingPlan] = useState(false);

  // Task breakdown helper
  const [bigTask, setBigTask] = useState("");
  const [bigEst, setBigEst] = useState(120);
  const [breakdownSteps, setBreakdownSteps] = useState<Array<{ title: string; estimated_minutes: number }>>([]);
  const [breakingDown, setBreakingDown] = useState(false);

  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    try {
      const [convs, ins] = await Promise.all([
        apiFetch<{ conversations: Array<{ id: string }> }>("/ai/conversations"),
        apiFetch<InsightsSummary>("/ai/insights-summary"),
      ]);
      setInsights(ins);
      if (convs.conversations.length > 0) {
        const id = convs.conversations[0].id;
        setConversationId(id);
        const detail = await apiFetch<{ messages: ChatMessage[] }>(`/ai/conversations/${id}`);
        setMessages(detail.messages);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load AI Assistant");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const sendPrompt = async (text: string) => {
    const prompt = text.trim();
    if (!prompt || sending) return;
    setSending(true);
    setError(null);
    setInput("");
    try {
      const res = await apiFetch<{ conversation_id: string }>("/ai/chat", {
        method: "POST",
        body: JSON.stringify({ prompt, conversation_id: conversationId }),
      });
      setConversationId(res.conversation_id);
      const detail = await apiFetch<{ messages: ChatMessage[] }>(`/ai/conversations/${res.conversation_id}`);
      setMessages(detail.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI Assistant unavailable right now");
    } finally {
      setSending(false);
    }
  };

  const handlePlanMyDay = async () => {
    setPlanningBusy(true);
    setStatusMsg(null);
    setError(null);
    setEditingPlan(false);
    try {
      const res = await apiFetch<PlanMyDayProposal>("/ai/plan-my-day", {
        method: "POST",
        body: JSON.stringify({ plan_date: new Date().toISOString().slice(0, 10) }),
      });
      setPlanProposal(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate daily plan");
    } finally {
      setPlanningBusy(false);
    }
  };

  const handleAcceptPlan = async () => {
    if (!planProposal) return;
    setApplyingPlan(true);
    try {
      const res = await apiFetch<{ added_blocks: number }>("/ai/plan-my-day/apply", {
        method: "POST",
        body: JSON.stringify({
          plan_date: planProposal.plan_date,
          recommendation_id: planProposal.recommendation_id,
          blocks: planProposal.blocks.map((b) => ({
            title: b.title,
            task_id: b.task_id || null,
            start_time: b.start_time,
            end_time: b.end_time,
            reason: b.reason || null,
          })),
        }),
      });
      setStatusMsg(`Added ${res.added_blocks} block(s) to My Planner.`);
      setPlanProposal(null);
      setEditingPlan(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply schedule");
    } finally {
      setApplyingPlan(false);
    }
  };

  const handleRejectPlan = async () => {
    if (!planProposal) return;
    await apiFetch(`/plans/recommendations/${planProposal.recommendation_id}/decide?approve=false`, {
      method: "POST",
    });
    setPlanProposal(null);
    setEditingPlan(false);
    setStatusMsg("Suggested plan discarded — your existing schedule was not modified.");
  };

  const handleBreakDown = async (createSubtasks: boolean) => {
    if (!bigTask.trim()) return;
    setBreakingDown(true);
    try {
      const res = await apiFetch<{
        steps: Array<{ title: string; estimated_minutes: number }>;
        created_task_ids: string[];
      }>("/ai/break-down-task", {
        method: "POST",
        body: JSON.stringify({
          task_title: bigTask.trim(),
          estimated_minutes: bigEst,
          create_subtasks: createSubtasks,
        }),
      });
      setBreakdownSteps(res.steps);
      if (createSubtasks && res.created_task_ids.length > 0) {
        setStatusMsg(`Added ${res.created_task_ids.length} subtasks to My Tasks.`);
        setBreakdownSteps([]);
        setBigTask("");
      }
    } finally {
      setBreakingDown(false);
    }
  };

  if (loading) return <LoadingState label="Loading AI Assistant..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Bot className="w-6 h-6 text-[var(--primary)]" /> AI Assistant
            </h1>
            <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary)]">
              {insights?.gemini_connected ? "Gemini Connected" : "Smart Fallback Mode"}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Plan your day, prioritize tasks, break down big projects, and review weekly productivity from your real data.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/brain-dump"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#7C3AED]/10 border border-[#7C3AED]/20 text-[#6D28D9] dark:text-[#A78BFA] text-xs font-medium hover:bg-[#7C3AED]/15"
          >
            Brain Dump
          </Link>
          <button
            type="button"
            onClick={handlePlanMyDay}
            disabled={planningBusy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg tempo-cta text-xs font-medium shadow-xs cursor-pointer disabled:opacity-50"
          >
            {planningBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-[#F59E0B]" />}
            Plan My Day
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} />}
      {statusMsg && (
        <div className="tempo-card p-3 border-[#16A36A]/40 bg-[#16A36A]/10 text-xs text-[#16A36A] flex items-center justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* A. Plan My Day Proposal (Accept / Edit / Reject) */}
      {planProposal && (
        <div className="tempo-card p-5 space-y-4 border-[var(--primary)]/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--primary)]">
                Proposed Daily Schedule ({planProposal.plan_date}) — Confirmation Required
              </span>
              <p className="text-xs text-[var(--text-secondary)] mt-1">{planProposal.summary}</p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingPlan((e) => !e)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> {editingPlan ? "Done Editing" : "Edit Plan"}
              </button>
              <button
                type="button"
                onClick={handleAcceptPlan}
                disabled={applyingPlan || planProposal.blocks.length === 0}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#16A36A] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {applyingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Accept Plan
              </button>
              <button
                type="button"
                onClick={handleRejectPlan}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E45B66]/10 text-[#E45B66] text-xs font-medium cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          </div>

          {planProposal.blocks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No unscheduled open tasks fit into today&apos;s remaining hours. Add tasks in My Tasks first.
            </p>
          ) : (
            <div className="space-y-2">
              {planProposal.blocks.map((block, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  {editingPlan ? (
                    <div className="flex flex-wrap items-center gap-2 w-full">
                      <input
                        type="text"
                        value={block.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPlanProposal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  blocks: prev.blocks.map((b, i) => (i === idx ? { ...b, title: val } : b)),
                                }
                              : null
                          );
                        }}
                        className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPlanProposal((prev) =>
                            prev ? { ...prev, blocks: prev.blocks.filter((_, i) => i !== idx) } : null
                          )
                        }
                        className="px-2 py-1 text-xs text-[#E45B66] cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="text-xs font-semibold">{block.title}</p>
                        {block.reason && <p className="text-[11px] text-[var(--text-muted)]">{block.reason}</p>}
                      </div>
                      <span className="text-xs font-mono text-[var(--text-secondary)]">
                        {new Date(block.start_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                        {new Date(block.end_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (
                        {block.duration_minutes}m)
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* B, D, E: Task Prioritization, Daily Briefing, Weekly Recap */}
      {insights && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="tempo-card p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--primary)]">
              Task Prioritization
            </span>
            {insights.prioritization ? (
              <>
                <p className="text-sm font-semibold">{insights.prioritization.title}</p>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{insights.prioritization.reason}</p>
                <Link
                  href={`/focus?taskId=${insights.prioritization.task_id}`}
                  className="inline-block text-xs font-medium text-[var(--primary)] hover:underline pt-1"
                >
                  Focus on this first →
                </Link>
              </>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">No open tasks to prioritize yet.</p>
            )}
          </div>

          <div className="tempo-card p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--secondary)]">
              Daily Briefing
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">{insights.daily_briefing}</p>
          </div>

          <div className="tempo-card p-4 space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#16A36A]">
              Weekly Recap
            </span>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">{insights.weekly_recap.summary}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Chat Panel */}
        <div className="lg:col-span-8 tempo-card p-5 flex flex-col justify-between gap-4 min-h-[420px]">
          <div className="space-y-3 flex-1 overflow-y-auto max-h-[50vh] pr-1">
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-4">
                <p className="text-sm text-[var(--text-secondary)]">Ask anything about your tasks, schedule, or week:</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendPrompt(q)}
                      className="px-3 py-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--primary)] text-xs cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[var(--primary-soft)] border border-[var(--primary)]/25 ml-auto max-w-[85%]"
                      : "bg-[var(--bg-canvas)] border border-[var(--border-subtle)] mr-auto max-w-[90%]"
                  }`}
                >
                  {m.content}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="flex gap-2 pt-3 border-t border-[var(--border-subtle)]"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask for priorities, weekly recap, or what to work on next..."
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 rounded-lg bg-[#635BFF] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send
            </button>
          </form>
        </div>

        {/* C. Task Breakdown Tool */}
        <div className="lg:col-span-4 tempo-card p-5 space-y-4 h-fit">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-[var(--primary)]" /> Break Down a Large Task
          </h2>
          <input
            type="text"
            value={bigTask}
            onChange={(e) => setBigTask(e.target.value)}
            placeholder="e.g. Write Machine Learning Term Paper"
            className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
          />
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={30}
              max={600}
              value={bigEst}
              onChange={(e) => setBigEst(Number(e.target.value))}
              className="w-24 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
            />
            <span className="text-xs text-[var(--text-secondary)]">total minutes</span>
          </div>
          <button
            type="button"
            disabled={breakingDown || !bigTask.trim()}
            onClick={() => handleBreakDown(false)}
            className="w-full py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            {breakingDown ? "Breaking down..." : "Generate Steps"}
          </button>

          {breakdownSteps.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              {breakdownSteps.map((s, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex justify-between text-xs"
                >
                  <span className="pr-2">{s.title}</span>
                  <span className="font-mono text-[var(--text-muted)] shrink-0">
                    {formatMinutes(s.estimated_minutes)}
                  </span>
                </div>
              ))}
              <button
                type="button"
                onClick={() => handleBreakDown(true)}
                className="w-full py-2 rounded-lg bg-[#16A36A] text-white text-xs font-medium cursor-pointer"
              >
                Confirm &amp; Add to My Tasks
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
