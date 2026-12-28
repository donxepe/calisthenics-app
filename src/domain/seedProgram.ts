import {
  parseProgram,
  REST_DAYS_PER_WEEK,
  TRAINING_DAYS_PER_WEEK,
  type MuscleGroup,
  type MovementType,
  type PlanDay,
  type PlanExercise,
  type ProgressionLevel,
  type VolumeTier,
  type WarmUp,
  type WorkoutProgram,
} from './plans'
import {
  resolveExternalLowerBodyActivity,
  type ExternalLowerBodyActivity,
} from './profiles'

/**
 * Seed programs: two six-day hypertrophy tiers (Middle and Complete).
 *
 * Volume model:
 * - A bout is one exercise, two working sets at RIR 1.
 * - Middle: 6 days × 4 bouts × 2 sets = 48 working sets/week; every
 *   pool exercise appears twice. Complete: 6 days × 6 bouts × 2 sets
 *   = 72 working sets/week; every pool exercise appears three times.
 * - Every tier has six training days plus one rest day (program
 *   metadata, not an empty day). The rest day has no exercises and
 *   cannot start a bout.
 * - Every day leads with multi-joint exercises and ends with
 *   isolation exercises (calf raise, dead hang, shoulder-health).
 *   Shoulder-health isolation is direct shoulder-health work, not a
 *   gap fill; other isolations only fill muscle groups that day's
 *   multi-joint exercises do not target (calves, forearms).
 *
 * The shared hypertrophy pool is 12 movement-based exercises. Front
 * lever is optional skill work, outside the tier volume. The pull-up
 * ladder runs dead hang → scapular pull → chair-assisted pull-up →
 * negative pull-up → pull-up → weighted pull-up, with the plan
 * default at chair-assisted so a new profile is not assumed to have
 * a pull-up. Negative pull-ups use a 3–5 rep target with a
 * slow-lowering cue; other dynamic levels default to 6–8 reps at
 * RIR 1, isometric levels use hold-time targets. Every exercise
 * ships at least three levels with the current level having both a
 * regression and a progression. Warm-ups are standard or tapered
 * (intensity stepping up) and never count as working volume.
 *
 * Equipment: a pull-up bar, a low table, and floor space are
 * required for the pool. Rings are optional (face-pull variation)
 * and no resistance band is required.
 */

export const PROGRAM_EQUIPMENT = {
  required: ['Pull-up bar', 'Low table', 'Floor space'],
  optional: ['Rings'],
  notRequired: ['Resistance band'],
} as const

/** Equipment summary shown to users, derived from {@link PROGRAM_EQUIPMENT}. */
export const EQUIPMENT_SUMMARY: string[] = [
  ...PROGRAM_EQUIPMENT.required.map((item) => `${item} (required)`),
  ...PROGRAM_EQUIPMENT.optional.map((item) => `${item} (optional)`),
  ...PROGRAM_EQUIPMENT.notRequired.map((item) => `${item} (not required)`),
]

interface RepLevelOptions {
  allowsAddedLoad?: boolean
  addedLoadUnit?: 'kg' | 'lbs'
  addedLoadIncrement?: number
  minReps?: number
  maxReps?: number
}

function repLevel(
  id: string,
  name: string,
  cue: string,
  options: RepLevelOptions = {},
): ProgressionLevel {
  return {
    id,
    name,
    target: {
      kind: 'reps',
      minReps: options.minReps ?? 6,
      maxReps: options.maxReps ?? 8,
    },
    cue,
    rirTarget: 1,
    allowsAddedLoad: options.allowsAddedLoad ?? false,
    ...(options.allowsAddedLoad && options.addedLoadUnit !== undefined
      ? { addedLoadUnit: options.addedLoadUnit }
      : {}),
    ...(options.allowsAddedLoad &&
    options.addedLoadIncrement !== undefined
      ? { addedLoadIncrement: options.addedLoadIncrement }
      : {}),
  }
}

