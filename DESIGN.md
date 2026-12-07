# CANTO Healthcare Design System (`DESIGN.md`)

> **Reference Screen:** Super Admin **Platform Command Overview** (`/developer/admin`, `src/components/admin/AdminDashboard.tsx`).
> Every screen across Patient Booking, Auth, Hospital Admin, Doctor Workspace, and Super Admin inherits this exact visual grammar: calm warm-cream canvas, crisp white cards with hairline borders, uppercase micro-section labels, tabular stat tiles, scannable list rows, and centered `1120px` alignment.

---

## 1. Extracted Reference Measurements (`/developer/admin` — Platform Command Overview)

The table below captures the exact styles from the reference screen (`AdminDashboard.tsx` + `src/index.css` + `tailwind.config.js`) and the canonical standardized values enforced across all shared building blocks.

| Element | Extracted from `/developer/admin` | Canonical Standard (All Screens) |
|---|---|---|
| **Page Canvas** | `bg-cream` (`#FAF7F2`), `font-sans` (`DM Sans`), `text-ink` (`#1E2420`) | `#FAF7F2` (`bg-cream`), `DM Sans`, `#1E2420` |
| **Top Header** | `h-16` (`64px`), `bg-cream-50/95`, `backdrop-blur-md`, `border-b border-ink-divider/80` (`#E6DFD5`), `px-4 sm:px-6 lg:px-8` | `h-16` (`64px`), sticky, `#FDFCFA`/95, `1px solid #E6DFD5`, inner container `max-w-[1120px] mx-auto px-4 sm:px-6` aligned to body edges |
| **Content Max-Width & Gutters** | `max-w-6xl` (`1152px`), `px-4 sm:px-6 lg:px-10 py-6 sm:py-8` | **`max-w-[1120px] mx-auto`**, gutters `px-4 sm:px-6` (`16px` mobile, `24px` desktop), vertical padding `py-6 sm:py-8` (`24px` / `32px`) |
| **Page Title (`h1`)** | `text-2xl` (`24px`), `font-bold`, `tracking-tight`, `#193638` | **`28px–32px`** (`clamp(1.75rem, 2.2vw, 2rem)` / `text-ds-h1`), **`font-semibold` (`600`)**, `line-height: 1.18`, `letter-spacing: -0.02em`, `#1E2420` (`text-ink`) |
| **Page Subtitle** | `text-xs` (`12px`), `text-slate-500` (`#64748B`), `mt-0.5` | **`14px`** (`text-sm`), `font-normal` (`400`), `line-height: 1.5`, `#575C58` (`text-ink-muted`), `mt-1` |
| **Page Header Bar** | `flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b` | Same layout with `border-ink-divider` (`#E6DFD5`), primary action right-aligned |
| **Card / Section Title (`h2`/`h3`)** | `text-lg` / `text-xl` (`18px–20px`) | **`18px–20px`** (`text-ds-h3` `18px` / `text-ds-h2` `20px`), **`font-semibold` (`600`)**, `line-height: 1.25`, `letter-spacing: -0.01em`, `#1E2420` |
| **Uppercase Section Label** | Sidebar: `text-[11px] font-semibold uppercase tracking-wider text-ink-muted/80`; Directory header: `text-xs font-bold uppercase tracking-wider` | **`11px`** (`text-[11px]`), `font-semibold` (`600`), `uppercase`, `letter-spacing: 0.08em`, `#575C58` (`text-ink-muted`) |
| **Stat Card** | `bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex items-center justify-between`; metric `text-xl font-bold`, label `text-[11px]`, subtext `text-[10px]`, right icon tile `w-8 h-8 rounded-lg` | `bg-white border border-ink-divider rounded-[16px] p-4 shadow-subtle flex items-center justify-between gap-3`; label `12px` `#575C58`, value `24px` `font-semibold tabular-nums` `#1E2420`, subtext `12px` muted/semantic, icon tile `36px × 36px` `rounded-xl` |
| **Section Card** | `bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden`; header `px-5 py-3.5 border-b border-slate-100`; rows `divide-y divide-slate-100` | `bg-white border border-ink-divider rounded-[20px] shadow-card overflow-hidden`; header `px-5 py-4 border-b border-ink-divider/80`; body `p-5` (`20px`) or flush `divide-y divide-ink-divider/70` |
| **List Row Pattern** | `p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50`; `40px` initials tile, `text-sm font-semibold` name, `9px` pill badge, `text-xs` dotted meta (`•`), right-side button | `px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-cream-50 transition-colors`; `40px` initials circle (`rounded-full bg-accent-soft text-accent font-semibold text-xs`), `14px` `font-semibold text-ink` name, `DSBadge size="sm"` pill, `13px` dotted meta (`•`) in `#575C58`, right-side `DSButton` |
| **Primary Button** | `h-8 px-3 text-xs font-semibold rounded-md shadow-xs text-white` (`#0F6B5E`) | `bg-accent` (`#021245`), hover `bg-accent-hover` (`#0F2F7A`), white text (`17.87:1`), `rounded-xl` (`12px`), `font-semibold`, `min-h-[36px]` (`sm`) / `40px` desktop `44px` mobile (`md`), `shadow-subtle` |
| **Secondary Button** | `bg-white border border-ink-divider text-ink text-xs h-8 px-3 rounded-xl` | `bg-white text-ink border border-ink-divider hover:bg-cream-100 hover:border-ink-border/70 shadow-subtle rounded-xl font-semibold` |
| **Sidebar Nav (Console)** | `w-60` (`240px`), `bg-cream-50/80`, `border-r border-ink-divider/80`, `py-6 px-3.5`; active item `bg-accent-soft text-accent font-semibold rounded-xl` | Identical (`240px`, `#FDFCFA`/80, active `bg-accent-soft text-accent`) |

