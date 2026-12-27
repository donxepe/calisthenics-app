import { describe, expect, it } from 'vitest'
import {
  assessDay,
  currentLevel,
  isDefaultRepRange,
  progressionLevel,
  regressionLevel,
  resolveWarmUpSets,
  validateProgram,
  type PlanDay,
  type PlanExercise,
} from './plans'
import {
  boutCountsByExercise,
  countWeeklyBouts,
  exercisesById,
  hamstringGluteCount,
  isLowerBodyExercise,
  quadFocusedCount,
  seedProgram,
  seedProgramDays,
  seedProgramForActivity,
  seedProgramForProfile,
} from './seedProgram'

const allExercises = (): PlanExercise[] =>
  seedProgramDays.flatMap((day) => day.exercises)

describe('seed program', () => {
  it('validates as a whole program with no flagged exercises', () => {
    const result = validateProgram(seedProgram)
    expect(result.isValid).toBe(true)
    expect(result.program).not.toBeNull()
    expect(result.flaggedExercises).toEqual([])
    expect(result.issues).toEqual([])
  })

  it('has three daily micro-bout templates', () => {
    expect(seedProgramDays.map((day) => day.id)).toEqual([
      'day-a',
      'day-b',
      'day-c',
    ])
    expect(seedProgramDays).toHaveLength(3)
    for (const day of seedProgramDays) {
      expect(day.exercises.length).toBeGreaterThanOrEqual(5)
    }
  })

  it('shows every exercise with levels, movement type, cue, target, and warm-up sets', () => {
    for (const day of seedProgramDays) {
      for (const exercise of day.exercises) {
        // Level / ladder: at least three levels, current level in the
        // middle so a regression and a progression both exist.
        expect(exercise.ladder.levels.length).toBeGreaterThanOrEqual(3)
        expect(regressionLevel(exercise)).not.toBeNull()
        expect(progressionLevel(exercise)).not.toBeNull()
        expect(currentLevel(exercise).id).toBe(exercise.ladder.currentLevelId)
        for (const level of exercise.ladder.levels) {
          expect(level.cue.trim().length).toBeGreaterThan(0)
          expect(level.rirTarget).toBe(1)
        }

        // Classification.
        expect(['multi-joint', 'isolation']).toContain(exercise.movementType)
        expect(exercise.muscleTargets.length).toBeGreaterThan(0)

        // Target: rep levels are always 6-8, isometric levels are times.
        for (const level of exercise.ladder.levels) {
          if (level.target.kind === 'reps') {
            expect(level.target).toEqual({
              kind: 'reps',
              minReps: 6,
              maxReps: 8,
            })
          } else {
            expect(level.target.minSeconds).toBeLessThanOrEqual(
              level.target.maxSeconds,
            )
          }
        }
        expect(
          isDefaultRepRange(currentLevel(exercise).target) ||
            currentLevel(exercise).target.kind === 'time',
        ).toBe(true)

        // Warm-up sets are shown for every exercise (never already-warm).
        expect(exercise.warmUp.sets.length).toBeGreaterThan(0)
        expect(resolveWarmUpSets(exercise)).toEqual(exercise.warmUp.sets)

        // One working set per bout.
        expect(exercise.workingSets).toBe(1)
      }
    }
  })

  it('puts current rep-based exercises at 6-8 reps and RIR 1, and isometric ones on hold times', () => {
    const byId = exercisesById(seedProgram)
    const repIds = [
      'pullup',
      'dip',
      'pushup',
      'bodyweight-squat',
      'split-squat',
      'hip-hinge',
      'hanging-leg-raise',
      'calf-raise',
    ]
    for (const id of repIds) {
      const level = currentLevel(byId.get(id) as PlanExercise)
      expect(level.target).toEqual({ kind: 'reps', minReps: 6, maxReps: 8 })
      expect(level.rirTarget).toBe(1)
    }
    for (const id of ['front-lever', 'dead-hang']) {
      expect(currentLevel(byId.get(id) as PlanExercise).target.kind).toBe(
        'time',
      )
    }
  })

  it('doses each exercise at 2-3 bouts per week, one bout per day', () => {
    const counts = boutCountsByExercise(seedProgram)
    expect(Object.keys(counts)).toHaveLength(10)
    for (const [exerciseId, count] of Object.entries(counts)) {
      expect(count).toBeGreaterThanOrEqual(2)
      expect(count).toBeLessThanOrEqual(3)
      expect(countWeeklyBouts(seedProgram, exerciseId)).toBe(count)
    }
    // The anchor pull is the 3-bout-per-week exercise; the rest sit on two days.
    expect(counts['pullup']).toBe(3)
    expect(counts['dip']).toBe(2)

    for (const day of seedProgramDays) {
      const ids = day.exercises.map((exercise) => exercise.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const exercise of day.exercises) {
        expect(exercise.weeklyBouts.min).toBeLessThanOrEqual(
          counts[exercise.id] as number,
        )
        expect(exercise.weeklyBouts.max).toBeGreaterThanOrEqual(
          counts[exercise.id] as number,
        )
      }
    }
  })

  it('leads every day with more multi-joint than isolation exercises, compounds first', () => {
    for (const day of seedProgramDays) {
      const assessment = assessDay(day)
      expect(assessment.multiJointCount).toBeGreaterThan(
        assessment.isolationCount,
      )
      expect(assessment.compoundBias).toBe(true)
      expect(assessment.compoundFirst).toBe(true)
      expect(assessment.gapFillViolations).toEqual([])

      const firstIsolation = day.exercises.findIndex(
        (exercise) => exercise.movementType === 'isolation',
      )
      const before =
        firstIsolation === -1
          ? day.exercises
          : day.exercises.slice(0, firstIsolation)
      expect(
        before.every((exercise) => exercise.movementType === 'multi-joint'),
      ).toBe(true)
    }
  })

  it('uses isolations only to fill gaps the day multi-joint exercises do not cover', () => {
    for (const day of seedProgramDays) {
      const multiJointMuscles = new Set(
        day.exercises
          .filter((exercise) => exercise.movementType === 'multi-joint')
          .flatMap((exercise) => exercise.muscleTargets),
      )
      for (const exercise of day.exercises.filter(
        (e) => e.movementType === 'isolation',
      )) {
        expect(exercise.isolation).toBeDefined()
        expect(exercise.isolation?.fillsMuscleGroups.length).toBeGreaterThan(0)
        for (const filled of exercise.isolation?.fillsMuscleGroups ?? []) {
          expect(multiJointMuscles.has(filled)).toBe(false)
        }
      }
    }
  })
})

