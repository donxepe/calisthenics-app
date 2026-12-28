import { describe, expect, it } from 'vitest'
import {
  assessDay,
  currentLevel,
  isDefaultRepRange,
  progressionLevel,
  programWeeklyBouts,
  programWeeklyWorkingSets,
  regressionLevel,
  resolveWarmUpSets,
  validateProgram,
  type PlanExercise,
  type VolumeTier,
} from './plans'
import {
  EQUIPMENT_SUMMARY,
  HYPERTROPHY_POOL,
  LEGACY_DAY_NAMES,
  LEGACY_EXERCISE_NAMES,
  OPTIONAL_SKILL_EXERCISES,
  PROGRAM_EQUIPMENT,
  boutCountsByExercise,
  completeProgram,
  countWeeklyBouts,
  exercisesById,
  hamstringGluteCount,
  isLowerBodyExercise,
  middleProgram,
  quadFocusedCount,
  seedProgram,
  seedProgramDays,
  seedProgramForActivity,
  seedProgramForProfile,
  tierProgram,
} from './seedProgram'

const POOL_IDS = [
  'pullup',
  'table-row',
  'dip',
  'pushup',
  'pike-pushup',
  'bodyweight-squat',
  'split-squat',
  'hip-hinge',
  'hanging-leg-raise',
  'calf-raise',
  'dead-hang',
  'shoulder-health',
]

describe('tier programs', () => {
  it('Middle validates with six training days, one rest day, 24 bouts and 48 sets', () => {
    const result = validateProgram(middleProgram)
    expect(result.isValid).toBe(true)
    expect(result.flaggedExercises).toEqual([])
    expect(middleProgram.volumeTier).toBe('middle')
    expect(middleProgram.trainingDaysPerWeek).toBe(6)
    expect(middleProgram.restDaysPerWeek).toBe(1)
    expect(middleProgram.days).toHaveLength(6)
    for (const day of middleProgram.days) {
      expect(day.exercises).toHaveLength(4)
    }
    expect(programWeeklyBouts(middleProgram)).toBe(24)
    expect(programWeeklyWorkingSets(middleProgram)).toBe(48)
    expect(seedProgram).toBe(middleProgram)
    expect(seedProgramDays).toBe(middleProgram.days)
  })

  it('Complete validates with six training days, one rest day, 36 bouts and 72 sets', () => {
    expect(validateProgram(completeProgram).isValid).toBe(true)
    expect(completeProgram.volumeTier).toBe('complete')
    expect(completeProgram.days).toHaveLength(6)
    for (const day of completeProgram.days) {
      expect(day.exercises).toHaveLength(6)
    }
    expect(programWeeklyBouts(completeProgram)).toBe(36)
    expect(programWeeklyWorkingSets(completeProgram)).toBe(72)
    expect(tierProgram('complete')).toBe(completeProgram)
    expect(tierProgram('middle')).toBe(middleProgram)
  })

  it('Middle schedules every pool exercise twice, Complete three times', () => {
    expect(boutCountsByExercise(middleProgram)).toEqual(
      Object.fromEntries(POOL_IDS.map((id) => [id, 2])),
    )
    expect(boutCountsByExercise(completeProgram)).toEqual(
      Object.fromEntries(POOL_IDS.map((id) => [id, 3])),
    )
    for (const id of POOL_IDS) {
      expect(countWeeklyBouts(middleProgram, id)).toBe(2)
      expect(countWeeklyBouts(completeProgram, id)).toBe(3)
    }
    const middleById = exercisesById(middleProgram)
    for (const exercise of middleById.values()) {
      expect(exercise.weeklyBouts).toEqual({ min: 2, max: 2 })
      expect(exercise.workingSets).toBe(2)
    }
    for (const exercise of exercisesById(completeProgram).values()) {
      expect(exercise.weeklyBouts).toEqual({ min: 3, max: 3 })
      expect(exercise.workingSets).toBe(2)
    }
  })

  it('leads every day with more multi-joint than isolation exercises, compounds first', () => {
    for (const program of [middleProgram, completeProgram]) {
      for (const day of program.days) {
        const assessment = assessDay(day)
        expect(assessment.multiJointCount).toBeGreaterThan(
          assessment.isolationCount,
        )
        expect(assessment.compoundBias).toBe(true)
        expect(assessment.compoundFirst).toBe(true)
        expect(assessment.gapFillViolations).toEqual([])
      }
    }
  })
})

