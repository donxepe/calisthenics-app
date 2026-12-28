import { z } from 'zod'

/**
 * Plan data types for workout programs.
 *
 * This module is the framework-free domain layer for plan definitions:
 * typed, Zod-validated data only. Seed programs (task 2.2) build on
 * these schemas and UI code renders only entries that pass validation
 * (see {@link validateProgram} / {@link getLoggableExercises}).
 *
 * Invariants encoded here:
 * - Stable kebab-case IDs, never array positions, so logs keyed by
 *   exercise ID survive plan reorders.
 * - A bout is exactly two working sets; warm-up sets never count as
 *   working volume.
 * - Dynamic (non-isometric) targets default to the 6-8 rep
 *   stimulus-to-fatigue range at RIR 1; isometric targets use seconds.
 * - The current progression level is the source of truth for an
 *   exercise's target, cue, RIR, and added-load availability.
 * - Isolation exercises exist only as gap-fill or shoulder-health
 *   metadata: they must declare which muscle groups they fill, and
 *   must not target a muscle already covered by a multi-joint
 *   exercise on the same day unless they carry a shoulder-health
 *   rationale.
 */

/** Default stimulus-to-fatigue range for dynamic exercises. */
export const DEFAULT_REP_RANGE = { minReps: 6, maxReps: 8 } as const

/** Default effort target for a working set. */
export const DEFAULT_RIR = 1

/** Default weekly dose: 2-3 bouts per exercise per week. */
export const DEFAULT_WEEKLY_BOUTS = { min: 2, max: 3 } as const

/** Two working sets per bout. Warm-ups are never working volume. */
export const WORKING_SETS_PER_BOUT = 2

/** Hypertrophy volume tiers: Middle (48 sets/week) and Complete (72). */
export const volumeTierSchema = z.enum(['middle', 'complete'])
export type VolumeTier = z.infer<typeof volumeTierSchema>

export const VOLUME_TIERS: readonly VolumeTier[] = ['middle', 'complete']

/** Default tier for a profile with no selected tier. */
export const DEFAULT_VOLUME_TIER: VolumeTier = 'middle'

/** Human-readable tier labels, in display order. */
export const VOLUME_TIER_LABELS: Record<VolumeTier, string> = {
  middle: 'Middle',
  complete: 'Complete',
}

export function isVolumeTier(value: unknown): value is VolumeTier {
  return value === 'middle' || value === 'complete'
}

/**
 * Resolve an optional tier value: `undefined` means the setting was
 * not supplied and defaults to `middle`. Any other value must be one
 * of the two tiers; silently coercing a typo would pick the wrong
 * program, so it throws.
 */
export function resolveVolumeTier(value?: unknown): VolumeTier {
  if (value === undefined) return DEFAULT_VOLUME_TIER
  if (isVolumeTier(value)) return value
  throw new RangeError(
    `volumeTier must be one of ${VOLUME_TIERS.join(', ')}; got ${JSON.stringify(value) ?? String(value)}`,
  )
}

/** Training days per week for every tier (six training, one rest). */
export const TRAINING_DAYS_PER_WEEK = 6

/** Rest days per week for every tier (six training, one rest). */
export const REST_DAYS_PER_WEEK = 1

export const muscleGroupSchema = z.enum([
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
])
export type MuscleGroup = z.infer<typeof muscleGroupSchema>

export const movementTypeSchema = z.enum(['multi-joint', 'isolation'])
export type MovementType = z.infer<typeof movementTypeSchema>

const stableIdSchema = z
  .string()
  .trim()
  .min(1)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'must be a stable kebab-case id, e.g. "pullup"',
  )

const nonEmptyStringSchema = z.string().trim().min(1)

const positiveIntSchema = z.number().int().positive()
const rirSchema = z.number().int().min(0).max(4)

