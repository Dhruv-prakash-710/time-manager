"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { CheckCircle2, Inbox, Pause, Play, Plus, RotateCcw, Sparkles, Timer, Trash2 } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import { getRoleLabels, type DistractionItem, type Task } from "@/lib/types";
import { formatMinutes } from "@/lib/utils";

interface FocusSessionItem {
  id: string;
  title: string;
  planned_minutes: number;
  actual_minutes: number;
  break_minutes: number;
  status: string;
  started_at: string;
}

export default function FocusPage() {
  const { user } = useAuth();
  const labels = getRoleLabels(user?.profile.lifestyle_role);

  const [sessions, setSessions] = useState<FocusSessionItem[]>([]);
  const [stats, setStats] = useState({ total_sessions: 0, completed_sessions: 0, total_focus_minutes: 0 });
  const [tasks, setTasks] = useState<Task[]>([]);

  const [focusMins, setFocusMins] = useState(25);
  const [breakMins, setBreakMins] = useState(5);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [customTitle, setCustomTitle] = useState("Pomodoro Focus");

  const [phase, setPhase] = useState<"focus" | "break">("focus");
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [isRunning, setIsRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);

  // Wall-clock deadline ref ensures timer stays accurate when browser tab is inactive
  const endTimestampRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Distraction Parking Lot state
  const [distractions, setDistractions] = useState<DistractionItem[]>([]);
  const [distractionInput, setDistractionInput] = useState("");
  const [parkingBusy, setParkingBusy] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [convertPriority, setConvertPriority] = useState<Record<string, number>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fRes, tRes, dRes] = await Promise.all([
        apiFetch<{ sessions: FocusSessionItem[]; stats: typeof stats }>("/focus/sessions"),
        apiFetch<{ items: Task[] }>("/tasks?limit=100"),
        apiFetch<{ items: DistractionItem[] }>("/focus/distractions"),
      ]);
      setSessions(fRes.sessions);
      setStats(fRes.stats);
      setTasks(tRes.items.filter((t) => t.status !== "completed" && t.status !== "cancelled"));
      setDistractions(dRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Focus Mode");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    if (typeof window !== "undefined") {
      const tid = new URLSearchParams(window.location.search).get("taskId");
      if (tid) setSelectedTaskId(tid);
    }
  }, [loadData]);

  const syncRemainingFromClock = useCallback(() => {
    if (!endTimestampRef.current) return;
    const remaining = Math.max(0, Math.ceil((endTimestampRef.current - Date.now()) / 1000));
    setSecondsLeft(remaining);
    if (remaining === 0) {
      endTimestampRef.current = null;
      setIsRunning(false);
      setCelebrate(true);
      setNotice(
        phase === "focus"
          ? "Focus block complete! Save your session or start a break."
          : "Break finished! Ready for your next focus block."
      );
    }
  }, [phase]);

  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(syncRemainingFromClock, 250);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncRemainingFromClock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isRunning, syncRemainingFromClock]);

  const applyPreset = (f: number, b: number) => {
    if (isRunning) return;
    setFocusMins(f);
    setBreakMins(b);
    setPhase("focus");
    setHasStarted(false);
    setCelebrate(false);
    setSecondsLeft(f * 60);
  };

  const handleStartOrResume = async () => {
    setNotice(null);
    setCelebrate(false);
    if (!activeSessionId && phase === "focus" && !hasStarted) {
      const linkedTask = tasks.find((t) => t.id === selectedTaskId);
      const sessionTitle = linkedTask ? linkedTask.title : customTitle.trim() || "Focus Session";
      try {
        const created = await apiFetch<FocusSessionItem>("/focus/sessions", {
          method: "POST",
          body: JSON.stringify({
            title: sessionTitle,
            task_id: selectedTaskId || null,
            planned_minutes: focusMins,
          }),
        });
        setActiveSessionId(created.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not start session");
        return;
      }
    }
    endTimestampRef.current = Date.now() + secondsLeft * 1000;
    setHasStarted(true);
    setIsRunning(true);
  };

  const handlePause = () => {
    syncRemainingFromClock();
    endTimestampRef.current = null;
    setIsRunning(false);
  };

  const handleReset = () => {
    endTimestampRef.current = null;
    setIsRunning(false);
    setHasStarted(false);
    setCelebrate(false);
    setActiveSessionId(null);
    setPhase("focus");
    setSecondsLeft(focusMins * 60);
    setNotice(null);
  };

  const handleSaveSession = async () => {
    endTimestampRef.current = null;
    setIsRunning(false);
    const elapsedMins = Math.max(1, Math.round((focusMins * 60 - secondsLeft) / 60) || focusMins);
    let sid = activeSessionId;
    if (!sid) {
      const linkedTask = tasks.find((t) => t.id === selectedTaskId);
      const created = await apiFetch<FocusSessionItem>("/focus/sessions", {
        method: "POST",
        body: JSON.stringify({
          title: linkedTask ? linkedTask.title : customTitle.trim() || "Focus Session",
          task_id: selectedTaskId || null,
          planned_minutes: focusMins,
        }),
      });
      sid = created.id;
    }
    await apiFetch(`/focus/sessions/${sid}/complete`, {
      method: "POST",
      body: JSON.stringify({
        actual_minutes: elapsedMins,
        break_minutes: breakMins,
        log_as_activity: true,
      }),
    });
    setActiveSessionId(null);
    setHasStarted(false);
    setCelebrate(true);
    setPhase("break");
    setSecondsLeft(breakMins * 60);
    setNotice(`Great work! Saved ${elapsedMins}m focus session.`);
    await loadData();
  };

  const handleParkDistraction = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = distractionInput.trim();
    if (!content || parkingBusy) return;
    setParkingBusy(true);
    setError(null);
    try {
      const created = await apiFetch<DistractionItem>("/focus/distractions", {
        method: "POST",
        body: JSON.stringify({
          content,
          focus_session_id: activeSessionId || null,
        }),
      });
      setDistractions((prev) => [created, ...prev]);
      setDistractionInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not park distraction");
    } finally {
      setParkingBusy(false);
    }
  };

  const handleConvertDistraction = async (d: DistractionItem) => {
    setConvertingId(d.id);
    setError(null);
    try {
      const prio = convertPriority[d.id] || 3;
      const res = await apiFetch<{ task_title: string }>(`/focus/distractions/${d.id}/convert`, {
        method: "POST",
        body: JSON.stringify({ priority: prio, estimated_minutes: 30 }),
      });
      setDistractions((prev) => prev.filter((item) => item.id !== d.id));
      setNotice(`Converted "${res.task_title}" into a task in My Tasks.`);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("tempo:tasks-updated"));
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not convert distraction to task");
    } finally {
      setConvertingId(null);
    }
  };

  const handleDismissDistraction = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/focus/distractions/${id}/dismiss`, { method: "POST" });
      setDistractions((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not dismiss item");
    }
  };

  if (loading) return <LoadingState label="Loading Focus Mode..." />;

  const totalPhaseSecs = (phase === "focus" ? focusMins : breakMins) * 60;
  const progressPct = totalPhaseSecs > 0 ? ((totalPhaseSecs - secondsLeft) / totalPhaseSecs) * 100 : 0;
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.min(100, progressPct) / 100) * circumference;

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Timer className="w-6 h-6 text-[var(--primary)]" /> {labels.focusLabel}
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Pomodoro timer with tab-accurate timing, task linking, and session history.
        </p>
      </div>

      {error && <ErrorState message={error} onRetry={loadData} />}

      <AnimatePresence>
        {celebrate && notice && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            className="tempo-card p-3.5 border-[#16A36A]/40 bg-[#16A36A]/10 text-xs text-[#16A36A] flex items-center justify-between"
          >
            <span className="flex items-center gap-2 font-medium">
              <Sparkles className="w-4 h-4" /> {notice}
            </span>
            <button type="button" onClick={() => setCelebrate(false)} className="underline cursor-pointer">
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pomodoro Timer Card */}
        <div className="lg:col-span-5 tempo-card p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="inline-flex p-1 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  endTimestampRef.current = null;
                  setIsRunning(false);
                  setHasStarted(false);
                  setPhase("focus");
                  setSecondsLeft(focusMins * 60);
                }}
                className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                  phase === "focus" ? "bg-[var(--primary)] text-white" : "text-[var(--text-secondary)]"
                }`}
              >
                Focus
              </button>
              <button
                type="button"
                onClick={() => {
                  endTimestampRef.current = null;
                  setIsRunning(false);
                  setHasStarted(false);
                  setPhase("break");
                  setSecondsLeft(breakMins * 60);
                }}
                className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                  phase === "break" ? "bg-[#16A36A] text-white" : "text-[var(--text-secondary)]"
                }`}
              >
                Break
              </button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => applyPreset(25, 5)} className="px-2 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] font-mono cursor-pointer">
                25/5
              </button>
              <button type="button" onClick={() => applyPreset(50, 10)} className="px-2 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] font-mono cursor-pointer">
                50/10
              </button>
            </div>
          </div>

          {/* Animated Circular Timer Ring */}
          <div className="py-2 flex flex-col items-center justify-center">
            <div className="relative w-48 h-48 flex items-center justify-center">
              <svg className="w-48 h-48 -rotate-90" viewBox="0 0 192 192">
                <circle cx="96" cy="96" r={radius} fill="none" stroke="var(--border-subtle)" strokeWidth="8" />
                <motion.circle
                  cx="96"
                  cy="96"
                  r={radius}
                  fill="none"
                  stroke={phase === "focus" ? "var(--primary)" : "#16A36A"}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  animate={{ strokeDashoffset: dashOffset }}
                  transition={{ duration: 0.3, ease: "linear" }}
                />
              </svg>
              <div className="absolute text-center">
                <div className="text-4xl font-bold font-mono tabular-nums tracking-tight">
                  {mm}:{ss}
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-1 capitalize">{phase} interval</p>
              </div>
            </div>
          </div>

          {/* Controls: Start / Pause / Resume / Reset / Save */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                onClick={handleStartOrResume}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg tempo-cta text-xs font-medium cursor-pointer"
              >
                <Play className="w-4 h-4 text-[#14B8A6]" /> {hasStarted ? "Resume" : "Start"}
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePause}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#E9A23B] text-[#172033] text-xs font-semibold cursor-pointer"
              >
                <Pause className="w-4 h-4" /> Pause
              </button>
            )}
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button
              type="button"
              onClick={handleSaveSession}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#16A36A] text-white text-xs font-medium cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Save
            </button>
          </div>

          {/* Custom durations & Task link */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Focus (min)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={focusMins}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setFocusMins(v);
                    if (!isRunning && !hasStarted && phase === "focus") setSecondsLeft(v * 60);
                  }}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Break (min)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={breakMins}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setBreakMins(v);
                    if (!isRunning && !hasStarted && phase === "break") setSecondsLeft(v * 60);
                  }}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Link to Task</label>
              <select
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              >
                <option value="">Custom Focus Session</option>
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            {!selectedTaskId && (
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Session label"
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
              />
            )}
          </div>
        </div>

        {/* History, Distraction Parking Lot & Totals */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Completed Sessions</p>
              <p className="text-2xl font-bold font-mono mt-1">{stats.completed_sessions}</p>
            </div>
            <div className="tempo-card p-4">
              <p className="text-xs text-[var(--text-secondary)]">Total Focus Time</p>
              <p className="text-2xl font-bold font-mono mt-1 text-[var(--primary)]">
                {formatMinutes(stats.total_focus_minutes)}
              </p>
            </div>
          </div>

          {/* Distraction Parking Lot */}
          <div
            className={`tempo-card p-5 space-y-3.5 ${
              celebrate && distractions.length > 0 ? "border-[var(--primary)]/45 ring-2 ring-[var(--primary)]/10" : ""
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-[#D97706]/12 text-[#D97706] inline-flex items-center justify-center">
                    <Inbox className="w-3.5 h-3.5" />
                  </span>
                  Distraction Parking Lot
                  {distractions.length > 0 && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]">
                      {distractions.length}
                    </span>
                  )}
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {celebrate && distractions.length > 0
                    ? "Session finished — turn parked thoughts into tasks or dismiss them."
                    : "Park stray thoughts or pending tasks here without stopping your timer."}
                </p>
              </div>
            </div>

            <form onSubmit={handleParkDistraction} className="flex gap-2">
              <input
                type="text"
                value={distractionInput}
                onChange={(e) => setDistractionInput(e.target.value)}
                placeholder="e.g., Email TA about lab, order charger, check calendar..."
                maxLength={400}
                className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs focus:outline-none focus:border-[var(--primary)]"
              />
              <button
                type="submit"
                disabled={parkingBusy || !distractionInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> Park Thought
              </button>
            </form>

            {distractions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-1">
                Parking lot is clear. Capture distracting ideas here whenever your focus drifts.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {distractions.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium break-words">{d.content}</p>
                      <p className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                        Parked {new Date(d.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        aria-label="Task priority for parked thought"
                        value={convertPriority[d.id] || 3}
                        onChange={(e) =>
                          setConvertPriority((prev) => ({ ...prev, [d.id]: Number(e.target.value) }))
                        }
                        className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]"
                      >
                        <option value={1}>High</option>
                        <option value={3}>Med</option>
                        <option value={4}>Low</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleConvertDistraction(d)}
                        disabled={convertingId === d.id}
                        className="px-2.5 py-1 rounded-lg bg-[#16A36A] hover:bg-[#138A58] text-white text-[11px] font-medium cursor-pointer disabled:opacity-50"
                      >
                        {convertingId === d.id ? "Saving..." : "Convert to Task"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismissDistraction(d.id)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[#E45B66] hover:bg-[#E45B66]/10 cursor-pointer"
                        title="Dismiss thought"
                        aria-label="Dismiss thought"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="tempo-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Saved Focus Sessions</h2>
            {sessions.length === 0 ? (
              <EmptyState
                title="No completed focus sessions yet"
                description="Start the Pomodoro timer and save your session to build focus history."
              />
            ) : (
              <div className="space-y-2">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-medium">{s.title}</p>
                      <p className="text-[11px] font-mono text-[var(--text-muted)]">
                        {new Date(s.started_at).toLocaleString()} • {s.status}
                      </p>
                    </div>
                    <span className="font-mono text-[#16A36A]">
                      {formatMinutes(s.actual_minutes || s.planned_minutes)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
