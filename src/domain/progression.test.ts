import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VOLUME_REVIEW_WEEKS,
  DEGRADATION_THRESHOLD,
  VOLUME_REVIEW_WEEK_RANGE,
  applyVolumeAdvisory,
  buildVolumeAdvisory,
  generateRecoveryDay,
  getDegradedBouts,
  getLightBouts,
  isDegradedBout,
  isLightBout,
  isLightDay,
  isValidVolumeReviewWeeks,
  recoveryBoutCount,
  reviewMuscleGroupProgress,
  suggestNextBout,
  trackAllMuscleGroupsProgress,
  trackMuscleGroupProgress,
  volumeAdvisoryForMuscleGroup,
  type ProgressionBout,
  type VolumeAdvisory,
} from './progression'
import type {
  ExerciseTarget,
  PlanDay,
  PlanExercise,
  WorkoutProgram,
} from './plans'

const DAY = 86_400_000

function repExercise(): PlanExercise {
  return {
    id: 'pushup',
    name: 'Push-Up',
    muscleTargets: ['chest', 'shoulders', 'triceps'],
    movementType: 'multi-joint',
    ladder: {
      currentLevelId: 'pushup',
      levels: [
        {
          id: 'knee-pushup',
          name: 'Knee Push-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Straight line from knees to head.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
        {
          id: 'pushup',
          name: 'Push-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Elbows at 45 degrees, chest to floor.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
        {
          id: 'archer-pushup',
          name: 'Archer Push-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Shift weight to one arm.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
      ],
    },
    warmUp: {
      pattern: 'push',
      policy: 'standard',
      sets: [{ kind: 'reps', amount: 5, intensity: 'light' }],
    },
    workingSets: 2,
    weeklyBouts: { min: 2, max: 3 },
  }
}

function timeExercise(): PlanExercise {
  return {
    id: 'front-lever',
    name: 'Front Lever',
    muscleTargets: ['back', 'core', 'shoulders'],
    movementType: 'multi-joint',
    ladder: {
      currentLevelId: 'front-lever',
      levels: [
        {
          id: 'tucked-front-lever',
          name: 'Tucked Front Lever',
          target: { kind: 'time', minSeconds: 5, maxSeconds: 10 },
          cue: 'Hips behind the bar.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
        {
          id: 'front-lever',
          name: 'Front Lever',
          target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
          cue: 'Body straight, hips behind the bar.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
        {
          id: 'advanced-front-lever',
          name: 'Advanced Front Lever',
          target: { kind: 'time', minSeconds: 20, maxSeconds: 30 },
          cue: 'Keep the body straight.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
      ],
    },
    warmUp: {
      pattern: 'pull',
      policy: 'standard',
      sets: [{ kind: 'time', amount: 8, intensity: 'light' }],
    },
    workingSets: 2,
    weeklyBouts: { min: 2, max: 3 },
  }
}

interface BoutOptions {
  exerciseId?: string
  levelId?: string
  completedAt?: number
  sets: ProgressionBout['sets']
  target?: ExerciseTarget
}

function bout(options: BoutOptions): ProgressionBout {
  return {
    exerciseId: options.exerciseId ?? 'pushup',
    levelId: options.levelId ?? 'pushup',
    completedAt: options.completedAt ?? DAY,
    sets: options.sets,
    ...(options.target !== undefined ? { target: options.target } : {}),
  }
}

function repBout(
  reps: number,
  overrides: Omit<BoutOptions, 'sets'> = {},
): ProgressionBout {
  return bout({ ...overrides, sets: [{ kind: 'reps', reps, rir: 1 }] })
}

function timeBout(
  seconds: number,
  overrides: Omit<BoutOptions, 'sets'> = {},
): ProgressionBout {
  return bout({
    ...overrides,
    exerciseId: 'front-lever',
    levelId: 'front-lever',
    sets: [{ kind: 'time', seconds, rir: 1 }],
  })
}

/** Rep exercise already at the hardest (top-of-ladder) level. */
function topLevelRepExercise(): PlanExercise {
  const exercise = repExercise()
  return {
    ...exercise,
    ladder: { ...exercise.ladder, currentLevelId: 'archer-pushup' },
  }
}

/** Rep exercise already at the easiest (bottom-of-ladder) level. */
function lowestLevelRepExercise(): PlanExercise {
  const exercise = repExercise()
  return {
    ...exercise,
    ladder: { ...exercise.ladder, currentLevelId: 'knee-pushup' },
  }
}

/**
 * Exercise whose current level supports added load, with a plan
 * increment of 2.5 kg and a regression below it.
 */
function loadedExercise(): PlanExercise {
  return {
    id: 'pullup',
    name: 'Pull-Up',
    muscleTargets: ['back', 'shoulders', 'biceps'],
    movementType: 'multi-joint',
    ladder: {
      currentLevelId: 'weighted-pullup',
      levels: [
        {
          id: 'band-pullup',
          name: 'Band Pull-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Use the band, pull chest to bar.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
        {
          id: 'weighted-pullup',
          name: 'Weighted Pull-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Keep the load close, pull chest to bar.',
          rirTarget: 1,
          allowsAddedLoad: true,
          addedLoadUnit: 'kg',
          addedLoadIncrement: 2.5,
        },
        {
          id: 'one-arm-pullup',
          name: 'One-Arm Pull-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Shift over the supporting arm.',
          rirTarget: 1,
          allowsAddedLoad: false,
        },
      ],
    },
    warmUp: {
      pattern: 'pull',
      policy: 'standard',
      sets: [{ kind: 'reps', amount: 5, intensity: 'light' }],
    },
    workingSets: 2,
    weeklyBouts: { min: 2, max: 3 },
  }
}

function weightedBout(
  reps: number,
  load: number,
  overrides: Omit<BoutOptions, 'sets'> & { unit?: 'kg' | 'lbs' } = {},
): ProgressionBout {
  const { unit, ...rest } = overrides
  return bout({
    ...rest,
    exerciseId: 'pullup',
    levelId: 'weighted-pullup',
    sets: [
      {
        kind: 'reps',
        reps,
        rir: 1,
        addedLoad: { value: load, unit: unit ?? 'kg' },
      },
    ],
  })
}

function planDay(exercises: PlanExercise[]): PlanDay {
  return { id: 'day-1', name: 'Day 1', exercises }
}

/** Clone an exercise under a distinct id for multi-exercise days. */
function asExercise(base: PlanExercise, id: string): PlanExercise {
  return { ...base, id }
}

describe('no history', () => {
  it('suggests the starting target of the current level for reps', () => {
    const suggestion = suggestNextBout(repExercise(), [])

    expect(suggestion).toEqual({
      exerciseId: 'pushup',
      levelId: 'pushup',
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
      workingSets: 2,
      rirTarget: 1,
      reason: 'no-history',
      consecutiveMisses: 0,
    })
  })

  it('suggests the starting target of the current level for holds', () => {
    const suggestion = suggestNextBout(timeExercise(), [])

    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 10,
      maxSeconds: 20,
    })
    expect(suggestion.levelId).toBe('front-lever')
    expect(suggestion.reason).toBe('no-history')
  })

  it('ignores bouts for other exercises and other levels', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { exerciseId: 'pullup' }),
      repBout(8, { levelId: 'knee-pushup' }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('no-history')
  })

  it('ignores bouts with no set of the level kind', () => {
    const suggestion = suggestNextBout(repExercise(), [
      bout({ sets: [{ kind: 'time', seconds: 30, rir: 1 }] }),
    ])

    expect(suggestion.reason).toBe('no-history')
  })

  it('anchors a suggestion to a selected level, using only that level history', () => {
    // History at the plan's current level must not advance a
    // suggestion for the regression, and vice versa.
    const suggestion = suggestNextBout(
      repExercise(),
      [
        repBout(8, {
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
        }),
        repBout(6, {
          levelId: 'knee-pushup',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
        }),
      ],
      'knee-pushup',
    )

    expect(suggestion.levelId).toBe('knee-pushup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
  })
})

describe('below-top advance', () => {
  it('raises the rep floor by one step, keeping the level and ceiling', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(6, { target: { kind: 'reps', minReps: 6, maxReps: 8 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.reason).toBe('advance')
  })

  it('advances from the snapshot target, one step at a time', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(7, { target: { kind: 'reps', minReps: 7, maxReps: 8 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 8,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
  })

  it('raises the hold floor by one second below the top', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(12, {
        target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 11,
      maxSeconds: 20,
    })
    expect(suggestion.levelId).toBe('front-lever')
    expect(suggestion.reason).toBe('advance')
  })

  it('judges a bout without a snapshot against the level target', () => {
    const suggestion = suggestNextBout(repExercise(), [repBout(6)])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
  })

  it('judges a snapshot of the wrong kind against the level target', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(6, { target: { kind: 'time', minSeconds: 10, maxSeconds: 20 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
  })

  it('uses the best set of a multi-set bout, most recent bout first', () => {
    const suggestion = suggestNextBout(repExercise(), [
      // Older miss must not override the newer met bout.
      repBout(5, { completedAt: DAY }),
      bout({
        completedAt: 2 * DAY,
        sets: [
          { kind: 'reps', reps: 5, rir: 1 },
          { kind: 'reps', reps: 7, rir: 1 },
        ],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
    expect(suggestion.consecutiveMisses).toBe(0)
  })
})

describe('miss repeat', () => {
  it('repeats the same rep target after a miss', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(5, { target: { kind: 'reps', minReps: 6, maxReps: 8 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })

  it('repeats the snapshot target, not the level starting target', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(6, { target: { kind: 'reps', minReps: 7, maxReps: 8 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
  })

  it('repeats the same hold target after a miss', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(9, { target: { kind: 'time', minSeconds: 10, maxSeconds: 20 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 10,
      maxSeconds: 20,
    })
    expect(suggestion.reason).toBe('miss-repeat')
  })

  it('does not advance when the most recent bout misses, however good earlier bouts were', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(7, {
        completedAt: DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
      repBout(5, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 7, maxReps: 8 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })
})

describe('step down after two misses', () => {
  it('offers the regression at its starting target after two consecutive misses', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(5, { completedAt: DAY }),
      repBout(4, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion).toEqual({
      exerciseId: 'pushup',
      levelId: 'knee-pushup',
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
      workingSets: 2,
      rirTarget: 1,
      reason: 'step-down',
      consecutiveMisses: 2,
    })
  })

  it('steps down for holds after two consecutive misses', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(9, { completedAt: DAY }),
      timeBout(8, {
        completedAt: 2 * DAY,
        target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
      }),
    ])

    expect(suggestion.levelId).toBe('tucked-front-lever')
    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 5,
      maxSeconds: 10,
    })
    expect(suggestion.reason).toBe('step-down')
    expect(suggestion.consecutiveMisses).toBe(2)
  })

  it('does not step down when a met bout breaks the miss run', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(5, { completedAt: DAY }),
      repBout(6, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
      repBout(5, {
        completedAt: 3 * DAY,
        target: { kind: 'reps', minReps: 7, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })

  it('judges misses against their snapshot targets when counting the run', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(6, {
        completedAt: DAY,
        target: { kind: 'reps', minReps: 7, maxReps: 8 },
      }),
      repBout(6, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 7, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('knee-pushup')
    expect(suggestion.reason).toBe('step-down')
    expect(suggestion.consecutiveMisses).toBe(2)
  })

  it('still steps down after more than two misses', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(5, { completedAt: DAY }),
      repBout(5, { completedAt: 2 * DAY }),
      repBout(4, { completedAt: 3 * DAY }),
    ])

    expect(suggestion.levelId).toBe('knee-pushup')
    expect(suggestion.reason).toBe('step-down')
    expect(suggestion.consecutiveMisses).toBe(3)
  })

  it('repeats the retry at the lowest level, where no regression exists', () => {
    const suggestion = suggestNextBout(lowestLevelRepExercise(), [
      repBout(5, { completedAt: DAY, levelId: 'knee-pushup' }),
      repBout(4, {
        completedAt: 2 * DAY,
        levelId: 'knee-pushup',
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('knee-pushup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(2)
  })

  it('steps down from a load-capable level without carrying the load', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(5, 10, { completedAt: DAY }),
      weightedBout(4, 10, { completedAt: 2 * DAY }),
    ])

    expect(suggestion.levelId).toBe('band-pullup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('step-down')
    expect(suggestion.addedLoad).toBeUndefined()
  })
})

describe('added-load steps', () => {
  it('raises the load by one plan increment and restarts at the minimum reps', () => {
    const suggestion = suggestNextBout(loadedExercise(), [weightedBout(8, 10)])

    expect(suggestion).toEqual({
      exerciseId: 'pullup',
      levelId: 'weighted-pullup',
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
      addedLoad: { value: 12.5, unit: 'kg' },
      workingSets: 2,
      rirTarget: 1,
      reason: 'load-step',
      consecutiveMisses: 0,
    })
  })

  it('uses the plan-defined increment, not a fixed step', () => {
    const suggestion = suggestNextBout(loadedExercise(), [weightedBout(8, 2.5)])

    expect(suggestion.addedLoad).toEqual({ value: 5, unit: 'kg' })
    expect(suggestion.reason).toBe('load-step')
  })

  it('applies a different plan increment and unit from the level definition', () => {
    const exercise = loadedExercise()
    const suggestion = suggestNextBout(
      {
        ...exercise,
        ladder: {
          ...exercise.ladder,
          levels: exercise.ladder.levels.map((level) =>
            level.id === 'weighted-pullup'
              ? { ...level, addedLoadUnit: 'lbs', addedLoadIncrement: 5 }
              : level,
          ),
        },
      },
      [weightedBout(8, 10, { unit: 'lbs' })],
    )

    expect(suggestion.addedLoad).toEqual({ value: 15, unit: 'lbs' })
    expect(suggestion.reason).toBe('load-step')
  })

  it('restarts at the level minimum even when the snapshot floor was raised', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(8, 10, {
        target: { kind: 'reps', minReps: 8, maxReps: 8 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.addedLoad).toEqual({ value: 12.5, unit: 'kg' })
    expect(suggestion.reason).toBe('load-step')
  })

  it('rounds the stepped load to two decimals', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(8, 10.1),
    ])

    expect(suggestion.addedLoad).toEqual({ value: 12.6, unit: 'kg' })
  })

  it('steps the load when a bout exceeds the top of the range', () => {
    const suggestion = suggestNextBout(loadedExercise(), [weightedBout(9, 10)])

    expect(suggestion.addedLoad).toEqual({ value: 12.5, unit: 'kg' })
    expect(suggestion.reason).toBe('load-step')
  })

  it('takes precedence over the level-up gate when the latest bout carries load', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(8, 10, { completedAt: DAY }),
      weightedBout(8, 10, { completedAt: 2 * DAY }),
    ])

    expect(suggestion.levelId).toBe('weighted-pullup')
    expect(suggestion.addedLoad).toEqual({ value: 12.5, unit: 'kg' })
    expect(suggestion.reason).toBe('load-step')
  })

  it('does not step the load below the top of the range', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(6, 10, {
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
    expect(suggestion.addedLoad).toBeUndefined()
  })

  it('holds at the top when a loaded level hits the top with no added load', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      repBout(8, { exerciseId: 'pullup', levelId: 'weighted-pullup' }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 8,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.addedLoad).toBeUndefined()
  })

  it('ignores added load recorded in a different unit from the level', () => {
    const suggestion = suggestNextBout(loadedExercise(), [
      weightedBout(8, 10, { unit: 'lbs' }),
    ])

    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.addedLoad).toBeUndefined()
  })

  it('ignores added load on a level that does not support it', () => {
    const suggestion = suggestNextBout(repExercise(), [
      bout({
        sets: [
          {
            kind: 'reps',
            reps: 8,
            rir: 1,
            addedLoad: { value: 10, unit: 'kg' },
          },
        ],
      }),
    ])

    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.addedLoad).toBeUndefined()
  })

  it('never steps the load on a miss, however much load was used', () => {
    const suggestion = suggestNextBout(loadedExercise(), [weightedBout(5, 20)])

    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.addedLoad).toBeUndefined()
  })

  it('falls back to the at-top hold when the level defines no increment', () => {
    const exercise = loadedExercise()
    const level = exercise.ladder.levels[1]
    if (level === undefined) throw new Error('fixture level missing')
    const levelWithoutIncrement = { ...level, addedLoadIncrement: undefined }
    const suggestion = suggestNextBout(
      {
        ...exercise,
        ladder: {
          ...exercise.ladder,
          levels: exercise.ladder.levels.map((candidate) =>
            candidate.id === level.id ? levelWithoutIncrement : candidate,
          ),
        },
      },
      [weightedBout(8, 10)],
    )

    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.addedLoad).toBeUndefined()
  })
})

describe('at the top of the range', () => {
  it('holds at the top without changing level (level-up is task 3.2)', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { target: { kind: 'reps', minReps: 6, maxReps: 8 } }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 8,
      maxReps: 8,
    })
    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.reason).toBe('at-top')
  })

  it('holds at the top of a hold range', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(20, {
        target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
      }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 20,
      maxSeconds: 20,
    })
    expect(suggestion.levelId).toBe('front-lever')
  })
})

describe('dose-preserving', () => {
  it('always suggests exactly one working set', () => {
    const cases: Array<[PlanExercise, ProgressionBout[]]> = [
      [repExercise(), []],
      [
        repExercise(),
        [repBout(6, { target: { kind: 'reps', minReps: 6, maxReps: 8 } })],
      ],
      [
        repExercise(),
        [repBout(5, { target: { kind: 'reps', minReps: 6, maxReps: 8 } })],
      ],
      [
        repExercise(),
        [repBout(8, { target: { kind: 'reps', minReps: 6, maxReps: 8 } })],
      ],
      [
        repExercise(),
        [
          repBout(8, { completedAt: DAY }),
          repBout(8, { completedAt: 2 * DAY }),
        ],
      ],
      [timeExercise(), []],
      [timeExercise(), [timeBout(12)]],
      [timeExercise(), [timeBout(9)]],
      [timeExercise(), [timeBout(20)]],
    ]

    for (const [exercise, bouts] of cases) {
      expect(suggestNextBout(exercise, bouts).workingSets).toBe(2)
    }
  })
})

describe('level-up gating', () => {
  it('offers the next level at its starting target after top bouts on two different days', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(8, { completedAt: 2 * DAY }),
    ])

    expect(suggestion).toEqual({
      exerciseId: 'pushup',
      levelId: 'archer-pushup',
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
      workingSets: 2,
      rirTarget: 1,
      reason: 'level-up',
      consecutiveMisses: 0,
    })
  })

  it('offers the next level for holds after top bouts on two different days', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(20, { completedAt: DAY }),
      timeBout(20, { completedAt: 2 * DAY }),
    ])

    expect(suggestion.levelId).toBe('advanced-front-lever')
    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 20,
      maxSeconds: 30,
    })
    expect(suggestion.reason).toBe('level-up')
  })

  it('does not level up on the first bout at the top', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.reason).toBe('at-top')
  })

  it('counts two top bouts on the same day as one day', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(8, { completedAt: DAY + 3 * 3_600_000 }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 8,
      maxReps: 8,
    })
  })

  it('levels up regardless of the order bouts are supplied in', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: 2 * DAY }),
      repBout(8, { completedAt: DAY }),
    ])

    expect(suggestion.levelId).toBe('archer-pushup')
    expect(suggestion.reason).toBe('level-up')
  })

  it('counts exceeding the top of the range as at the top', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(9, { completedAt: DAY }),
      repBout(10, { completedAt: 3 * DAY }),
    ])

    expect(suggestion.levelId).toBe('archer-pushup')
    expect(suggestion.reason).toBe('level-up')
  })

  it('holds at the top when there is no harder level', () => {
    const suggestion = suggestNextBout(topLevelRepExercise(), [
      repBout(8, { completedAt: DAY, levelId: 'archer-pushup' }),
      repBout(8, { completedAt: 2 * DAY, levelId: 'archer-pushup' }),
    ])

    expect(suggestion.levelId).toBe('archer-pushup')
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 8,
      maxReps: 8,
    })
  })

  it('advances within the level, not up, when the latest bout is below the top', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(6, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 7,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('advance')
  })

  it('ignores a latest bout that misses below 70% of the peak, so earlier top days still level up', () => {
    // Task 3.4 supersedes the pre-deload expectation here: 4 reps is
    // below 70% of the 8-rep peak, so the bout is light and ignored
    // for progression rather than treated as a retry miss.
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(8, { completedAt: 2 * DAY }),
      repBout(4, {
        completedAt: 3 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('archer-pushup')
    expect(suggestion.reason).toBe('level-up')
  })

  it('retries instead of levelling up when the latest miss is not light, however many earlier top days', () => {
    // The top bouts fall outside the 7-day light window, so the
    // miss is judged as an ordinary miss against its snapshot.
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(8, { completedAt: 2 * DAY }),
      repBout(4, {
        completedAt: 10 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.target).toEqual({
      kind: 'reps',
      minReps: 6,
      maxReps: 8,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })
})

describe('light (deload) bouts', () => {
  it('flags a bout below 70% of the weekly peak', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(6, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(true)
  })

  it('does not flag a bout at exactly 70% of the peak', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(7, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('does not flag a bout above 70% of the peak', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(8, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('does not flag a bout with no prior peak in the window', () => {
    const only = repBout(5, { completedAt: DAY })

    expect(isLightBout(only, [only])).toBe(false)
  })

  it('ignores a peak older than 7 days', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(5, { completedAt: 9 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('excludes a peak exactly 7 days earlier', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(5, { completedAt: 8 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('counts a peak just inside the 7-day window', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(5, { completedAt: 8 * DAY - 1 })

    expect(isLightBout(candidate, [peak, candidate])).toBe(true)
  })

  it('ignores peaks for other exercises', () => {
    const peak = repBout(10, {
      exerciseId: 'pullup',
      completedAt: DAY,
    })
    const candidate = repBout(5, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('ignores peaks at other levels', () => {
    const peak = repBout(10, { levelId: 'knee-pushup', completedAt: DAY })
    const candidate = repBout(5, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('ignores peaks of the other set kind', () => {
    const peak = bout({
      completedAt: DAY,
      sets: [{ kind: 'time', seconds: 20, rir: 1 }],
    })
    const candidate = repBout(5, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('flags hold bouts below 70% of the hold peak', () => {
    const peak = timeBout(20, { completedAt: DAY })
    const candidate = timeBout(13, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(true)
  })

  it('does not flag a hold at exactly 70% of the hold peak', () => {
    const peak = timeBout(20, { completedAt: DAY })
    const candidate = timeBout(14, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('judges a bout by its best set, not its weakest', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = bout({
      completedAt: 2 * DAY,
      sets: [
        { kind: 'reps', reps: 5, rir: 1 },
        { kind: 'reps', reps: 8, rir: 1 },
      ],
    })

    expect(isLightBout(candidate, [peak, candidate])).toBe(false)
  })

  it('flags a bout regardless of history order', () => {
    const peak = repBout(10, { completedAt: DAY })
    const candidate = repBout(6, { completedAt: 2 * DAY })

    expect(isLightBout(candidate, [candidate, peak])).toBe(true)
  })

  it('getLightBouts returns only the light bouts', () => {
    const bouts = [
      repBout(10, { completedAt: DAY }),
      repBout(8, { completedAt: 2 * DAY }),
      repBout(6, { completedAt: 3 * DAY }),
    ]

    expect(getLightBouts(bouts)).toEqual([bouts[2]])
  })
})

describe('light days', () => {
  it('flags a day whose best bout is below 70% of the peak', () => {
    const dayBouts = [
      repBout(5, { completedAt: 3 * DAY }),
      repBout(6, { completedAt: 3 * DAY + 3_600_000 }),
    ]
    const history = [...dayBouts, repBout(10, { completedAt: DAY })]

    expect(isLightDay(dayBouts, history)).toBe(true)
  })

  it('does not flag a day whose best bout is exactly 70% of the peak', () => {
    const dayBouts = [
      repBout(5, { completedAt: 3 * DAY }),
      repBout(7, { completedAt: 3 * DAY + 3_600_000 }),
    ]
    const history = [...dayBouts, repBout(10, { completedAt: DAY })]

    expect(isLightDay(dayBouts, history)).toBe(false)
  })

  it('judges the day by its best bout, not by any single bout', () => {
    // The second bout alone would be light against the prior peak,
    // but the day's best (8) is at/above 70% of that peak.
    const dayBouts = [
      repBout(8, { completedAt: 3 * DAY }),
      repBout(5, { completedAt: 3 * DAY + 3_600_000 }),
    ]
    const history = [...dayBouts, repBout(10, { completedAt: DAY })]

    expect(isLightDay(dayBouts, history)).toBe(false)
  })

  it('ignores a peak exactly 7 days before the day', () => {
    const dayBouts = [repBout(5, { completedAt: 8 * DAY })]
    const history = [...dayBouts, repBout(10, { completedAt: DAY })]

    expect(isLightDay(dayBouts, history)).toBe(false)
  })

  it('is not light for an empty day', () => {
    expect(isLightDay([], [repBout(10, { completedAt: DAY })])).toBe(false)
  })

  it('is light when one exercise is light even if another is not', () => {
    const dayBouts = [
      repBout(5, { completedAt: 3 * DAY }),
      repBout(8, { completedAt: 3 * DAY + 3_600_000, exerciseId: 'pullup' }),
    ]
    const history = [...dayBouts, repBout(10, { completedAt: DAY })]

    expect(isLightDay(dayBouts, history)).toBe(true)
  })
})

describe('light bouts ignored by progression', () => {
  it('falls back to the previous non-light bout when the latest is light', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(10, { completedAt: DAY }),
      repBout(6, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.target).toEqual({ kind: 'reps', minReps: 8, maxReps: 8 })
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.consecutiveMisses).toBe(0)
  })

  it('does not step down on light misses', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(10, { completedAt: DAY }),
      repBout(5, { completedAt: 2 * DAY }),
      repBout(4, { completedAt: 3 * DAY }),
    ])

    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.consecutiveMisses).toBe(0)
  })

  it('does not let a light bout break the two-day level-up gate', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(8, { completedAt: DAY }),
      repBout(5, { completedAt: 2 * DAY }),
      repBout(8, { completedAt: 3 * DAY }),
    ])

    expect(suggestion.levelId).toBe('archer-pushup')
    expect(suggestion.reason).toBe('level-up')
  })

  it('still repeats a miss that stays at or above 70% of the peak', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(6, { completedAt: DAY }),
      repBout(5, {
        completedAt: 2 * DAY,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })
})

describe('rep degradation across bouts of the same day', () => {
  const HOUR = 3_600_000

  it('uses the 80% threshold', () => {
    expect(DEGRADATION_THRESHOLD).toBe(0.8)
  })

  it('does not flag a first bout of the day', () => {
    const only = repBout(5, { completedAt: DAY })

    expect(isDegradedBout(only, [only])).toBe(false)
  })

  it('holds a later bout at exactly 80% of the earlier best', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const later = repBout(8, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('holds a later bout above 80% of the earlier best', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const later = repBout(9, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('holds a later bout that beats the earlier best', () => {
    const earlier = repBout(6, { completedAt: DAY })
    const later = repBout(10, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('flags a later bout below 80% of the earlier best', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const later = repBout(7, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(true)
  })

  it('compares against the best earlier bout, not the most recent one', () => {
    const bouts = [
      repBout(6, { completedAt: DAY }),
      repBout(10, { completedAt: DAY + 2 * HOUR }),
      repBout(7, { completedAt: DAY + 4 * HOUR }),
    ]

    // 7 beats the first bout, but falls below 80% of the best (10).
    expect(isDegradedBout(bouts[2] as ProgressionBout, bouts)).toBe(true)
  })

  it('judges a bout by its best set, not its weakest', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const holding = bout({
      completedAt: DAY + 3 * HOUR,
      sets: [
        { kind: 'reps', reps: 5, rir: 1 },
        { kind: 'reps', reps: 8, rir: 1 },
      ],
    })
    const degraded = bout({
      completedAt: DAY + 3 * HOUR,
      sets: [
        { kind: 'reps', reps: 5, rir: 1 },
        { kind: 'reps', reps: 7, rir: 1 },
      ],
    })

    expect(isDegradedBout(holding, [earlier, holding])).toBe(false)
    expect(isDegradedBout(degraded, [earlier, degraded])).toBe(true)
  })

  it('ignores earlier bouts of other exercises', () => {
    const earlier = repBout(10, {
      exerciseId: 'pullup',
      completedAt: DAY,
    })
    const later = repBout(5, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('ignores bouts from a previous day', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const later = repBout(5, { completedAt: 2 * DAY })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('ignores later bouts, even when history is unordered', () => {
    const later = repBout(5, { completedAt: DAY + 2 * HOUR })
    const future = repBout(10, { completedAt: DAY + 5 * HOUR })

    expect(isDegradedBout(later, [future, later])).toBe(false)
  })

  it('does not treat a bout at the same instant as an earlier baseline', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const sameInstant = repBout(5, { completedAt: DAY })

    expect(isDegradedBout(sameInstant, [earlier, sameInstant])).toBe(false)
  })

  it('ignores peaks of the other set kind', () => {
    const earlier = bout({
      completedAt: DAY,
      sets: [{ kind: 'time', seconds: 30, rir: 1 }],
    })
    const later = repBout(5, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('anchors on an earlier bout at another level of the same exercise', () => {
    const earlier = repBout(10, {
      levelId: 'knee-pushup',
      completedAt: DAY,
    })
    const later = repBout(7, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(true)
  })

  it('holds a hold at exactly 80% of the earlier hold', () => {
    const earlier = timeBout(20, { completedAt: DAY })
    const later = timeBout(16, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(false)
  })

  it('flags a hold below 80% of the earlier hold', () => {
    const earlier = timeBout(20, { completedAt: DAY })
    const later = timeBout(15, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [earlier, later])).toBe(true)
  })

  it('flags a bout regardless of history order', () => {
    const earlier = repBout(10, { completedAt: DAY })
    const later = repBout(7, { completedAt: DAY + 3 * HOUR })

    expect(isDegradedBout(later, [later, earlier])).toBe(true)
  })

  it('getDegradedBouts returns only the degraded bouts', () => {
    const bouts = [
      repBout(10, { completedAt: DAY }),
      repBout(9, { completedAt: DAY + HOUR }),
      repBout(7, { completedAt: DAY + 2 * HOUR }),
      repBout(8, { completedAt: DAY + 3 * HOUR }),
    ]

    // 9 (90%) and 8 (exactly 80%) hold; only the 7 degrades.
    expect(getDegradedBouts(bouts)).toEqual([bouts[2]])
  })
})

describe('degraded bouts treated as misses by progression', () => {
  const HOUR = 3_600_000

  it('repeats the snapshot target when a degraded bout still met its floor', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(10, { completedAt: DAY }),
      repBout(7, {
        completedAt: DAY + 3 * HOUR,
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      }),
    ])

    // 7 met the 6-rep floor, but it is below 80% of the 10 earlier
    // that day, so it is a miss, not an advance.
    expect(suggestion.levelId).toBe('pushup')
    expect(suggestion.target).toEqual({ kind: 'reps', minReps: 6, maxReps: 8 })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })

  it('holds at the top when the later bout stays at exactly 80%', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(10, { completedAt: DAY }),
      repBout(8, { completedAt: DAY + 3 * HOUR }),
    ])

    expect(suggestion.target).toEqual({ kind: 'reps', minReps: 8, maxReps: 8 })
    expect(suggestion.reason).toBe('at-top')
    expect(suggestion.consecutiveMisses).toBe(0)
  })

  it('steps down after two consecutive degraded bouts', () => {
    const suggestion = suggestNextBout(repExercise(), [
      repBout(10, { completedAt: DAY }),
      repBout(7, { completedAt: DAY + 2 * HOUR }),
      repBout(7, { completedAt: DAY + 4 * HOUR }),
    ])

    // Both 7s degrade against the 10 (and are exactly 70% of it,
    // so neither is light). Two degraded misses in a row step down.
    expect(suggestion.levelId).toBe('knee-pushup')
    expect(suggestion.target).toEqual({ kind: 'reps', minReps: 6, maxReps: 8 })
    expect(suggestion.reason).toBe('step-down')
    expect(suggestion.consecutiveMisses).toBe(2)
  })

  it('repeats the snapshot target when a degraded hold still met its floor', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(20, { completedAt: DAY }),
      timeBout(15, {
        completedAt: DAY + 3 * HOUR,
        target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
      }),
    ])

    expect(suggestion.levelId).toBe('front-lever')
    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 10,
      maxSeconds: 20,
    })
    expect(suggestion.reason).toBe('miss-repeat')
    expect(suggestion.consecutiveMisses).toBe(1)
  })

  it('advances a hold that stays at exactly 80%', () => {
    const suggestion = suggestNextBout(timeExercise(), [
      timeBout(20, { completedAt: DAY }),
      timeBout(16, { completedAt: DAY + 3 * HOUR }),
    ])

    expect(suggestion.target).toEqual({
      kind: 'time',
      minSeconds: 11,
      maxSeconds: 20,
    })
    expect(suggestion.reason).toBe('advance')
    expect(suggestion.consecutiveMisses).toBe(0)
  })
})

describe('recovery days', () => {
  it('keeps at most half the planned bouts, rounded up', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(recoveryBoutCount)).toEqual([
      0, 1, 1, 2, 2, 3, 3, 4,
    ])
  })

  it('keeps the first half of a day, in plan order', () => {
    const exercises = ['e1', 'e2', 'e3', 'e4', 'e5'].map((id) =>
      asExercise(repExercise(), id),
    )
    const recovery = generateRecoveryDay(planDay(exercises))

    expect(recovery.plannedBoutCount).toBe(5)
    expect(recovery.bouts.map((bout) => bout.exerciseId)).toEqual([
      'e1',
      'e2',
      'e3',
    ])
  })

  it('keeps one bout from a two-exercise day and one from a one-exercise day', () => {
    expect(
      generateRecoveryDay(planDay([repExercise(), timeExercise()])).bouts.map(
        (bout) => bout.exerciseId,
      ),
    ).toEqual(['pushup'])
    expect(generateRecoveryDay(planDay([repExercise()])).bouts).toHaveLength(1)
  })

  it('pitches each kept bout at its regression level', () => {
    const recovery = generateRecoveryDay(
      planDay([repExercise(), timeExercise(), loadedExercise()]),
    )

    expect(recovery.bouts).toEqual([
      {
        exerciseId: 'pushup',
        levelId: 'knee-pushup',
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
        workingSets: 2,
        rirTarget: 1,
        isRecovery: true,
        kind: 'recovery',
      },
      {
        exerciseId: 'front-lever',
        levelId: 'tucked-front-lever',
        target: { kind: 'time', minSeconds: 5, maxSeconds: 10 },
        workingSets: 2,
        rirTarget: 1,
        isRecovery: true,
        kind: 'recovery',
      },
    ])
  })

  it('drops added load on a recovery bout', () => {
    const recovery = generateRecoveryDay(
      planDay([loadedExercise(), repExercise()]),
    )

    expect(recovery.bouts[0]).toEqual({
      exerciseId: 'pullup',
      levelId: 'band-pullup',
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
      workingSets: 2,
      rirTarget: 1,
      isRecovery: true,
      kind: 'recovery',
    })
    // No addedLoad key: the exact shape above already proves it.
    expect(recovery.bouts[0]).not.toHaveProperty('addedLoad')
  })

  it('lowers the floor when there is no regression level', () => {
    const recovery = generateRecoveryDay(planDay([lowestLevelRepExercise()]))

    expect(recovery.bouts[0]?.levelId).toBe('knee-pushup')
    expect(recovery.bouts[0]?.target).toEqual({
      kind: 'reps',
      minReps: 4,
      maxReps: 8,
    })
  })

  it('lowers the hold floor at the lowest level', () => {
    const lowestTime = {
      ...timeExercise(),
      ladder: {
        ...timeExercise().ladder,
        currentLevelId: 'tucked-front-lever',
      },
    }
    const recovery = generateRecoveryDay(planDay([lowestTime]))

    expect(recovery.bouts[0]?.levelId).toBe('tucked-front-lever')
    expect(recovery.bouts[0]?.target).toEqual({
      kind: 'time',
      minSeconds: 3,
      maxSeconds: 10,
    })
  })

  it('flags the whole fill as recovery and keeps one set per bout', () => {
    const recovery = generateRecoveryDay(
      planDay([repExercise(), timeExercise()]),
    )

    expect(recovery.dayId).toBe('day-1')
    expect(recovery.isRecovery).toBe(true)
    expect(recovery.bouts.every((bout) => bout.workingSets === 2)).toBe(true)
    expect(recovery.bouts.every((bout) => bout.isRecovery)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Per-muscle-group progress and advisory volume review — task 3.7
// ---------------------------------------------------------------------------

/** Flat (non-improving) weekly bouts for push-up, starting at `start`. */
function flatPushups(
  reps: number,
  weeks: number,
  start = DAY,
): ProgressionBout[] {
  return Array.from({ length: weeks }, (_, index) =>
    repBout(reps, { completedAt: start + index * 7 * DAY }),
  )
}

function stalledChestAdvisory(): VolumeAdvisory {
  const advisory = volumeAdvisoryForMuscleGroup(
    [repExercise()],
    flatPushups(6, 9),
    'chest',
    DAY + 8 * 7 * DAY,
  )
  if (advisory === null) throw new Error('expected a stalled advisory')
  return advisory
}

function twoDayProgram(): WorkoutProgram {
  return {
    id: 'test-program',
    name: 'Test Program',
    volumeTier: 'middle',
    trainingDaysPerWeek: 6,
    restDaysPerWeek: 1,
    days: [
      {
        id: 'day-a',
        name: 'Day A',
        exercises: [repExercise(), timeExercise()],
      },
      { id: 'day-b', name: 'Day B', exercises: [loadedExercise()] },
    ],
  }
}

describe('volume review window configuration', () => {
  it('defaults to 8 weeks within the 8–12 range', () => {
    expect(DEFAULT_VOLUME_REVIEW_WEEKS).toBe(8)
    expect(VOLUME_REVIEW_WEEK_RANGE).toEqual({ min: 8, max: 12 })
  })

  it('accepts only integer windows in 8–12', () => {
    expect(
      [7, 8, 12, 13, 8.5, Number.NaN].map(isValidVolumeReviewWeeks),
    ).toEqual([false, true, true, false, false, false])
  })

  it('throws for an out-of-range window', () => {
    expect(() =>
      trackMuscleGroupProgress([repExercise()], [], 'chest', DAY, 7),
    ).toThrow(RangeError)
    expect(() =>
      reviewMuscleGroupProgress([repExercise()], [], DAY, 13),
    ).toThrow(RangeError)
  })

  it('honours a 12-week window instead of the 8-week default', () => {
    const bouts = flatPushups(6, 3)

    expect(
      trackMuscleGroupProgress(
        [repExercise()],
        bouts,
        'chest',
        DAY + 9 * 7 * DAY,
        12,
      ).status,
    ).toBe('tracking')
    expect(
      trackMuscleGroupProgress(
        [repExercise()],
        bouts,
        'chest',
        DAY + 12 * 7 * DAY,
        12,
      ).status,
    ).toBe('stalled')
  })
})

describe('stalled muscle groups', () => {
  it('flags a group with eight weeks of flat bouts as stalled', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      flatPushups(6, 9),
      'chest',
      DAY + 8 * 7 * DAY,
    )

    expect(progress.status).toBe('stalled')
    expect(progress.advisoryDue).toBe(true)
    expect(progress.boutCount).toBe(9)
    expect(progress.lastImprovementAt).toBe(DAY)
    expect(progress.weeksSinceLastImprovement).toBe(8)
    expect(progress.improvements).toEqual([])
    expect(progress.exerciseIds).toEqual(['pushup'])
  })

  it('fires at exactly eight weeks, not one millisecond earlier', () => {
    const bouts = [
      repBout(6, { completedAt: DAY }),
      repBout(6, { completedAt: DAY + 7 * DAY }),
    ]

    expect(
      trackMuscleGroupProgress(
        [repExercise()],
        bouts,
        'chest',
        DAY + 56 * DAY - 1,
      ).status,
    ).toBe('tracking')
    expect(
      trackMuscleGroupProgress([repExercise()], bouts, 'chest', DAY + 56 * DAY)
        .status,
    ).toBe('stalled')
  })

  it('produces a Middle advisory to move to Complete', () => {
    const advisory = stalledChestAdvisory()

    expect(advisory.muscleGroup).toBe('chest')
    expect(advisory.windowWeeks).toBe(8)
    expect(advisory.weeksWithoutImprovement).toBe(8)
    expect(advisory.lastImprovementAt).toBe(DAY)
    expect(advisory.tier).toBe('middle')
    expect(advisory.options).toEqual(['move-to-complete'])
    expect(advisory.requiresConfirmation).toBe(true)
  })

  it('produces a Complete advisory to review exercise selection', () => {
    const advisory = volumeAdvisoryForMuscleGroup(
      [repExercise()],
      flatPushups(6, 9),
      'chest',
      DAY + 8 * 7 * DAY,
      undefined,
      'complete',
    )
    expect(advisory?.tier).toBe('complete')
    expect(advisory?.options).toEqual(['review-exercise-selection'])
  })

  it('does not treat a repeated best as an improvement', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      flatPushups(8, 3),
      'chest',
      DAY + 7 * DAY,
    )

    expect(progress.improvements).toEqual([])
    expect(progress.lastImprovementAt).toBe(DAY)
    expect(progress.status).toBe('tracking')
  })

  it('is unaffected by bouts supplied out of order', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [...flatPushups(6, 9)].reverse(),
      'chest',
      DAY + 8 * 7 * DAY,
    )

    expect(progress.status).toBe('stalled')
    expect(progress.lastImprovementAt).toBe(DAY)
  })
})

describe('progressing muscle groups', () => {
  it('reports a rep improvement and resets the stall clock', () => {
    const bouts = [
      repBout(6, { completedAt: DAY }),
      repBout(6, { completedAt: DAY + 7 * DAY }),
      repBout(7, { completedAt: DAY + 14 * DAY }),
    ]
    // Seven weeks after the improvement, though eight-plus weeks
    // after the baseline: still progressing, not stalled.
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [...bouts, ...flatPushups(7, 5, DAY + 21 * DAY).slice(1)],
      'chest',
      DAY + 14 * DAY + 7 * 7 * DAY,
    )

    expect(progress.status).toBe('progressing')
    expect(progress.advisoryDue).toBe(false)
    expect(progress.lastImprovementAt).toBe(DAY + 14 * DAY)
    expect(progress.improvements).toEqual([
      {
        kind: 'reps',
        exerciseId: 'pushup',
        completedAt: DAY + 14 * DAY,
        levelId: 'pushup',
        previousBest: 6,
        newBest: 7,
      },
    ])
    expect(buildVolumeAdvisory(progress)).toBeNull()
  })

  it('reports a hold-time improvement', () => {
    const progress = trackMuscleGroupProgress(
      [timeExercise()],
      [
        timeBout(10, { completedAt: DAY }),
        timeBout(12, { completedAt: DAY + 7 * DAY }),
      ],
      'core',
      DAY + 14 * DAY,
    )

    expect(progress.status).toBe('progressing')
    expect(progress.improvements[0]).toMatchObject({
      kind: 'time',
      exerciseId: 'front-lever',
      previousBest: 10,
      newBest: 12,
    })
  })

  it('reports a level-up as improvement even though the range resets', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [
        repBout(6, { completedAt: DAY, levelId: 'pushup' }),
        repBout(6, { completedAt: DAY + 7 * DAY, levelId: 'archer-pushup' }),
      ],
      'chest',
      DAY + 14 * DAY,
    )

    expect(progress.status).toBe('progressing')
    expect(progress.improvements[0]).toMatchObject({
      kind: 'level',
      previousLevelId: 'pushup',
      newLevelId: 'archer-pushup',
    })
  })

  it('reports a heavier added load at the same reps as improvement', () => {
    const progress = trackMuscleGroupProgress(
      [loadedExercise()],
      [
        weightedBout(6, 10, { completedAt: DAY }),
        weightedBout(6, 12.5, { completedAt: DAY + 7 * DAY }),
      ],
      'back',
      DAY + 14 * DAY,
    )

    expect(progress.status).toBe('progressing')
    expect(progress.improvements[0]).toMatchObject({
      kind: 'added-load',
      unit: 'kg',
      previousBest: 10,
      newBest: 12.5,
    })
  })

  it('does not compare added loads across units', () => {
    const progress = trackMuscleGroupProgress(
      [loadedExercise()],
      [
        weightedBout(6, 10, { completedAt: DAY }),
        weightedBout(6, 10, { completedAt: DAY + 7 * DAY, unit: 'lbs' }),
      ],
      'back',
      DAY + 14 * DAY,
    )

    expect(progress.improvements).toEqual([])
    expect(progress.status).toBe('tracking')
  })

  it('lets progress on any exercise targeting the group reset its clock', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise(), timeExercise()],
      [
        repBout(6, { completedAt: DAY }),
        repBout(6, { completedAt: DAY + 7 * DAY }),
        timeBout(10, { completedAt: DAY }),
        timeBout(12, { completedAt: DAY + 7 * DAY }),
      ],
      'shoulders',
      DAY + 14 * DAY,
    )

    expect(progress.status).toBe('progressing')
    expect(progress.exerciseIds).toEqual(['pushup', 'front-lever'])
    expect(progress.improvements).toHaveLength(1)
  })
})

describe('insufficient and missing history', () => {
  it('reports no-history with no bouts and no advisory', () => {
    const progress = trackMuscleGroupProgress([repExercise()], [], 'chest', DAY)

    expect(progress).toMatchObject({
      status: 'no-history',
      boutCount: 0,
      firstBoutAt: null,
      lastImprovementAt: null,
      advisoryDue: false,
    })
    expect(
      volumeAdvisoryForMuscleGroup([repExercise()], [], 'chest', DAY),
    ).toBeNull()
  })

  it('does not advise on a single bout, however old', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [repBout(6, { completedAt: DAY })],
      'chest',
      DAY + 12 * 7 * DAY,
    )

    expect(progress.status).toBe('insufficient-history')
    expect(progress.advisoryDue).toBe(false)
  })

  it('ignores bouts for unknown exercises', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [repBout(6, { completedAt: DAY, exerciseId: 'unknown' })],
      'chest',
      DAY + 9 * 7 * DAY,
    )

    expect(progress.status).toBe('no-history')
  })

  it('ignores future bouts relative to the reference time', () => {
    const progress = trackMuscleGroupProgress(
      [repExercise()],
      [
        repBout(6, { completedAt: DAY }),
        repBout(8, { completedAt: DAY + 14 * DAY }),
      ],
      'chest',
      DAY + 7 * DAY,
    )

    expect(progress.boutCount).toBe(1)
    expect(progress.status).toBe('insufficient-history')
  })

  it('tracks no groups when the plan has no exercises', () => {
    expect(trackAllMuscleGroupsProgress([], [repBout(6)], DAY)).toEqual([])
  })
})

describe('reviewMuscleGroupProgress', () => {
  it('lists groups in first-appearance order and advises only stalled ones', () => {
    const review = reviewMuscleGroupProgress(
      [repExercise(), timeExercise()],
      [
        ...flatPushups(6, 9),
        timeBout(10, { completedAt: DAY }),
        timeBout(12, { completedAt: DAY + 7 * DAY }),
      ],
      DAY + 8 * 7 * DAY,
    )

    expect(review.groups.map((group) => group.muscleGroup)).toEqual([
      'chest',
      'shoulders',
      'triceps',
      'back',
      'core',
    ])
    expect(review.windowWeeks).toBe(8)
    // Push-up alone targets chest and triceps (both stalled);
    // front-lever progress rescues back, core, and shoulders.
    expect(review.advisories.map((advisory) => advisory.muscleGroup)).toEqual([
      'chest',
      'triceps',
    ])
    expect(
      review.groups.find((group) => group.muscleGroup === 'back')?.status,
    ).toBe('progressing')
  })

  it('does not mutate the bouts or exercises it reviews', () => {
    const exercises = [repExercise()]
    const bouts = flatPushups(6, 9)
    const before = JSON.stringify({ exercises, bouts })

    reviewMuscleGroupProgress(exercises, bouts, DAY + 8 * 7 * DAY)

    expect(JSON.stringify({ exercises, bouts })).toBe(before)
  })
})

describe('applyVolumeAdvisory confirmation gate', () => {
  it('returns the same program reference without confirmation', () => {
    const program = twoDayProgram()
    const advisory = stalledChestAdvisory()

    expect(
      applyVolumeAdvisory(program, advisory, 'move-to-complete', false, {
        ...program,
        id: 'complete-program',
        volumeTier: 'complete',
      }),
    ).toBe(program)
  })

  it('moves to the supplied Complete program only after confirmation', () => {
    const program = twoDayProgram()
    const complete: WorkoutProgram = {
      ...program,
      id: 'complete-program',
      volumeTier: 'complete',
    }
    const applied = applyVolumeAdvisory(
      program,
      stalledChestAdvisory(),
      'move-to-complete',
      true,
      complete,
    )
    expect(applied).toBe(complete)
    expect(applied.volumeTier).toBe('complete')
    // The original plan is untouched.
    expect(program.volumeTier).toBe('middle')
  })

  it('does nothing for move-to-complete without a supplied Complete program', () => {
    const program = twoDayProgram()
    expect(
      applyVolumeAdvisory(program, stalledChestAdvisory(), 'move-to-complete', true),
    ).toBe(program)
  })

  it('review-exercise-selection never changes the program, even when confirmed', () => {
    const program = twoDayProgram()
    const advisory = volumeAdvisoryForMuscleGroup(
      [repExercise()],
      flatPushups(6, 9),
      'chest',
      DAY + 8 * 7 * DAY,
      undefined,
      'complete',
    )
    if (advisory === null) throw new Error('expected a Complete advisory')
    expect(
      applyVolumeAdvisory(
        program,
        advisory,
        'review-exercise-selection',
        true,
      ),
    ).toBe(program)
  })
})

describe('pull-up ladder from the seed program', () => {
  it('starts from the chair-assisted plan default and steps down after two misses', async () => {
    const { exercisesById } = await import('./seedProgram')
    const { middleProgram } = await import('./seedProgram')
    const pullup = exercisesById(middleProgram).get('pullup')
    if (pullup === undefined) throw new Error('pullup missing')
    expect(pullup.ladder.currentLevelId).toBe('chair-assisted-pullup')

    const noHistory = suggestNextBout(pullup, [])
    expect(noHistory.levelId).toBe('chair-assisted-pullup')
    expect(noHistory.workingSets).toBe(2)
    expect(noHistory.target).toEqual({ kind: 'reps', minReps: 6, maxReps: 8 })

    // Two misses below the 6-rep floor step down to scapular pull.
    const misses: ProgressionBout[] = [
      {
        exerciseId: 'pullup',
        levelId: 'chair-assisted-pullup',
        completedAt: DAY,
        sets: [{ kind: 'reps', reps: 4, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      },
      {
        exerciseId: 'pullup',
        levelId: 'chair-assisted-pullup',
        completedAt: DAY + 7 * DAY,
        sets: [{ kind: 'reps', reps: 5, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      },
    ]
    const steppedDown = suggestNextBout(pullup, misses)
    expect(steppedDown.reason).toBe('step-down')
    expect(steppedDown.levelId).toBe('scapular-pull')
    expect(steppedDown.target.kind).toBe('time')
  })

  it('steps up to negative pull-ups after two days at the chair-assisted top, using the 3-5 target', async () => {
    const { exercisesById, middleProgram } = await import('./seedProgram')
    const pullup = exercisesById(middleProgram).get('pullup')
    if (pullup === undefined) throw new Error('pullup missing')
    const tops: ProgressionBout[] = [
      {
        exerciseId: 'pullup',
        levelId: 'chair-assisted-pullup',
        completedAt: DAY,
        sets: [{ kind: 'reps', reps: 8, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      },
      {
        exerciseId: 'pullup',
        levelId: 'chair-assisted-pullup',
        completedAt: DAY + 7 * DAY,
        sets: [{ kind: 'reps', reps: 8, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      },
    ]
    const steppedUp = suggestNextBout(pullup, tops)
    expect(steppedUp.reason).toBe('level-up')
    expect(steppedUp.levelId).toBe('negative-pullup')
    expect(steppedUp.target).toEqual({ kind: 'reps', minReps: 3, maxReps: 5 })

    // A negative-pull-up bout is judged against its own 3-5 range,
    // not the 6-8 default: 3 reps meets the floor.
    const negative: ProgressionBout[] = [
      {
        exerciseId: 'pullup',
        levelId: 'negative-pullup',
        completedAt: DAY,
        sets: [{ kind: 'reps', reps: 3, rir: 1 }],
        target: { kind: 'reps', minReps: 3, maxReps: 5 },
      },
    ]
    const next = suggestNextBout(pullup, negative, 'negative-pullup')
    expect(next.reason).toBe('advance')
    expect(next.target).toEqual({ kind: 'reps', minReps: 4, maxReps: 5 })
  })
})