export const repTargetSchema = z
  .object({
    kind: z.literal('reps'),
    minReps: z.number().int().min(1).max(30).default(DEFAULT_REP_RANGE.minReps),
    maxReps: z.number().int().min(1).max(30).default(DEFAULT_REP_RANGE.maxReps),
  })
  .refine((target) => target.minReps <= target.maxReps, {
    message: 'minReps must not exceed maxReps',
    path: ['minReps'],
  })

export const timeTargetSchema = z
  .object({
    kind: z.literal('time'),
    minSeconds: z.number().int().min(1).max(600),
    maxSeconds: z.number().int().min(1).max(600),
  })
  .refine((target) => target.minSeconds <= target.maxSeconds, {
    message: 'minSeconds must not exceed maxSeconds',
    path: ['minSeconds'],
  })

export const exerciseTargetSchema = z.discriminatedUnion('kind', [
  repTargetSchema,
  timeTargetSchema,
])
export type ExerciseTarget = z.infer<typeof exerciseTargetSchema>
export type RepTarget = z.infer<typeof repTargetSchema>
export type TimeTarget = z.infer<typeof timeTargetSchema>

/** True when a rep target is exactly the 6-8 default. */
export function isDefaultRepRange(target: ExerciseTarget): boolean {
  return (
    target.kind === 'reps' &&
    target.minReps === DEFAULT_REP_RANGE.minReps &&
    target.maxReps === DEFAULT_REP_RANGE.maxReps
  )
}

const warmUpIntensitySchema = z.enum(['light', 'moderate', 'heavy'])
const intensityRank: Record<z.infer<typeof warmUpIntensitySchema>, number> = {
  light: 0,
  moderate: 1,
  heavy: 2,
}

export const warmUpSetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('reps'),
    amount: positiveIntSchema,
    intensity: warmUpIntensitySchema,
  }),
  z.object({
    kind: z.literal('time'),
    amount: positiveIntSchema,
    intensity: warmUpIntensitySchema,
  }),
])
export type WarmUpSet = z.infer<typeof warmUpSetSchema>

/**
 * Warm-up policy for one movement pattern.
 *
 * - `standard`: at least one warm-up set.
 * - `tapered`: warm-up intensity strictly steps up (light -> moderate
 *   -> heavy); the working set still follows afterwards.
 * - `already-warm`: the pattern is already warm, so warm-up sets are
 *   omitted entirely rather than rendered as a smaller warm-up.
 */
export const warmUpSchema = z
  .object({
    /** The muscle/joint pattern this warm-up prepares, e.g. "pull". */
    pattern: nonEmptyStringSchema,
    policy: z.enum(['standard', 'tapered', 'already-warm']),
    sets: z.array(warmUpSetSchema),
  })
  .superRefine((warmUp, ctx) => {
    if (warmUp.policy === 'already-warm' && warmUp.sets.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['sets'],
        message: 'already-warm patterns must omit warm-up sets',
      })
    }
    if (warmUp.policy !== 'already-warm' && warmUp.sets.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['sets'],
        message: `${warmUp.policy} warm-ups require at least one set`,
      })
    }
    if (warmUp.policy === 'tapered') {
      const ranks = warmUp.sets.map((set) => intensityRank[set.intensity])
      const strictlyIncreasing = ranks.every(
        (rank, index) => index === 0 || rank > ranks[index - 1],
      )
      if (!strictlyIncreasing) {
        ctx.addIssue({
          code: 'custom',
          path: ['sets'],
          message: 'tapered warm-ups must step intensity up, never down',
        })
      }
    }
  })
export type WarmUp = z.infer<typeof warmUpSchema>

