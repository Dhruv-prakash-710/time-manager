"use client";

import React, { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { Task } from "@/lib/types";

interface TaskDeleteModalProps {
  task: Task | null;
  onCancel: () => void;
  onConfirm: (task: Task) => Promise<void>;
}

export function TaskDeleteModal({ task, onCancel, onConfirm }: TaskDeleteModalProps) {
  const [busy, setBusy] = useState(false);

  if (!task) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm(task);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[1px]" onClick={onCancel} />
      <div className="relative z-10 w-full max-w-sm tempo-card p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-[#F43F5E]/15 text-[#F43F5E] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">Delete task?</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Are you sure you want to permanently delete &ldquo;{task.title}&rdquo;? This action cannot be undone.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Delete Task
          </button>
        </div>
      </div>
    </div>
  );
}
