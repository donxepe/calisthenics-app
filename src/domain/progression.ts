import {
  WORKING_SETS_PER_BOUT,
  currentLevel,
  levelById,
  progressionLevelFor,
  regressionLevelFor,
  type ExerciseTarget,
  type MuscleGroup,
  type PlanDay,
  type PlanExercise,
  type WorkoutProgram,
} from './plans'

/**
 * Rep/time step suggestions (tasks 3.1, 3.2, 3.3, 3.4 and 3.6), plus
 * per-muscle-group progress tracking and the advisory volume review
 * (task 3.7).
 *
 * Pure, framework-free domain logic: given a plan exercise and its
 * recent bouts, {@link suggestNextBout} returns the next bout's
 * suggestion — a rep or hold-time target at the selected level
 * (the plan's current level by default).
 * Storage types are deliberately not imported here; the input is a
 * structural shape, so a stored `BoutRecord` satisfies it directly
 * while keeping this layer reusable outside the web shell.
 *
 * Rules (progression-engine "Rep and time thresholds" / "Gated
 * suggestions" / "Level up on mastery" / "Step down on repeated
 * misses" / "Added-load progression" / "Dose-preserving
 * progression"):
 * - Light (deload) bouts — a best set below 70% of the best set for
 *   the same exercise, level and kind in the previous 7 days — are
 *   flagged by {@link isLightBout} / {@link isLightDay} and ignored
 *   by {@link suggestNextBout}: they neither advance, miss, nor
 *   count towards the two-day level-up gate. {@link
 *   generateRecoveryDay} builds a recovery fill of at most half the
 *   planned bouts (rounded up) at easier levels.
 * - Degraded same-day bouts — a best set (reps or hold seconds)
 *   below 80% of the best earlier bout of the same exercise on the
 *   same UTC day — are flagged by {@link isDegradedBout} /
 *   {@link getDegradedBouts} and treated as misses by
 *   {@link suggestNextBout}, so a bout that fell off across the day
 *   retries instead of advancing. A bout that is both light and
 *   degraded is dropped as light, as above.
 * - No history at the current level: suggest the level's starting
 *   target, unchanged.
 * - The most recent bout met its target but stayed below the top of
 *   the range: advance by one step within the current level by
 *   raising the target floor by one rep / one second (the ceiling
 *   never moves).
 * - The most recent bout missed its target on a single miss: repeat
 *   that bout's snapshot target exactly, as a retry. After two
 *   consecutive misses, step down to the easier regression level at
 *   its starting target instead (at the lowest level there is no
 *   regression, so the retry is repeated). A miss never levels up
 *   or steps the load, however many earlier bouts reached the top.
 * - Where the current level supports added load, a bout that hits
 *   the top of the rep range *with* added load (in the level's
 *   unit) steps the load by one plan-defined
 *   `addedLoadIncrement` and restarts at the level's starting
 *   target. This takes precedence over the level-up gate: a
 *   load-capable level progresses by load within the level (the
 *   seed places such levels at the top of their ladders). A top
 *   bout without added load, or in another unit, falls through to
 *   the ordinary at-top / level-up rules. Only `load-step`
 *   suggestions carry `addedLoad`; every other suggestion leaves
 *   the load unstated.
 * - At or above the top of the current level's range: hold at the
 *   top (`[max, max]`) unless bouts on two *different* days reached
 *   the top. Two top bouts on the same day count once, so a single
 *   easy day cannot advance the ladder. With two distinct days the
 *   next suggestion offers the next level at its starting target
 *   (its own range, restarted from the bottom); at the top of the
 *   ladder there is no next level, so the suggestion holds.
 * - Every suggestion is exactly one working set; progression only
 *   ever moves reps, hold time, added load, or level.
 *
 * Which target a bout is judged against: its frozen `target`
 * snapshot when present and of the same kind as the current level
 * (so a retry repeats what was actually suggested), otherwise the
 * current level's target. Bouts for other exercises, other levels,
 * or with no set of the level's kind are ignored.
 */

const DAY_MS = 86_400_000

/** Misses in a row before a suggestion steps down a level. */
const STEP_DOWN_AFTER_MISSES = 2

/** Days of history scanned for the weekly peak behind a light flag. */
export const LIGHT_WINDOW_DAYS = 7

/**
 * A bout is light when its best set is strictly below this fraction
 * of the weekly peak. Exactly 70% is not light.
 */
export const LIGHT_THRESHOLD = 0.7

export interface AddedLoadValue {
  value: number
  unit: 'kg' | 'lbs'
}

export type ProgressionLoggedSet =
  | {
      kind: 'reps'
      reps: number
      rir: number
      addedLoad?: AddedLoadValue
    }
  | {
      kind: 'time'
      seconds: number
      rir: number
      addedLoad?: AddedLoadValue
    }

export interface ProgressionBout {
  exerciseId: string
  levelId: string
  /** Epoch milliseconds when the bout finished. */
  completedAt: number
  sets: ProgressionLoggedSet[]
  /** Frozen rep/time target snapshot at log time, when known. */
  target?: ExerciseTarget
}

export type SuggestionReason =
  /** No usable bout at the current level yet. */
  | 'no-history'
  /** Met the target, below the top: one step up. */
  | 'advance'
  /** At or above the top: hold at the top, same level. */
  | 'at-top'
  /** Two different days at the top: offer the next level. */
  | 'level-up'
  /** Missed the target (once): repeat the snapshot target. */
  | 'miss-repeat'
  /** Two consecutive misses: offer the regression level. */
  | 'step-down'
  /** Hit the top with added load: one plan increment, restart reps. */
  | 'load-step'

