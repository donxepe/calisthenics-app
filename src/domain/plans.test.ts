import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REP_RANGE,
  assessDay,
  currentLevel,
  getLoggableDays,
  getLoggableExercises,
  isLoggableExercise,
  progressionLevel,
  parseProgram,
  regressionLevel,
  progressionLevelFor,
  regressionLevelFor,
  resolveLevel,
  resolveWarmUpSets,
  validateExercise,
  validateProgram,
  type PlanDay,
  type PlanExercise,
} from './plans'

type Raw = Record<string, unknown>

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function validRepExercise(): Raw {
  return {
    id: 'pullup',
    name: 'Pull-Up',
    muscleTargets: ['back', 'shoulders', 'biceps'],
    movementType: 'multi-joint',
    ladder: {
      levels: [
        {
          id: 'dead-hang',
          name: 'Dead Hang',
          target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
          cue: 'Hang tall, shoulders down.',
        },
        {
          // No min/max: the 6-8 rep default must fill in.
          id: 'pullup',
          name: 'Pull-Up',
          target: { kind: 'reps' },
          cue: 'Chest to bar, no swing.',
        },
        {
          id: 'weighted-pullup',
          name: 'Weighted Pull-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Keep the load close.',
          allowsAddedLoad: true,
          addedLoadUnit: 'kg',
          addedLoadIncrement: 2.5,
        },
      ],
      currentLevelId: 'pullup',
    },
    warmUp: {
      pattern: 'pull',
      policy: 'standard',
      sets: [{ kind: 'reps', amount: 5, intensity: 'light' }],
    },
  }
}

function validTimeExercise(): Raw {
  return {
    id: 'front-lever',
    name: 'Front Lever',
    muscleTargets: ['back', 'core', 'shoulders'],
    movementType: 'multi-joint',
    ladder: {
      levels: [
        {
          id: 'tuck-lever',
          name: 'Tuck Front Lever',
          target: { kind: 'time', minSeconds: 5, maxSeconds: 10 },
          cue: 'Hips behind the bar.',
        },
      ],
      currentLevelId: 'tuck-lever',
    },
    warmUp: {
      pattern: 'pull',
      policy: 'tapered',
      sets: [
        { kind: 'reps', amount: 4, intensity: 'light' },
        { kind: 'reps', amount: 3, intensity: 'moderate' },
      ],
    },
  }
}

function validIsolationExercise(): Raw {
  return {
    id: 'calf-raise',
    name: 'Calf Raise',
    muscleTargets: ['calves'],
    movementType: 'isolation',
    isolation: {
      fillsMuscleGroups: ['calves'],
      rationale: 'No multi-joint exercise on this day targets calves.',
    },
    ladder: {
      levels: [
        {
          id: 'calf-raise',
          name: 'Calf Raise',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Pause at the top.',
        },
      ],
      currentLevelId: 'calf-raise',
    },
    warmUp: { pattern: 'lower-leg', policy: 'already-warm', sets: [] },
  }
}

function validDay(): Raw {
  return {
    id: 'day-a',
    name: 'Day A',
    exercises: [
      validRepExercise(),
      validTimeExercise(),
      validIsolationExercise(),
    ],
  }
}

function validProgram(): Raw {
  return {
    id: 'seed',
    name: 'Seed Program',
    volumeTier: 'middle',
    trainingDaysPerWeek: 6,
    restDaysPerWeek: 1,
    days: Array.from({ length: 6 }, (_, index) => ({
      ...validDay(),
      id: `day-${String.fromCharCode(97 + index)}`,
    })),
  }
}

function parseValid(raw: Raw): PlanExercise {
  const result = validateExercise(raw)
  expect(result.success).toBe(true)
  expect(result.issues).toEqual([])
  return result.data as PlanExercise
}

function parseValidDay(raw: Raw): PlanDay {
  const program = parseProgram({
    id: 'seed',
    name: 'Seed',
    volumeTier: 'middle',
    trainingDaysPerWeek: 6,
    restDaysPerWeek: 1,
    days: Array.from({ length: 6 }, (_, index) => ({
      ...raw,
      id: `day-${String.fromCharCode(97 + index)}`,
    })),
  })
  return program.days[0] as PlanDay
}