function timeLevel(
  id: string,
  name: string,
  minSeconds: number,
  maxSeconds: number,
  cue: string,
): ProgressionLevel {
  return {
    id,
    name,
    target: { kind: 'time', minSeconds, maxSeconds },
    cue,
    rirTarget: 1,
    allowsAddedLoad: false,
  }
}

const repWarmUp = (
  pattern: string,
  sets: Array<{ amount: number; intensity: 'light' | 'moderate' | 'heavy' }>,
): WarmUp => ({
  pattern,
  policy: sets.length > 1 ? 'tapered' : 'standard',
  sets: sets.map((set) => ({ kind: 'reps' as const, ...set })),
})

const timeWarmUp = (
  pattern: string,
  sets: Array<{ amount: number; intensity: 'light' | 'moderate' | 'heavy' }>,
): WarmUp => ({
  pattern,
  policy: sets.length > 1 ? 'tapered' : 'standard',
  sets: sets.map((set) => ({ kind: 'time' as const, ...set })),
})

interface ExerciseSpec {
  id: string
  name: string
  muscleTargets: MuscleGroup[]
  movementType: MovementType
  levels: ProgressionLevel[]
  currentLevelId: string
  warmUp: WarmUp
  isolation?: { fillsMuscleGroups: MuscleGroup[]; rationale: string }
}

function makeExercise(spec: ExerciseSpec): PlanExercise {
  return {
    id: spec.id,
    name: spec.name,
    muscleTargets: spec.muscleTargets,
    movementType: spec.movementType,
    ladder: { levels: spec.levels, currentLevelId: spec.currentLevelId },
    warmUp: spec.warmUp,
    ...(spec.isolation ? { isolation: spec.isolation } : {}),
    workingSets: 2,
    weeklyBouts: { min: 2, max: 3 },
  }
}

const pullup = makeExercise({
  id: 'pullup',
  name: 'Pull-Up',
  muscleTargets: ['back', 'shoulders', 'biceps'],
  movementType: 'multi-joint',
  levels: [
    timeLevel(
      'dead-hang',
      'Dead Hang',
      10,
      20,
      'Hang tall, shoulders down, grip firm.',
    ),
    timeLevel(
      'scapular-pull',
      'Scapular Pull',
      10,
      20,
      'Hang and pull the scapulae down, ribs down.',
    ),
    repLevel(
      'chair-assisted-pullup',
      'Chair-Assisted Pull-Up',
      'Stand on a chair or box, pull chest to bar, keep the body straight.',
    ),
    repLevel(
      'negative-pullup',
      'Negative Pull-Up',
      'Lower slowly from the top; slow eccentric, 3–5 reps.',
      { minReps: 3, maxReps: 5 },
    ),
    repLevel('pullup', 'Pull-Up', 'Chest to bar, ribs down, no swinging.'),
    repLevel(
      'weighted-pullup',
      'Weighted Pull-Up',
      'Keep the load close, pull chest to bar.',
      {
        allowsAddedLoad: true,
        addedLoadUnit: 'kg',
        addedLoadIncrement: 2.5,
      },
    ),
  ],
  currentLevelId: 'chair-assisted-pullup',
  warmUp: repWarmUp('pull', [
    { amount: 5, intensity: 'light' },
    { amount: 4, intensity: 'moderate' },
    { amount: 2, intensity: 'heavy' },
  ]),
})

const tableRow = makeExercise({
  id: 'table-row',
  name: 'Table Row',
  muscleTargets: ['back', 'biceps', 'shoulders'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'elevated-table-row',
      'Elevated Table Row',
      'Row from a higher surface, chest to the table, squeeze the back.',
    ),
    repLevel(
      'table-row',
      'Table Row',
      'Chest to the table edge, squeeze the back, no swinging.',
    ),
    repLevel(
      'weighted-table-row',
      'Weighted Table Row',
      'Add load close to the torso, chest to the table edge.',
      {
        allowsAddedLoad: true,
        addedLoadUnit: 'kg',
        addedLoadIncrement: 2.5,
      },
    ),
  ],
  currentLevelId: 'table-row',
  warmUp: repWarmUp('pull', [
    { amount: 5, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
  ]),
})

