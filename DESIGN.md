# CANTO Healthcare Design System (`DESIGN.md`)

> **Reference Screen:** Hospital Profile (`/hospital-admin/dashboard?tab=profile`) & Shared `AdminShell`.
> Every screen across Hospital Admin, Doctor Workspace, Super Admin, Auth, and Patient Booking uses a single cohesive **navy-and-white** visual system: cool neutral canvas (`#F7F9FC`), crisp white cards (`#FFFFFF`), slate borders (`#E3E8EF` / `#CBD3DF`), deep navy primary actions (`#021245`), soft navy highlight pills (`#E8EEFB`), and **DM Sans** everywhere.

---

## 1. Color System & Contrast

Zero beige/cream and zero teal/mint tokens anywhere in the codebase. Enforced automatically by `npm run lint:design` (part of `npm run build`).

| Hex | Token | Role & Accessibility |
|---|---|---|
| `#F7F9FC` | `canvas` / `--bg-canvas` | Page background canvas |
| `#FFFFFF` | `white` / `surface` / `--bg-surface-white` | Primary elevated cards, headers, and form inputs |
| `#F1F5F9` | `canvas-subtle` / `surface-muted` | Neutral placeholders, muted pills, subtle secondary surfaces |
| `#E3E8EF` | `ink-divider` / `--border-subtle` | Standard card borders, row dividers, header hairlines |
| `#CBD3DF` | `ink-border` / `--border-strong` | Stronger borders, form control edges, hover borders |
| `#0B1220` | `ink` / `--ink-primary` | Page titles, card titles, primary labels |
| `#334155` | `ink-body` / `--ink-body` | Standard body text |
| `#556274` | `ink-muted` / `--ink-muted` | Subtitles, uppercase micro-labels, helper copy, metadata |
| `#475569` | `ink-icon` / `--ink-icon` | Default neutral icons (turns `#021245` when active) |
| `#021245` | `accent` / `navy` / `--accent-primary` | Primary buttons (`17.87:1` w/ white), active tabs, links, active icons, focus rings |
| `#0F2F7A` | `accent-hover` / `navy-hover` | Primary button hover (`12.30:1` w/ white) |
| `#E8EEFB` | `accent-soft` / `navy-soft` | Soft highlight surface (active nav items, step pills, category badges) paired with `#021245` navy text |
| `#B8C8EC` | `accent-border` / `navy-border` | Soft highlight border |
| `#DCFCE7` / `#166534` / `#BBF7D0` | `status-successBg` / `status-successInk` / `status-successBorder` | Status ONLY: Active, Booked, Published, Saved |
| `#FEFCE8` / `#854D0E` / `#FDE047` | `status-warningBg` / `status-warningInk` / `status-warningBorder` | Status ONLY: Pending, Onboarding, Unsaved, Coming Soon |
| `#FEF2F2` / `#991B1B` / `#FECACA` | `status-dangerBg` / `status-dangerInk` / `status-dangerBorder` | Status ONLY: Emergency, Cancelled, Error, Destructive |

---

## 2. Single Typeface: DM Sans Everywhere

Only **DM Sans** (`400`, `500`, `600`, `700`) is loaded and permitted across the entire application. No `font-display`, `font-serif`, `font-mono`, `font-[...]`, inline `fontFamily`, or secondary webfont links.

| Role | Utility Class | Size | Weight | Line-Height | Tracking |
|---|---|---|---|---|---|
| **Page Title (`h1`)** | `text-ds-h1` | `28px–32px` (`clamp(1.75rem, 2.2vw, 2rem)`) | `600` (Semi-bold) | `1.18` | `-0.02em` |
| **Card Title (`h2`)** | `text-ds-h2` | `20px` (`1.25rem`) | `600` (Semi-bold) | `1.25` | `-0.015em` |
| **Sub-card Title (`h3`)** | `text-ds-h3` | `18px` (`1.125rem`) | `600` (Semi-bold) | `1.3` | `-0.01em` |
| **Body Large** | `text-ds-body-lg` | `15px` (`0.9375rem`) | `400` | `1.55` | `0` |
| **Body Default** | `text-ds-body` | `14px` (`0.875rem` floor) | `400` | `1.55` | `0` |
| **Form Label** | `text-ds-label` | `14px` (`0.875rem`) | `600` | `1.4` | `0` |
| **Caption / Meta** | `text-ds-caption` | `13px` (`0.8125rem`) | `500` | `1.45` | `0` |
| **Section Micro-Label** | `DSSectionLabel` | `11px` (`0.6875rem`) | `600` | `1.35` | `+0.08em` (`uppercase`) |

---

## 3. Layout, Radii, Elevation & Accessibility

- **Page container:** `max-w-[1200px] mx-auto w-full px-4 sm:px-6` — header, tab bar, page content, and sticky save bar align cleanly to the same edges.
- **Form grid:** 2 columns on desktop (`grid-cols-1 md:grid-cols-2 gap-4`), single column on mobile (`< 768px`).
- **Radii:** Inputs & buttons `12px` (`rounded-xl`), cards `16px` (`rounded-[16px]`) / `20px` (`rounded-[20px]`), pills & avatars `9999px` (`rounded-full`).
- **Focus ring:** `3px solid #021245`, `outline-offset: 2px`.
- **Touch targets:** `40px` desktop / `44px` mobile (`--target-size`).

---

## 4. Regression Prevention (`npm run lint:design`)

`scripts/lint-design.mjs` runs automatically during `npm run build` (`npm run lint:design && tsc -b && vite build`) and fails with exit code `1` if `src/` or `index.html` contains:
1. Any forbidden Tailwind color class (`teal-*`, `emerald-*`, `cyan-*`, `mint-*`, `cream-*`, `stone-*`, `canto-*`, `bg-amber-50`, `bg-amber-100`, `brand-teal*`, `brand-softTint`).
2. Any forbidden hardcoded teal, mint, or beige hex or `rgb`/`rgba` value outside the token definition files.
3. Any font override (`font-display`, `font-serif`, `font-mono`, `font-[...]`, inline `fontFamily`, or non-DM-Sans font links such as Freeman).