describe('valid plan data', () => {
  it('applies the 6-8 rep, RIR 1, two-set and 2-3 bout defaults', () => {
    const exercise = parseValid(validRepExercise())
    const level = currentLevel(exercise)

    expect(level.target).toEqual({
      kind: 'reps',
      minReps: DEFAULT_REP_RANGE.minReps,
      maxReps: DEFAULT_REP_RANGE.maxReps,
    })
    expect(level.rirTarget).toBe(1)
    expect(exercise.workingSets).toBe(2)
    expect(exercise.weeklyBouts).toEqual({ min: 2, max: 3 })
    expect(currentLevel(exercise).id).toBe('pullup')
    expect(regressionLevel(exercise)?.id).toBe('dead-hang')
    expect(progressionLevel(exercise)?.id).toBe('weighted-pullup')
  })

  it('resolves neighbours and targets for a selected level, not just the current one', () => {
    const exercise = parseValid(validRepExercise())

    // From the regression, the next step up is the current level and
    // there is no easier level; from the progression there is no
    // harder level.
    expect(regressionLevelFor(exercise, 'dead-hang')).toBeNull()
    expect(progressionLevelFor(exercise, 'dead-hang')?.id).toBe('pullup')
    expect(regressionLevelFor(exercise, 'weighted-pullup')?.id).toBe('pullup')
    expect(progressionLevelFor(exercise, 'weighted-pullup')).toBeNull()

    // The selected level's own target, cue and load availability
    // are what the next bout uses.
    const regression = resolveLevel(exercise, 'dead-hang')
    expect(regression.target).toEqual({
      kind: 'time',
      minSeconds: 10,
      maxSeconds: 20,
    })
    expect(regression.cue).toBe('Hang tall, shoulders down.')
    expect(regression.allowsAddedLoad).toBe(false)
    const progression = resolveLevel(exercise, 'weighted-pullup')
    expect(progression.allowsAddedLoad).toBe(true)
    expect(progression.addedLoadUnit).toBe('kg')
    // An unknown selection falls back to the plan's current level.
    expect(resolveLevel(exercise, 'no-such-level').id).toBe('pullup')
    expect(resolveLevel(exercise).id).toBe('pullup')
  })

  it('accepts isometric hold targets and a tapered warm-up', () => {
    const exercise = parseValid(validTimeExercise())
    expect(currentLevel(exercise).target).toEqual({
      kind: 'time',
      minSeconds: 5,
      maxSeconds: 10,
    })
    expect(resolveWarmUpSets(exercise)).toHaveLength(2)
  })

  it('tapering an already-warm pattern to no warm-up sets', () => {
    const exercise = parseValid(validIsolationExercise())
    expect(exercise.warmUp.policy).toBe('already-warm')
    expect(resolveWarmUpSets(exercise)).toEqual([])
  })

  it('validates a whole program and exposes its days', () => {
    const result = validateProgram(validProgram())
    expect(result.isValid).toBe(true)
    expect(result.program?.days).toHaveLength(6)
    expect(result.program?.volumeTier).toBe('middle')
    expect(result.program?.trainingDaysPerWeek).toBe(6)
    expect(result.program?.restDaysPerWeek).toBe(1)
    expect(result.flaggedExercises).toEqual([])
    expect(result.days).toHaveLength(6)
    expect(getLoggableDays(validProgram())).toHaveLength(6)
  })

  it('rejects missing or malformed tier and cadence data', () => {
    const missingTier = clone(validProgram())
    delete missingTier.volumeTier
    expect(validateProgram(missingTier).isValid).toBe(false)

    const badTier = clone(validProgram())
    badTier.volumeTier = 'minimum'
    expect(validateProgram(badTier).isValid).toBe(false)

    const badRest = clone(validProgram())
    badRest.restDaysPerWeek = 2
    expect(validateProgram(badRest).isValid).toBe(false)

    const fiveDays = clone(validProgram())
    ;(fiveDays.days as Raw[]).pop()
    expect(validateProgram(fiveDays).isValid).toBe(false)
    expect(() => parseProgram(fiveDays)).toThrow()
  })

  it('assesses a compound-first day with a genuine gap-fill', () => {
    const assessment = assessDay(parseValidDay(validDay()))
    expect(assessment.multiJointCount).toBe(2)
    expect(assessment.isolationCount).toBe(1)
    expect(assessment.compoundBias).toBe(true)
    expect(assessment.compoundFirst).toBe(true)
    expect(assessment.gapFillViolations).toEqual([])
  })

  it('flags an isolation that fills a muscle a multi-joint already covers', () => {
    const day = validDay()
    day.exercises = [
      validRepExercise(),
      {
        ...validIsolationExercise(),
        id: 'band-pull-apart',
        name: 'Band Pull-Apart',
        muscleTargets: ['back'],
        isolation: { fillsMuscleGroups: ['back'] },
      },
    ]
    const assessment = assessDay(parseValidDay(day))
    expect(assessment.gapFillViolations).toEqual([
      { exerciseId: 'band-pull-apart', fillsMuscleGroups: ['back'] },
    ])
  })
})

