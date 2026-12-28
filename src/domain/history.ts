import {
  countWeeklyEffectiveSets,
  type MicrodoseBout,
  type MicrodoseSet,
} from './microdosing'
import type { MuscleGroup, WorkoutProgram } from './plans'
import { plannedWeeklyVolume } from './planView'
import { exercisePoolById } from './seedProgram'
import type { VolumeTier } from './plans'
import {
  isLightBout,
  type ProgressionBout,
  type ProgressionLoggedSet,
} from './progression'

/**
 * History domain (task 5.1).
 *
 * Pure, framework-free derivations over finished bouts. Nothing here
 * is stored: the history view loads the profile's bouts and derives
 * ordering, set summaries, light/deload flags, and personal records
 * from that list on every render. Deleting a bout therefore
 * recomputes everything from the remaining history — a record that
 * lived on the deleted bout falls back to the next best remaining
 * bout, and a light flag disappears when the peak behind it is gone.
 *
 * Light detection is not re-implemented here: it delegates to
 * `progression.ts`'s {@link isLightBout} (best set strictly below
 * 70% of the best set for the same exercise, level and kind within
 * the previous 7 days), so history flags and progression decisions
 * can never disagree about what "light" means. Weekly volume (task
 * 5.2) likewise delegates: planned targets come from
 * `planView.ts`'s {@link plannedWeeklyVolume}, and completed sets
 * are counted by `microdosing.ts`'s
 * {@link countWeeklyEffectiveSets}, so history and the plan view can
 * never disagree about what a week's volume is.
 *
 * `HistoryBout` is a structural view of a stored bout record: a
 * `BoutRecord` is assignable to it, so the view can hand the
 * repository rows straight through.
 */

const WEEK_MS = 7 * 86_400_000

export interface HistoryAddedLoad {
  value: number
  unit: 'kg' | 'lbs'
}

export type HistorySet =
  | {
      kind: 'reps'
      reps: number
      rir: number
      addedLoad?: HistoryAddedLoad
    }
  | {
      kind: 'time'
      seconds: number
      rir: number
      addedLoad?: HistoryAddedLoad
    }

export interface HistoryBout {
  id: string
  exerciseId: string
  dayId?: string
  levelId: string
  /** Epoch milliseconds when the bout finished. */
  completedAt: number
  sets: HistorySet[]
  /** Tier the bout was logged under; absent on legacy bouts. */
  volumeTier?: VolumeTier
  /** Hypertrophy or optional-skill work; absent on legacy bouts. */
  track?: 'hypertrophy' | 'skill'
  /** True when finished with fewer than two working sets. */
  partial?: boolean
}

/** Tier a history bout was logged under, or `'legacy'` for pre-tier bouts. */
export function historyBoutTier(bout: { volumeTier?: VolumeTier }): VolumeTier | 'legacy' {
  return bout.volumeTier === 'middle' || bout.volumeTier === 'complete'
    ? bout.volumeTier
    : 'legacy'
}

/** Track of a history bout, or `'legacy'` for pre-tier bouts. */
export function historyBoutTrack(bout: { volumeTier?: VolumeTier; track?: 'hypertrophy' | 'skill' }): 'hypertrophy' | 'skill' | 'legacy' {
  if (bout.track === 'skill') return 'skill'
  if (bout.track === 'hypertrophy' || bout.volumeTier !== undefined) {
    return 'hypertrophy'
  }
  return 'legacy'
}

/** True when a history bout is optional skill work. */
export function isSkillBout(bout: HistoryBout): boolean {
  return historyBoutTrack(bout) === 'skill'
}

/** Human-readable label for a bout's tier/track. */
export function boutTierLabel(bout: HistoryBout): string {
  const track = historyBoutTrack(bout)
  if (track === 'skill') return 'Skill'
  if (track === 'legacy') return 'Legacy minimum-dose'
  return bout.volumeTier === 'complete' ? 'Complete' : 'Middle'
}

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

/**
 * Bouts newest first by `completedAt`, descending. Returns a new
 * array; the input order is untouched, and bouts with equal
 * timestamps keep their input order (stable sort).
 */
export function sortBoutsNewestFirst<T extends { completedAt: number }>(
  bouts: readonly T[],
): T[] {
  return [...bouts].sort((a, b) => b.completedAt - a.completedAt)
}

// ---------------------------------------------------------------------------
// Per-exercise set summary
// ---------------------------------------------------------------------------

