# Proposal

## Why

The current app is functional and accessible, but its generic forms, wrapping top navigation, and text-dense views do not make the primary workout task feel like the obvious next action. A focused visual redesign would make logging faster on a phone and give Plan and History clearer supporting roles.

## What Changes

- Introduce a phone-first **Gym mode** visual direction: dark high-contrast surfaces, restrained lime accents, and a persistent bottom navigation bar on phones with an appropriate desktop navigation treatment.
- Make **Start / Resume bout** the primary workout action and move detailed targets, cues, warm-ups, and level controls into expandable content.
- Add a compact daily workout summary and clearer separation between hypertrophy and optional skill work.
- Organize Plan around program structure, tier selection, volume targets, and rationale; organize History around weekly progress, records, trends, and bout details.
- Preserve the existing Workout, Plan, and History information architecture, offline/local-only behavior, accessibility semantics, keyboard focus management, and all logging and progression behavior.

## Capabilities

### New Capabilities

None. This is a presentation and interaction redesign; existing domain and persistence behavior is unchanged.

### Modified Capabilities

None. Existing requirements, including responsive layout, touch-friendly inputs, and accessible controls, continue to apply.

## Impact

- `src/App.tsx`: application shell and navigation.
- `src/index.css`: design tokens, responsive layout, navigation, cards, and control styling.
- `src/views/WorkoutView.tsx`, `src/views/PlanView.tsx`, and `src/views/HistoryView.tsx`: visual hierarchy and supporting content organization.
- Existing React tests and accessibility/responsive checks should continue to pass; no storage, API, or domain changes are planned.