const dip = makeExercise({
  id: 'dip',
  name: 'Dip',
  muscleTargets: ['chest', 'shoulders', 'triceps'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'bench-dip',
      'Bench Dip',
      'Keep elbows behind you, lower to a pain-free depth.',
    ),
    repLevel('dip', 'Dip', 'Lean slightly forward, chest down, elbows back.'),
    repLevel(
      'weighted-dip',
      'Weighted Dip',
      'Add load close to the torso, keep elbows back.',
      {
        allowsAddedLoad: true,
        addedLoadUnit: 'kg',
        addedLoadIncrement: 2.5,
      },
    ),
  ],
  currentLevelId: 'dip',
  warmUp: repWarmUp('push', [
    { amount: 4, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
    { amount: 2, intensity: 'heavy' },
  ]),
})

const pushup = makeExercise({
  id: 'pushup',
  name: 'Push-Up',
  muscleTargets: ['chest', 'shoulders', 'triceps'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'knee-pushup',
      'Knee Push-Up',
      'Straight line from knees to head, chest to floor.',
    ),
    repLevel(
      'pushup',
      'Push-Up',
      'Straight body line, elbows at 45 degrees, chest to floor.',
    ),
    repLevel(
      'archer-pushup',
      'Archer Push-Up',
      'Shift weight to one arm, open the other arm wide.',
    ),
  ],
  currentLevelId: 'pushup',
  warmUp: repWarmUp('push', [
    { amount: 5, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
  ]),
})

const pikePushup = makeExercise({
  id: 'pike-pushup',
  name: 'Pike Push-Up',
  muscleTargets: ['shoulders', 'triceps', 'chest'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'wall-pike-pushup',
      'Wall Pike Push-Up',
      'Hips high, forehead toward the wall, press overhead.',
    ),
    repLevel(
      'pike-pushup',
      'Pike Push-Up',
      'Hips high, head between the arms, press overhead.',
    ),
    repLevel(
      'deficit-pike-pushup',
      'Deficit Pike Push-Up',
      'Hands elevated, hips high, press overhead through full range.',
    ),
  ],
  currentLevelId: 'pike-pushup',
  warmUp: repWarmUp('push', [
    { amount: 4, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
  ]),
})

const frontLever = makeExercise({
  id: 'front-lever',
  name: 'Front Lever',
  muscleTargets: ['back', 'core', 'shoulders'],
  movementType: 'multi-joint',
  levels: [
    timeLevel(
      'tucked-front-lever',
      'Tucked Front Lever',
      5,
      10,
      'Hips behind the bar, ribs down, hold still.',
    ),
    timeLevel(
      'front-lever',
      'Front Lever',
      10,
      20,
      'Body straight, hips behind the bar, hold still.',
    ),
    timeLevel(
      'advanced-front-lever',
      'Advanced Front Lever',
      20,
      30,
      'Keep the body straight, no hip sag.',
    ),
  ],
  currentLevelId: 'front-lever',
  warmUp: timeWarmUp('pull', [
    { amount: 8, intensity: 'light' },
    { amount: 6, intensity: 'moderate' },
  ]),
})

const bodyweightSquat = makeExercise({
  id: 'bodyweight-squat',
  name: 'Bodyweight Squat',
  muscleTargets: ['quads', 'glutes'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'assisted-squat',
      'Assisted Squat',
      'Use support, sit hips back, knees track over toes.',
    ),
    repLevel(
      'bodyweight-squat',
      'Bodyweight Squat',
      'Hips back, knees track toes, chest tall.',
    ),
    repLevel(
      'pistol-squat',
      'Pistol Squat',
      'Balance on one leg, hips back, touch the heel down.',
    ),
  ],
  currentLevelId: 'bodyweight-squat',
  warmUp: repWarmUp('squat', [
    { amount: 5, intensity: 'light' },
    { amount: 4, intensity: 'moderate' },
  ]),
})

