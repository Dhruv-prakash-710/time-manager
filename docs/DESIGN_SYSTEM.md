# TEMPO AI — Design System

## 1. Visual Philosophy

TEMPO AI feels like a precision instrument for personal time intelligence—quiet confidence, high information density without visual noise, and purposeful motion.

- **Dark-first**, with full **Light theme** parity via CSS custom properties.
- Restrained glassmorphism (`backdrop-blur-md` only on floating command bars/modals), crisp `1px` borders, subtle elevation, and zero gratuitous neon glow.

## 2. Color Tokens

### Dark Theme (Default)
- `--bg-canvas`: `#0B1220` (Deep Navy)
- `--bg-surface`: `#151F30` (Elevated Slate Navy)
- `--bg-surface-elevated`: `#1C2940`
- `--border-subtle`: `rgba(148, 163, 184, 0.14)`
- `--primary`: `#6366F1` (Indigo)
- `--secondary`: `#38BDF8` (Cyan / Sky)
- `--accent-teal`: `#14B8A6`
- `--success`: `#10B981`
- `--warning`: `#F59E0B`
- `--danger`: `#F43F5E`
- `--text-primary`: `#E2E8F0`
- `--text-secondary`: `#94A3B8`
- `--text-muted`: `#64748B`

### Light Theme
- `--bg-canvas`: `#F8FAFC`
- `--bg-surface`: `#FFFFFF`
- `--bg-surface-elevated`: `#F1F5F9`
- `--border-subtle`: `rgba(15, 23, 42, 0.10)`
- `--primary`: `#4F46E5`
- `--secondary`: `#0284C7`
- `--text-primary`: `#0F172A`
- `--text-secondary`: `#475569`

## 3. Typography & Rhythm

- **Display / UI Sans:** `Inter` / `Plus Jakarta Sans` (`font-sans`, tight tracking on headings `-0.02em`)
- **Numeric / Time / Metrics:** `JetBrains Mono` (`tabular-nums` for durations, timestamps, confidence %, and heatmaps)
- **Spacing Scale:** `4px` base grid (`p-4`, `p-6`, `gap-4`, `gap-6`)
- **Radii:** Cards `12px` (`rounded-xl`), Inputs/Buttons `8px` (`rounded-lg`), Badges `9999px`

## 4. Brand Identity

- **Logo Mark:** Geometric concentric orbital arc + precision hand forming a subtle "T" inside a calibrated ring—representing cyclical routine intelligence + forward momentum.
- **States Standard:** Every async view provides:
  1. Skeleton **Loading** state matching exact card dimensions.
  2. Informative **Empty** state explaining why data is absent and offering the primary creation CTA (e.g., "Log your first activity").
  3. Inline **Error** state with retry action.
  4. Non-blocking **Success** feedback toast.
