import {
  DEFAULT_RIR,
  DEFAULT_WEEKLY_BOUTS,
  type MuscleGroup,
  type WorkoutProgram,
} from './plans'
import {
  countWeeklyEffectiveSets,
  weeklyDoseStatus,
  type DoseStatus,
  type MicrodoseBout,
} from './microdosing'
import {
  DEFAULT_VOLUME_REVIEW_WEEKS,
  VOLUME_REVIEW_MAX_WEEKS,
  VOLUME_REVIEW_MIN_WEEKS,
  getDegradedBouts,
  type ProgressionBout,
} from './progression'

/**
 * Plan-view domain (task 4.5).
 *
 * Pure, framework-free helpers behind the plan view: the in-app
 * evidence cards, weekly volume targets per muscle group, and
 * planned-vs-completed adherence with a rep-trend summary. The
 * React view only loads finished bouts and renders these results.
 *
 * Windows match the rest of the domain: a "week" is the trailing
 * seven days ending at the reference time (exclusive of a bout
 * exactly seven days earlier, future bouts never count). Completed
 * weekly volume counts *effective* sets only (RIR ≤ 2, see
 * `microdosing.ts`); a practice set (RIR 3–4) is a completed bout
 * for adherence purposes but not effective volume.
 */

/** Canonical muscle-group order, matching the plan schema's enum. */
export const MUSCLE_GROUP_ORDER: readonly MuscleGroup[] = [
  'chest',
  'back',
  'shoulders',
  'triceps',
  'biceps',
  'forearms',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'core',
]

const WEEK_MS = 7 * 86_400_000

// ---------------------------------------------------------------------------
// Evidence cards
// ---------------------------------------------------------------------------

export interface EvidenceCard {
  /** Stable id, e.g. `minimum-effective-dose`. */
  id: string
  title: string
  body: string
}

/**
 * The rationale cards shown on the plan view, in display order.
 *
 * Every preserved programming principle from the proposal and the
 * `workout-plans` spec is covered exactly once, plus the
 * experimental caveat for the microdosing model. Wording keeps the
 * numbers the domain already encodes (2–3 bouts per exercise per
 * week, RIR 1, the 6–8 rep range, the 8–12 week review window) so
 * the cards cannot drift from the rules that enforce them.
 */
export const EVIDENCE_CARDS: readonly EvidenceCard[] = [
  {
    id: 'minimum-effective-dose',
    title: 'Minimum effective dose',
    body: `The low weekly dose is the high-yield portion of the program, not a starting point to inflate. Each exercise is scheduled for ${DEFAULT_WEEKLY_BOUTS.min}–${DEFAULT_WEEKLY_BOUTS.max} bouts per week — one working set per bout, typically one bout per day on ${DEFAULT_WEEKLY_BOUTS.min}–${DEFAULT_WEEKLY_BOUTS.max} days. The daily ceiling of 2–4 sets per muscle group is a ceiling only, never a target.`,
  },
  {
    id: 'rir-1-effort',
    title: 'Effort over volume — RIR 1',
    body: `Every working set is hard: the target is RIR ${DEFAULT_RIR} (one rep in reserve), so each set carries a high effective-rep load without needing more sets. Only sets at RIR 2 or harder count as effective volume; easier sets are stored as practice and do not count toward daily or weekly volume.`,
  },
  {
    id: 'compound-bias',
    title: 'Compound bias',
    body: "Multi-joint movements lead every day and outnumber isolation exercises. Isolations only fill muscle-group gaps that the day's multi-joint exercises do not cover, so the work stays on the movements that train several muscles at once.",
  },
  {
    id: 'sfr-6-8',
    title: '6–8 rep stimulus-to-fatigue default',
    body: 'Dynamic exercises default to a 6–8 rep range at RIR 1: enough reps to accumulate stimulus before fatigue degrades technique, without chasing bodybuilding rep counts. When 6 reps are not possible, use an easier level instead of dropping below 6. Isometric exercises use hold-time targets instead of reps.',
  },
  {
    id: 'warm-up-taper',
    title: 'Warm-up taper',
    body: 'Warm-ups step up in intensity (light to moderate to heavy) and are reduced or omitted entirely when the movement pattern is already warm. Warm-up sets never count as working volume — the bout still has exactly one working set.',
  },
  {
    id: 'scale-up-8-12-weeks',
    title: `Scale up only after ${VOLUME_REVIEW_MIN_WEEKS}–${VOLUME_REVIEW_MAX_WEEKS} weeks`,
    body: `Volume grows only after roughly ${VOLUME_REVIEW_MIN_WEEKS}–${VOLUME_REVIEW_MAX_WEEKS} weeks without progress for a muscle group (default ${DEFAULT_VOLUME_REVIEW_WEEKS} weeks). The app may then suggest one extra weekly bout for that muscle or an extra training day — as an advisory only. Nothing changes without your confirmation, and a bout never gains extra sets.`,
  },
  {
    id: 'experimental-caveat',
    title: 'Experimental: microdosing is not proven',
    body: "This model is an experiment. No trial has tested splitting a muscle's sets across bouts hours apart within the same day, and working sets at RIR 1 are self-reported. Frequency studies with equated volume look broadly similar, but that is not evidence for same-day splitting. The app therefore measures whether reps hold across the day and tracks planned-vs-completed adherence — it does not claim microdosing is equivalent to concentrated sessions.",
  },
]