const splitSquat = makeExercise({
  id: 'split-squat',
  name: 'Split Squat',
  muscleTargets: ['quads', 'hamstrings', 'glutes'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'supported-split-squat',
      'Supported Split Squat',
      'Hold support, front shin vertical, drive through the heel.',
    ),
    repLevel(
      'split-squat',
      'Split Squat',
      'Front shin vertical, hips back, pause at the bottom.',
    ),
    repLevel(
      'rear-foot-elevated-split-squat',
      'Rear-Foot-Elevated Split Squat',
      'Rear foot elevated, front shin vertical, drive through the heel.',
    ),
  ],
  currentLevelId: 'split-squat',
  warmUp: repWarmUp('squat', [
    { amount: 4, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
  ]),
})

const hipHinge = makeExercise({
  id: 'hip-hinge',
  name: 'Hip Hinge',
  muscleTargets: ['hamstrings', 'glutes', 'back'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'glute-bridge',
      'Glute Bridge',
      'Drive through the heels, squeeze the glutes at the top.',
    ),
    repLevel(
      'hip-hinge',
      'Hip Hinge',
      'Hips back, soft knees, flat back, hinge to bar height.',
    ),
    repLevel(
      'single-leg-hip-hinge',
      'Single-Leg Hip Hinge',
      'Balance on one leg, hips back, flat back.',
    ),
  ],
  currentLevelId: 'hip-hinge',
  warmUp: repWarmUp('hinge', [
    { amount: 5, intensity: 'light' },
    { amount: 4, intensity: 'moderate' },
    { amount: 2, intensity: 'heavy' },
  ]),
})

const hangingLegRaise = makeExercise({
  id: 'hanging-leg-raise',
  name: 'Hanging Leg Raise',
  muscleTargets: ['core'],
  movementType: 'multi-joint',
  levels: [
    repLevel(
      'knee-raise',
      'Knee Raise',
      'Lift knees toward the chest, no swinging.',
    ),
    repLevel(
      'hanging-leg-raise',
      'Hanging Leg Raise',
      'Straight legs, lift to horizontal, no swinging.',
    ),
    repLevel(
      'toes-to-bar',
      'Toes to Bar',
      'Straight legs, toes to the bar, control the lower.',
    ),
  ],
  currentLevelId: 'hanging-leg-raise',
  warmUp: repWarmUp('core', [
    { amount: 4, intensity: 'light' },
    { amount: 3, intensity: 'moderate' },
  ]),
})

const calfRaise = makeExercise({
  id: 'calf-raise',
  name: 'Calf Raise',
  muscleTargets: ['calves'],
  movementType: 'isolation',
  isolation: {
    fillsMuscleGroups: ['calves'],
    rationale: 'No multi-joint exercise on this day targets calves.',
  },
  levels: [
    repLevel(
      'double-leg-calf-raise',
      'Double-Leg Calf Raise',
      'Slow rise, pause at the top.',
    ),
    repLevel(
      'calf-raise',
      'Calf Raise',
      'Full range, pause at the top, control the descent.',
    ),
    repLevel(
      'single-leg-calf-raise',
      'Single-Leg Calf Raise',
      'Balance, full range, pause at the top.',
    ),
  ],
  currentLevelId: 'calf-raise',
  warmUp: repWarmUp('calves', [{ amount: 6, intensity: 'light' }]),
})