export const progressionLevelSchema = z
  .object({
    id: stableIdSchema,
    name: nonEmptyStringSchema,
    target: exerciseTargetSchema,
    cue: nonEmptyStringSchema,
    rirTarget: rirSchema.default(DEFAULT_RIR),
    allowsAddedLoad: z.boolean().default(false),
    addedLoadUnit: z.enum(['kg', 'lbs']).optional(),
    /**
     * Plan-defined step for added-load progression: one top-of-range
     * bout at a load earns exactly this much more load (in
     * `addedLoadUnit`). Required exactly when `allowsAddedLoad` is
     * true, mirroring `addedLoadUnit`.
     */
    addedLoadIncrement: z.number().finite().positive().optional(),
  })
  .superRefine((level, ctx) => {
    if (level.allowsAddedLoad && level.addedLoadUnit === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['addedLoadUnit'],
        message: 'addedLoadUnit is required when allowsAddedLoad is true',
      })
    }
    if (!level.allowsAddedLoad && level.addedLoadUnit !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['addedLoadUnit'],
        message: 'addedLoadUnit is only allowed when allowsAddedLoad is true',
      })
    }
    if (level.allowsAddedLoad && level.addedLoadIncrement === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['addedLoadIncrement'],
        message:
          'addedLoadIncrement is required when allowsAddedLoad is true',
      })
    }
    if (!level.allowsAddedLoad && level.addedLoadIncrement !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['addedLoadIncrement'],
        message:
          'addedLoadIncrement is only allowed when allowsAddedLoad is true',
      })
    }
  })
export type ProgressionLevel = z.infer<typeof progressionLevelSchema>

export const progressionLadderSchema = z
  .object({
    levels: z.array(progressionLevelSchema).min(1, 'ladder needs a level'),
    currentLevelId: stableIdSchema,
  })
  .superRefine((ladder, ctx) => {
    const seen = new Set<string>()
    for (const [index, level] of ladder.levels.entries()) {
      if (seen.has(level.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['levels', index, 'id'],
          message: `duplicate ladder level id "${level.id}"`,
        })
      }
      seen.add(level.id)
    }
    if (!ladder.levels.some((level) => level.id === ladder.currentLevelId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['currentLevelId'],
        message: `currentLevelId "${ladder.currentLevelId}" is not a level in the ladder`,
      })
    }
  })
export type ProgressionLadder = z.infer<typeof progressionLadderSchema>

/**
 * Metadata that justifies an isolation exercise: which muscle-group
 * gaps it fills on its day. Required for isolation exercises and
 * forbidden on multi-joint exercises.
 */
export const gapFillSchema = z.object({
  fillsMuscleGroups: z.array(muscleGroupSchema).min(1),
  rationale: nonEmptyStringSchema.optional(),
})
export type GapFillMetadata = z.infer<typeof gapFillSchema>

const weeklyBoutRangeSchema = z
  .object({
    min: z.number().int().min(1).max(7),
    max: z.number().int().min(1).max(7),
  })
  .refine((range) => range.min <= range.max, {
    message: 'weekly bouts min must not exceed max',
    path: ['min'],
  })

export const planExerciseSchema = z
  .object({
    id: stableIdSchema,
    name: nonEmptyStringSchema,
    muscleTargets: z.array(muscleGroupSchema).min(1),
    movementType: movementTypeSchema,
    ladder: progressionLadderSchema,
    warmUp: warmUpSchema,
    isolation: gapFillSchema.optional(),
    workingSets: z
      .literal(WORKING_SETS_PER_BOUT)
      .default(WORKING_SETS_PER_BOUT),
    weeklyBouts: weeklyBoutRangeSchema.default({
      min: DEFAULT_WEEKLY_BOUTS.min,
      max: DEFAULT_WEEKLY_BOUTS.max,
    }),
  })
  .superRefine((exercise, ctx) => {
    const targets = new Set<string>()
    for (const [index, target] of exercise.muscleTargets.entries()) {
      if (targets.has(target)) {
        ctx.addIssue({
          code: 'custom',
          path: ['muscleTargets', index],
          message: `duplicate muscle target "${target}"`,
        })
      }
      targets.add(target)
    }
    if (
      exercise.movementType === 'isolation' &&
      exercise.isolation === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['isolation'],
        message: 'isolation exercises require gap-fill metadata',
      })
    }
    if (
      exercise.movementType === 'multi-joint' &&
      exercise.isolation !== undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['isolation'],
        message:
          'multi-joint exercises must not carry isolation gap-fill metadata',
      })
    }
  })