// ---------------------------------------------------------------------------
// Weekly volume targets
// ---------------------------------------------------------------------------

export interface PlannedWeeklyVolume {
  muscleGroup: MuscleGroup
  /** Planned working sets: one per planned bout occurrence. */
  plannedSets: number
}

export interface WeeklyVolumeTarget extends PlannedWeeklyVolume {
  /** Effective sets (RIR ≤ 2) completed in the trailing week. */
  completedSets: number
  /** `completedSets - plannedSets`; negative means volume is short. */
  difference: number
  status: 'below' | 'met' | 'above'
}

/**
 * Planned working sets per muscle group for one week of the
 * program. Each day occurrence of an exercise counts as one planned
 * working set for every muscle group it targets, so an exercise
 * scheduled on 2–3 days contributes 2–3 planned sets to each of its
 * muscles. Only muscle groups the program actually targets appear,
 * in {@link MUSCLE_GROUP_ORDER}.
 */
export function plannedWeeklyVolume(
  program: WorkoutProgram,
): PlannedWeeklyVolume[] {
  const counts = new Map<MuscleGroup, number>()
  for (const day of program.days) {
    for (const exercise of day.exercises) {
      for (const muscleGroup of exercise.muscleTargets) {
        counts.set(muscleGroup, (counts.get(muscleGroup) ?? 0) + 1)
      }
    }
  }
  return MUSCLE_GROUP_ORDER.flatMap((muscleGroup) => {
    const plannedSets = counts.get(muscleGroup)
    return plannedSets === undefined || plannedSets === 0
      ? []
      : [{ muscleGroup, plannedSets }]
  })
}

/**
 * Planned volume per muscle group against effective sets completed
 * in the trailing week ending at `referenceAt`. `completedSets`
 * counts only RIR ≤ 2 sets; planned sets are the hand-checkable
 * occurrence counts from {@link plannedWeeklyVolume}.
 */
export function weeklyVolumeTargets(
  program: WorkoutProgram,
  bouts: readonly MicrodoseBout[],
  referenceAt: number,
): WeeklyVolumeTarget[] {
  return plannedWeeklyVolume(program).map((planned) => {
    const completedSets = countWeeklyEffectiveSets(
      bouts,
      planned.muscleGroup,
      referenceAt,
    )
    return {
      ...planned,
      completedSets,
      difference: completedSets - planned.plannedSets,
      status:
        completedSets < planned.plannedSets
          ? 'below'
          : completedSets > planned.plannedSets
            ? 'above'
            : 'met',
    }
  })
}

// ---------------------------------------------------------------------------
// Planned vs. completed adherence
// ---------------------------------------------------------------------------

export interface ExerciseAdherence {
  exerciseId: string
  name: string
  /** Planned bouts this week: day occurrences in the program. */
  plannedBouts: number
  /** Bouts completed in the trailing week, regardless of RIR. */
  completedBouts: number
  /** Distinct UTC days the completed bouts fall on. */
  distinctDays: number
  min: number
  max: number
  status: DoseStatus
  /** True when no two completed bouts share a UTC day. */
  onePerDay: boolean
}