export interface BoutSuggestion {
  exerciseId: string
  levelId: string
  target: ExerciseTarget
  /** Only set on `load-step` suggestions: the next suggested load. */
  addedLoad?: AddedLoadValue
  /** Always one working set — progression never adds sets. */
  workingSets: typeof WORKING_SETS_PER_BOUT
  rirTarget: number
  reason: SuggestionReason
  /** Consecutive misses ending at the most recent bout (0 if met). */
  consecutiveMisses: number
}

/** The best set of a bout, by amount, with its added load if any. */
function bestSet(
  bout: ProgressionBout,
  kind: ExerciseTarget['kind'],
): { amount: number; addedLoad?: AddedLoadValue } | undefined {
  let best: { amount: number; addedLoad?: AddedLoadValue } | undefined
  for (const set of bout.sets) {
    if (set.kind !== kind) continue
    const amount = set.kind === 'reps' ? set.reps : set.seconds
    // On a tied amount, prefer a loaded set (and, between loaded
    // sets, the heavier load): it is the stronger evidence of what
    // load the top-of-range performance was done at.
    if (
      best === undefined ||
      amount > best.amount ||
      (amount === best.amount &&
        set.addedLoad !== undefined &&
        (best.addedLoad === undefined ||
          set.addedLoad.value > best.addedLoad.value))
    ) {
      best =
        set.addedLoad !== undefined
          ? { amount, addedLoad: set.addedLoad }
          : { amount }
    }
  }
  return best
}

/** The target a bout is judged against, and whether it missed. */
function evaluateBout(
  bout: ProgressionBout,
  levelTarget: ExerciseTarget,
): {
  target: ExerciseTarget
  best: number
  completedAt: number
  bestAddedLoad?: AddedLoadValue
} | null {
  const target =
    bout.target !== undefined && bout.target.kind === levelTarget.kind
      ? bout.target
      : levelTarget
  const best = bestSet(bout, target.kind)
  return best === undefined
    ? null
    : {
        target,
        best: best.amount,
        completedAt: bout.completedAt,
        ...(best.addedLoad !== undefined
          ? { bestAddedLoad: best.addedLoad }
          : {}),
      }
}

// ---------------------------------------------------------------------------
// Deload (light) detection — task 3.4
// ---------------------------------------------------------------------------

/**
 * Strictly below the light threshold, using integer arithmetic so a
 * best of exactly 70% of the peak (e.g. 7 of 10) is not light and
 * no floating-point rounding can flip the comparison.
 */
function isBelowLightThreshold(best: number, peak: number): boolean {
  return best * 10 < peak * 7
}

/** Set kinds present in a bout, in first-seen order. */
function setKinds(bout: ProgressionBout): Array<ExerciseTarget['kind']> {
  const kinds: Array<ExerciseTarget['kind']> = []
  for (const set of bout.sets) {
    if (!kinds.includes(set.kind)) kinds.push(set.kind)
  }
  return kinds
}

/** Best set amount of a bout for one kind, or undefined if absent. */
function bestAmount(
  bout: ProgressionBout,
  kind: ExerciseTarget['kind'],
): number | undefined {
  return bestSet(bout, kind)?.amount
}

/**
 * Weekly peak for `bout` and `kind`: the greatest best-set amount
 * among bouts of the same exercise and level completed strictly
 * before `bout`, within the previous {@link LIGHT_WINDOW_DAYS}
 * days. The lower bound is exclusive — a bout exactly 7 days
 * earlier is outside the window — and `bout` itself never counts,
 * even when it is included in `history`. Peaks from other
 * exercises, other levels, or the other kind are incomparable and
 * are ignored; a peak bout's own lightness is irrelevant, the peak
 * is simply the best amount in the window.
 */
function peakBefore(
  bout: ProgressionBout,
  history: readonly ProgressionBout[],
  kind: ExerciseTarget['kind'],
): number | undefined {
  let peak: number | undefined
  for (const candidate of history) {
    if (
      candidate === bout ||
      candidate.exerciseId !== bout.exerciseId ||
      candidate.levelId !== bout.levelId ||
      candidate.completedAt >= bout.completedAt ||
      candidate.completedAt <= bout.completedAt - LIGHT_WINDOW_DAYS * DAY_MS
    ) {
      continue
    }
    const amount = bestAmount(candidate, kind)
    if (amount !== undefined && (peak === undefined || amount > peak)) {
      peak = amount
    }
  }
  return peak
}

/**
 * Whether a bout is a light (deload / comeback) bout: for at least
 * one set kind it carries, its best set is below 70% of the weekly
 * peak for the same exercise, level and kind (see
 * {@link peakBefore}). With no prior peak in the window the bout is
 * not light — a first bout cannot be a deload of nothing.
 * `history` normally includes `bout` itself.
 */
export function isLightBout(
  bout: ProgressionBout,
  history: readonly ProgressionBout[],
): boolean {
  return setKinds(bout).some((kind) => {
    const best = bestAmount(bout, kind)
    const peak = peakBefore(bout, history, kind)
    return (
      best !== undefined &&
      peak !== undefined &&
      isBelowLightThreshold(best, peak)
    )
  })
}

/** Every bout in `bouts` flagged light against the full history. */
export function getLightBouts(
  bouts: readonly ProgressionBout[],
): ProgressionBout[] {
  return bouts.filter((bout) => isLightBout(bout, bouts))
}

/**
 * Whether a day is light: the best bout of the day for some
 * exercise, level and kind is below 70% of that exercise's peak in
 * the previous 7 days, measured from the start of the day so that
 * earlier bouts on the same day do not inflate the peak.
 * `dayBouts` must all belong to one UTC day (callers group by
 * calendar day); an empty day is not light. Comparison is always
 * within one exercise / level / kind — reps and hold seconds, and
 * different exercises, are never compared with each other.
 */