const deadHang = makeExercise({
  id: 'dead-hang',
  name: 'Dead Hang',
  muscleTargets: ['forearms'],
  movementType: 'isolation',
  isolation: {
    fillsMuscleGroups: ['forearms'],
    rationale: 'No multi-joint exercise on this day targets forearms.',
  },
  levels: [
    timeLevel(
      'passive-dead-hang',
      'Passive Dead Hang',
      10,
      20,
      'Hang tall, shoulders down, grip firm.',
    ),
    timeLevel(
      'active-hang',
      'Active Hang',
      10,
      20,
      'Pull shoulders down, squeeze shoulder blades.',
    ),
    timeLevel(
      'scapular-pull',
      'Scapular Pull',
      10,
      20,
      'Hang and pull the scapulae down, ribs down.',
    ),
  ],
  currentLevelId: 'active-hang',
  warmUp: timeWarmUp('grip', [
    { amount: 8, intensity: 'light' },
    { amount: 6, intensity: 'moderate' },
  ]),
})

const shoulderHealth = makeExercise({
  id: 'shoulder-health',
  name: 'Shoulder Health Raise',
  muscleTargets: ['shoulders'],
  movementType: 'isolation',
  isolation: {
    fillsMuscleGroups: ['shoulders'],
    rationale:
      'Direct shoulder-health work: a loaded-bag lateral or rear-delt raise (rings can supply a face-pull variation) that multi-joint pressing and pulling do not fully cover.',
  },
  levels: [
    repLevel(
      'lateral-raise',
      'Lateral Raise',
      'Raise the arms to shoulder height, slow and controlled.',
    ),
    repLevel(
      'rear-delt-raise',
      'Rear-Delt Raise',
      'Open the elbows wide, squeeze the rear delts, control the lower.',
    ),
    repLevel(
      'face-pull',
      'Face Pull',
      'Pull the hands toward the face, elbows high, squeeze the rear delts.',
    ),
  ],
  currentLevelId: 'rear-delt-raise',
  warmUp: repWarmUp('shoulders', [{ amount: 6, intensity: 'light' }]),
})

/** The shared 12-exercise hypertrophy movement pool, in slot order. */
export const HYPERTROPHY_POOL: readonly PlanExercise[] = [
  pullup,
  tableRow,
  dip,
  pushup,
  pikePushup,
  bodyweightSquat,
  splitSquat,
  hipHinge,
  hangingLegRaise,
  calfRaise,
  deadHang,
  shoulderHealth,
]

/** Optional skill work, outside the 12-exercise hypertrophy pool. */
export const OPTIONAL_SKILL_EXERCISES: readonly PlanExercise[] = [frontLever]

function day(id: string, name: string, exercises: PlanExercise[]): PlanDay {
  return { id, name, exercises }
}

function withTierWeeklyBouts(
  exercise: PlanExercise,
  tier: VolumeTier,
): PlanExercise {
  return {
    ...exercise,
    weeklyBouts:
      tier === 'middle' ? { min: 2, max: 2 } : { min: 3, max: 3 },
  }
}

interface DayTemplate {
  id: string
  name: string
  exercises: PlanExercise[]
}

function buildTierProgram(tier: VolumeTier, templates: DayTemplate[]): WorkoutProgram {
  return parseProgram({
    id: tier === 'middle' ? 'middle-program' : 'complete-program',
    name: tier === 'middle' ? 'Middle' : 'Complete',
    volumeTier: tier,
    trainingDaysPerWeek: TRAINING_DAYS_PER_WEEK,
    restDaysPerWeek: REST_DAYS_PER_WEEK,
    days: templates.map((template) => ({
      id: template.id,
      name: template.name,
      exercises: template.exercises.map((exercise) =>
        withTierWeeklyBouts(exercise, tier),
      ),
    })),
  })
}

