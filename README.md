# Calisthenics

Local-first calisthenics mini-bout tracker (Vite + React + TypeScript).

The program uses two six-day hypertrophy tiers, six training days plus
one rest day, and two working sets per mini-bout:

- **Middle** — 4 two-set bouts per day, each of the 12 hypertrophy
  exercises twice per week: 24 bouts, 48 working sets.
- **Complete** — 6 two-set bouts per day, each exercise three times
  per week: 36 bouts, 72 working sets.

The 12-exercise movement pool covers vertical pull, horizontal pull,
vertical push, horizontal push, overhead push, squat, split squat,
hinge, core, calves, grip, and shoulder-health work. A pull-up bar,
a low table, and floor space are required; rings are optional and no
resistance band is required. Front lever is optional skill work,
outside the tier volume. The three-day minimum-dose program has been
removed; existing profiles default to Middle and old bouts remain
visible as legacy history.

## Development

```sh
npm install
npm run dev
```

## Build

```sh
npm run build
```

## Verification

```sh
npm test
npm run lint
npm run verify:e2e
npm run verify:offline
npm run verify:responsive
```

Spec work lives in `openspec/`; the app code sits alongside it at the repo root.