export function isLightDay(
  dayBouts: readonly ProgressionBout[],
  history: readonly ProgressionBout[],
): boolean {
  if (dayBouts.length === 0) return false
  const dayStart =
    Math.floor(Math.min(...dayBouts.map((bout) => bout.completedAt)) / DAY_MS) *
    DAY_MS

  // Best amount per exercise / level / kind over the day.
  const dayBest = new Map<string, number>()
  for (const bout of dayBouts) {
    for (const kind of setKinds(bout)) {
      const amount = bestAmount(bout, kind)
      if (amount === undefined) continue
      const key = `${bout.exerciseId}:${bout.levelId}:${kind}`
      const current = dayBest.get(key)
      if (current === undefined || amount > current) dayBest.set(key, amount)
    }
  }

  for (const [key, best] of dayBest) {
    const [exerciseId, levelId, kind] = key.split(':') as [
      string,
      string,
      ExerciseTarget['kind'],
    ]
    let peak: number | undefined
    for (const candidate of history) {
      if (
        candidate.exerciseId !== exerciseId ||
        candidate.levelId !== levelId ||
        candidate.completedAt >= dayStart ||
        candidate.completedAt <= dayStart - LIGHT_WINDOW_DAYS * DAY_MS
      ) {
        continue
      }
      const amount = bestAmount(candidate, kind)
      if (amount !== undefined && (peak === undefined || amount > peak)) {
        peak = amount
      }
    }
    if (peak !== undefined && isBelowLightThreshold(best, peak)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Rep degradation across bouts of the same day — task 3.6
// ---------------------------------------------------------------------------

/**
 * A bout is degraded when its best set is strictly below this
 * fraction of the best earlier bout of the same exercise that day.
 * Exactly 80% still holds.
 */
export const DEGRADATION_THRESHOLD = 0.8

/**
 * Strictly below the degradation threshold, using integer
 * arithmetic so a best of exactly 80% of the earlier best (e.g.
 * 8 of 10) is not degraded and no floating-point rounding can
 * flip the comparison.
 */
function isBelowDegradationThreshold(
  best: number,
  earlierBest: number,
): boolean {
  return best * 5 < earlierBest * 4
}

/**
 * Best set amount among bouts of the same exercise on the same UTC
 * day completed strictly before `bout`, for one set kind. Future
 * bouts and bouts on other days never form the baseline, and
 * `bout` itself never counts, even when it is included in
 * `history`. Reps and hold seconds are never compared with each
 * other. The comparison is by exercise, not level: the spec's
 * "same exercise that day" is level-blind, so an earlier bout at
 * another level still anchors the day's best.
 */
function earlierBestSameDay(
  bout: ProgressionBout,
  history: readonly ProgressionBout[],
  kind: ExerciseTarget['kind'],
): number | undefined {
  let earlierBest: number | undefined
  for (const candidate of history) {
    if (
      candidate === bout ||
      candidate.exerciseId !== bout.exerciseId ||
      candidate.completedAt >= bout.completedAt ||
      dayIndex(candidate.completedAt) !== dayIndex(bout.completedAt)
    ) {
      continue
    }
    const amount = bestAmount(candidate, kind)
    if (
      amount !== undefined &&
      (earlierBest === undefined || amount > earlierBest)
    ) {
      earlierBest = amount
    }
  }
  return earlierBest
}

/**
 * Whether a bout is degraded: for at least one set kind it
 * carries, its best set is below 80% of the best earlier bout of
 * the same exercise on the same day (see
 * {@link earlierBestSameDay}). With no earlier same-day bout the
 * bout is not degraded — a first bout cannot degrade from
 * nothing. `history` normally includes `bout` itself.
 */
export function isDegradedBout(
  bout: ProgressionBout,
  history: readonly ProgressionBout[],
): boolean {
  return setKinds(bout).some((kind) => {
    const best = bestAmount(bout, kind)
    const earlierBest = earlierBestSameDay(bout, history, kind)
    return (
      best !== undefined &&
      earlierBest !== undefined &&
      isBelowDegradationThreshold(best, earlierBest)
    )
  })
}

/** Every bout in `bouts` flagged degraded against the full history. */
export function getDegradedBouts(
  bouts: readonly ProgressionBout[],
): ProgressionBout[] {
  return bouts.filter((bout) => isDegradedBout(bout, bouts))
}

function isMiss(target: ExerciseTarget, best: number): boolean {
  return best < (target.kind === 'reps' ? target.minReps : target.minSeconds)
}

/** A bout evaluated against a level, plus whether it degraded across the day. */
interface EvaluatedBout {
  target: ExerciseTarget
  best: number
  completedAt: number
  degraded: boolean
  bestAddedLoad?: AddedLoadValue
}

/**
 * Whether an evaluated bout counts as a miss: below its target
 * floor, or degraded against an earlier same-day bout. A degraded
 * bout is a miss even when it met its snapshot target — holding
 * reps across the day is the bar, not just the floor.
 */
function isMissedBout(evaluated: EvaluatedBout): boolean {
  return evaluated.degraded || isMiss(evaluated.target, evaluated.best)
}

function isAtTop(target: ExerciseTarget, best: number): boolean {
  return best >= (target.kind === 'reps' ? target.maxReps : target.maxSeconds)
}

/** Whether a best amount reaches the top of the *level's* range. */
function isAtLevelTop(best: number, levelTarget: ExerciseTarget): boolean {
  return isAtTop(levelTarget, best)
}

/** Calendar-day index (UTC) for a timestamp, used for the two-day gate. */
function dayIndex(completedAt: number): number {
  return Math.floor(completedAt / DAY_MS)
}

function raiseFloorByOne(target: ExerciseTarget): ExerciseTarget {
  if (target.kind === 'reps') {
    return {
      kind: 'reps',
      minReps: Math.min(target.minReps + 1, target.maxReps),
      maxReps: target.maxReps,
    }
  }
  return {
    kind: 'time',
    minSeconds: Math.min(target.minSeconds + 1, target.maxSeconds),
    maxSeconds: target.maxSeconds,
  }
}

function holdAtTop(target: ExerciseTarget): ExerciseTarget {
  return target.kind === 'reps'
    ? { kind: 'reps', minReps: target.maxReps, maxReps: target.maxReps }
    : {
        kind: 'time',
        minSeconds: target.maxSeconds,
        maxSeconds: target.maxSeconds,
      }
}

/** Add a plan increment to a load, rounded to two decimals. */
function addLoadStep(value: number, increment: number): number {
  return Math.round((value + increment) * 100) / 100
}

export function suggestNextBout(
  exercise: PlanExercise,
  bouts: readonly ProgressionBout[],
  levelId: string = exercise.ladder.currentLevelId,
): BoutSuggestion {
  // An unknown level id falls back to the plan's current level rather
  // than inventing a target for a level the ladder does not carry.
  const level = levelById(exercise, levelId) ?? currentLevel(exercise)
  const base: Omit<BoutSuggestion, 'target' | 'reason' | 'consecutiveMisses'> =
    {
      exerciseId: exercise.id,
      levelId: level.id,
      workingSets: WORKING_SETS_PER_BOUT,
      rirTarget: level.rirTarget,
    }

  // Only bouts at the selected level, newest first. A bout logged
  // under a different level does not advance or miss this one.
  // Light (deload) bouts are dropped before any of that: they do
  // not advance, miss, or count towards the two-day level-up gate.
  // Peaks are judged against the full history, not just this
  // level's bouts, so an excluded bout can still form a peak.
  // Degraded bouts are kept but marked: they count as misses
  // (see {@link isMissedBout}), never as advances.
  const recent = bouts
    .filter(
      (bout) => bout.exerciseId === exercise.id && bout.levelId === level.id,
    )
    .filter((bout) => !isLightBout(bout, bouts))
    .slice()
    .sort((a, b) => b.completedAt - a.completedAt)
    .map((bout) => {
      const evaluated = evaluateBout(bout, level.target)
      return evaluated === null
        ? null
        : { ...evaluated, degraded: isDegradedBout(bout, bouts) }
    })
    .filter((evaluated): evaluated is EvaluatedBout => evaluated !== null)

  if (recent.length === 0) {
    return {
      ...base,
      target: { ...level.target },
      reason: 'no-history',
      consecutiveMisses: 0,
    }
  }

  const latest = recent[0] as EvaluatedBout

  // Leading run of misses, most recent first. A met bout ends the run.
  let consecutiveMisses = 0
  for (const evaluated of recent) {
    if (!isMissedBout(evaluated)) break
    consecutiveMisses += 1
  }

  if (isMissedBout(latest)) {
    if (consecutiveMisses >= STEP_DOWN_AFTER_MISSES) {
      const regression = regressionLevelFor(exercise, level.id)
      if (regression !== null) {
        return {
          ...base,
          levelId: regression.id,
          rirTarget: regression.rirTarget,
          target: { ...regression.target },
          reason: 'step-down',
          consecutiveMisses,
        }
      }
      // Lowest level: no regression to offer — fall through to the
      // retry below rather than inventing a harder/easier level.
    }
    return {
      ...base,
      target: { ...latest.target },
      reason: 'miss-repeat',
      consecutiveMisses,
    }
  }

  // Added-load step: top of the rep range, with added load in the
  // level's unit, at a load-capable level with a plan increment.
  // Checked before the level-up gate (see header note).
  if (
    level.allowsAddedLoad &&
    level.target.kind === 'reps' &&
    level.addedLoadUnit !== undefined &&
    typeof level.addedLoadIncrement === 'number' &&
    Number.isFinite(level.addedLoadIncrement) &&
    level.addedLoadIncrement > 0 &&
    latest.best >= level.target.maxReps &&
    latest.bestAddedLoad !== undefined &&
    latest.bestAddedLoad.unit === level.addedLoadUnit
  ) {
    return {
      ...base,
      target: { ...level.target },
      addedLoad: {
        value: addLoadStep(
          latest.bestAddedLoad.value,
          level.addedLoadIncrement,
        ),
        unit: level.addedLoadUnit,
      },
      reason: 'load-step',
      consecutiveMisses,
    }
  }

  if (isAtLevelTop(latest.best, level.target)) {
    // Level-up gate: the latest bout reached the level's top and at
    // least one other, different-day bout did too. Same-day top
    // bouts collapse to a single day in the index set.
    const topDays = new Set(
      recent
        .filter((evaluated) => isAtLevelTop(evaluated.best, level.target))
        .map((evaluated) => dayIndex(evaluated.completedAt)),
    )
    const next = progressionLevelFor(exercise, level.id)
    if (topDays.size >= 2 && next !== null) {
      return {
        ...base,
        levelId: next.id,
        rirTarget: next.rirTarget,
        target: { ...next.target },
        reason: 'level-up',
        consecutiveMisses,
      }
    }
    return {
      ...base,
      target: holdAtTop(level.target),
      reason: 'at-top',
      consecutiveMisses,
    }
  }

  return {
    ...base,
    target: raiseFloorByOne(latest.target),
    reason: 'advance',
    consecutiveMisses,
  }
}

// ---------------------------------------------------------------------------
// Recovery days — task 3.4
// ---------------------------------------------------------------------------

/** One bout on a generated recovery day. */
export interface RecoveryBout {
  exerciseId: string
  /** The easier level the bout is pitched at. */
  levelId: string
  target: ExerciseTarget
  /** Always one working set; recovery never adds sets. */
  workingSets: typeof WORKING_SETS_PER_BOUT
  rirTarget: number
  /** Recovery bouts carry no added load. */
  isRecovery: true
  kind: 'recovery'
}

/** A fill for a planned day scaled back to recovery volume. */
export interface RecoveryDay {
  dayId: string
  isRecovery: true
  /** Bouts on the planned day this was generated from. */
  plannedBoutCount: number
  /** At most half of `plannedBoutCount`, rounded up. */
  bouts: RecoveryBout[]
}

/**
 * How many bouts a recovery day keeps from a planned day: at most
 * half, rounded up (5 planned bouts keep 3, 4 keep 2, 1 keeps 1).
 * Non-positive plans keep none.
 */
export function recoveryBoutCount(plannedCount: number): number {
  return plannedCount <= 0 ? 0 : Math.ceil(plannedCount / 2)
}

/**
 * A target pitched below the current level's floor, used only when
 * an exercise is already at the lowest level of its ladder and has
 * no regression to fall back to: the floor drops two reps or
 * seconds (never below 1), the ceiling is unchanged.
 */
function easierTarget(target: ExerciseTarget): ExerciseTarget {
  return target.kind === 'reps'
    ? {
        kind: 'reps',
        minReps: Math.max(1, target.minReps - 2),
        maxReps: target.maxReps,
      }
    : {
        kind: 'time',
        minSeconds: Math.max(1, target.minSeconds - 2),
        maxSeconds: target.maxSeconds,
      }
}

/**
 * Generate a recovery day from a planned day: the first
 * {@link recoveryBoutCount} exercises, in plan order (so the
 * compound-first ordering survives), each pitched at its regression
 * level's starting target when a regression exists, or at the
 * lowered floor of its current level when it is already at the
 * ladder's bottom. Added load is never carried into a recovery
 * bout. The fill is flagged `isRecovery`, and a logged recovery
 * bout is ignored by {@link suggestNextBout}: pitched below the
 * current level, and usually light against the weekly peak.
 */
export function generateRecoveryDay(day: PlanDay): RecoveryDay {
  const count = recoveryBoutCount(day.exercises.length)
  return {
    dayId: day.id,
    isRecovery: true,
    plannedBoutCount: day.exercises.length,
    bouts: day.exercises.slice(0, count).map((exercise) => {
      const regression = regressionLevelFor(
        exercise,
        exercise.ladder.currentLevelId,
      )
      const level = regression ?? currentLevel(exercise)
      return {
        exerciseId: exercise.id,
        levelId: level.id,
        target: regression ? { ...level.target } : easierTarget(level.target),
        workingSets: WORKING_SETS_PER_BOUT,
        rirTarget: level.rirTarget,
        isRecovery: true as const,
        kind: 'recovery' as const,
      }
    }),
  }
}

// ---------------------------------------------------------------------------
// Per-muscle-group progress tracking and advisory volume review — task 3.7
// ---------------------------------------------------------------------------

const WEEK_MS = 7 * DAY_MS

/** Shortest configurable volume-review window, in weeks. */
export const VOLUME_REVIEW_MIN_WEEKS = 8

/** Longest configurable volume-review window, in weeks. */
export const VOLUME_REVIEW_MAX_WEEKS = 12

/**
 * Default volume-review window: 8 weeks without improvement before a
 * muscle group is flagged for an advisory volume review.
 */
export const DEFAULT_VOLUME_REVIEW_WEEKS = VOLUME_REVIEW_MIN_WEEKS

/** Allowed range for a configured volume-review window. */
export const VOLUME_REVIEW_WEEK_RANGE = {
  min: VOLUME_REVIEW_MIN_WEEKS,
  max: VOLUME_REVIEW_MAX_WEEKS,
} as const

/** True when `weeks` is a settable review window: an integer 8–12. */
export function isValidVolumeReviewWeeks(weeks: number): boolean {
  return (
    Number.isInteger(weeks) &&
    weeks >= VOLUME_REVIEW_MIN_WEEKS &&
    weeks <= VOLUME_REVIEW_MAX_WEEKS
  )
}

function assertValidVolumeReviewWeeks(weeks: number): void {
  if (!isValidVolumeReviewWeeks(weeks)) {
    throw new RangeError(
      `volume review window must be an integer in ${VOLUME_REVIEW_MIN_WEEKS}–${VOLUME_REVIEW_MAX_WEEKS} weeks, got ${weeks}`,
    )
  }
}

function assertValidReferenceTime(asOf: number): void {
  if (!Number.isFinite(asOf)) {
    throw new RangeError(`asOf must be a finite timestamp, got ${asOf}`)
  }
}

/** What kind of progress a bout records for its muscle group. */
export type ImprovementKind = 'reps' | 'time' | 'added-load' | 'level'

/**
 * One recorded improvement: a bout that exceeded every earlier bout
 * for the same exercise in one dimension (see {@link
 * trackMuscleGroupProgress}). A bout can record several improvements
 * at once; each dimension is reported separately, in `reps` / `time`,
 * `added-load`, then `level` order. The first bout for a group is
 * the baseline and is never reported as an improvement.
 */
export interface ProgressImprovement {
  kind: ImprovementKind
  exerciseId: string
  completedAt: number
  /** Level the bout was logged at (`level` improvements: the new level). */
  levelId: string
  /** Previous best in this dimension, when one existed. */
  previousBest?: number
  /** New best in this dimension. */
  newBest?: number
  /** Unit of an `added-load` improvement, when applicable. */
  unit?: 'kg' | 'lbs'
  /** Previous highest level, for a `level` improvement. */
  previousLevelId?: string
  /** New highest level, for a `level` improvement. */
  newLevelId?: string
}

/**
 * Progress state for one muscle group, judged at `asOf` against a
 * window of `windowWeeks` weeks:
 * - `no-history`: no usable bout for the group on or before `asOf`.
 * - `insufficient-history`: exactly one usable bout — a baseline
 *   only, so a stall cannot be evidenced yet.
 * - `tracking`: at least two bouts, but no true improvement yet and
 *   the window since the baseline has not elapsed.
 * - `progressing`: at least one true improvement and the most recent
 *   improvement (or baseline, when none) is inside the window.
 * - `stalled`: at least two bouts and at least `windowWeeks` weeks
 *   since the last improvement (or the baseline, when none). Only
 *   this status produces a {@link VolumeAdvisory}.
 */
export type MuscleGroupProgressStatus =
  'no-history' | 'insufficient-history' | 'tracking' | 'progressing' | 'stalled'

export interface MuscleGroupProgress {
  muscleGroup: MuscleGroup
  status: MuscleGroupProgressStatus
  /** Usable bouts for the group on or before the reference time. */
  boutCount: number
  /** Distinct exercise ids with usable bouts, in first-seen order. */
  exerciseIds: string[]
  firstBoutAt: number | null
  lastBoutAt: number | null
  /**
   * Timestamp of the most recent true improvement, or of the first
   * bout when there has been no improvement yet (the baseline anchor
   * the stall clock runs from). Null with no history.
   */
  lastImprovementAt: number | null
  /** True improvements after the baseline, chronological. */
  improvements: ProgressImprovement[]
  /** Whole weeks since {@link lastImprovementAt}; null with no history. */
  weeksSinceLastImprovement: number | null
  /** Milliseconds since {@link lastImprovementAt}; null with no history. */
  elapsedSinceLastImprovementMs: number | null
  /** Configured review window this status was judged against. */
  windowWeeks: number
  /** True exactly when `status` is `'stalled'`. */
  advisoryDue: boolean
}

/**
 * Best amount of a bout for one kind, or undefined when the bout has
 * no set of that kind. Reuses {@link bestSet} so multi-set bouts are
 * judged by their best set, as in the rest of this module.
 */
function amountBestForKind(
  bout: ProgressionBout,
  kind: ExerciseTarget['kind'],
): number | undefined {
  return bestSet(bout, kind)?.amount
}

/** Heaviest added load in a bout for one unit, across all its sets. */
function loadBestForUnit(
  bout: ProgressionBout,
  unit: 'kg' | 'lbs',
): number | undefined {
  let best: number | undefined
  for (const set of bout.sets) {
    if (set.addedLoad !== undefined && set.addedLoad.unit === unit) {
      if (best === undefined || set.addedLoad.value > best) {
        best = set.addedLoad.value
      }
    }
  }
  return best
}

/**
 * Track one muscle group from a plan's exercises and finished bouts.
 *
 * Bouts are mapped to the group through each exercise's
 * `muscleTargets`; a bout for an exercise not in `exercises` (or
 * completed after `asOf`) never counts. Within the group, progress
 * is per exercise, never pooled across exercises: reps and hold
 * seconds are compared only against earlier bouts of the same
 * exercise at the same level, so levelling up (whose lower range
 * would otherwise look like a regression) is itself an improvement
 * rather than a reset of the clock. Added load is compared per
 * exercise, level and unit — loads in different units are never
 * compared. A bout improves when any one dimension beats its prior
 * best; matching a prior best (e.g. repeating 8 reps) is not an
 * improvement. RIR, lightness and degradation are deliberately not
 * consulted: this tracks whether performance has moved, not whether
 * it was hard or fresh.
 *
 * The stall clock runs from the last improvement, or from the first
 * bout as the baseline anchor when nothing has improved yet. It
 * fires only with at least two bouts — a single bout evidences
 * neither progress nor a stall — and at exactly `windowWeeks`
 * weeks (56 days at the default), not one day earlier.
 */
export function trackMuscleGroupProgress(
  exercises: readonly PlanExercise[],
  bouts: readonly ProgressionBout[],
  muscleGroup: MuscleGroup,
  asOf: number,
  windowWeeks: number = DEFAULT_VOLUME_REVIEW_WEEKS,
): MuscleGroupProgress {
  assertValidVolumeReviewWeeks(windowWeeks)
  assertValidReferenceTime(asOf)

  const byExerciseId = new Map<string, PlanExercise>()
  for (const exercise of exercises) {
    if (!byExerciseId.has(exercise.id)) byExerciseId.set(exercise.id, exercise)
  }

  const relevant = bouts
    .filter((bout) => {
      if (bout.completedAt > asOf) return false
      const exercise = byExerciseId.get(bout.exerciseId)
      return (
        exercise !== undefined && exercise.muscleTargets.includes(muscleGroup)
      )
    })
    .slice()
    .sort((a, b) => a.completedAt - b.completedAt)

  const empty: MuscleGroupProgress = {
    muscleGroup,
    status: 'no-history',
    boutCount: 0,
    exerciseIds: [],
    firstBoutAt: null,
    lastBoutAt: null,
    lastImprovementAt: null,
    improvements: [],
    weeksSinceLastImprovement: null,
    elapsedSinceLastImprovementMs: null,
    windowWeeks,
    advisoryDue: false,
  }
  if (relevant.length === 0) return empty

  const firstBout = relevant[0] as ProgressionBout
  const lastBout = relevant[relevant.length - 1] as ProgressionBout
  const exerciseIds: string[] = []
  for (const bout of relevant) {
    if (!exerciseIds.includes(bout.exerciseId))
      exerciseIds.push(bout.exerciseId)
  }

  // Prior bests, keyed so differently-scoped performances never
  // compare: `exercise:level:kind` for amounts, `exercise:level:unit`
  // for loads, and the highest ladder index seen per exercise.
  const amountBests = new Map<string, number>()
  const loadBests = new Map<string, number>()
  const highestLevelIndex = new Map<string, number>()
  const improvements: ProgressImprovement[] = []
  let lastImprovementAt: number = firstBout.completedAt

  const recordAmount = (
    bout: ProgressionBout,
    kind: 'reps' | 'time',
    amount: number,
    isBaseline: boolean,
  ): void => {
    const key = `${bout.exerciseId}:${bout.levelId}:${kind}`
    const previous = amountBests.get(key)
    if (previous !== undefined && amount > previous) {
      if (!isBaseline) {
        improvements.push({
          kind,
          exerciseId: bout.exerciseId,
          completedAt: bout.completedAt,
          levelId: bout.levelId,
          previousBest: previous,
          newBest: amount,
        })
      }
      amountBests.set(key, amount)
    } else if (previous === undefined) {
      amountBests.set(key, amount)
    }
  }

  const scanBout = (bout: ProgressionBout, isBaseline: boolean): boolean => {
    let improved = false
    for (const kind of setKinds(bout)) {
      const amount = amountBestForKind(bout, kind)
      if (amount === undefined) continue
      const before = improvements.length
      recordAmount(bout, kind, amount, isBaseline)
      if (improvements.length > before) improved = true
    }
    for (const unit of ['kg', 'lbs'] as const) {
      const load = loadBestForUnit(bout, unit)
      if (load === undefined) continue
      const key = `${bout.exerciseId}:${bout.levelId}:${unit}`
      const previous = loadBests.get(key)
      if (previous !== undefined && load > previous) {
        if (!isBaseline) {
          improvements.push({
            kind: 'added-load',
            exerciseId: bout.exerciseId,
            completedAt: bout.completedAt,
            levelId: bout.levelId,
            previousBest: previous,
            newBest: load,
            unit,
          })
          improved = true
        }
        loadBests.set(key, load)
      } else if (previous === undefined) {
        loadBests.set(key, load)
      }
    }
    const exercise = byExerciseId.get(bout.exerciseId)
    if (exercise !== undefined) {
      const index = exercise.ladder.levels.findIndex(
        (level) => level.id === bout.levelId,
      )
      if (index >= 0) {
        const previousIndex = highestLevelIndex.get(bout.exerciseId)
        if (previousIndex !== undefined && index > previousIndex) {
          if (!isBaseline) {
            const previousLevelId =
              exercise.ladder.levels[previousIndex]?.id ?? bout.levelId
            improvements.push({
              kind: 'level',
              exerciseId: bout.exerciseId,
              completedAt: bout.completedAt,
              levelId: bout.levelId,
              previousBest: previousIndex,
              newBest: index,
              previousLevelId,
              newLevelId: bout.levelId,
            })
            improved = true
          }
          highestLevelIndex.set(bout.exerciseId, index)
        } else if (previousIndex === undefined) {
          highestLevelIndex.set(bout.exerciseId, index)
        }
      }
    }
    return improved
  }

  // The first bout only establishes baselines: it is the anchor the
  // stall clock runs from, not an improvement over itself.
  scanBout(firstBout, true)
  for (const bout of relevant.slice(1)) {
    if (scanBout(bout, false)) lastImprovementAt = bout.completedAt
  }

  const elapsed = asOf - lastImprovementAt
  const status: MuscleGroupProgressStatus =
    relevant.length === 1
      ? 'insufficient-history'
      : elapsed >= windowWeeks * WEEK_MS
        ? 'stalled'
        : improvements.length > 0
          ? 'progressing'
          : 'tracking'
  return {
    muscleGroup,
    status,
    boutCount: relevant.length,
    exerciseIds,
    firstBoutAt: firstBout.completedAt,
    lastBoutAt: lastBout.completedAt,
    lastImprovementAt,
    improvements,
    weeksSinceLastImprovement: Math.floor(elapsed / WEEK_MS),
    elapsedSinceLastImprovementMs: elapsed,
    windowWeeks,
    advisoryDue: status === 'stalled',
  }
}

/**
 * Track every muscle group named by `exercises`, in first-appearance
 * order across their `muscleTargets`. Groups no exercise targets
 * are not reported — there is nothing to map bouts to.
 */
export function trackAllMuscleGroupsProgress(
  exercises: readonly PlanExercise[],
  bouts: readonly ProgressionBout[],
  asOf: number,
  windowWeeks: number = DEFAULT_VOLUME_REVIEW_WEEKS,
): MuscleGroupProgress[] {
  assertValidVolumeReviewWeeks(windowWeeks)
  assertValidReferenceTime(asOf)
  const groups: MuscleGroup[] = []
  for (const exercise of exercises) {
    for (const target of exercise.muscleTargets) {
      if (!groups.includes(target)) groups.push(target)
    }
  }
  return groups.map((muscleGroup) =>
    trackMuscleGroupProgress(exercises, bouts, muscleGroup, asOf, windowWeeks),
  )
}

/** One way to answer a {@link VolumeAdvisory}: exactly one extra weekly bout. */
export type VolumeAdvisoryOption = 'extra-weekly-bout' | 'extra-training-day'

/**
 * An advisory — never a plan change. A stalled muscle group is
 * offered exactly one extra weekly bout of volume, either as one
 * extra weekly bout for an exercise targeting it, or as one extra
 * training day carrying one such bout. Applying either option is
 * the caller's decision, gated by confirmation in
 * {@link applyVolumeAdvisory}; this object alone changes nothing.
 */
export interface VolumeAdvisory {
  muscleGroup: MuscleGroup
  /** Window (weeks) that elapsed without improvement. */
  windowWeeks: number
  lastImprovementAt: number
  lastBoutAt: number
  /** Whole weeks since the last improvement (or baseline). */
  weeksWithoutImprovement: number
  /** The two options, in presentation order. */
  options: VolumeAdvisoryOption[]
  /** Always true: advisories never change a plan on their own. */
  requiresConfirmation: true
}

/** The advisory for a stalled group, or null when the group is not stalled. */
export function buildVolumeAdvisory(
  progress: MuscleGroupProgress,
): VolumeAdvisory | null {
  if (
    progress.status !== 'stalled' ||
    progress.lastImprovementAt === null ||
    progress.lastBoutAt === null ||
    progress.weeksSinceLastImprovement === null
  ) {
    return null
  }
  return {
    muscleGroup: progress.muscleGroup,
    windowWeeks: progress.windowWeeks,
    lastImprovementAt: progress.lastImprovementAt,
    lastBoutAt: progress.lastBoutAt,
    weeksWithoutImprovement: progress.weeksSinceLastImprovement,
    options: ['extra-weekly-bout', 'extra-training-day'],
    requiresConfirmation: true,
  }
}

/** Advisory for one muscle group, or null when it is not stalled. */
export function volumeAdvisoryForMuscleGroup(
  exercises: readonly PlanExercise[],
  bouts: readonly ProgressionBout[],
  muscleGroup: MuscleGroup,
  asOf: number,
  windowWeeks: number = DEFAULT_VOLUME_REVIEW_WEEKS,
): VolumeAdvisory | null {
  return buildVolumeAdvisory(
    trackMuscleGroupProgress(exercises, bouts, muscleGroup, asOf, windowWeeks),
  )
}

/** A full volume escalation review: every group's progress plus its advisories. */
export interface VolumeReview {
  asOf: number
  windowWeeks: number
  groups: MuscleGroupProgress[]
  /** One advisory per stalled group, in group order. */
  advisories: VolumeAdvisory[]
}

/**
 * Review all muscle groups at once. Pure and read-only: it returns
 * progress and advisories only, and never changes the plan.
 */
export function reviewMuscleGroupProgress(
  exercises: readonly PlanExercise[],
  bouts: readonly ProgressionBout[],
  asOf: number,
  windowWeeks: number = DEFAULT_VOLUME_REVIEW_WEEKS,
): VolumeReview {
  const groups = trackAllMuscleGroupsProgress(
    exercises,
    bouts,
    asOf,
    windowWeeks,
  )
  return {
    asOf,
    windowWeeks,
    groups,
    advisories: groups.flatMap((group) => {
      const advisory = buildVolumeAdvisory(group)
      return advisory === null ? [] : [advisory]
    }),
  }
}

/**
 * Apply a confirmed advisory, or leave the plan untouched.
 *
 * Without confirmation this returns `program` itself — the same
 * reference, not a copy — so no code path can change the plan by
 * accident. With confirmation it returns a new program carrying
 * exactly one extra weekly bout for the advisory's muscle group:
 * `extra-weekly-bout` adds the first exercise targeting the group
 * to the first day that does not already carry it (preserving the
 * compound-first ordering: multi-joint bouts go before the first
 * isolation), while `extra-training-day` appends a new day holding
 * that one exercise. When no day can take an extra bout of the
 * candidate exercise (every day already carries it) or no exercise
 * targets the group, confirmation alone cannot invent one, so the
 * program is returned unchanged. The input program is never
 * mutated; callers can re-validate the result with
 * {@link validateProgram} from `plans`.
 */
export function applyVolumeAdvisory(
  program: WorkoutProgram,
  advisory: VolumeAdvisory,
  option: VolumeAdvisoryOption,
  confirmed: boolean,
): WorkoutProgram {
  if (!confirmed) return program

  const candidate = program.days
    .flatMap((day) => day.exercises)
    .find((exercise) => exercise.muscleTargets.includes(advisory.muscleGroup))
  if (candidate === undefined) return program

  if (option === 'extra-training-day') {
    const baseId = `volume-review-${advisory.muscleGroup}`
    let dayId = baseId
    let suffix = 2
    while (program.days.some((day) => day.id === dayId)) {
      dayId = `${baseId}-${suffix}`
      suffix += 1
    }
    return {
      ...program,
      days: [
        ...program.days,
        {
          id: dayId,
          name: `Volume Review (${advisory.muscleGroup})`,
          exercises: [candidate],
        },
      ],
    }
  }

  const dayIndex = program.days.findIndex(
    (day) => !day.exercises.some((exercise) => exercise.id === candidate.id),
  )
  if (dayIndex === -1) return program
  const day = program.days[dayIndex] as PlanDay
  const firstIsolationIndex = day.exercises.findIndex(
    (exercise) => exercise.movementType === 'isolation',
  )
  const insertAt =
    candidate.movementType === 'multi-joint' && firstIsolationIndex !== -1
      ? firstIsolationIndex
      : day.exercises.length
  const exercises = [...day.exercises]
  exercises.splice(insertAt, 0, candidate)
  return {
    ...program,
    days: program.days.map((current, index) =>
      index === dayIndex ? { ...current, exercises } : current,
    ),
  }
}
