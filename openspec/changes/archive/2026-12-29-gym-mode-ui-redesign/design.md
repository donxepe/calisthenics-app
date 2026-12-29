# Design

## Context

See `proposal.md` for motivation. The current React shell uses a wrapping top navigation and generic bordered cards; the existing CSS already supplies light/dark tokens, responsive grids, touch-sized controls, and keyboard focus styles. Workout, Plan, and History are separate views backed by the same profile, program, and repository state.

## Goals / Non-Goals

**Goals:**

- Establish a consistent Gym mode visual system without changing domain behavior.
- Make the primary logging action easy to find and use on a phone.
- Preserve keyboard, screen-reader, reduced-motion, offline, and desktop behavior.

**Non-Goals:**

- No changes to plans, progression rules, storage, backup formats, or analytics calculations.
- No new backend, account system, native shell, or external UI dependency.

## Decisions

### 1. Gym mode visual system

Use CSS custom properties for a dark default palette, high-contrast text, restrained lime accents, and a light alternative. Keep system fonts and the existing plain-CSS approach; a new framework or font package is unnecessary for this change.

Alternative considered: retain the current neutral light/dark theme and only reorganize content. Rejected because the requested redesign needs a distinct visual identity as well as better hierarchy.

### 2. Responsive navigation

Move phone navigation to a bottom tab bar and use a top or sidebar treatment at wider widths. Keep the existing view names and `aria-current` behavior, and preserve focus movement to each view heading.

Alternative considered: keep top buttons on every viewport. Rejected because bottom tabs better match one-handed phone use; a single responsive navigation component avoids duplicate view state.

### 3. Workout hierarchy

Give each exercise a compact card with its target and one primary Start / Resume action. Put coaching cues, warm-ups, level selection, and guard details in expandable regions. Add a small daily summary without introducing new persisted state.

Alternative considered: keep all details expanded. Rejected because repeated metadata makes the logging task harder to scan.

### 4. Supporting views

Keep Plan and History content intact but group related information into clear sections and cards. Do not duplicate analytics calculations or move data loading into the shell.

Alternative considered: merge Plan and History into one dashboard. Rejected because their existing purposes and read-only behavior are useful separation.

## Risks / Trade-offs

- [Dark-mode contrast or accent choices reduce readability] → verify both themes, focus states, and small screens with the existing accessibility and responsive checks.
- [Bottom navigation obscures content or safe areas] → add bottom padding and safe-area spacing while preserving desktop navigation.
- [Visual changes break existing DOM-based tests] → update only selectors or assertions needed for the new markup; do not weaken behavioral coverage.

## Migration Plan

This is a static UI change with no data migration. Deploy the normal Vite build and roll back by reverting the UI change; stored bouts and profiles remain unchanged.

