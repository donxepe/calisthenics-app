import { describe, expect, it } from 'vitest'
import {
  checkDailyCap,
  checkInterval,
  countDailyEffectiveSets,
  countEffectiveSetsForBout,
  countEffectiveSetsForMuscle,
  countEffectiveVolumeSets,
  countWeeklyBouts,
  countWeeklyEffectiveSets,
  countWeeklyEffectiveSetsForExercise,
  DAILY_CAP_MAX,
  DAILY_CAP_MIN,
  DEFAULT_DAILY_CAP,
  DEFAULT_MIN_INTERVAL_HOURS,
  EFFECTIVE_VOLUME_MAX_RIR,
  isDailyCapReached,
  isEffectiveVolumeBout,
  isEffectiveVolumeSet,
  isIntervalSatisfied,
  isPartialBout,
  isTwoWorkingSetBout,
  isPracticeSet,
  isTargetBout,
  isTargetRir,
  isValidDailyCap,
  isValidMinIntervalHours,
  isValidRir,
  isWithinWeeklyDose,
  MAX_MIN_INTERVAL_HOURS,
  weeklyDoseForExercise,
  weeklyDoseStatus,
  type MicrodoseBout,
  type MicrodoseSet,
} from './microdosing'
import type { PlanExercise } from './plans'

const DAY = 86_400_000
const HOUR = 3_600_000

function repSet(rir: number, reps = 8): MicrodoseSet {
  return { kind: 'reps', reps, rir }
}

function timeSet(rir: number, seconds = 20): MicrodoseSet {
  return { kind: 'time', seconds, rir }
}

interface BoutOptions {
  exerciseId?: string
  muscleGroups?: MicrodoseBout['muscleGroups']
  completedAt?: number
  sets?: MicrodoseSet[]
}

function bout(options: BoutOptions = {}): MicrodoseBout {
  return {
    exerciseId: options.exerciseId ?? 'pushup',
    muscleGroups: options.muscleGroups ?? ['chest', 'shoulders', 'triceps'],
    completedAt: options.completedAt ?? DAY,
    sets: options.sets ?? [repSet(1)],
  }
}

