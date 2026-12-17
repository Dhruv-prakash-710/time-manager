"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { apiFetch } from "@/lib/api-client";

interface NotificationItem {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>("/notifications");
      setItems(res.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const markRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: "POST" });
    await loadNotifications();
  };

  if (loading) return <LoadingState label="Loading notifications..." />;
  if (error) return <ErrorState message={error} onRetry={loadNotifications} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Bell className="w-6 h-6 text-[#38BDF8]" /> Notifications
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Deadline alerts, briefings, and scheduled routine analysis updates.
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No notifications yet"
          description="Run an automation check in Reports or wait for upcoming deadline reminders."
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <div
              key={n.id}
              className={`tempo-card p-4 flex items-center justify-between gap-4 ${
                n.is_read ? "opacity-70" : "border-[#38BDF8]/40"
              }`}
            >
              <div>
                <p className="text-sm font-semibold">{n.title}</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{n.body}</p>
                <p className="text-[10px] font-mono text-[var(--text-muted)] mt-1">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
              {!n.is_read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 text-[#10B981]" /> Mark Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