export type PlanExercise = z.infer<typeof planExerciseSchema>

export const planDaySchema = z
  .object({
    id: stableIdSchema,
    name: nonEmptyStringSchema,
    exercises: z.array(planExerciseSchema).min(1),
  })
  .superRefine((day, ctx) => {
    const seen = new Set<string>()
    for (const [index, exercise] of day.exercises.entries()) {
      if (seen.has(exercise.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['exercises', index, 'id'],
          message: `duplicate exercise id "${exercise.id}" on day "${day.id}"`,
        })
      }
      seen.add(exercise.id)
    }
  })
export type PlanDay = z.infer<typeof planDaySchema>

export const workoutProgramSchema = z
  .object({
    id: stableIdSchema,
    name: nonEmptyStringSchema,
    /** Volume tier this program belongs to: `middle` or `complete`. */
    volumeTier: volumeTierSchema,
    /** Six training days plus one rest day per week. */
    trainingDaysPerWeek: z.literal(TRAINING_DAYS_PER_WEEK),
    restDaysPerWeek: z.literal(REST_DAYS_PER_WEEK),
    days: z.array(planDaySchema).min(1),
  })
  .superRefine((program, ctx) => {
    if (program.days.length !== program.trainingDaysPerWeek) {
      ctx.addIssue({
        code: 'custom',
        path: ['days'],
        message: `program must have exactly ${program.trainingDaysPerWeek} training days, got ${program.days.length}`,
      })
    }
    if (program.trainingDaysPerWeek + program.restDaysPerWeek !== 7) {
      ctx.addIssue({
        code: 'custom',
        path: ['trainingDaysPerWeek'],
        message: 'trainingDaysPerWeek + restDaysPerWeek must equal 7',
      })
    }
    const seen = new Set<string>()
    for (const [index, day] of program.days.entries()) {
      if (seen.has(day.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['days', index, 'id'],
          message: `duplicate day id "${day.id}"`,
        })
      }
      seen.add(day.id)
    }
  })
export type WorkoutProgram = z.infer<typeof workoutProgramSchema>

/** Total planned working sets in one week of a program (two per bout). */
export function programWeeklyWorkingSets(program: WorkoutProgram): number {
  return (
    program.days.reduce(
      (total, day) => total + day.exercises.length,
      0,
    ) * WORKING_SETS_PER_BOUT
  )
}

/** Total planned bouts in one week of a program. */
export function programWeeklyBouts(program: WorkoutProgram): number {
  return program.days.reduce((total, day) => total + day.exercises.length, 0)
}

// ---------------------------------------------------------------------------
// Validation results
// ---------------------------------------------------------------------------

export interface PlanValidationIssue {
  path: string
  message: string
  code: string
}

export interface ParseResult<T> {
  success: boolean
  data?: T
  issues: PlanValidationIssue[]
}

function formatPath(path: readonly PropertyKey[]): string {
  let formatted = ''
  for (const segment of path) {
    formatted +=
      typeof segment === 'number'
        ? `[${segment}]`
        : formatted
          ? `.${String(segment)}`
          : String(segment)
  }
  return formatted || '(root)'
}

function toIssues(error: z.ZodError): PlanValidationIssue[] {
  return error.issues.map((issue) => ({
    path: formatPath(issue.path),
    message: issue.message,
    code: issue.code,
  }))
}

function parseWith<T>(
  schema: z.ZodType<T, unknown>,
  raw: unknown,
): ParseResult<T> {
  const result = schema.safeParse(raw)
  return result.success
    ? { success: true, data: result.data, issues: [] }
    : { success: false, issues: toIssues(result.error) }
}