function planExercise(weeklyBouts: PlanExercise['weeklyBouts']): PlanExercise {
  return {
    id: 'pushup',
    name: 'Push-Up',
    muscleTargets: ['chest'],
    movementType: 'multi-joint',
    ladder: {
      currentLevelId: 'pushup',
      levels: [
        {
          id: 'pushup',
          name: 'Push-Up',
          target: { kind: 'reps', minReps: 6, maxReps: 8 },
          cue: 'Chest to floor.',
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
    weeklyBouts,
  }
}

describe('defaults', () => {
  it('defaults to a 2–3 weekly dose, two sets at RIR 1, 2h interval, cap 4', () => {
    expect(DEFAULT_MIN_INTERVAL_HOURS).toBe(2)
    expect(MAX_MIN_INTERVAL_HOURS).toBe(4)
    expect(DAILY_CAP_MIN).toBe(2)
    expect(DAILY_CAP_MAX).toBe(4)
    expect(DEFAULT_DAILY_CAP).toBe(4)
    expect(EFFECTIVE_VOLUME_MAX_RIR).toBe(2)
    expect(isWithinWeeklyDose(2)).toBe(true)
    expect(isWithinWeeklyDose(3)).toBe(true)
  })
})

describe('RIR and effective volume', () => {
  it('counts RIR 0, 1 and 2 as effective volume', () => {
    expect(isEffectiveVolumeSet(repSet(0))).toBe(true)
    expect(isEffectiveVolumeSet(repSet(1))).toBe(true)
    expect(isEffectiveVolumeSet(repSet(2))).toBe(true)
    expect(isEffectiveVolumeSet(timeSet(2))).toBe(true)
  })

  it('treats RIR 3 and 4 as practice, not volume', () => {
    expect(isEffectiveVolumeSet(repSet(3))).toBe(false)
    expect(isEffectiveVolumeSet(repSet(4))).toBe(false)
    expect(isPracticeSet(repSet(3))).toBe(true)
    expect(isPracticeSet(repSet(4))).toBe(true)
    expect(isPracticeSet(repSet(2))).toBe(false)
  })

  it('counts only RIR 1 as the target effort', () => {
    expect(isTargetRir(repSet(1))).toBe(true)
    expect(isTargetRir(repSet(0))).toBe(false)
    expect(isTargetRir(repSet(2))).toBe(false)
  })

  it('rejects out-of-domain RIR values as neither effective nor practice', () => {
    for (const rir of [-1, 5, 1.5, Number.NaN]) {
      expect(isValidRir(rir)).toBe(false)
      expect(isEffectiveVolumeSet(repSet(rir))).toBe(false)
      expect(isPracticeSet(repSet(rir))).toBe(false)
    }
    expect(isValidRir(0)).toBe(true)
    expect(isValidRir(4)).toBe(true)
  })

  it('requires exactly two working sets per bout, at RIR 1 for a target bout', () => {
    const twoSet = bout({ sets: [repSet(1), repSet(1)] })
    expect(isTwoWorkingSetBout(twoSet)).toBe(true)
    expect(isTargetBout(twoSet)).toBe(true)
    expect(isTwoWorkingSetBout(bout({ sets: [] }))).toBe(false)
    expect(isTwoWorkingSetBout(bout({ sets: [repSet(1)] }))).toBe(false)
    expect(
      isTwoWorkingSetBout(bout({ sets: [repSet(1), repSet(1), repSet(1)] })),
    ).toBe(false)
    expect(isTargetBout(bout({ sets: [repSet(1)] }))).toBe(false)
    expect(isTargetBout(bout({ sets: [repSet(2), repSet(2)] }))).toBe(false)
    expect(isTargetBout(bout({ sets: [repSet(4), repSet(4)] }))).toBe(false)
  })

  it('marks a bout with fewer than two sets as partial', () => {
    expect(isPartialBout(bout({ sets: [repSet(1)] }))).toBe(true)
    expect(isPartialBout(bout({ sets: [repSet(1), repSet(1)] }))).toBe(false)
    expect(isPartialBout({ ...bout(), partial: true })).toBe(true)
  })

  it('counts effective sets per bout and across bouts, excluding practice', () => {
    const mixed = bout({ sets: [repSet(1), repSet(4), timeSet(2)] })
    expect(countEffectiveSetsForBout(mixed)).toBe(2)
    expect(countEffectiveSetsForBout(bout({ sets: [repSet(4)] }))).toBe(0)
    expect(isEffectiveVolumeBout(mixed)).toBe(true)
    expect(isEffectiveVolumeBout(bout({ sets: [repSet(4)] }))).toBe(false)

    expect(countEffectiveVolumeSets([mixed, bout({ sets: [repSet(4)] })])).toBe(
      2,
    )
    expect(countEffectiveVolumeSets([])).toBe(0)
  })

  it('counts effective volume per muscle group only', () => {
    const bouts = [
      bout(),
      bout({
        exerciseId: 'pullup',
        muscleGroups: ['back', 'biceps'],
        sets: [repSet(1)],
      }),
      bout({ sets: [repSet(4)] }),
    ]

    expect(countEffectiveSetsForMuscle(bouts, 'chest')).toBe(1)
    expect(countEffectiveSetsForMuscle(bouts, 'back')).toBe(1)
    expect(countEffectiveSetsForMuscle(bouts, 'quads')).toBe(0)
  })
})

describe('weekly dose', () => {
  it('accepts only 2–3 bouts for the default dose', () => {
    expect(isWithinWeeklyDose(0)).toBe(false)
    expect(isWithinWeeklyDose(1)).toBe(false)
    expect(isWithinWeeklyDose(2)).toBe(true)
    expect(isWithinWeeklyDose(3)).toBe(true)
    expect(isWithinWeeklyDose(4)).toBe(false)
  })

  it('honours a custom dose range', () => {
    expect(isWithinWeeklyDose(1, { min: 1, max: 2 })).toBe(true)
    expect(isWithinWeeklyDose(3, { min: 1, max: 2 })).toBe(false)
    expect(weeklyDoseForExercise(planExercise({ min: 2, max: 4 }))).toEqual({
      min: 2,
      max: 4,
    })
  })

  it('rejects an inverted or empty dose range', () => {
    expect(() => isWithinWeeklyDose(2, { min: 3, max: 2 })).toThrow(RangeError)
    expect(() => isWithinWeeklyDose(2, { min: 0, max: 3 })).toThrow(RangeError)
  })

  it('counts only this exercise in the trailing week', () => {
    const referenceAt = 10 * DAY
    const bouts = [
      bout({ completedAt: 8 * DAY }),
      bout({ completedAt: 9 * DAY }),
      bout({ completedAt: 10 * DAY }),
      bout({ exerciseId: 'pullup', completedAt: 9 * DAY }),
      bout({ completedAt: 3 * DAY }),
    ]

    expect(countWeeklyBouts(bouts, 'pushup', referenceAt)).toBe(3)
    expect(countWeeklyBouts(bouts, 'pullup', referenceAt)).toBe(1)
  })

  it('excludes a bout exactly 7 days earlier and future bouts', () => {
    const referenceAt = 10 * DAY
    const bouts = [
      bout({ completedAt: 3 * DAY }),
      bout({ completedAt: 3 * DAY + 1 }),
      bout({ completedAt: 11 * DAY }),
      bout({ completedAt: referenceAt }),
    ]

    expect(countWeeklyBouts(bouts, 'pushup', referenceAt)).toBe(2)
  })

  it('reports below, within and above dose', () => {
    const referenceAt = 10 * DAY
    expect(
      weeklyDoseStatus([bout({ completedAt: 9 * DAY })], 'pushup', referenceAt),
    ).toEqual({
      exerciseId: 'pushup',
      count: 1,
      distinctDays: 1,
      min: 2,
      max: 3,
      status: 'below',
      onePerDay: true,
    })
    expect(
      weeklyDoseStatus(
        [
          bout({ completedAt: 8 * DAY }),
          bout({ completedAt: 9 * DAY }),
          bout({ completedAt: 10 * DAY }),
        ],
        'pushup',
        referenceAt,
      ).status,
    ).toBe('within')
    expect(
      weeklyDoseStatus(
        [
          bout({ completedAt: 7 * DAY + HOUR }),
          bout({ completedAt: 8 * DAY }),
          bout({ completedAt: 9 * DAY }),
          bout({ completedAt: 10 * DAY }),
        ],
        'pushup',
        referenceAt,
      ).count,
    ).toBe(4)
    expect(
      weeklyDoseStatus(
        [
          bout({ completedAt: 7 * DAY + HOUR }),
          bout({ completedAt: 8 * DAY }),
          bout({ completedAt: 9 * DAY }),
          bout({ completedAt: 10 * DAY }),
        ],
        'pushup',
        referenceAt,
      ).status,
    ).toBe('above')
  })

  it('flags two bouts of the same exercise on one UTC day as not one-per-day', () => {
    const status = weeklyDoseStatus(
      [
        bout({ completedAt: DAY }),
        bout({ completedAt: DAY + 5 * HOUR }),
        bout({ completedAt: 2 * DAY }),
      ],
      'pushup',
      2 * DAY,
    )

    expect(status.count).toBe(3)
    expect(status.distinctDays).toBe(2)
    expect(status.onePerDay).toBe(false)
  })

  it('counts practice bouts toward dose, but not toward weekly effective volume', () => {
    const bouts = [
      bout({ completedAt: 9 * DAY, sets: [repSet(1)] }),
      bout({ completedAt: 10 * DAY, sets: [repSet(4)] }),
    ]

    expect(countWeeklyBouts(bouts, 'pushup', 10 * DAY)).toBe(2)
    expect(countWeeklyEffectiveSets(bouts, 'chest', 10 * DAY)).toBe(1)
    expect(countWeeklyEffectiveSetsForExercise(bouts, 'pushup', 10 * DAY)).toBe(
      1,
    )
    expect(countWeeklyEffectiveSetsForExercise(bouts, 'pullup', 10 * DAY)).toBe(
      0,
    )
    expect(countWeeklyEffectiveSets(bouts, 'chest', 10 * DAY + 8 * DAY)).toBe(0)
  })
})

describe('daily cap', () => {
  it('allows effective sets below the cap and warns at it', () => {
    const at = 3 * DAY
    const two = [
      bout({ completedAt: 3 * DAY }),
      bout({ completedAt: 3 * DAY + HOUR }),
    ]

    expect(checkDailyCap(two, 'chest', at, 4)).toEqual({
      muscleGroup: 'chest',
      at,
      count: 2,
      cap: 4,
      remaining: 2,
      reached: false,
    })
    expect(isDailyCapReached(two, 'chest', at, 2)).toBe(true)
    expect(isDailyCapReached(two, 'chest', at, 4)).toBe(false)
  })

  it('uses the default cap of 4', () => {
    const bouts = [
      bout({ completedAt: 3 * DAY }),
      bout({ completedAt: 3 * DAY + HOUR }),
    ]

    expect(checkDailyCap(bouts, 'chest', 3 * DAY).cap).toBe(DEFAULT_DAILY_CAP)
    expect(checkDailyCap(bouts, 'chest', 3 * DAY).cap).toBe(4)
    expect(isDailyCapReached(bouts, 'chest', 3 * DAY)).toBe(false)
    expect(
      isDailyCapReached(
        [...bouts, bout({ completedAt: 3 * DAY + 2 * HOUR }), bout({ completedAt: 3 * DAY + 3 * HOUR })],
        'chest',
        3 * DAY,
      ),
    ).toBe(true)
  })

  it('reaches the cap of 4 with four chest sets, per the spec scenario', () => {
    const bouts = [0, 1, 2, 3].map((hour) =>
      bout({ completedAt: 3 * DAY + hour * HOUR }),
    )

    expect(checkDailyCap(bouts, 'chest', 3 * DAY + 4 * HOUR, 4)).toEqual({
      muscleGroup: 'chest',
      at: 3 * DAY + 4 * HOUR,
      count: 4,
      cap: 4,
      remaining: 0,
      reached: true,
    })
  })

  it('counts over-cap days at 0 remaining, not negative', () => {
    const bouts = [0, 1, 2, 3, 4].map((hour) =>
      bout({ completedAt: 3 * DAY + hour * HOUR }),
    )

    const check = checkDailyCap(bouts, 'chest', 3 * DAY + 5 * HOUR, 4)
    expect(check.count).toBe(5)
    expect(check.remaining).toBe(0)
    expect(check.reached).toBe(true)
  })

  it('counts only the UTC day and only that muscle group', () => {
    const bouts = [
      bout({ completedAt: 3 * DAY - 1 }),
      bout({ completedAt: 3 * DAY }),
      bout({
        exerciseId: 'pullup',
        muscleGroups: ['back'],
        completedAt: 3 * DAY,
      }),
      bout({ completedAt: 4 * DAY }),
    ]

    expect(countDailyEffectiveSets(bouts, 'chest', 3 * DAY + 12 * HOUR)).toBe(1)
    expect(countDailyEffectiveSets(bouts, 'back', 3 * DAY + 12 * HOUR)).toBe(1)
    expect(countDailyEffectiveSets(bouts, 'chest', 4 * DAY)).toBe(1)
  })

  it('does not let practice sets consume the cap', () => {
    const bouts = [
      bout({ completedAt: 3 * DAY, sets: [repSet(4)] }),
      bout({ completedAt: 3 * DAY + HOUR, sets: [repSet(4)] }),
    ]

    expect(countDailyEffectiveSets(bouts, 'chest', 3 * DAY)).toBe(0)
    expect(isDailyCapReached(bouts, 'chest', 3 * DAY, 2)).toBe(false)
  })

  it('validates the cap range 2–4', () => {
    expect(isValidDailyCap(1)).toBe(false)
    expect(isValidDailyCap(2)).toBe(true)
    expect(isValidDailyCap(4)).toBe(true)
    expect(isValidDailyCap(5)).toBe(false)
    expect(isValidDailyCap(2.5)).toBe(false)
    expect(() => checkDailyCap([], 'chest', DAY, 1)).toThrow(RangeError)
    expect(() => checkDailyCap([], 'chest', DAY, 5)).toThrow(RangeError)
  })
})

describe('interval', () => {
  it('passes with no prior bout for the muscle', () => {
    expect(checkInterval([], 'chest', DAY)).toEqual({
      muscleGroup: 'chest',
      at: DAY,
      minIntervalHours: 2,
      requiredMs: 2 * HOUR,
      previousBoutAt: null,
      intervalMs: null,
      intervalHours: null,
      nextAllowedAt: null,
      satisfied: true,
    })
    expect(
      isIntervalSatisfied([bout({ muscleGroups: ['back'] })], 'chest', DAY),
    ).toBe(true)
  })

  it('warns for a second bout 45 minutes after the first', () => {
    const check = checkInterval([bout()], 'chest', DAY + 45 * 60_000)

    expect(check.satisfied).toBe(false)
    expect(check.previousBoutAt).toBe(DAY)
    expect(check.intervalMs).toBe(45 * 60_000)
    expect(check.intervalHours).toBe(0.75)
    expect(check.nextAllowedAt).toBe(DAY + 2 * HOUR)
  })

  it('satisfies the interval at exactly 2 hours', () => {
    expect(isIntervalSatisfied([bout()], 'chest', DAY + 2 * HOUR)).toBe(true)
    expect(isIntervalSatisfied([bout()], 'chest', DAY + 2 * HOUR - 1)).toBe(
      false,
    )
  })

  it('honours a configured 4-hour interval', () => {
    expect(isIntervalSatisfied([bout()], 'chest', DAY + 3 * HOUR, 4)).toBe(
      false,
    )
    expect(isIntervalSatisfied([bout()], 'chest', DAY + 4 * HOUR, 4)).toBe(true)
    expect(isIntervalSatisfied([bout()], 'chest', DAY + 3 * HOUR)).toBe(true)
  })

  it('ignores bouts for other muscle groups and future bouts', () => {
    const bouts = [
      bout({ muscleGroups: ['back'], completedAt: DAY + HOUR }),
      bout({ completedAt: DAY + 10 * HOUR }),
    ]

    expect(isIntervalSatisfied(bouts, 'chest', DAY + 2 * HOUR)).toBe(true)
    expect(isIntervalSatisfied(bouts, 'back', DAY + 2 * HOUR)).toBe(false)
  })

  it('judges only the most recent prior bout', () => {
    const bouts = [
      bout({ completedAt: DAY }),
      bout({ completedAt: DAY + 5 * HOUR }),
    ]

    expect(
      isIntervalSatisfied(bouts, 'chest', DAY + 5 * HOUR + 30 * 60_000),
    ).toBe(false)
    expect(isIntervalSatisfied(bouts, 'chest', DAY + 7 * HOUR)).toBe(true)
  })

  it('fails when a bout is attempted at the same instant', () => {
    expect(isIntervalSatisfied([bout()], 'chest', DAY)).toBe(false)
  })

  it('validates the interval range 2–4 hours', () => {
    expect(isValidMinIntervalHours(1)).toBe(false)
    expect(isValidMinIntervalHours(2)).toBe(true)
    expect(isValidMinIntervalHours(4)).toBe(true)
    expect(isValidMinIntervalHours(4.1)).toBe(false)
    expect(isValidMinIntervalHours(Number.NaN)).toBe(false)
    expect(() => checkInterval([], 'chest', DAY, 1)).toThrow(RangeError)
    expect(() => checkInterval([], 'chest', DAY, 5)).toThrow(RangeError)
  })
})