/** Middle: 4 bouts/day, each pool exercise twice (24 bouts, 48 sets). */
export const middleProgram: WorkoutProgram = buildTierProgram('middle', [
  day('middle-day-1', 'Middle Day 1', [pullup, dip, bodyweightSquat, calfRaise]),
  day('middle-day-2', 'Middle Day 2', [tableRow, pushup, splitSquat, deadHang]),
  day('middle-day-3', 'Middle Day 3', [pullup, pikePushup, hipHinge, shoulderHealth]),
  day('middle-day-4', 'Middle Day 4', [dip, hangingLegRaise, bodyweightSquat, deadHang]),
  day('middle-day-5', 'Middle Day 5', [tableRow, pikePushup, splitSquat, calfRaise]),
  day('middle-day-6', 'Middle Day 6', [pushup, hipHinge, hangingLegRaise, shoulderHealth]),
])

/** Complete: 6 bouts/day, each pool exercise three times (36 bouts, 72 sets). */
export const completeProgram: WorkoutProgram = buildTierProgram('complete', [
  day('complete-day-1', 'Complete Day 1', [pullup, dip, bodyweightSquat, hipHinge, calfRaise, shoulderHealth]),
  day('complete-day-2', 'Complete Day 2', [tableRow, pushup, splitSquat, hangingLegRaise, deadHang, shoulderHealth]),
  day('complete-day-3', 'Complete Day 3', [pullup, pikePushup, bodyweightSquat, hipHinge, calfRaise, deadHang]),
  day('complete-day-4', 'Complete Day 4', [dip, pushup, splitSquat, hangingLegRaise, calfRaise, shoulderHealth]),
  day('complete-day-5', 'Complete Day 5', [tableRow, dip, pikePushup, bodyweightSquat, hipHinge, deadHang]),
  day('complete-day-6', 'Complete Day 6', [pullup, tableRow, pushup, splitSquat, hangingLegRaise, pikePushup]),
])

/** The default program: Middle. Kept as `seedProgram` for existing imports. */
export const seedProgram: WorkoutProgram = middleProgram

/** Days of the default (Middle) program, in plan order. */
export const seedProgramDays: PlanDay[] = seedProgram.days

/** The program for a tier, before activity variants and level overrides. */
export function tierProgram(tier: VolumeTier): WorkoutProgram {
  return tier === 'complete' ? completeProgram : middleProgram
}

/** How many days (i.e. bouts) a given exercise id appears on. */
export function countWeeklyBouts(
  program: WorkoutProgram,
  exerciseId: string,
): number {
  return program.days.reduce(
    (count, currentDay) =>
      count +
      (currentDay.exercises.some((exercise) => exercise.id === exerciseId)
        ? 1
        : 0),
    0,
  )
}

/** Weekly bout count per exercise id, for every exercise in the program. */
export function boutCountsByExercise(
  program: WorkoutProgram,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const currentDay of program.days) {
    for (const exercise of currentDay.exercises) {
      counts[exercise.id] = (counts[exercise.id] ?? 0) + 1
    }
  }
  return counts
}

/** Every distinct exercise in the program, keyed by stable id. */
export function exercisesById(
  program: WorkoutProgram,
): Map<string, PlanExercise> {
  const byId = new Map<string, PlanExercise>()
  for (const currentDay of program.days) {
    for (const exercise of currentDay.exercises) {
      if (!byId.has(exercise.id)) byId.set(exercise.id, exercise)
    }
  }
  return byId
}

/** Distinct exercises in the 12-exercise pool plus optional skills, by id. */
export function exercisePoolById(): Map<string, PlanExercise> {
  const byId = new Map<string, PlanExercise>()
  for (const exercise of [...HYPERTROPHY_POOL, ...OPTIONAL_SKILL_EXERCISES]) {
    byId.set(exercise.id, exercise)
  }
  return byId
}

// ---------------------------------------------------------------------------
// Legacy names for the removed three-day program
//
// Old history (pre-tier, minimum-dose) keeps day/exercise ids such as
// `day-a` and `front-lever`. These maps resolve display names for that
// history without reintroducing the old program as selectable.
// ---------------------------------------------------------------------------

export const LEGACY_DAY_NAMES: Readonly<Record<string, string>> = {
  'day-a': 'Day A (legacy minimum-dose)',
  'day-b': 'Day B (legacy minimum-dose)',
  'day-c': 'Day C (legacy minimum-dose)',
}

