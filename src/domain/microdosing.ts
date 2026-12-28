import {
  DEFAULT_RIR,
  DEFAULT_WEEKLY_BOUTS,
  WORKING_SETS_PER_BOUT,
  type MuscleGroup,
  type PlanExercise,
  type VolumeTier,
} from './plans'

/**
 * Microdosing rules (task 3.5).
 *
 * Pure, framework-free domain logic for the distributed mini-bout model
 * in the microdosing spec: two working sets per bout at RIR 1,
 * a daily ceiling of 2–4 sets per
 * muscle group, ≥2 hours (configurable up to 4) between bouts of the
 * same muscle group, and effective volume counted only for sets at
 * RIR ≤ 2. Storage types are deliberately not imported here; the
 * input is a structural shape, so a stored bout satisfies it once its
 * exercise's `muscleTargets` are resolved to `muscleGroups`.
 *
 * The rules are guards and counters, not schedulers or UI: they
 * never warn, confirm, or write anything. Callers (the interval /
 * daily-cap UI in task 4.4) decide what a failed check means and
 * record any override themselves. Every function is deterministic
 * in its arguments — no `Date.now()` is read internally, so callers
 * pass the reference time explicitly and tests can pin the clock.
 *
 * Windows are UTC: a "day" is the UTC calendar day containing the
 * reference time, and a "week" is the trailing 7 days ending at the
 * reference time (a bout exactly 7 days earlier is outside, one
 * just inside is in, future bouts never count). Week windows are
 * therefore rolling, not calendar weeks.
 *
 * Cap and interval checks count/bound *effective* sets only (RIR
 * ≤ 2): a practice set (RIR 3–4) is stored but consumes neither
 * the daily ceiling nor the interval guard.
 */

/** One logged working set: reps or a timed hold, at a recorded RIR. */
export type MicrodoseSet =
  | { kind: 'reps'; reps: number; rir: number }
  | { kind: 'time'; seconds: number; rir: number }

/**
 * A finished micro-bout in the shape the rules need: which
 * exercise, which muscle groups it loads, when it finished, and
 * its sets. Bouts with no `muscleGroups` match no muscle check.
 */
export interface MicrodoseBout {
  exerciseId: string
  muscleGroups: MuscleGroup[]
  /** Epoch milliseconds when the bout finished. */
  completedAt: number
  sets: MicrodoseSet[]
  /** True when the bout was finished with fewer than two working sets. */
  partial?: boolean
  /** Tier the bout was logged under; absent on legacy bouts. */
  volumeTier?: VolumeTier
  /** Hypertrophy or optional-skill work; absent on legacy bouts. */
  track?: 'hypertrophy' | 'skill'
}

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS
const HOUR_MS = 3_600_000

/** Default minimum interval, in hours, between same-muscle bouts. */
export const DEFAULT_MIN_INTERVAL_HOURS = 2

/** Largest configurable minimum interval, in hours. */
export const MAX_MIN_INTERVAL_HOURS = 4

/** Allowed range for a configured minimum interval. */
export const MIN_INTERVAL_RANGE = {
  min: DEFAULT_MIN_INTERVAL_HOURS,
  max: MAX_MIN_INTERVAL_HOURS,
} as const

/** Smallest daily ceiling (sets per muscle group per day). */
export const DAILY_CAP_MIN = 2

/** Largest daily ceiling (sets per muscle group per day). */
export const DAILY_CAP_MAX = 4

/**
 * Default daily ceiling: 4, the top of the 2–4 range. A single
 * two-set bout already consumes two sets for each targeted muscle,
 * so the ceiling defaults to the value that leaves room for one
 * more bout; callers may lower it to {@link DAILY_CAP_MIN}.
 */
export const DEFAULT_DAILY_CAP = DAILY_CAP_MAX

/** Allowed range for a configured daily ceiling. */
export const DAILY_CAP_RANGE = {
  min: DAILY_CAP_MIN,
  max: DAILY_CAP_MAX,
} as const

/** Highest RIR that still counts as effective volume. */
export const EFFECTIVE_VOLUME_MAX_RIR = 2

/** Highest RIR in the domain (0–4). */
export const MAX_RIR = 4

/** A weekly bout dose: 2–3 bouts per exercise per week by default. */
export interface WeeklyDose {
  min: number
  max: number
}

