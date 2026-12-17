"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { TempoLogo } from "@/components/brand/TempoLogo";
import { apiFetch } from "@/lib/api-client";

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [mode, setMode] = useState<"request" | "confirm">("request");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ message: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ message: string }>("/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-[var(--bg-canvas)]">
      <div className="w-full max-w-md tempo-card p-8">
        <Link href="/" className="inline-block mb-6">
          <TempoLogo size={32} />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Reset password</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Request a reset link or confirm with your reset token.
        </p>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setMode("request")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              mode === "request" ? "bg-[#6366F1] text-white" : "bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            Request Link
          </button>
          <button
            type="button"
            onClick={() => setMode("confirm")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              mode === "confirm" ? "bg-[#6366F1] text-white" : "bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            Use Reset Token
          </button>
        </div>

        {message && (
          <div className="mt-4 p-3 rounded-lg bg-[#10B981]/10 border border-[#10B981]/40 text-xs text-[#10B981] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {message}
          </div>
        )}
        {error && (
          <div className="mt-4 p-3 rounded-lg bg-[#F43F5E]/10 border border-[#F43F5E]/40 text-xs text-[#F43F5E]">
            {error}
          </div>
        )}

        {mode === "request" ? (
          <form onSubmit={handleRequest} className="mt-5 space-y-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#6366F1] text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Reset Instructions"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="mt-5 space-y-4">
            <input
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Reset token"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#6366F1] text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Update Password"}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-[var(--text-secondary)]">
          <Link href="/login" className="text-[#38BDF8] hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