---

## 2. Color System & Contrast

All text pairs meet WCAG AA (`>= 4.5:1`) or AAA (`>= 7:1`), and all control borders meet WCAG 1.4.11 (`>= 3:1`).

| Hex | Token | Role & Accessibility |
|---|---|---|
| `#FAF7F2` | `cream` / `--bg-cream` | Primary page canvas background |
| `#FDFCFA` | `cream-50` / `--bg-cream-elevated` | Header, sidebar, table header, subtle nested surface |
| `#F2ECE2` | `cream-200` | Hover surface, neutral badge background |
| `#FFFFFF` | `white` / `--bg-surface-white` | Primary elevated card and input surface |
| `#021245` | `accent` / `--accent-primary` | **Primary accent**: primary buttons (`17.87:1` w/ white), links, active tabs, focus rings |
| `#0F2F7A` | `accent-hover` / `--accent-primary-hover` | Primary button hover (`12.30:1` w/ white) |
| `#2F4FA8` | `accent-vivid` | Mid-blue decorative borders & icons (`7.49:1` on white) |
| `#E6ECFA` | `accent-soft` | Active nav item, selected state, initials circle fill (`15.10:1` w/ `#021245`) |
| `#647FCF` | `accent-border` | Accent badge & highlighted card border (`3.10:1+`) |
| `#E2F6EF` | `mint-100` | Calming soft mint secondary surface (`10.02:1` w/ `#134237`) |
| `#C8EFE3` | `mint-200` | Raised mint surface |
| `#9CDACA` | `mint-300` | Mint container border |
| `#134237` | `mint-900` | Deep pine ink on mint surfaces |
| `#1E2420` | `ink` / `--ink-primary` | Primary heading, title, and label ink (`15.81:1` on white, `14.79:1` on cream) |
| `#363D38` | `ink-body` / `--ink-body` | Standard body copy (`10.8:1`) |
| `#575C58` | `ink-muted` / `--ink-muted` | Subtitles, uppercase section labels, metadata, helper copy (`6.82:1` on white) |
| `#8C857B` | `ink-border` / `--border-control` | Form input borders (`3.41:1+`) |
| `#E6DFD5` | `ink-divider` / `--border-subtle` | Card borders, row dividers, header hairlines |
| `#DCFCE7` / `#166534` | `status-successBg` / `status-successInk` | Active / Booked / Published pill (`6.49:1`) |
| `#FEF9C3` / `#854D0E` | `status-warningBg` / `status-warningInk` | Onboarding / Pending / Coming Soon pill (`6.38:1`) |
| `#FEF2F2` / `#991B1B` | `status-dangerBg` / `status-dangerInk` | Cancelled / Error alert (`7.60:1`) |
| `#DBEAFE` / `#1E40AF` | `status-infoBg` / `status-infoInk` | Informational pill |

---

## 3. Typography Scale

Single typeface family: **DM Sans** (`400`, `500`, `600`, `700`) for all UI chrome, headings, copy, buttons, and tables; **Geist Mono** for booking references, URLs/slugs, and timestamps only (never expose raw database IDs or `TENANT:` labels in UI).

| Role | Utility Class | Size | Weight | Line-Height | Tracking |
|---|---|---|---|---|---|
| **Page Title (`h1`)** | `text-ds-h1` | `clamp(1.75rem, 2.2vw, 2rem)` (`28px–32px`) | `600` (Semi-bold) | `1.18` | `-0.02em` |
| **Hero Headline** | `text-ds-hero` | `clamp(1.75rem, 3vw, 2.125rem)` (`28px–34px`) | `600` (Semi-bold) | `1.14` | `-0.02em` |
| **Card Title (`h2`)** | `text-ds-h2` | `1.25rem` (`20px`) | `600` (Semi-bold) | `1.25` | `-0.015em` |
| **Sub-card Title (`h3`)** | `text-ds-h3` | `1.125rem` (`18px`) | `600` (Semi-bold) | `1.3` | `-0.01em` |
| **Body Large** | `text-ds-body-lg` | `0.9375rem` (`15px`) | `400` | `1.55` | `0` |
| **Body Default** | `text-ds-body` | `0.875rem` (`14px` floor) | `400` | `1.55` | `0` |
| **Form Label** | `text-ds-label` | `0.875rem` (`14px`) | `600` | `1.4` | `0` |
| **Caption / Meta** | `text-ds-caption` | `0.8125rem` (`13px` floor) | `500` | `1.45` | `0` |
| **Section Micro-Label** | `DSSectionLabel` | `0.6875rem` (`11px`) | `600` | `1.35` | `+0.08em` (`uppercase`) |

