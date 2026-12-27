import {
  parseProgram,
  type MuscleGroup,
  type MovementType,
  type PlanDay,
  type PlanExercise,
  type ProgressionLevel,
  type WarmUp,
  type WorkoutProgram,
} from './plans'
import {
  resolveExternalLowerBodyActivity,
  type ExternalLowerBodyActivity,
} from './profiles'

/**
 * Seed program: three daily micro-bout templates.
 *
 * Volume model (see proposal / microdosing spec):
 * - A bout is one exercise, one working set at RIR 1.
 * - Each exercise appears once in a day, on 2-3 days a week — never
 *   twice in the same day, so a week holds 2-3 bouts per exercise,
 *   matching the minimalist dose the app is built around.
 * - Every day leads with multi-joint exercises and ends with
 *   isolation exercises, and every day has more multi-joint than
 *   isolation exercises. Isolations only fill muscle groups that day's
 *   multi-joint exercises do not target (calves, forearms).
 *
 * Every level is a 6-8 rep target at RIR 1 (rep-based levels) or a
 * hold-time target at RIR 1 (isometric levels), and every exercise
 * ships a three-level ladder with the current level in the middle so a
 * regression and a progression always exist. Warm-ups are standard or
 * tapered (intensity stepping up) and never count as working volume.
 */

interface RepLevelOptions {
  allowsAddedLoad?: boolean
  addedLoadUnit?: 'kg' | 'lbs'
  addedLoadIncrement?: number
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
    target: { kind: 'reps', minReps: 6, maxReps: 8 },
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
    workingSets: 1,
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
  currentLevelId: 'pullup',
  warmUp: repWarmUp('pull', [
    { amount: 5, intensity: 'light' },
    { amount: 4, intensity: 'moderate' },
    { amount: 2, intensity: 'heavy' },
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

function day(id: string, name: string, exercises: PlanExercise[]): PlanDay {
  return { id, name, exercises }
}

/**
 * The validated seed program. Constructing it through `parseProgram`
 * means a malformed entry fails at import instead of rendering as a
 * loggable bout.
 */
export const seedProgram: WorkoutProgram = parseProgram({
  id: 'seed-program',
  name: 'Seed Program',
  days: [
    day('day-a', 'Day A', [
      pullup,
      dip,
      frontLever,
      bodyweightSquat,
      hipHinge,
      calfRaise,
      deadHang,
    ]),
    day('day-b', 'Day B', [
      pullup,
      pushup,
      frontLever,
      bodyweightSquat,
      splitSquat,
      hangingLegRaise,
      deadHang,
    ]),
    day('day-c', 'Day C', [
      pullup,
      dip,
      pushup,
      hipHinge,
      splitSquat,
      hangingLegRaise,
      calfRaise,
    ]),
  ],
})

/** Days of the seed program, in plan order. */
export const seedProgramDays: PlanDay[] = seedProgram.days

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
      // The same exercise object appears on multiple days; keep the
      // first occurrence.
      if (!byId.has(exercise.id)) byId.set(exercise.id, exercise)
    }
  }
  return byId
}

// ---------------------------------------------------------------------------
// Profile activity variants (task 2.5)
//
// A profile's optional external lower-body activity selects a variant
// of the base seed program; the variant, not a named program, is
// what adapts lower-body volume and day order:
//
// - `normal` (and an unset setting) is the base program unchanged.
// - `low`: every day keeps the same exercises and weekly dose, but
//   the first lower-body bout moves to the second slot so lower-body
//   work appears earlier in the day.
// - `high`: each day keeps at most one quad-focused bout. A surplus
//   quad bout is swapped for a hamstring/glute bout (hip hinge), so
//   every day still has a hamstring/glute bout and the day keeps its
//   length, compound-first order, and isolation gap-fills.
//
// Variants are derived from `seedProgram` and re-validated through
// `parseProgram`, so a variant can never ship a malformed entry.
// Days keep the base day ids; only the exercise order / membership
// changes, so sheets and bouts keyed by day + exercise id stay
// meaningful when a profile switches variant.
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
  days: PlanDay[],
): WorkoutProgram {
  return parseProgram({ id, name, days })
}

function lowActivityDay(day: PlanDay): PlanDay {
  const lowerBodyIndex = day.exercises.findIndex(
    (exercise) =>
      exercise.movementType === 'multi-joint' && isLowerBodyExercise(exercise),
  )
  // Already early enough (first or second slot): nothing to move.
  if (lowerBodyIndex <= 1) return day
  const lowerBody = day.exercises[lowerBodyIndex]
  if (lowerBody === undefined) return day
  const exercises = [...day.exercises]
  exercises.splice(lowerBodyIndex, 1)
  // Insert at index 1: still inside the multi-joint block, so
  // compound-first order and isolation gap-fills are preserved.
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
  if (!droppedQuad && kept.some(isHamstringGluteExercise)) {
    return { ...day, exercises: kept }
  }
  // A surplus quad bout was dropped (or no hamstring/glute bout
  // survived the cap): replace it with a hip hinge, before the
  // first isolation so compound-first order is kept.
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

/**
 * The seed program variant for an external lower-body activity
 * setting. `undefined` resolves to the `normal` base program;
 * anything else that is not one of the three levels throws, via
 * `resolveExternalLowerBodyActivity`.
 */
export function seedProgramForActivity(
  activity: ExternalLowerBodyActivity | undefined,
): WorkoutProgram {
  const resolved = resolveExternalLowerBodyActivity(activity)
  if (resolved === 'normal') return seedProgram
  const id = `seed-program-${resolved}`
  const name = `Seed Program (${resolved} external lower-body activity)`
  const days =
    resolved === 'low'
      ? seedProgram.days.map(lowActivityDay)
      : seedProgram.days.map(highActivityDay)
  return rebuildProgram(id, name, days)
}

/** The seed program variant for a profile's activity setting. */
export function seedProgramForProfile(profile: {
  externalLowerBodyActivity?: ExternalLowerBodyActivity
}): WorkoutProgram {
  return seedProgramForActivity(profile.externalLowerBodyActivity)
}