export function validateExercise(raw: unknown): ParseResult<PlanExercise> {
  return parseWith(planExerciseSchema, raw)
}

export function validateDay(raw: unknown): ParseResult<PlanDay> {
  return parseWith(planDaySchema, raw)
}

/** Strict parse: throws a ZodError for any malformed plan data. */
export function parseProgram(raw: unknown): WorkoutProgram {
  return workoutProgramSchema.parse(raw)
}

export interface FlaggedExercise {
  dayId: string | null
  exerciseId: string | null
  issues: PlanValidationIssue[]
}

export interface ValidatedProgram {
  /** Every entry parsed, including cross-field rules. */
  isValid: boolean
  /** The whole program, only when `isValid` is true. */
  program: WorkoutProgram | null
  /** Days containing at least one valid exercise, with invalid ones removed. */
  days: PlanDay[]
  /** Per-entry failures, so callers flag instead of rendering broken plans. */
  flaggedExercises: FlaggedExercise[]
  issues: PlanValidationIssue[]
}

/**
 * Validate a raw program without discarding the valid parts: invalid
 * exercises are flagged and dropped from `days`, never handed to
 * rendering as loggable. A day whose header is invalid, or which ends
 * up with no valid exercise, is likewise excluded from `days`.
 */
export function validateProgram(raw: unknown): ValidatedProgram {
  const strict = parseWith(workoutProgramSchema, raw)
  if (strict.success && strict.data !== undefined) {
    return {
      isValid: true,
      program: strict.data,
      days: strict.data.days,
      flaggedExercises: [],
      issues: [],
    }
  }

  const issues: PlanValidationIssue[] = []
  const flaggedExercises: FlaggedExercise[] = []
  const days: PlanDay[] = []

  const source = raw as { days?: unknown } | null
  if (
    source === null ||
    typeof source !== 'object' ||
    !Array.isArray(source.days)
  ) {
    issues.push(...(strict.success ? [] : strict.issues))
    return { isValid: false, program: null, days, flaggedExercises, issues }
  }

  for (const [dayIndex, rawDay] of source.days.entries()) {
    const header = parseWith(
      z.object({ id: stableIdSchema, name: nonEmptyStringSchema }),
      rawDay,
    )
    const rawExercises =
      rawDay !== null && typeof rawDay === 'object' && 'exercises' in rawDay
        ? (rawDay as { exercises: unknown }).exercises
        : undefined

    if (
      !header.success ||
      header.data === undefined ||
      !Array.isArray(rawExercises)
    ) {
      const dayIssues = header.success
        ? [
            {
              path: `days[${dayIndex}].exercises`,
              message: 'exercises must be an array',
              code: 'invalid_type',
            } satisfies PlanValidationIssue,
          ]
        : header.issues.map((issue) => ({
            ...issue,
            path: `days[${dayIndex}].${issue.path}`,
          }))
      issues.push(...dayIssues)
      flaggedExercises.push({
        dayId: header.success ? (header.data?.id ?? null) : null,
        exerciseId: null,
        issues: dayIssues,
      })
      continue
    }

    const validExercises: PlanExercise[] = []
    for (const [exerciseIndex, rawExercise] of rawExercises.entries()) {
      const parsed = validateExercise(rawExercise)
      if (parsed.success && parsed.data !== undefined) {
        validExercises.push(parsed.data)
      } else {
        const exerciseIssues = parsed.issues.map((issue) => ({
          ...issue,
          path: `days[${dayIndex}].exercises[${exerciseIndex}].${issue.path}`,
        }))
        issues.push(...exerciseIssues)
        flaggedExercises.push({
          dayId: header.data.id,
          exerciseId: exerciseIdOf(rawExercise),
          issues: exerciseIssues,
        })
      }
    }

    if (validExercises.length > 0) {
      const day = parseWith(planDaySchema, {
        id: header.data.id,
        name: header.data.name,
        exercises: validExercises,
      })
      if (day.success && day.data !== undefined) {
        days.push(day.data)
      } else {
        // Reassembly should not fail for already-validated exercises;
        // if it does, keep the day out rather than render a bad plan.
        issues.push(...day.issues)
      }
    }
  }

  // Strict parsing already failed, so this fallback can never be a
  // fully valid program — e.g. an empty `days` array or duplicate day
  // ids produce no per-entry issue above. Surface the strict issues
  // when nothing more specific was collected.
  if (issues.length === 0 && !strict.success) {
    issues.push(...strict.issues)
  }
  return {
    isValid: false,
    program: null,
    days,
    flaggedExercises,
    issues,
  }
}