describe('invalid plan entries are flagged and not loggable', () => {
  it.each([
    ['missing name', (raw: Raw) => delete raw.name],
    ['missing level (ladder)', (raw: Raw) => delete raw.ladder],
    ['empty ladder', (raw: Raw) => ((raw.ladder as Raw).levels = [])],
    [
      'unknown level',
      (raw: Raw) => ((raw.ladder as Raw).currentLevelId = 'no-such-level'),
    ],
    ['unknown muscle', (raw: Raw) => (raw.muscleTargets = ['back', 'moon'])],
    ['negative working sets', (raw: Raw) => (raw.workingSets = -1)],
    ['more than two working sets', (raw: Raw) => (raw.workingSets = 3)],
    ['one working set (old model)', (raw: Raw) => (raw.workingSets = 1)],
    [
      'inverted rep range',
      (raw: Raw) =>
        ((((raw.ladder as Raw).levels as Raw[])[1] as Raw).target = {
          kind: 'reps',
          minReps: 9,
          maxReps: 6,
        }),
    ],
    [
      'negative warm-up set',
      (raw: Raw) =>
        ((raw.warmUp as Raw).sets as Raw[]).push({
          kind: 'reps',
          amount: -2,
          intensity: 'light',
        }),
    ],
    [
      'already-warm with warm-up sets',
      (raw: Raw) => {
        raw.warmUp = {
          pattern: 'pull',
          policy: 'already-warm',
          sets: [{ kind: 'reps', amount: 3, intensity: 'light' }],
        }
      },
    ],
    [
      'tapered warm-up that steps intensity down',
      (raw: Raw) => {
        raw.warmUp = {
          pattern: 'pull',
          policy: 'tapered',
          sets: [
            { kind: 'reps', amount: 4, intensity: 'heavy' },
            { kind: 'reps', amount: 3, intensity: 'light' },
          ],
        }
      },
    ],
    [
      'isolation without gap-fill metadata',
      (raw: Raw) => {
        raw.movementType = 'isolation'
      },
    ],
    [
      'multi-joint with gap-fill metadata',
      (raw: Raw) => {
        raw.isolation = { fillsMuscleGroups: ['back'] }
      },
    ],
    [
      'added load without a unit',
      (raw: Raw) => {
        const level = ((raw.ladder as Raw).levels as Raw[])[2] as Raw
        level.allowsAddedLoad = true
        delete level.addedLoadUnit
      },
    ],
    [
      'added load without an increment',
      (raw: Raw) => {
        const level = ((raw.ladder as Raw).levels as Raw[])[2] as Raw
        delete level.addedLoadIncrement
      },
    ],
    [
      'added load increment on a level that does not allow load',
      (raw: Raw) => {
        const level = ((raw.ladder as Raw).levels as Raw[])[1] as Raw
        level.addedLoadIncrement = 2.5
      },
    ],
    [
      'non-positive added load increment',
      (raw: Raw) => {
        const level = ((raw.ladder as Raw).levels as Raw[])[2] as Raw
        level.addedLoadIncrement = 0
      },
    ],
  ])('%s', (_label, mutate) => {
    const raw = clone(validRepExercise())
    mutate(raw)
    const result = validateExercise(raw)
    expect(result.success).toBe(false)
    expect(result.issues.length).toBeGreaterThan(0)
    expect(result.data).toBeUndefined()
    expect(isLoggableExercise(raw)).toBe(false)
  })

  it('keeps the valid siblings of an invalid exercise and flags the bad one', () => {
    const bad = validIsolationExercise()
    bad.muscleTargets = ['calves', 'moon']
    const day: Raw = {
      id: 'day-a',
      name: 'Day A',
      exercises: [validRepExercise(), bad],
    }

    expect(getLoggableExercises(day).map((exercise) => exercise.id)).toEqual([
      'pullup',
    ])

    const result = validateProgram({ id: 'seed', name: 'Seed', days: [day] })
    expect(result.isValid).toBe(false)
    expect(result.program).toBeNull()
    expect(result.days).toHaveLength(1)
    expect(result.days[0]?.exercises.map((exercise) => exercise.id)).toEqual([
      'pullup',
    ])
    expect(result.flaggedExercises).toHaveLength(1)
    expect(result.flaggedExercises[0]?.exerciseId).toBe('calf-raise')
    expect(result.flaggedExercises[0]?.issues[0]?.path).toContain(
      'muscleTargets',
    )
  })

  it('drops a day with no valid exercises instead of rendering it', () => {
    const day: Raw = {
      id: 'day-b',
      name: 'Day B',
      exercises: [{ ...validIsolationExercise(), muscleTargets: ['moon'] }],
    }
    const result = validateProgram({ id: 'seed', name: 'Seed', days: [day] })
    expect(result.days).toEqual([])
    expect(result.flaggedExercises).toHaveLength(1)
  })

  it('rejects non-object and empty program inputs', () => {
    expect(validateProgram(null).isValid).toBe(false)
    expect(validateProgram({ id: 'x', name: 'X', days: [] }).isValid).toBe(
      false,
    )
    expect(() => parseProgram(null)).toThrow()
    expect(getLoggableExercises('not a day')).toEqual([])
  })
})
