"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bot,
  Calendar,
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  NotebookPen,
  Plus,
  Settings,
  Sun,
  Timer,
  X,
} from "lucide-react";
import { TempoLogo } from "@/components/brand/TempoLogo";
import { TaskFormDrawer } from "@/components/tasks/TaskFormDrawer";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api-client";
import { createTaskRecord, sortCategoriesForRole, type TaskPayload } from "@/lib/tasks-service";
import { getRoleLabels, type Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, iconCls: "text-[#E05A47]", activeBg: "bg-[#E05A47]/10 border-[#E05A47]/25", barCls: "bg-[#E05A47]" },
  { href: "/tasks", label: "My Tasks", icon: CheckSquare, iconCls: "text-[#16A36A]", activeBg: "bg-[#16A36A]/10 border-[#16A36A]/25", barCls: "bg-[#16A36A]" },
  { href: "/planner", label: "My Planner", icon: CalendarClock, iconCls: "text-[#D97706]", activeBg: "bg-[#D97706]/10 border-[#D97706]/25", barCls: "bg-[#D97706]" },
  { href: "/brain-dump", label: "Brain Dump", icon: NotebookPen, iconCls: "text-[#7C3AED]", activeBg: "bg-[#7C3AED]/10 border-[#7C3AED]/25", barCls: "bg-[#7C3AED]" },
  { href: "/calendar", label: "Calendar", icon: Calendar, iconCls: "text-[#E11D48]", activeBg: "bg-[#E11D48]/10 border-[#E11D48]/25", barCls: "bg-[#E11D48]" },
  { href: "/habits", label: "Habits", icon: Flame, iconCls: "text-[#EA580C]", activeBg: "bg-[#EA580C]/10 border-[#EA580C]/25", barCls: "bg-[#EA580C]" },
  { href: "/focus", label: "Focus Mode", icon: Timer, iconCls: "text-[#0D9488]", activeBg: "bg-[#0D9488]/10 border-[#0D9488]/25", barCls: "bg-[#0D9488]" },
  { href: "/analytics", label: "Analytics", icon: BarChart3, iconCls: "text-[#6366F1]", activeBg: "bg-[#6366F1]/10 border-[#6366F1]/25", barCls: "bg-[#6366F1]" },
  { href: "/assistant", label: "AI Assistant", icon: Bot, iconCls: "text-[#8B5CF6]", activeBg: "bg-[#8B5CF6]/10 border-[#8B5CF6]/25", barCls: "bg-[#8B5CF6]" },
  { href: "/settings", label: "Settings", icon: Settings, iconCls: "text-[#64748B]", activeBg: "bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)]", barCls: "bg-[#64748B]" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, theme, toggleTheme } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Global Quick-Add Task Drawer
  const [quickOpen, setQuickOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [quickToast, setQuickToast] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    } else if (!loading && user && !user.profile.onboarding_completed && pathname !== "/onboarding") {
      router.replace("/onboarding");
    }
  }, [loading, user, pathname, router]);

  useEffect(() => {
    if (!user) return;
    apiFetch<Category[]>("/categories")
      .then((cats) => setCategories(sortCategoriesForRole(cats, user.profile.lifestyle_role)))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!quickToast) return;
    const t = setTimeout(() => setQuickToast(null), 3500);
    return () => clearTimeout(t);
  }, [quickToast]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex flex-col items-center gap-3">
          <TempoLogo size={36} />
          <p className="text-xs text-[var(--text-secondary)]">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const labels = getRoleLabels(user.profile.lifestyle_role);

  const handleGlobalQuickCreate = async (payload: TaskPayload) => {
    await createTaskRecord(payload);
    setQuickToast(`Added "${payload.title}" to My Tasks.`);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("tempo:tasks-updated"));
    }
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-all duration-200 shrink-0 sticky top-0 h-screen",
          collapsed ? "w-[70px]" : "w-60"
        )}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
          <Link href="/dashboard" className="overflow-hidden">
            <TempoLogo size={28} showWordmark={!collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-md hover:bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] cursor-pointer"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "relative flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-all border border-transparent",
                  active
                    ? `${item.activeBg} text-[var(--text-primary)]`
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]/70"
                )}
              >
                {active && (
                  <span className={cn("absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full", item.barCls)} />
                )}
                <Icon className={cn("w-4 h-4 shrink-0 transition-colors", active ? item.iconCls : "opacity-80")} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
          {!collapsed && (
            <div className="px-2.5 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <p className="text-xs font-medium truncate">{user.profile.display_name || user.email}</p>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">{labels.roleBadge}</p>
            </div>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)] cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {!collapsed && <span>{theme === "dark" ? "Light" : "Dark"}</span>}
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-[var(--danger)] hover:bg-[var(--danger)]/10 cursor-pointer"
              aria-label="Log out"
            >
              <LogOut className="w-3.5 h-3.5" />
              {!collapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] bg-[var(--bg-surface)] h-full flex flex-col border-r border-[var(--border-subtle)] z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
              <TempoLogo size={26} />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-secondary)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium",
                      active
                        ? "bg-[var(--primary-soft)] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)]"
                    )}
                  >
                    <Icon className={cn("w-4 h-4", active && "text-[var(--primary)]")} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar with Global Quick Add */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 border-b border-[var(--border-subtle)] tempo-glass flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <TempoLogo size={24} />
            </div>
            <div className="hidden lg:flex items-center gap-2.5 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-[#E05A47]/10 border border-[#E05A47]/20 font-medium text-[#C84736] dark:text-[#F08A7B]">
                {labels.roleBadge}
              </span>
              <span className="text-[var(--text-secondary)] font-medium">
                {new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/brain-dump"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7C3AED]/10 border border-[#7C3AED]/20 hover:bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#A78BFA] text-xs font-medium transition-colors"
            >
              <NotebookPen className="w-3.5 h-3.5" />
              <span>Brain Dump</span>
            </Link>
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg tempo-cta text-xs font-medium shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick Add</span>
            </button>
            <Link
              href="/settings"
              className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[#E05A47]/40 text-xs transition-colors"
            >
              <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#E05A47] to-[#D97706] text-white flex items-center justify-center text-[10px] font-bold uppercase">
                {(user.profile.display_name || user.email).slice(0, 1)}
              </span>
              <span className="font-medium max-w-[120px] truncate">{user.profile.display_name || user.email}</span>
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" /> <span className="hidden md:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#E05A47]" /> <span className="hidden md:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        {quickToast && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 p-3 rounded-lg bg-[#16A36A]/10 border border-[#16A36A]/30 text-xs text-[#16A36A] flex items-center justify-between">
            <span>{quickToast}</span>
            <button type="button" onClick={() => setQuickToast(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">{children}</main>
      </div>

      <TaskFormDrawer
        open={quickOpen}
        editingTask={null}
        categories={categories}
        isStudent={labels.isStudent}
        onClose={() => setQuickOpen(false)}
        onSubmit={handleGlobalQuickCreate}
      />
    </div>
  );
}