function exerciseIdOf(raw: unknown): string | null {
  return raw !== null &&
    typeof raw === 'object' &&
    'id' in raw &&
    typeof raw.id === 'string'
    ? raw.id
    : null
}

/** Whether a raw exercise entry is safe to present as loggable. */
export function isLoggableExercise(raw: unknown): boolean {
  return validateExercise(raw).success
}

/** Only the valid, loggable exercises of a raw day, in plan order. */
export function getLoggableExercises(rawDay: unknown): PlanExercise[] {
  const day = validateDay(rawDay)
  if (day.success && day.data !== undefined) {
    return day.data.exercises
  }
  if (
    rawDay === null ||
    typeof rawDay !== 'object' ||
    !Array.isArray((rawDay as { exercises?: unknown }).exercises)
  ) {
    return []
  }
  return (rawDay as { exercises: unknown[] }).exercises.flatMap(
    (rawExercise) => {
      const parsed = validateExercise(rawExercise)
      return parsed.success && parsed.data !== undefined ? [parsed.data] : []
    },
  )
}

/** Only the valid, loggable days of a raw program, in plan order. */
export function getLoggableDays(rawProgram: unknown): PlanDay[] {
  return validateProgram(rawProgram).days
}

// ---------------------------------------------------------------------------
// Pure accessors over already-validated plan data
// ---------------------------------------------------------------------------

export function currentLevel(exercise: PlanExercise): ProgressionLevel {
  const level = exercise.ladder.levels.find(
    (candidate) => candidate.id === exercise.ladder.currentLevelId,
  )
  if (level === undefined) {
    throw new Error(
      `currentLevelId "${exercise.ladder.currentLevelId}" is not in the ladder for "${exercise.id}"`,
    )
  }
  return level
}

export function levelById(
  exercise: PlanExercise,
  levelId: string,
): ProgressionLevel | null {
  return exercise.ladder.levels.find((level) => level.id === levelId) ?? null
}

/** The easier level below the current one, or null when already lowest. */
export function regressionLevel(
  exercise: PlanExercise,
): ProgressionLevel | null {
  return regressionLevelFor(exercise, exercise.ladder.currentLevelId)
}

/** The harder level above the current one, or null when already highest. */
export function progressionLevel(
  exercise: PlanExercise,
): ProgressionLevel | null {
  return progressionLevelFor(exercise, exercise.ladder.currentLevelId)
}

/**
 * The level a user selected for the next bout: the ladder level with
 * `levelId`, falling back to the plan's current level when the id is
 * absent or no longer in the ladder. A selected level is a
 * per-bout choice (see task 4.7); it never rewrites
 * `ladder.currentLevelId`.
 */
export function resolveLevel(
  exercise: PlanExercise,
  levelId?: string,
): ProgressionLevel {
  return (
    (levelId !== undefined ? levelById(exercise, levelId) : null) ??
    currentLevel(exercise)
  )
}