export type DoseStatus = 'below' | 'within' | 'above'

export interface WeeklyDoseStatus {
  exerciseId: string
  /** Bouts in the trailing week, all counted regardless of RIR. */
  count: number
  /** Distinct UTC days the counted bouts fall on. */
  distinctDays: number
  min: number
  max: number
  status: DoseStatus
  /** True when no two counted bouts share a UTC day. */
  onePerDay: boolean
}

export interface DailyCapCheck {
  muscleGroup: MuscleGroup
  /** Reference time the day is taken from. */
  at: number
  /** Effective sets already logged for this muscle today. */
  count: number
  cap: number
  /** Sets still allowed today; 0 once the cap is reached. */
  remaining: number
  /** True when `count >= cap`: another set would exceed the cap. */
  reached: boolean
}

export interface IntervalCheck {
  muscleGroup: MuscleGroup
  /** Reference time the next bout would start. */
  at: number
  minIntervalHours: number
  requiredMs: number
  /** Most recent earlier bout for this muscle, or null. */
  previousBoutAt: number | null
  /** Elapsed time since that bout, or null with no prior bout. */
  intervalMs: number | null
  intervalHours: number | null
  /** Earliest permitted next bout, or null with no prior bout. */
  nextAllowedAt: number | null
  /** True with no prior bout or when the interval is ≥ the minimum. */
  satisfied: boolean
}

// ---------------------------------------------------------------------------
// RIR and effective volume
// ---------------------------------------------------------------------------

/** True when `rir` is a domain RIR value: an integer in 0–4. */
export function isValidRir(rir: number): boolean {
  return Number.isInteger(rir) && rir >= 0 && rir <= MAX_RIR
}

/** True when a set was performed at the target effort, RIR 1. */
export function isTargetRir(set: MicrodoseSet): boolean {
  return isValidRir(set.rir) && set.rir === DEFAULT_RIR
}

/**
 * True when a set counts as effective volume: RIR ≤ 2. RIR 3–4
 * sets are practice — stored, but not volume. Out-of-domain RIR
 * values count as neither effective nor practice.
 */
export function isEffectiveVolumeSet(set: MicrodoseSet): boolean {
  return isValidRir(set.rir) && set.rir <= EFFECTIVE_VOLUME_MAX_RIR
}

/** True when a set is practice (RIR 3–4): stored, not volume. */
export function isPracticeSet(set: MicrodoseSet): boolean {
  return isValidRir(set.rir) && set.rir > EFFECTIVE_VOLUME_MAX_RIR
}

/** Number of effective sets in one bout. */
export function countEffectiveSetsForBout(bout: MicrodoseBout): number {
  return bout.sets.filter(isEffectiveVolumeSet).length
}

/** True when a bout carries at least one effective set. */
export function isEffectiveVolumeBout(bout: MicrodoseBout): boolean {
  return bout.sets.some(isEffectiveVolumeSet)
}

/** Total effective sets across all bouts, any time or muscle. */
export function countEffectiveVolumeSets(
  bouts: readonly MicrodoseBout[],
): number {
  return bouts.reduce(
    (total, bout) => total + countEffectiveSetsForBout(bout),
    0,
  )
}

/** Effective sets across all bouts loading `muscleGroup`. */
export function countEffectiveSetsForMuscle(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
): number {
  return bouts
    .filter((bout) => bout.muscleGroups.includes(muscleGroup))
    .reduce((total, bout) => total + countEffectiveSetsForBout(bout), 0)
}

// ---------------------------------------------------------------------------
// Dose: two working sets per bout
// ---------------------------------------------------------------------------

/** True when a bout has exactly two working sets. */
export function isTwoWorkingSetBout(bout: MicrodoseBout): boolean {
  return bout.sets.length === WORKING_SETS_PER_BOUT
}

/** True when a bout is exactly two working sets with at least one at RIR 1. */
export function isTargetBout(bout: MicrodoseBout): boolean {
  return (
    bout.sets.length === WORKING_SETS_PER_BOUT && bout.sets.some(isTargetRir)
  )
}

/**
 * True when a bout is partial: explicitly flagged, or carrying fewer
 * than two working sets. A partial bout still contributes its
 * effective sets to volume but is not a completed planned bout.
 */
export function isPartialBout(bout: MicrodoseBout): boolean {
  return bout.partial === true || bout.sets.length < WORKING_SETS_PER_BOUT
}