/** One logged set, e.g. `8 reps · RIR 1 · +5 kg` or `20 sec · RIR 1`. */
export function formatSet(set: HistorySet): string {
  const amount = set.kind === 'reps' ? `${set.reps} reps` : `${set.seconds} sec`
  const load =
    set.addedLoad !== undefined
      ? ` · +${set.addedLoad.value} ${set.addedLoad.unit}`
      : ''
  return `${amount} · RIR ${set.rir}${load}`
}

/**
 * A bout's set summary: the set count followed by every logged set,
 * e.g. `1 set · 8 reps · RIR 1` or `2 sets · 8 reps · RIR 1, 6 reps
 * · RIR 2`. Warm-up sets are never part of a finished bout, so every
 * set in the summary is a working set.
 */
export function summarizeBoutSets(bout: Pick<HistoryBout, 'sets'>): string {
  const noun = bout.sets.length === 1 ? 'set' : 'sets'
  return `${bout.sets.length} ${noun} · ${bout.sets.map(formatSet).join(', ')}`
}

// ---------------------------------------------------------------------------
// Light / deload flags
// ---------------------------------------------------------------------------

/** Convert a history bout to the progression engine's bout shape. */
export function toProgressionBout(bout: HistoryBout): ProgressionBout {
  return {
    exerciseId: bout.exerciseId,
    levelId: bout.levelId,
    completedAt: bout.completedAt,
    sets: bout.sets.map((set): ProgressionLoggedSet =>
      set.kind === 'reps'
        ? {
            kind: 'reps',
            reps: set.reps,
            rir: set.rir,
            ...(set.addedLoad !== undefined
              ? { addedLoad: { ...set.addedLoad } }
              : {}),
          }
        : {
            kind: 'time',
            seconds: set.seconds,
            rir: set.rir,
            ...(set.addedLoad !== undefined
              ? { addedLoad: { ...set.addedLoad } }
              : {}),
          },
    ),
  }
}

/**
 * Whether `bout` is a light (deload / comeback) bout against the
 * full `history` (which should include `bout` itself): its best set
 * is below 70% of the best set for the same exercise, level and
 * kind in the previous 7 days. A first bout is never light.
 */
export function isLightHistoryBout(
  bout: HistoryBout,
  history: readonly HistoryBout[],
): boolean {
  return isLightBout(toProgressionBout(bout), history.map(toProgressionBout))
}

/**
 * Ids of every light bout in `bouts`, judged against the full list.
 * Recompute on each history load: deleting the peak bout can
 * un-light a bout that was below 70% of it.
 */
export function lightBoutIds(bouts: readonly HistoryBout[]): Set<string> {
  const progressionBouts = bouts.map(toProgressionBout)
  const light = new Set<string>()
  bouts.forEach((bout, index) => {
    const candidate = progressionBouts[index]
    if (candidate !== undefined && isLightBout(candidate, progressionBouts)) {
      light.add(bout.id)
    }
  })
  return light
}

// ---------------------------------------------------------------------------
// Personal records (derived, never stored)
// ---------------------------------------------------------------------------

export interface PersonalRecord {
  exerciseId: string
  levelId: string
  /** Best reps logged at this level, when any reps set exists. */
  bestReps?: number
  /** Longest hold (seconds) logged at this level, when a hold exists. */
  bestHoldSeconds?: number
  /**
   * Highest added load logged at this level. Loads are compared
   * only within one unit (kg and lbs are never converted to each
   * other): the slot holds the best load in the unit of the most
   * recent bout that carried an added load, so a new best in the
   * current unit updates the record regardless of the input order
   * and regardless of loads logged in another unit earlier.
   */
  highestAddedLoad?: HistoryAddedLoad
}

/**
 * Personal records per exercise and level, derived from `bouts`:
 * best reps, longest hold, and highest added load. A record is a
 * pure function of the supplied history — deleting the bout that
 * held a record recomputes the record from the remaining bouts, and
 * no stored record ever needs invalidating. Records are ordered by
 * the most recent bout per exercise/level, newest first.
 */
interface PersonalRecordAccumulator {
  exerciseId: string
  levelId: string
  latestAt: number
  bestReps?: number
  bestHoldSeconds?: number
  /**
   * Best load per unit, plus the latest bout timestamp carrying a
   * load in that unit. The reported record is the best load in the
   * unit whose latest load is most recent; loads are never compared
   * across units.
   */
  loadsByUnit: Map<
    HistoryAddedLoad['unit'],
    { value: number; latestLoadAt: number }
  >
}