describe('12-exercise movement pool', () => {
  it('has exactly the 12 hypertrophy exercises and front lever as optional skill', () => {
    expect(HYPERTROPHY_POOL.map((exercise) => exercise.id)).toEqual(POOL_IDS)
    expect(HYPERTROPHY_POOL).toHaveLength(12)
    expect(OPTIONAL_SKILL_EXERCISES.map((exercise) => exercise.id)).toEqual([
      'front-lever',
    ])
    // Front lever is in neither tier program.
    expect(boutCountsByExercise(middleProgram)['front-lever']).toBeUndefined()
    expect(boutCountsByExercise(completeProgram)['front-lever']).toBeUndefined()
  })

  it('records required, optional, and no-band equipment assumptions', () => {
    expect(PROGRAM_EQUIPMENT.required).toEqual([
      'Pull-up bar',
      'Low table',
      'Floor space',
    ])
    expect(PROGRAM_EQUIPMENT.optional).toEqual(['Rings'])
    expect(PROGRAM_EQUIPMENT.notRequired).toEqual(['Resistance band'])
    expect(EQUIPMENT_SUMMARY).toContain('Pull-up bar (required)')
    expect(EQUIPMENT_SUMMARY).toContain('Low table (required)')
    expect(EQUIPMENT_SUMMARY).toContain('Floor space (required)')
    expect(EQUIPMENT_SUMMARY).toContain('Rings (optional)')
    expect(EQUIPMENT_SUMMARY).toContain('Resistance band (not required)')
  })

  it('gives every pool exercise a ladder with regression and progression around the current level', () => {
    for (const exercise of HYPERTROPHY_POOL) {
      expect(exercise.ladder.levels.length).toBeGreaterThanOrEqual(3)
      expect(regressionLevel(exercise)).not.toBeNull()
      expect(progressionLevel(exercise)).not.toBeNull()
      expect(currentLevel(exercise).id).toBe(exercise.ladder.currentLevelId)
      for (const level of exercise.ladder.levels) {
        expect(level.cue.trim().length).toBeGreaterThan(0)
        expect(level.rirTarget).toBe(1)
      }
      expect(resolveWarmUpSets(exercise).length).toBeGreaterThanOrEqual(0)
      expect(exercise.workingSets).toBe(2)
    }
  })

  it('uses 6-8 rep defaults except the negative pull-up 3-5 exception and hold-time levels', () => {
    for (const exercise of HYPERTROPHY_POOL) {
      for (const level of exercise.ladder.levels) {
        if (level.target.kind === 'reps' && level.id !== 'negative-pullup') {
          expect(level.target).toEqual({
            kind: 'reps',
            minReps: 6,
            maxReps: 8,
          })
        }
        if (level.target.kind === 'time') {
          expect(level.target.minSeconds).toBeLessThanOrEqual(
            level.target.maxSeconds,
          )
        }
      }
    }
    expect(
      isDefaultRepRange(
        currentLevel(
          exercisesById(middleProgram).get('dip') as PlanExercise,
        ).target,
      ),
    ).toBe(true)
  })
})

describe('pull-up ladder', () => {
  it('runs dead hang → scapular → chair-assisted → negative → pull-up → weighted', () => {
    const pullup = exercisesById(middleProgram).get('pullup') as PlanExercise
    expect(pullup.ladder.levels.map((level) => level.id)).toEqual([
      'dead-hang',
      'scapular-pull',
      'chair-assisted-pullup',
      'negative-pullup',
      'pullup',
      'weighted-pullup',
    ])
    expect(pullup.ladder.currentLevelId).toBe('chair-assisted-pullup')
    expect(currentLevel(pullup).name).toBe('Chair-Assisted Pull-Up')
  })

  it('makes negative pull-ups 3-5 reps with a slow-lowering cue', () => {
    const pullup = exercisesById(middleProgram).get('pullup') as PlanExercise
    const negative = pullup.ladder.levels.find(
      (level) => level.id === 'negative-pullup',
    )
    expect(negative?.target).toEqual({ kind: 'reps', minReps: 3, maxReps: 5 })
    expect(negative?.cue).toMatch(/slow/i)
    expect(negative?.cue).toMatch(/eccentric/i)
  })
})

describe('legacy names', () => {
  it('maps the removed three-day program day and exercise ids', () => {
    expect(LEGACY_DAY_NAMES['day-a']).toContain('Day A')
    expect(LEGACY_DAY_NAMES['day-b']).toContain('Day B')
    expect(LEGACY_DAY_NAMES['day-c']).toContain('Day C')
    expect(LEGACY_EXERCISE_NAMES['front-lever']).toBe('Front Lever')
    expect(LEGACY_EXERCISE_NAMES['pullup']).toBe('Pull-Up')
  })
})

