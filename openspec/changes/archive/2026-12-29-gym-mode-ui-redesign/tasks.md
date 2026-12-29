# Tasks

## 1. Gym mode shell and tokens

- [x] 1.1 Add the dark Gym mode color, spacing, typography, and control tokens to `src/index.css`, with a light alternative, and verify the existing light/dark and focus styles remain available
- [x] 1.2 Implement responsive Workout, Plan, and History navigation in `src/App.tsx`, using bottom tabs on phones and a desktop treatment, and verify view switching, `aria-current`, and heading focus behavior remain intact

## 2. Workout hierarchy

- [x] 2.1 Reorganize exercise cards in `src/views/WorkoutView.tsx` around target summaries and primary Start / Resume actions, and verify existing start, resume, and finish flows still work
- [x] 2.2 Move detailed cues, warm-ups, level controls, and guard content into accessible expandable regions, and verify keyboard and screen-reader behavior is preserved
- [x] 2.3 Add the compact daily workout summary and separate optional skill work visually without changing their domain behavior, and verify the workout tests pass

## 3. Plan and History organization

- [x] 3.1 Group Plan content into program, tier, volume, and rationale sections and verify the existing plan interactions and tests pass
- [x] 3.2 Group History content around weekly progress, records, trends, and bout details without changing calculations or delete behavior, and verify the history tests pass

## 4. Verification

- [x] 4.1 Run the unit, accessibility, responsive, typecheck, lint, and production build checks and verify the Gym mode UI passes them on phone and desktop widths
