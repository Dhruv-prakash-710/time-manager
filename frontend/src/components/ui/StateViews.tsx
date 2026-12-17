"use client";

import React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

export function LoadingState({ label = "Loading TEMPO intelligence..." }: { label?: string }) {
  return (
    <div className="tempo-card p-6 space-y-4 animate-pulse" role="status" aria-label={label}>
      <div className="h-4 w-48 rounded bg-[var(--bg-surface-elevated)]" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-24 rounded-lg bg-[var(--bg-surface-elevated)]" />
        <div className="h-24 rounded-lg bg-[var(--bg-surface-elevated)]" />
        <div className="h-24 rounded-lg bg-[var(--bg-surface-elevated)]" />
      </div>
      <div className="h-40 rounded-lg bg-[var(--bg-surface-elevated)]" />
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="tempo-card p-8 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-11 h-11 rounded-full bg-[#6366F1]/15 text-[#38BDF8] flex items-center justify-center">
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <h3 className="text-base font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="text-sm text-[var(--text-secondary)] max-w-md">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="tempo-card p-6 border-[#F43F5E]/40 bg-[#F43F5E]/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-[#F43F5E] shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)]">Unable to load data</p>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      )}
    </div>
  );
}