export function computePersonalRecords(
  bouts: readonly HistoryBout[],
): PersonalRecord[] {
  const byKey = new Map<string, PersonalRecordAccumulator>()
  for (const bout of bouts) {
    const key = `${bout.exerciseId}:${bout.levelId}`
    let record = byKey.get(key)
    if (record === undefined) {
      record = {
        exerciseId: bout.exerciseId,
        levelId: bout.levelId,
        latestAt: bout.completedAt,
        loadsByUnit: new Map(),
      }
      byKey.set(key, record)
    }
    if (bout.completedAt > record.latestAt) {
      record.latestAt = bout.completedAt
    }
    for (const set of bout.sets) {
      if (
        set.kind === 'reps' &&
        (record.bestReps === undefined || set.reps > record.bestReps)
      ) {
        record.bestReps = set.reps
      }
      if (
        set.kind === 'time' &&
        (record.bestHoldSeconds === undefined ||
          set.seconds > record.bestHoldSeconds)
      ) {
        record.bestHoldSeconds = set.seconds
      }
      if (set.addedLoad !== undefined) {
        const current = record.loadsByUnit.get(set.addedLoad.unit)
        record.loadsByUnit.set(set.addedLoad.unit, {
          value:
            current === undefined
              ? set.addedLoad.value
              : Math.max(current.value, set.addedLoad.value),
          latestLoadAt:
            current === undefined
              ? bout.completedAt
              : Math.max(current.latestLoadAt, bout.completedAt),
        })
      }
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.latestAt - a.latestAt)
    .map((entry): PersonalRecord => {
      let highestAddedLoad: HistoryAddedLoad | undefined
      let latestLoadAt = -1
      for (const [unit, load] of entry.loadsByUnit) {
        // Strictly-greater keeps the first-seen unit on an exact
        // timestamp tie; otherwise the most recent load unit wins.
        if (load.latestLoadAt > latestLoadAt) {
          latestLoadAt = load.latestLoadAt
          highestAddedLoad = { value: load.value, unit }
        }
      }
      return {
        exerciseId: entry.exerciseId,
        levelId: entry.levelId,
        ...(entry.bestReps !== undefined ? { bestReps: entry.bestReps } : {}),
        ...(entry.bestHoldSeconds !== undefined
          ? { bestHoldSeconds: entry.bestHoldSeconds }
          : {}),
        ...(highestAddedLoad !== undefined ? { highestAddedLoad } : {}),
      }
    })
}

// ---------------------------------------------------------------------------
// Weekly volume per muscle group (task 5.2)
// ---------------------------------------------------------------------------

export type WeeklyVolumeStatus = 'below' | 'met' | 'above'

export interface WeeklyVolumeByMuscleGroup {
  muscleGroup: MuscleGroup
  /** Effective sets (RIR ≤ 2) completed in the trailing 7 days. */
  completedSets: number
  /** Planned working sets: one per day occurrence of a targeting exercise. */
  plannedSets: number
  /** `completedSets - plannedSets`; negative means volume is short. */
  difference: number
  status: WeeklyVolumeStatus
}

/** First program occurrence of each exercise id, with its muscle targets. */
function muscleGroupsByExerciseId(
  program: WorkoutProgram,
): Map<string, MuscleGroup[]> {
  const byId = new Map<string, MuscleGroup[]>()
  for (const day of program.days) {
    for (const exercise of day.exercises) {
      if (!byId.has(exercise.id)) {
        byId.set(exercise.id, [...exercise.muscleTargets])
      }
    }
  }
  // Fall back to the exercise pool (including optional skills and
  // exercises the current program no longer schedules) so old bouts
  // still resolve their muscle groups.
  for (const [id, exercise] of exercisePoolById()) {
    if (!byId.has(id)) byId.set(id, [...exercise.muscleTargets])
  }
  return byId
}

function toMicrodoseBout(
  bout: HistoryBout,
  muscleGroups: MuscleGroup[] | undefined,
): MicrodoseBout {
  return {
    exerciseId: bout.exerciseId,
    // Unknown exercises load no muscle group, so they contribute
    // no volume anywhere (the plan moved on; the bout still shows
    // in the history list itself).
    muscleGroups: muscleGroups ?? [],
    completedAt: bout.completedAt,
    sets: bout.sets.map((set): MicrodoseSet =>
      set.kind === 'reps'
        ? { kind: 'reps', reps: set.reps, rir: set.rir }
        : { kind: 'time', seconds: set.seconds, rir: set.rir },
    ),
  }
}

/**
 * Weekly sets per muscle group from finished bouts in the trailing
 * seven days ending at `referenceAt`, against the program's planned
 * targets — the history-analytics view of the same numbers the plan
 * view reports.
 *
 * The window is the domain's trailing week: a bout exactly seven
 * days earlier is outside, future bouts never count. Only effective
 * sets count (RIR ≤ 2; RIR 3–4 practice sets are stored but not
 * volume, see `microdosing.ts`), counted per set, so a multi-set
 * bout contributes one per effective set. Every muscle group an
 * exercise targets is credited, matching the planned-target count.
 * Only bouts logged under the program's tier count: optional skill
 * bouts, legacy (pre-tier) bouts, and bouts from another tier are
 * excluded from this tier's comparison. Partial bouts still
 * contribute their effective sets.
 * Only muscle groups the program actually targets appear, in
 * canonical order; rows with zero completed sets still appear so a
 * short muscle is visible, not absent. Pure: deleting a bout
 * recomputes the result from the remaining history.
 */
export function weeklyVolumeByMuscleGroup(
  bouts: readonly HistoryBout[],
  program: WorkoutProgram,
  referenceAt: number,
): WeeklyVolumeByMuscleGroup[] {
  const muscleGroups = muscleGroupsByExerciseId(program)
  const counted = bouts.filter(
    (bout) =>
      historyBoutTrack(bout) !== 'skill' &&
      historyBoutTier(bout) === program.volumeTier,
  )
  const microdoseBouts = counted.map((bout) =>
    toMicrodoseBout(bout, muscleGroups.get(bout.exerciseId)),
  )
  return plannedWeeklyVolume(program).map((planned) => {
    const completedSets = countWeeklyEffectiveSets(
      microdoseBouts,
      planned.muscleGroup,
      referenceAt,
    )
    return {
      muscleGroup: planned.muscleGroup,
      completedSets,
      plannedSets: planned.plannedSets,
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

export interface TierWeeklyVolume {
  tier: VolumeTier
  /** Trailing-week hypertrophy bouts logged under this tier. */
  boutCount: number
  rows: WeeklyVolumeByMuscleGroup[]
}

/**
 * Weekly volume grouped by the tier each bout was logged under, so
 * a mixed-tier trailing week is reported per tier instead of being
 * aggregated against one target. Legacy bouts are excluded from
 * every tier; skill bouts are excluded everywhere. Returns one
 * entry per tier with at least one trailing-week bout.
 */
export function weeklyVolumeByTier(
  bouts: readonly HistoryBout[],
  programsByTier: Readonly<Record<VolumeTier, WorkoutProgram>>,
  referenceAt: number,
): TierWeeklyVolume[] {
  const inWeek = (bout: HistoryBout): boolean =>
    bout.completedAt <= referenceAt && bout.completedAt > referenceAt - WEEK_MS
  return (['middle', 'complete'] as const).flatMap((tier) => {
    const program = programsByTier[tier]
    const tierBouts = bouts.filter(
      (bout) =>
        inWeek(bout) &&
        historyBoutTier(bout) === tier &&
        historyBoutTrack(bout) !== 'skill',
    )
    return tierBouts.length === 0 || program === undefined
      ? []
      : [
          {
            tier,
            boutCount: tierBouts.length,
            rows: weeklyVolumeByMuscleGroup(bouts, program, referenceAt),
          },
        ]
  })
}

/** Trailing-week legacy (pre-tier) bouts, excluded from tier comparisons. */
export function legacyBoutsInWeek(
  bouts: readonly HistoryBout[],
  referenceAt: number,
): HistoryBout[] {
  return bouts.filter(
    (bout) =>
      historyBoutTier(bout) === 'legacy' &&
      bout.completedAt <= referenceAt &&
      bout.completedAt > referenceAt - WEEK_MS,
  )
}

// ---------------------------------------------------------------------------
// Progression series (task 5.4)
// ---------------------------------------------------------------------------

/** One bout reduced to its best set, for charting over time. */
export interface ProgressionPoint {
  boutId: string
  /** Epoch milliseconds when the bout finished. */
  completedAt: number
  levelId: string
  kind: 'reps' | 'time'
  /** Best reps (for `reps`) or longest hold in seconds (for `time`). */
  value: number
  /** Added load carried by the best set, when it had one. */
  addedLoad?: HistoryAddedLoad
}

/** A single-metric progression series for one exercise, oldest first. */
export interface ProgressionSeries {
  exerciseId: string
  kind: 'reps' | 'time'
  points: ProgressionPoint[]
}

/** Per-exercise summary used to list exercises that have history. */
export interface ExerciseHistorySummary {
  exerciseId: string
  boutCount: number
  /** Epoch milliseconds of the most recent bout for the exercise. */
  latestAt: number
}

function hasSetOfKind(bout: HistoryBout, kind: 'reps' | 'time'): boolean {
  return bout.sets.some((set) => set.kind === kind)
}

/** Reps or hold seconds for a set of `kind`, or `undefined` for other kinds. */
function amountForKind(
  set: HistorySet,
  kind: 'reps' | 'time',
): number | undefined {
  if (kind === 'reps') return set.kind === 'reps' ? set.reps : undefined
  return set.kind === 'time' ? set.seconds : undefined
}

/**
 * Progression series for one exercise: one point per bout, oldest
 * first, carrying the bout's best set. A chart needs one comparable
 * metric, so the series uses a single kind: the kind most bouts have
 * (ties go to the earliest bout's kind). Bouts without a set of that
 * kind — e.g. a level change from reps to a hold — do not plot, rather
 * than mixing reps and seconds on one axis. Added load is kept on the
 * point as an annotation, not plotted: it may be absent or in either
 * unit, and never replaces the reps/time trend.
 *
 * Pure, like the rest of this module: deleting a bout recomputes the
 * series from the remaining history, and new bouts extend it on the
 * next history load. Returns `null` when the exercise has no bouts.
 */
export function progressionSeriesForExercise(
  bouts: readonly HistoryBout[],
  exerciseId: string,
): ProgressionSeries | null {
  const chronological = bouts
    .map((bout, index) => ({ bout, index }))
    .filter(
      ({ bout }) => bout.exerciseId === exerciseId && bout.sets.length > 0,
    )
    .sort(
      (a, b) => a.bout.completedAt - b.bout.completedAt || a.index - b.index,
    )
    .map(({ bout }) => bout)
  if (chronological.length === 0) return null

  const repsCount = chronological.filter((bout) =>
    hasSetOfKind(bout, 'reps'),
  ).length
  const timeCount = chronological.filter((bout) =>
    hasSetOfKind(bout, 'time'),
  ).length
  const first = chronological[0]
  const kind: 'reps' | 'time' =
    repsCount > timeCount
      ? 'reps'
      : timeCount > repsCount
        ? 'time'
        : first !== undefined && hasSetOfKind(first, 'reps')
          ? 'reps'
          : 'time'

  const points: ProgressionPoint[] = []
  for (const bout of chronological) {
    let best: HistorySet | undefined
    let bestAmount: number | undefined
    for (const set of bout.sets) {
      const amount = amountForKind(set, kind)
      if (amount === undefined) continue
      if (bestAmount === undefined || amount > bestAmount) {
        best = set
        bestAmount = amount
      }
    }
    if (best === undefined || bestAmount === undefined) continue
    points.push({
      boutId: bout.id,
      completedAt: bout.completedAt,
      levelId: bout.levelId,
      kind,
      value: bestAmount,
      ...(best.addedLoad !== undefined
        ? { addedLoad: { ...best.addedLoad } }
        : {}),
    })
  }
  if (points.length === 0) return null
  return { exerciseId, kind, points }
}

/**
 * Exercises with at least one finished bout, most recent first
 * (exercise id breaks ties), for choosing which exercise's chart to
 * show.
 */
export function exercisesWithHistory(
  bouts: readonly HistoryBout[],
): ExerciseHistorySummary[] {
  const byExercise = new Map<string, ExerciseHistorySummary>()
  for (const bout of bouts) {
    const entry = byExercise.get(bout.exerciseId)
    if (entry === undefined) {
      byExercise.set(bout.exerciseId, {
        exerciseId: bout.exerciseId,
        boutCount: 1,
        latestAt: bout.completedAt,
      })
    } else {
      entry.boutCount += 1
      entry.latestAt = Math.max(entry.latestAt, bout.completedAt)
    }
  }
  return [...byExercise.values()].sort(
    (a, b) =>
      b.latestAt - a.latestAt || a.exerciseId.localeCompare(b.exerciseId),
  )
}