export interface AdherenceSummary {
  /** Total planned bouts in one week of the program. */
  plannedBouts: number
  /** Bouts completed in the trailing week, regardless of RIR. */
  completedBouts: number
  /** `completedBouts / plannedBouts * 100`, rounded; 0 when nothing planned. */
  adherencePercent: number
  /** One row per distinct exercise, in first-appearance order. */
  exercises: ExerciseAdherence[]
}

/** How many day occurrences an exercise id has in the program. */
function countPlannedBouts(
  program: WorkoutProgram,
  exerciseId: string,
): number {
  let count = 0
  for (const day of program.days) {
    for (const exercise of day.exercises) {
      if (exercise.id === exerciseId) count += 1
    }
  }
  return count
}

function inTrailingWeek(completedAt: number, referenceAt: number): boolean {
  return completedAt <= referenceAt && completedAt > referenceAt - WEEK_MS
}

/**
 * Planned vs. completed adherence for the trailing week ending at
 * `referenceAt`. Each distinct exercise contributes its plan
 * occurrence count as its target and its trailing-week bout count
 * (all bouts, including practice) as completed; the dose status
 * compares the completed count with the exercise's own
 * `weeklyBouts` range (default 2–3). Exercises appear in
 * first-appearance order.
 */
export function adherenceSummary(
  program: WorkoutProgram,
  bouts: readonly MicrodoseBout[],
  referenceAt: number,
): AdherenceSummary {
  const seen = new Set<string>()
  const exercises: ExerciseAdherence[] = []
  let plannedBouts = 0
  for (const day of program.days) {
    for (const exercise of day.exercises) {
      plannedBouts += 1
      if (seen.has(exercise.id)) continue
      seen.add(exercise.id)
      const dose = weeklyDoseStatus(
        bouts,
        exercise.id,
        referenceAt,
        exercise.weeklyBouts,
      )
      exercises.push({
        exerciseId: exercise.id,
        name: exercise.name,
        plannedBouts: countPlannedBouts(program, exercise.id),
        completedBouts: dose.count,
        distinctDays: dose.distinctDays,
        min: dose.min,
        max: dose.max,
        status: dose.status,
        onePerDay: dose.onePerDay,
      })
    }
  }
  const completedBouts = bouts.filter((bout) =>
    inTrailingWeek(bout.completedAt, referenceAt),
  ).length
  return {
    plannedBouts,
    completedBouts,
    adherencePercent:
      plannedBouts === 0
        ? 0
        : Math.round((completedBouts / plannedBouts) * 100),
    exercises,
  }
}

// ---------------------------------------------------------------------------
// Rep trend: holding or falling across the day
// ---------------------------------------------------------------------------

export interface RepTrendSummary {
  /** Bouts completed in the trailing week ending at `referenceAt`. */
  totalBouts: number
  /** Trailing-week bouts degraded below 80% of an earlier same-day bout. */
  degradedBouts: number
  /** Distinct exercises with a degraded bout in the trailing week. */
  degradedExerciseIds: string[]
  trend: 'no-history' | 'holding' | 'falling'
}

/**
 * Whether reps are holding across the day in the trailing week
 * ending at `referenceAt`. Degradation is judged against the full
 * supplied history (using `progression.ts`'s 80% same-day rule),
 * then only degraded bouts inside the trailing week are reported,
 * so a same-day pair straddling the window edge is still judged
 * against its earlier bout. `falling` means at least one degraded
 * trailing-week bout; `holding` means bouts exist but none degraded.
 */
export function repTrendSummary(
  bouts: readonly ProgressionBout[],
  referenceAt: number,
): RepTrendSummary {
  const degraded = new Set(getDegradedBouts(bouts))
  const inWeek = bouts.filter((bout) =>
    inTrailingWeek(bout.completedAt, referenceAt),
  )
  const degradedInWeek = inWeek.filter((bout) => degraded.has(bout))
  const degradedExerciseIds = [
    ...new Set(degradedInWeek.map((b) => b.exerciseId)),
  ]
  return {
    totalBouts: inWeek.length,
    degradedBouts: degradedInWeek.length,
    degradedExerciseIds,
    trend:
      inWeek.length === 0
        ? 'no-history'
        : degradedInWeek.length > 0
          ? 'falling'
          : 'holding',
  }
}