---

## 4. Layout Grid, Spacing, Radii & Elevation

- **Page container:** `max-w-[1120px] mx-auto w-full px-4 sm:px-6` — header inner wrapper and main content wrapper MUST use the exact same `max-w-[1120px]` and horizontal gutters so edges align vertically on every screen.
- **Form layout:** `grid grid-cols-1 md:grid-cols-2 gap-4` on desktop, single-column stack on mobile (`< 768px`).
- **Radii:**
  - Controls / Inputs / Buttons / Icon tiles: `12px` (`rounded-xl`)
  - Stat cards: `16px` (`rounded-2xl` / `rounded-[16px]`)
  - Section cards & Modals: `20px` (`rounded-[20px]`)
  - Status pills & Avatar circles: `9999px` (`rounded-full`)
- **Shadows:**
  - `shadow-subtle`: `0 1px 2px 0 rgba(30, 36, 32, 0.04)` (buttons, stat cards, pills)
  - `shadow-card`: `0 1px 3px 0 rgba(30, 36, 32, 0.04), 0 6px 20px -4px rgba(30, 36, 32, 0.05)` (section cards)
  - `shadow-card-hover`: `0 4px 12px -2px rgba(30, 36, 32, 0.08), 0 12px 28px -6px rgba(2, 18, 69, 0.10)` (interactive cards)
  - `shadow-elevated`: `0 16px 40px -8px rgba(30, 36, 32, 0.12)` (modals, popovers)
- **Touch targets:** `40px` minimum on desktop, `44px` minimum on mobile/coarse pointers (`--target-size`).
- **Focus indicator:** `3px solid #021245`, `outline-offset: 2px`.

---

## 5. Shared Building Blocks (`src/components/design-system/`)

All screens should compose from these primitives rather than hand-coding ad-hoc card, header, row, tab, or table markup:

1. **`DSPageContainer`** — Centered `max-w-[1120px] mx-auto px-4 sm:px-6` wrapper used in both headers and main bodies.
2. **`DSPageHeader`** — `h1` (`28px–32px` semi-bold), muted subtitle (`14px`), optional eyebrow/breadcrumb, right-side action slot, bottom hairline border.
3. **`DSSectionLabel`** — `11px` uppercase `0.08em`-tracked muted label (`#575C58`).
4. **`DSStatCard`** — White metric tile with label, tabular value, optional subtext, and right-aligned icon tile.
5. **`DSSectionCard`** (`DSCard`) — White `20px`-radius container with optional titled header bar (18px–20px title or uppercase section label + subtitle + right action) and body or divided row list.
6. **`DSListRow`** — Standardized row: `40px` initials circle/logo tile, `14px` semi-bold name, inline `DSBadge` status pill, dotted metadata (`•`), right-aligned action button.
7. **`DSBadge`** — Status & category pill (`success`, `warning`, `danger`, `info`, `accent`, `mint`, `neutral`).
8. **`DSButton`** — Consistent primary, secondary, mint, ghost, and danger button variants.
9. **`DSTabs`** — Standardized horizontal underline tabs with `#021245` active bar and horizontal scroll safety on mobile.
10. **`DSInput`, `DSTextarea`, `DSSelect`, `DSFormGrid`** — Accessible form fields with 2-column desktop / 1-column mobile grid helper.
11. **`ImageFileUpload`** — Clean dropzone/preview box with non-truncating instructions, Replace, and Delete actions.
12. **`Modal`** — `20px`-radius dialog with `20px` semi-bold title, muted subtitle, and `40px` close target.
13. **`DSTable`** — Responsive bordered table wrapper matching `DSSectionCard` with uppercase header cells and subtle row hover.
14. **`DSEmptyState`** — Centered empty-state card with icon tile, `18px–20px` title, muted copy, and optional CTA.

---

## 6. Terminology & UI Hygiene Rules

- Use **"Branch" / "Branches"** everywhere (patient flow, hospital admin, super admin) — never "Campus" or "Facilities".
- Use **"Speciality" / "Specialities"** consistently across all portals.
- Never display internal database IDs, raw ROWIDs, or `TENANT: ...` badges in user-facing UI.
- Never render static fake infrastructure health panels ("Row Level Security / Concurrency Lock / Zoho CPaaS").