/** The easier level below `levelId`, or null when already lowest. */
export function regressionLevelFor(
  exercise: PlanExercise,
  levelId: string,
): ProgressionLevel | null {
  const index = exercise.ladder.levels.findIndex(
    (level) => level.id === levelId,
  )
  return index > 0 ? (exercise.ladder.levels[index - 1] ?? null) : null
}

/** The harder level above `levelId`, or null when already highest. */
export function progressionLevelFor(
  exercise: PlanExercise,
  levelId: string,
): ProgressionLevel | null {
  const index = exercise.ladder.levels.findIndex(
    (level) => level.id === levelId,
  )
  return index >= 0 && index < exercise.ladder.levels.length - 1
    ? (exercise.ladder.levels[index + 1] ?? null)
    : null
}

/** Target of the current level (reps or hold seconds). */
export function resolvedTarget(exercise: PlanExercise): ExerciseTarget {
  return currentLevel(exercise).target
}

export function resolvedRir(exercise: PlanExercise): number {
  return currentLevel(exercise).rirTarget
}

export function resolvedCue(exercise: PlanExercise): string {
  return currentLevel(exercise).cue
}

export function usesDefaultRepRange(exercise: PlanExercise): boolean {
  return isDefaultRepRange(resolvedTarget(exercise))
}

/**
 * Warm-up sets to show for a bout. Already-warm patterns taper to no
 * warm-up sets; warm-up sets never count as working volume.
 */
export function resolveWarmUpSets(exercise: PlanExercise): WarmUpSet[] {
  if (exercise.warmUp.policy === 'already-warm') {
    return []
  }
  return [...exercise.warmUp.sets]
}

/** Muscle groups already covered by the day's multi-joint exercises. */
export function multiJointCoveredMuscles(day: PlanDay): MuscleGroup[] {
  const covered: MuscleGroup[] = []
  for (const exercise of day.exercises) {
    if (exercise.movementType !== 'multi-joint') continue
    for (const target of exercise.muscleTargets) {
      if (!covered.includes(target)) covered.push(target)
    }
  }
  return covered
}

export interface DayCompoundAssessment {
  multiJointCount: number
  isolationCount: number
  /** More multi-joint than isolation exercises on the day. */
  compoundBias: boolean
  /** Every multi-joint exercise is ordered before every isolation. */
  compoundFirst: boolean
  /**
   * Isolation exercises that fill no genuine gap: every muscle group
   * they claim to fill is already covered by a multi-joint exercise.
   */
  gapFillViolations: Array<{
    exerciseId: string
    fillsMuscleGroups: MuscleGroup[]
  }>
}

export function assessDay(day: PlanDay): DayCompoundAssessment {
  const multiJointCount = day.exercises.filter(
    (e) => e.movementType === 'multi-joint',
  ).length
  const iso = day.exercises.filter((e) => e.movementType === 'isolation')
  const firstIsolationIndex = day.exercises.findIndex(
    (e) => e.movementType === 'isolation',
  )
  const compoundFirst =
    firstIsolationIndex === -1 ||
    day.exercises
      .slice(firstIsolationIndex)
      .every((e) => e.movementType === 'isolation')
  const covered = multiJointCoveredMuscles(day)
  return {
    multiJointCount,
    isolationCount: iso.length,
    compoundBias: multiJointCount > iso.length,
    compoundFirst,
  gapFillViolations: iso.flatMap((exercise) => {
    const fills = exercise.isolation?.fillsMuscleGroups ?? []
    // Shoulder-health isolation work is allowed to target a muscle
    // already covered by a multi-joint exercise: it is direct
    // shoulder-health / balanced hypertrophy work, not a gap fill.
    if (
      exercise.isolation?.rationale?.toLowerCase().includes('shoulder')
    ) {
      return []
    }
    return fills.length > 0 &&
      fills.every((muscle) => covered.includes(muscle))
      ? [{ exerciseId: exercise.id, fillsMuscleGroups: [...fills] }]
      : []
  }),
}
}