describe('profile activity variants', () => {
  const firstMultiJointLowerBodyIndex = (day: PlanDay): number =>
    day.exercises.findIndex(
      (exercise) =>
        exercise.movementType === 'multi-joint' &&
        isLowerBodyExercise(exercise),
    )

  it('returns the base program for normal and for an unset setting', () => {
    expect(seedProgramForActivity('normal')).toBe(seedProgram)
    expect(seedProgramForActivity(undefined)).toBe(seedProgram)
    expect(seedProgramForProfile({})).toBe(seedProgram)
    expect(seedProgramForProfile({ externalLowerBodyActivity: 'normal' })).toBe(
      seedProgram,
    )
  })

  it('rejects an invalid activity instead of picking a variant', () => {
    expect(() => seedProgramForActivity('extreme' as never)).toThrow(RangeError)
    expect(() =>
      seedProgramForProfile({ externalLowerBodyActivity: 'High' as never }),
    ).toThrow(RangeError)
  })

  it('low keeps every exercise and day, but moves lower-body work earlier', () => {
    const program = seedProgramForActivity('low')
    expect(program.id).toBe('seed-program-low')
    expect(validateProgram(program).isValid).toBe(true)
    expect(program.days.map((day) => day.id)).toEqual(
      seedProgramDays.map((day) => day.id),
    )
    for (let index = 0; index < program.days.length; index += 1) {
      const variantDay = program.days[index]
      const baseDay = seedProgramDays[index]
      expect(variantDay).toBeDefined()
      expect(baseDay).toBeDefined()
      if (variantDay === undefined || baseDay === undefined) continue
      // Same exercises, only reordered: no dose change for 'low'.
      expect(
        variantDay.exercises.map((exercise) => exercise.id).sort(),
      ).toEqual(baseDay.exercises.map((exercise) => exercise.id).sort())
      expect(variantDay.exercises).toHaveLength(baseDay.exercises.length)
      // Earlier than the base day, and inside the multi-joint block.
      expect(firstMultiJointLowerBodyIndex(variantDay)).toBeLessThan(
        firstMultiJointLowerBodyIndex(baseDay),
      )
      expect(firstMultiJointLowerBodyIndex(variantDay)).toBeLessThanOrEqual(1)
      expect(assessDay(variantDay).compoundFirst).toBe(true)
      expect(assessDay(variantDay).compoundBias).toBe(true)
    }
  })

  it('high caps quad-focused bouts at one per day and keeps a hamstring/glute bout', () => {
    const program = seedProgramForActivity('high')
    expect(program.id).toBe('seed-program-high')
    expect(validateProgram(program).isValid).toBe(true)
    expect(program.days.map((day) => day.id)).toEqual(
      seedProgramDays.map((day) => day.id),
    )
    for (const day of program.days) {
      expect(quadFocusedCount(day)).toBeLessThanOrEqual(1)
      expect(hamstringGluteCount(day)).toBeGreaterThanOrEqual(1)
      // Replacing a surplus quad bout keeps the day's length and order.
      const baseDay = seedProgramDays.find(
        (candidate) => candidate.id === day.id,
      )
      expect(baseDay).toBeDefined()
      expect(day.exercises).toHaveLength(baseDay?.exercises.length)
      expect(assessDay(day).compoundFirst).toBe(true)
      expect(assessDay(day).compoundBias).toBe(true)
    }
    // Day B is the day that had two quad-focused bouts: the surplus
    // split squat is swapped for a hip hinge instead.
    const dayB = program.days.find((day) => day.id === 'day-b')
    const dayBIds = dayB?.exercises.map((exercise) => exercise.id) ?? []
    expect(dayBIds).not.toContain('split-squat')
    expect(dayBIds).toContain('hip-hinge')
    expect(dayBIds).toContain('bodyweight-squat')
  })

  it('derives the variant from the profile activity, not its name or id', () => {
    expect(
      seedProgramForProfile({ externalLowerBodyActivity: 'high' }).id,
    ).toBe('seed-program-high')
    expect(seedProgramForProfile({ externalLowerBodyActivity: 'low' }).id).toBe(
      'seed-program-low',
    )
  })
})

describe('seed program warm-ups', () => {
  it('has at least one tapered warm-up per day, stepping intensity up', () => {
    for (const day of seedProgramDays) {
      const tapered = day.exercises.filter(
        (exercise) => exercise.warmUp.policy === 'tapered',
      )
      expect(tapered.length).toBeGreaterThanOrEqual(1)
      for (const exercise of allExercises()) {
        if (exercise.warmUp.policy !== 'tapered') continue
        const ranks = exercise.warmUp.sets.map((set) =>
          set.intensity === 'light' ? 0 : set.intensity === 'moderate' ? 1 : 2,
        )
        expect(
          ranks.every((rank, index) => index === 0 || rank > ranks[index - 1]),
        ).toBe(true)
      }
    }
  })
})