/** The weekly dose a plan exercise asks for, copied. */
export function weeklyDoseForExercise(exercise: PlanExercise): WeeklyDose {
  return { ...exercise.weeklyBouts }
}

function assertValidDose(dose: WeeklyDose): void {
  if (
    !Number.isInteger(dose.min) ||
    !Number.isInteger(dose.max) ||
    dose.min < 1 ||
    dose.max < dose.min
  ) {
    throw new RangeError(
      `invalid weekly dose {min: ${dose.min}, max: ${dose.max}}`,
    )
  }
}

/** True when `count` bouts fall inside the dose range. */
export function isWithinWeeklyDose(
  count: number,
  dose: WeeklyDose = DEFAULT_WEEKLY_BOUTS,
): boolean {
  assertValidDose(dose)
  return count >= dose.min && count <= dose.max
}

/** Whether a completedAt falls in the trailing week ending at `referenceAt`. */
function inTrailingWeek(completedAt: number, referenceAt: number): boolean {
  return completedAt <= referenceAt && completedAt > referenceAt - WEEK_MS
}

/** Bouts for `exerciseId` in the trailing week, in any order. */
function weeklyBouts(
  bouts: readonly MicrodoseBout[],
  exerciseId: string,
  referenceAt: number,
): MicrodoseBout[] {
  return bouts.filter(
    (bout) =>
      bout.exerciseId === exerciseId &&
      inTrailingWeek(bout.completedAt, referenceAt),
  )
}

/** Number of bouts for `exerciseId` in the trailing week. */
export function countWeeklyBouts(
  bouts: readonly MicrodoseBout[],
  exerciseId: string,
  referenceAt: number,
): number {
  return weeklyBouts(bouts, exerciseId, referenceAt).length
}

/**
 * Dose status for one exercise in the trailing week: how many
 * bouts, on how many distinct UTC days, against the dose range.
 * Dose counts bouts, not effective sets — a bout that was pure
 * practice still happened; RIR filtering belongs to volume.
 */
export function weeklyDoseStatus(
  bouts: readonly MicrodoseBout[],
  exerciseId: string,
  referenceAt: number,
  dose: WeeklyDose = DEFAULT_WEEKLY_BOUTS,
): WeeklyDoseStatus {
  assertValidDose(dose)
  const counted = weeklyBouts(bouts, exerciseId, referenceAt)
  const distinctDays = new Set(
    counted.map((bout) => Math.floor(bout.completedAt / DAY_MS)),
  ).size
  return {
    exerciseId,
    count: counted.length,
    distinctDays,
    min: dose.min,
    max: dose.max,
    status:
      counted.length < dose.min
        ? 'below'
        : counted.length > dose.max
          ? 'above'
          : 'within',
    onePerDay: counted.length === distinctDays,
  }
}

// ---------------------------------------------------------------------------
// Daily cap: 2–4 sets per muscle group per day, a ceiling not a target
// ---------------------------------------------------------------------------

/** True when `cap` is a settable daily ceiling: integer 2–4. */
export function isValidDailyCap(cap: number): boolean {
  return Number.isInteger(cap) && cap >= DAILY_CAP_MIN && cap <= DAILY_CAP_MAX
}

function assertValidDailyCap(cap: number): void {
  if (!isValidDailyCap(cap)) {
    throw new RangeError(
      `daily cap must be an integer in ${DAILY_CAP_MIN}–${DAILY_CAP_MAX}, got ${cap}`,
    )
  }
}

/** Index of the UTC day containing `completedAt`. */
function dayIndex(completedAt: number): number {
  return Math.floor(completedAt / DAY_MS)
}

/**
 * Effective sets logged for `muscleGroup` on the UTC day of `at`.
 * Practice sets do not consume the cap (see header note).
 */
export function countDailyEffectiveSets(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  at: number,
): number {
  return bouts
    .filter(
      (bout) =>
        dayIndex(bout.completedAt) === dayIndex(at) &&
        bout.muscleGroups.includes(muscleGroup),
    )
    .reduce((total, bout) => total + countEffectiveSetsForBout(bout), 0)
}

/**
 * Check the daily ceiling for `muscleGroup` on the UTC day of
 * `at`. `reached` means another effective set would exceed the
 * cap; the cap is a ceiling, so being under it is not a failure.
 */