describe('profile activity variants', () => {
  const firstMultiJointLowerBodyIndex = (day: (typeof middleProgram.days)[number]): number =>
    day.exercises.findIndex(
      (exercise) =>
        exercise.movementType === 'multi-joint' &&
        isLowerBodyExercise(exercise),
    )

  for (const tier of ['middle', 'complete'] as const satisfies readonly VolumeTier[]) {
    describe(`tier ${tier}`, () => {
      const base = tierProgram(tier)

      it('returns the base program for normal and for an unset setting', () => {
        expect(seedProgramForActivity('normal', tier)).toBe(base)
        expect(seedProgramForActivity(undefined, tier)).toBe(base)
        expect(seedProgramForProfile({ volumeTier: tier })).toBe(base)
      })

      it('rejects an invalid activity instead of picking a variant', () => {
        expect(() =>
          seedProgramForActivity('extreme' as never, tier),
        ).toThrow(RangeError)
        expect(() =>
          seedProgramForProfile({
            volumeTier: tier,
            externalLowerBodyActivity: 'High' as never,
          }),
        ).toThrow(RangeError)
      })

      it('low keeps every exercise and day, but moves lower-body work to the second slot', () => {
        const program = seedProgramForActivity('low', tier)
        expect(validateProgram(program).isValid).toBe(true)
        expect(program.volumeTier).toBe(tier)
        expect(program.days.map((day) => day.id)).toEqual(
          base.days.map((day) => day.id),
        )
        for (const [index, variantDay] of program.days.entries()) {
          const baseDay = base.days[index] as (typeof base.days)[number]
          expect(
            variantDay.exercises.map((exercise) => exercise.id).sort(),
          ).toEqual(baseDay.exercises.map((exercise) => exercise.id).sort())
          expect(variantDay.exercises).toHaveLength(baseDay.exercises.length)
          expect(firstMultiJointLowerBodyIndex(variantDay)).toBeLessThanOrEqual(1)
          expect(firstMultiJointLowerBodyIndex(variantDay)).toBeLessThanOrEqual(
            firstMultiJointLowerBodyIndex(baseDay),
          )
          expect(assessDay(variantDay).compoundFirst).toBe(true)
          expect(assessDay(variantDay).compoundBias).toBe(true)
        }
        // Frequency is unchanged by the variant.
        expect(boutCountsByExercise(program)).toEqual(
          boutCountsByExercise(base),
        )
      })

      it('high caps quad-focused bouts at one per day and keeps a hamstring/glute bout', () => {
        const program = seedProgramForActivity('high', tier)
        expect(validateProgram(program).isValid).toBe(true)
        expect(program.volumeTier).toBe(tier)
        expect(program.days.map((day) => day.id)).toEqual(
          base.days.map((day) => day.id),
        )
        for (const day of program.days) {
          expect(quadFocusedCount(day)).toBeLessThanOrEqual(1)
          expect(hamstringGluteCount(day)).toBeGreaterThanOrEqual(1)
          const baseDay = base.days.find(
            (candidate) => candidate.id === day.id,
          )
          expect(day.exercises).toHaveLength(baseDay?.exercises.length)
          expect(assessDay(day).compoundFirst).toBe(true)
          expect(assessDay(day).compoundBias).toBe(true)
        }
        expect(boutCountsByExercise(program)).toEqual(
          boutCountsByExercise(base),
        )
      })
    })
  }

  it('derives the variant from tier and activity, not its name or id', () => {
    expect(seedProgramForProfile({}).id).toBe('middle-program')
    expect(seedProgramForProfile({ volumeTier: 'complete' }).id).toBe(
      'complete-program',
    )
    expect(
      seedProgramForProfile({
        volumeTier: 'complete',
        externalLowerBodyActivity: 'low',
      }).id,
    ).toBe('complete-program-low')
  })

  it('applies a level override and falls back to the plan level for unknown overrides', () => {
    const overridden = seedProgramForProfile({
      volumeTier: 'middle',
      exerciseLevels: { pullup: 'scapular-pull' },
    })
    const pullup = exercisesById(overridden).get('pullup') as PlanExercise
    expect(pullup.ladder.currentLevelId).toBe('scapular-pull')

    const fallback = seedProgramForProfile({
      exerciseLevels: { pullup: 'no-such-level', dip: 'weighted-dip' },
    })
    expect(
      (exercisesById(fallback).get('pullup') as PlanExercise).ladder
        .currentLevelId,
    ).toBe('chair-assisted-pullup')
    expect(
      (exercisesById(fallback).get('dip') as PlanExercise).ladder
        .currentLevelId,
    ).toBe('weighted-dip')
  })

  it('rejects an invalid tier instead of defaulting', () => {
    expect(() =>
      seedProgramForProfile({ volumeTier: 'minimum' as never }),
    ).toThrow(RangeError)
  })
})

describe('seed program warm-ups', () => {
  it('has at least one tapered warm-up per day, stepping intensity up', () => {
    for (const program of [middleProgram, completeProgram]) {
      for (const day of program.days) {
        const tapered = day.exercises.filter(
          (exercise) => exercise.warmUp.policy === 'tapered',
        )
        expect(tapered.length).toBeGreaterThanOrEqual(1)
        for (const exercise of day.exercises) {
          if (exercise.warmUp.policy !== 'tapered') continue
          const ranks = exercise.warmUp.sets.map((set) =>
            set.intensity === 'light' ? 0 : set.intensity === 'moderate' ? 1 : 2,
          )
          expect(
            ranks.every(
              (rank, index) => index === 0 || rank > ranks[index - 1],
            ),
          ).toBe(true)
        }
      }
    }
  })
})