export const LEGACY_EXERCISE_NAMES: Readonly<Record<string, string>> = {
  pullup: 'Pull-Up',
  dip: 'Dip',
  pushup: 'Push-Up',
  'front-lever': 'Front Lever',
  'bodyweight-squat': 'Bodyweight Squat',
  'split-squat': 'Split Squat',
  'hip-hinge': 'Hip Hinge',
  'hanging-leg-raise': 'Hanging Leg Raise',
  'calf-raise': 'Calf Raise',
  'dead-hang': 'Dead Hang',
}

export function legacyDayName(dayId: string): string | undefined {
  return LEGACY_DAY_NAMES[dayId]
}

export function legacyExerciseName(exerciseId: string): string | undefined {
  return LEGACY_EXERCISE_NAMES[exerciseId]
}

// ---------------------------------------------------------------------------
// Profile activity variants
//
// A profile's optional external lower-body activity selects a variant
// of the tier program; the variant adapts lower-body volume and day
// order without changing per-exercise weekly frequency:
//
// - `normal` (and an unset setting) is the tier program unchanged.
// - `low`: the first lower-body bout moves to the second slot so
//   lower-body work appears earlier in the day.
// - `high`: each day keeps at most one quad-focused bout. A surplus
//   quad bout is swapped for a hamstring/glute bout (hip hinge), so
//   every day still has a hamstring/glute bout and the day keeps its
//   length, compound-first order, and isolation gap-fills.
//
// Variants are derived from the tier program and re-validated through
// `parseProgram`, so a variant can never ship a malformed entry.
// Days keep the tier day ids; only the exercise order / membership
// changes.
// ---------------------------------------------------------------------------

const LOWER_BODY_MUSCLES: readonly MuscleGroup[] = [
  'quads',
  'hamstrings',
  'glutes',
  'calves',
]

/** Quad-focused: targets quads (squats and split squats). */
export function isQuadFocusedExercise(exercise: PlanExercise): boolean {
  return exercise.muscleTargets.includes('quads')
}

/** Hamstring/glute: targets hamstrings or glutes (hinges, split squats). */
export function isHamstringGluteExercise(exercise: PlanExercise): boolean {
  return (
    exercise.muscleTargets.includes('hamstrings') ||
    exercise.muscleTargets.includes('glutes')
  )
}

/** Lower-body: targets quads, hamstrings, glutes, or calves. */
export function isLowerBodyExercise(exercise: PlanExercise): boolean {
  return exercise.muscleTargets.some((muscle) =>
    LOWER_BODY_MUSCLES.includes(muscle),
  )
}

export function quadFocusedCount(day: PlanDay): number {
  return day.exercises.filter(isQuadFocusedExercise).length
}

export function hamstringGluteCount(day: PlanDay): number {
  return day.exercises.filter(isHamstringGluteExercise).length
}

function rebuildProgram(
  id: string,
  name: string,
  tier: VolumeTier,
  days: PlanDay[],
): WorkoutProgram {
  return parseProgram({
    id,
    name,
    volumeTier: tier,
    trainingDaysPerWeek: TRAINING_DAYS_PER_WEEK,
    restDaysPerWeek: REST_DAYS_PER_WEEK,
    days,
  })
}

function lowActivityDay(day: PlanDay): PlanDay {
  const lowerBodyIndex = day.exercises.findIndex(
    (exercise) =>
      exercise.movementType === 'multi-joint' && isLowerBodyExercise(exercise),
  )
  if (lowerBodyIndex <= 1) return day
  const lowerBody = day.exercises[lowerBodyIndex]
  if (lowerBody === undefined) return day
  const exercises = [...day.exercises]
  exercises.splice(lowerBodyIndex, 1)
  exercises.splice(1, 0, lowerBody)
  return { ...day, exercises }
}

