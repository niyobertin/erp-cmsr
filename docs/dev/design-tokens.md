# Back-office design tokens (compact UI refinement)

Implemented in `backoffice/tailwind.config.ts`, `backoffice/src/index.css` and the shared components in
`components/ui/*` and `components/shell/*`. Tailwind spacing unit: 1 = 4 px. Inter stays the only typeface. Nothing uses CSS zoom,
transforms or a changed root font size; type is in px steps of the Tailwind scale, so browser zoom (200 %) works.

## Typography (size / line-height, weight)
| Use | Class | Size | Weight |
|---|---|---|---|
| Badges, counters, kbd | `text-2xs` | 11/16 | 500 |
| Labels, table headers, helper and error text, breadcrumbs | `text-xs` | 12/18 (helper lines 16) | labels 500, headers 600 |
| Body, inputs, table cells, buttons, sidebar items | `text-sm` / `text-base` | 13/20 | 400 (buttons, nav 500) |
| Card heading | `text-sm font-semibold` | 13-14/20 | 600 |
| Section heading | `text-lg` | 16/24 | 600 |
| Dialog and drawer titles | `text-xl` | 17/24 | 600 |
| Page title | `text-2xl` | 21/28 | 600 |
| KPI values | `text-3xl` / `text-2xl tabular-nums` | 24/30 | 600 |

`font-bold` is 600 (Tailwind override); only `font-extrabold` (800) stays heavy (POS totals). The body line-height is a unitless
1.54 so larger text that inherits it keeps proportional spacing. Money and quantities use `tabular-nums` (all `td`, `.tabular-nums`).
Uppercase tracking labels were removed from the back office.

## Form controls (`.field-input`, `index.css`)
- One box for text, number, date, time, search, select: **34 px** high, **12 px** side padding, **13 px** text, **6 px** radius,
  1 px `#D8DEE8` border, white background, `#182230` text, `#667085` placeholder. Variants `.field-input-sm` 30 px, `.field-input-lg`
  38 px; textarea min height 72 px; selects use a small 12 px arrow with 28 px right padding.
- Focus: border `#1F56E8` plus a 2 px ring from `box-shadow` (no size change, no layout shift). Hover: `#B8C2D1` border.
- Error: `Field` adds `.field-has-error` (red border) and a 12/16 message under the control; no error boxes.
- Labels: 12/500 `#344054`, 6 px above the control. Checkbox and radio: 15 px, brand accent.
- Phones (< 640 px): 40 px controls and 16 px text so the browser does not zoom into a field.

## Buttons (`Button`, `IconButton`)
Heights `xs` 26 · `sm` 30 · `md` 34 (default) · `lg` 38; side padding 8 / 10 / 12 / 16; text 12 / 12 / 13 / 14; radius 6; weight 500;
icons 14-16 px with a 6 px gap; flat colours (no gradients or shadows), subtle hover and pressed states. Icon buttons are 30 px with
an accessible label and tooltip. POS keeps its own large touch targets.

## Borders, radii, shadows
- Borders: container `#E4E7EC` (`border-line`), subtle divider `#EEF1F5`, input `#D8DEE8`, table row `#EDF0F4`, hover `#B8C2D1`, focus `#1F56E8`.
- Radii: inputs/buttons 6 (`rounded-control`), dropdowns 8 (`rounded-popover`), cards/tables 10 (`rounded-card`), dialogs/drawers 12
  (`rounded-dialog`), tags 4, POS dialogs 16 (`rounded-3xl`), badges and avatars full.
- Shadows: card `0 1px 2px rgba(16,24,40,.04)`, dropdown `0 4px 12px rgba(16,24,40,.08)`, dialog `0 12px 32px rgba(16,24,40,.12)`.
  Backdrop blur, glow and gradient buttons were removed.

## Layout
Sidebar 248 px (collapsed 68), top bar 60 px, sidebar items 36 px / 13 px / 18 px icons / radius 6 / 2 px gap, subtle active state
(`bg-white/12`). Page padding 16 px (phone) / 20 px (`sm`) / 24 px (`lg`), content up to 1680 px so reports use wide screens. Card
padding 16 px, gaps 16 px, sections 20 px, dialog padding 20 px. Dialogs 512 px by default (`max-w-md` ≈ 448 for confirmations, `max-w-xl`
576 for forms), drawers 520 px, no header/footer divider lines. Page header: no icon box, 21/28 title, one muted helper line, actions
right.

## Tables (every `<table>`, `index.css`)
Header 36 px on `#F8FAFC`, 12/600; rows 40 px with 12 × 8 px cell padding, 13/400, a `#EDF0F4` line under each row, `#F7F9FC` hover,
no vertical lines; rows grow for multi-line cells. Densities: `.table-compact` 34 px, `.table-comfortable` 48 px. Money columns right-
aligned with tabular numbers. The `[class]` selectors raise specificity so older per-cell utility classes cannot undo the rule.
Skeleton rows use the same cell rules.

## Colours (unchanged brand)
Primary `#1F56E8`, focus `#3B6CF5`, navy `#0D1D47`, canvas `#F4F7FC`. New neutral tokens: `line.*`, `ink` (`#182230`), `ink.label` (`#344054`),
`ink.muted` (`#667085`), `surface.head` (`#F8FAFC`), `surface.hover` (`#F7F9FC`).

## Motion
Overlay 200 ms, dialog 220 ms, popover 140 ms, drawer 260 ms; control transitions 150 ms; all with `motion-safe`.

## Verified
`pnpm lint`, type check, `vite build`, the front-end unit tests, and screenshots of 12 representative pages at 1366×768, 1920×1080 and
390×844 (see the conversation). A script loaded 39 pages at 1366×768, 1024×768, 768×1024, 390×844 and 360×800: no page-level horizontal
overflow, no blank page, no script error. Measured on screen: input 34 px, table header 36 px, sidebar 248 px, top bar 60 px, page
title 21/28/600; focus does not shift the layout.

## Not verified / remaining
Dark mode is not supported by the app. Not opened one by one with real data: Setup wizard, Companies detail, Printers/Bank accounts forms,
Sales order and Invoice detail drawers, Proforma forms and the receipt dialogs (they use the shared components, so they inherit the new
sizes, but local spacing was not individually reviewed). Browser zoom at 200 % was checked only through the 768 px layout, not by zooming.