export function checkDailyCap(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  at: number,
  cap: number = DEFAULT_DAILY_CAP,
): DailyCapCheck {
  assertValidDailyCap(cap)
  const count = countDailyEffectiveSets(bouts, muscleGroup, at)
  return {
    muscleGroup,
    at,
    count,
    cap,
    remaining: Math.max(0, cap - count),
    reached: count >= cap,
  }
}

/** True when another effective set today would exceed the cap. */
export function isDailyCapReached(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  at: number,
  cap: number = DEFAULT_DAILY_CAP,
): boolean {
  return checkDailyCap(bouts, muscleGroup, at, cap).reached
}

/**
 * Effective sets for `muscleGroup` in the trailing week ending at
 * `referenceAt` — the weekly volume counterpart of the daily cap.
 */
export function countWeeklyEffectiveSets(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  referenceAt: number,
): number {
  return bouts
    .filter(
      (bout) =>
        inTrailingWeek(bout.completedAt, referenceAt) &&
        bout.muscleGroups.includes(muscleGroup),
    )
    .reduce((total, bout) => total + countEffectiveSetsForBout(bout), 0)
}

/** Effective sets for `exerciseId` in the trailing week. */
export function countWeeklyEffectiveSetsForExercise(
  bouts: readonly MicrodoseBout[],
  exerciseId: string,
  referenceAt: number,
): number {
  return bouts
    .filter(
      (bout) =>
        inTrailingWeek(bout.completedAt, referenceAt) &&
        bout.exerciseId === exerciseId,
    )
    .reduce((total, bout) => total + countEffectiveSetsForBout(bout), 0)
}

// ---------------------------------------------------------------------------
// Interval: ≥2–4 hours between bouts of the same muscle group
// ---------------------------------------------------------------------------

/** True when `hours` is a settable minimum interval: 2–4 hours. */
export function isValidMinIntervalHours(hours: number): boolean {
  return (
    Number.isFinite(hours) &&
    hours >= MIN_INTERVAL_RANGE.min &&
    hours <= MIN_INTERVAL_RANGE.max
  )
}

function assertValidMinIntervalHours(hours: number): void {
  if (!isValidMinIntervalHours(hours)) {
    throw new RangeError(
      `minimum interval must be ${MIN_INTERVAL_RANGE.min}–${MIN_INTERVAL_RANGE.max} hours, got ${hours}`,
    )
  }
}

/**
 * Check the interval before a bout of `muscleGroup` at `at`:
 * the most recent earlier bout loading that muscle (future bouts
 * and other muscles are ignored) must be at least
 * `minIntervalHours` ago. Exactly the minimum satisfies; only
 * the most recent prior bout matters. The caller records an
 * override when a bout is logged anyway.
 */
export function checkInterval(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  at: number,
  minIntervalHours: number = DEFAULT_MIN_INTERVAL_HOURS,
): IntervalCheck {
  assertValidMinIntervalHours(minIntervalHours)
  const requiredMs = minIntervalHours * HOUR_MS
  let previousBoutAt: number | null = null
  for (const bout of bouts) {
    if (
      bout.completedAt <= at &&
      bout.muscleGroups.includes(muscleGroup) &&
      (previousBoutAt === null || bout.completedAt > previousBoutAt)
    ) {
      previousBoutAt = bout.completedAt
    }
  }
  if (previousBoutAt === null) {
    return {
      muscleGroup,
      at,
      minIntervalHours,
      requiredMs,
      previousBoutAt: null,
      intervalMs: null,
      intervalHours: null,
      nextAllowedAt: null,
      satisfied: true,
    }
  }
  const intervalMs = at - previousBoutAt
  return {
    muscleGroup,
    at,
    minIntervalHours,
    requiredMs,
    previousBoutAt,
    intervalMs,
    intervalHours: intervalMs / HOUR_MS,
    nextAllowedAt: previousBoutAt + requiredMs,
    satisfied: intervalMs >= requiredMs,
  }
}

/** True when the interval guard passes for a bout at `at`. */
export function isIntervalSatisfied(
  bouts: readonly MicrodoseBout[],
  muscleGroup: MuscleGroup,
  at: number,
  minIntervalHours: number = DEFAULT_MIN_INTERVAL_HOURS,
): boolean {
  return checkInterval(bouts, muscleGroup, at, minIntervalHours).satisfied
}