function highActivityDay(day: PlanDay): PlanDay {
  const kept: PlanExercise[] = []
  let quadKept = false
  let droppedQuad = false
  for (const exercise of day.exercises) {
    if (isQuadFocusedExercise(exercise)) {
      if (quadKept) {
        droppedQuad = true
        continue
      }
      quadKept = true
    }
    kept.push(exercise)
  }
  if (!droppedQuad) {
    return { ...day, exercises: kept }
  }
  if (kept.some((exercise) => exercise.id === hipHinge.id)) {
    return { ...day, exercises: kept }
  }
  const firstIsolationIndex = kept.findIndex(
    (exercise) => exercise.movementType === 'isolation',
  )
  const insertAt =
    firstIsolationIndex === -1 ? kept.length : firstIsolationIndex
  const exercises = [...kept]
  exercises.splice(insertAt, 0, hipHinge)
  return { ...day, exercises }
}

/** Apply the external lower-body activity variant to a tier program. */
export function applyActivityVariant(
  base: WorkoutProgram,
  activity: ExternalLowerBodyActivity | undefined,
): WorkoutProgram {
  const resolved = resolveExternalLowerBodyActivity(activity)
  if (resolved === 'normal') return base
  const days =
    resolved === 'low'
      ? base.days.map(lowActivityDay)
      : base.days.map(highActivityDay)
  return rebuildProgram(
    `${base.id}-${resolved}`,
    `${base.name} (${resolved} external lower-body activity)`,
    base.volumeTier,
    days,
  )
}

/**
 * The seed program variant for an external lower-body activity
 * setting, on the given tier (Middle by default). `undefined`
 * resolves to the `normal` base program.
 */
export function seedProgramForActivity(
  activity: ExternalLowerBodyActivity | undefined,
  tier: VolumeTier = 'middle',
): WorkoutProgram {
  return applyActivityVariant(tierProgram(tier), activity)
}

/**
 * Apply per-exercise current-level overrides to a program. An
 * override that names a level in the exercise's ladder becomes that
 * exercise's current level; a missing or unknown override falls back
 * to the plan's current level. Returns the same program reference
 * when there are no applicable overrides.
 */
export function applyExerciseLevelOverrides(
  program: WorkoutProgram,
  exerciseLevels: Readonly<Record<string, string>> | undefined,
): WorkoutProgram {
  if (exerciseLevels === undefined || Object.keys(exerciseLevels).length === 0) {
    return program
  }
  let changed = false
  const days = program.days.map((currentDay) => {
    const exercises = currentDay.exercises.map((exercise) => {
      const override = exerciseLevels[exercise.id]
      if (override === undefined) return exercise
      if (!exercise.ladder.levels.some((level) => level.id === override)) {
        return exercise
      }
      if (override === exercise.ladder.currentLevelId) return exercise
      changed = true
      return {
        ...exercise,
        ladder: { ...exercise.ladder, currentLevelId: override },
      }
    })
    return { ...currentDay, exercises }
  })
  if (!changed) return program
  return rebuildProgram(program.id, program.name, program.volumeTier, days)
}

/** The seed program variant for a profile's tier, activity, and levels. */
export function seedProgramForProfile(profile: {
  externalLowerBodyActivity?: ExternalLowerBodyActivity
  volumeTier?: VolumeTier
  exerciseLevels?: Readonly<Record<string, string>>
}): WorkoutProgram {
  const tier: VolumeTier =
    profile.volumeTier === undefined
      ? 'middle'
      : profile.volumeTier === 'middle' || profile.volumeTier === 'complete'
        ? profile.volumeTier
        : (() => {
            throw new RangeError(
              `volumeTier must be one of middle, complete; got ${JSON.stringify(profile.volumeTier)}`,
            )
          })()
  const withActivity = applyActivityVariant(
    tierProgram(tier),
    profile.externalLowerBodyActivity,
  )
  return applyExerciseLevelOverrides(withActivity, profile.exerciseLevels)
}