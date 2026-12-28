import { describe, expect, it } from 'vitest'
import {
  boutTierLabel,
  computePersonalRecords,
  exercisesWithHistory,
  formatSet,
  historyBoutTier,
  historyBoutTrack,
  isLightHistoryBout,
  isSkillBout,
  lightBoutIds,
  legacyBoutsInWeek,
  progressionSeriesForExercise,
  sortBoutsNewestFirst,
  summarizeBoutSets,
  weeklyVolumeByMuscleGroup,
  weeklyVolumeByTier,
  type HistoryBout,
  type HistorySet,
} from './history'
import { completeProgram, seedProgram } from './seedProgram'

const DAY_MS = 86_400_000
const NOW = Date.UTC(2026, 0, 12, 12, 0, 0)

function repBout(
  id: string,
  reps: number,
  overrides: Partial<HistoryBout> = {},
): HistoryBout {
  return {
    id,
    exerciseId: 'pullup',
    levelId: 'pullup',
    completedAt: NOW,
    sets: [{ kind: 'reps', reps, rir: 1 }],
    ...overrides,
  }
}

function holdBout(
  id: string,
  seconds: number,
  overrides: Partial<HistoryBout> = {},
): HistoryBout {
  return {
    id,
    exerciseId: 'front-lever',
    levelId: 'front-lever',
    completedAt: NOW,
    sets: [{ kind: 'time', seconds, rir: 1 }],
    ...overrides,
  }
}

describe('sortBoutsNewestFirst', () => {
  it('orders newest first without mutating the input', () => {
    const oldest = repBout('oldest', 8, { completedAt: NOW - 3 * DAY_MS })
    const newest = repBout('newest', 8, { completedAt: NOW })
    const middle = repBout('middle', 8, { completedAt: NOW - DAY_MS })
    const input = [oldest, newest, middle]

    expect(sortBoutsNewestFirst(input).map((bout) => bout.id)).toEqual([
      'newest',
      'middle',
      'oldest',
    ])
    expect(input.map((bout) => bout.id)).toEqual(['oldest', 'newest', 'middle'])
  })
})

describe('set summaries', () => {
  it('formats a single rep set with RIR', () => {
    expect(formatSet({ kind: 'reps', reps: 8, rir: 1 })).toBe('8 reps · RIR 1')
  })

  it('formats hold sets and added load', () => {
    expect(formatSet({ kind: 'time', seconds: 20, rir: 1 })).toBe(
      '20 sec · RIR 1',
    )
    expect(
      formatSet({
        kind: 'reps',
        reps: 6,
        rir: 1,
        addedLoad: { value: 5, unit: 'kg' },
      }),
    ).toBe('6 reps · RIR 1 · +5 kg')
  })

  it('summarises a bout by set count and every set', () => {
    expect(summarizeBoutSets(repBout('one', 8))).toBe('1 set · 8 reps · RIR 1')
    expect(
      summarizeBoutSets({
        sets: [
          { kind: 'reps', reps: 8, rir: 1 },
          { kind: 'reps', reps: 6, rir: 2 },
        ],
      }),
    ).toBe('2 sets · 8 reps · RIR 1, 6 reps · RIR 2')
  })
})

describe('light / deload flags', () => {
  it('flags a bout below 70% of the peak in the previous 7 days', () => {
    const peak = repBout('peak', 10, { completedAt: NOW - 2 * DAY_MS })
    const light = repBout('light', 6, { completedAt: NOW - DAY_MS })
    expect(isLightHistoryBout(light, [peak, light])).toBe(true)
    expect(lightBoutIds([peak, light])).toEqual(new Set(['light']))
    expect(isLightHistoryBout(peak, [peak, light])).toBe(false)
  })

  it('does not flag exactly 70% of the peak', () => {
    const peak = repBout('peak', 10, { completedAt: NOW - 2 * DAY_MS })
    const atThreshold = repBout('edge', 7, { completedAt: NOW - DAY_MS })
    expect(isLightHistoryBout(atThreshold, [peak, atThreshold])).toBe(false)
  })

  it('does not flag a first bout, another level, or a peak outside the window', () => {
    const first = repBout('first', 4)
    expect(isLightHistoryBout(first, [first])).toBe(false)

    const otherLevelPeak = repBout('peak', 10, {
      levelId: 'weighted-pullup',
      completedAt: NOW - 2 * DAY_MS,
    })
    const light = repBout('light', 6, { completedAt: NOW - DAY_MS })
    expect(isLightHistoryBout(light, [otherLevelPeak, light])).toBe(false)

    // Exactly 7 days before the light bout (NOW - DAY_MS): outside
    // the exclusive window, so it does not count as a peak.
    const stalePeak = repBout('stale', 10, { completedAt: NOW - 8 * DAY_MS })
    expect(isLightHistoryBout(light, [stalePeak, light])).toBe(false)
  })

  it('flags a light hold against a hold peak', () => {
    const peak = holdBout('peak', 30, { completedAt: NOW - 2 * DAY_MS })
    const light = holdBout('light', 20, { completedAt: NOW - DAY_MS })
    expect(isLightHistoryBout(light, [peak, light])).toBe(true)
  })
})

describe('computePersonalRecords', () => {
  it('tracks best reps, longest hold, and highest load per level', () => {
    const bouts = [
      repBout('r1', 8, { completedAt: NOW - 2 * DAY_MS }),
      repBout('r2', 10, {
        completedAt: NOW - DAY_MS,
        sets: [
          {
            kind: 'reps',
            reps: 10,
            rir: 1,
            addedLoad: { value: 5, unit: 'kg' },
          },
        ],
      }),
      holdBout('h1', 20, { completedAt: NOW }),
    ]
    expect(computePersonalRecords(bouts)).toEqual([
      {
        exerciseId: 'front-lever',
        levelId: 'front-lever',
        bestHoldSeconds: 20,
      },
      {
        exerciseId: 'pullup',
        levelId: 'pullup',
        bestReps: 10,
        highestAddedLoad: { value: 5, unit: 'kg' },
      },
    ])
  })

  it('recomputes records from the remaining history after a delete', () => {
    const recordHolder = repBout('record', 10, { completedAt: NOW - DAY_MS })
    const nextBest = repBout('next', 8, { completedAt: NOW - 2 * DAY_MS })
    expect(computePersonalRecords([recordHolder, nextBest])).toEqual([
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 10 },
    ])
    // Deleting the record holder: the next best bout takes over.
    expect(computePersonalRecords([nextBest])).toEqual([
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 8 },
    ])
    expect(computePersonalRecords([])).toEqual([])
  })

  it('keeps records split by level', () => {
    const bouts = [
      repBout('a', 10, {
        levelId: 'weighted-pullup',
        sets: [
          {
            kind: 'reps',
            reps: 10,
            rir: 1,
            addedLoad: { value: 10, unit: 'kg' },
          },
        ],
      }),
      repBout('b', 12, { levelId: 'pullup' }),
    ]
    expect(computePersonalRecords(bouts)).toEqual([
      {
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        bestReps: 10,
        highestAddedLoad: { value: 10, unit: 'kg' },
      },
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 12 },
    ])
  })

  it('updates best reps when a new bout beats the record, and ignores a worse bout', () => {
    const first = repBout('first', 8, { completedAt: NOW - 2 * DAY_MS })
    expect(computePersonalRecords([first])).toEqual([
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 8 },
    ])
    // A new best updates the record.
    const better = repBout('better', 10, { completedAt: NOW - DAY_MS })
    expect(computePersonalRecords([first, better])).toEqual([
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 10 },
    ])
    // A worse (or merely equal) bout after it does not regress it.
    const worse = repBout('worse', 9, { completedAt: NOW })
    const equal = repBout('equal', 10, { completedAt: NOW + DAY_MS })
    expect(computePersonalRecords([first, better, worse, equal])).toEqual([
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 10 },
    ])
  })

  it('updates the longest hold when a new bout beats the record', () => {
    const first = holdBout('first', 20, { completedAt: NOW - 2 * DAY_MS })
    expect(computePersonalRecords([first])).toEqual([
      {
        exerciseId: 'front-lever',
        levelId: 'front-lever',
        bestHoldSeconds: 20,
      },
    ])
    const better = holdBout('better', 30, { completedAt: NOW - DAY_MS })
    const worse = holdBout('worse', 25, { completedAt: NOW })
    expect(computePersonalRecords([first, better, worse])).toEqual([
      {
        exerciseId: 'front-lever',
        levelId: 'front-lever',
        bestHoldSeconds: 30,
      },
    ])
  })

  it('updates the highest added load when a new bout beats the record', () => {
    const loaded = (
      id: string,
      reps: number,
      value: number,
      unit: 'kg' | 'lbs',
      completedAt: number,
    ): HistoryBout =>
      repBout(id, reps, {
        levelId: 'weighted-pullup',
        completedAt,
        sets: [{ kind: 'reps', reps, rir: 1, addedLoad: { value, unit } }],
      })
    const first = loaded('first', 8, 5, 'kg', NOW - 2 * DAY_MS)
    expect(computePersonalRecords([first])).toEqual([
      {
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        bestReps: 8,
        highestAddedLoad: { value: 5, unit: 'kg' },
      },
    ])
    // A heavier same-unit load updates the record; a lighter one
    // afterwards does not.
    const better = loaded('better', 8, 10, 'kg', NOW - DAY_MS)
    const worse = loaded('worse', 8, 7.5, 'kg', NOW)
    expect(computePersonalRecords([first, better, worse])).toEqual([
      {
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        bestReps: 8,
        highestAddedLoad: { value: 10, unit: 'kg' },
      },
    ])
  })

  it('reports the most recent load unit, independent of input order', () => {
    const olderKg = repBout('kg', 8, {
      levelId: 'weighted-pullup',
      completedAt: NOW - 2 * DAY_MS,
      sets: [
        { kind: 'reps', reps: 8, rir: 1, addedLoad: { value: 10, unit: 'kg' } },
      ],
    })
    const newerLbs = repBout('lbs', 8, {
      levelId: 'weighted-pullup',
      completedAt: NOW - DAY_MS,
      sets: [
        { kind: 'reps', reps: 8, rir: 1, addedLoad: { value: 5, unit: 'lbs' } },
      ],
    })
    // The newer lbs load wins the slot even though 10 > 5 numerically:
    // units are never compared to each other.
    const expected = [
      {
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        bestReps: 8,
        highestAddedLoad: { value: 5, unit: 'lbs' },
      },
    ]
    expect(computePersonalRecords([olderKg, newerLbs])).toEqual(expected)
    expect(computePersonalRecords([newerLbs, olderKg])).toEqual(expected)
    // A new best in the current unit updates it in turn.
    const bestLbs = repBout('lbs-best', 8, {
      levelId: 'weighted-pullup',
      completedAt: NOW,
      sets: [
        { kind: 'reps', reps: 8, rir: 1, addedLoad: { value: 8, unit: 'lbs' } },
      ],
    })
    expect(computePersonalRecords([olderKg, newerLbs, bestLbs])).toEqual([
      {
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        bestReps: 8,
        highestAddedLoad: { value: 8, unit: 'lbs' },
      },
    ])
  })

  it('does not let a new best at another level change a level record', () => {
    const base = repBout('base', 8, { completedAt: NOW - 2 * DAY_MS })
    const otherLevelBest = repBout('other', 12, {
      levelId: 'weighted-pullup',
      completedAt: NOW,
    })
    expect(computePersonalRecords([base, otherLevelBest])).toEqual([
      { exerciseId: 'pullup', levelId: 'weighted-pullup', bestReps: 12 },
      { exerciseId: 'pullup', levelId: 'pullup', bestReps: 8 },
    ])
  })
})

describe('weeklyVolumeByMuscleGroup', () => {
  function histBout(
    id: string,
    exerciseId: string,
    completedAt: number,
    sets: HistorySet[],
  ): HistoryBout {
    return { id, exerciseId, levelId: exerciseId, completedAt, sets, volumeTier: 'middle', track: 'hypertrophy' }
  }

  const repSet = (rir: number): HistorySet => ({ kind: 'reps', reps: 7, rir })
  const holdSet = (rir: number): HistorySet => ({
    kind: 'time',
    seconds: 20,
    rir,
  })

  // Hand-computed against the seed program: planned sets per muscle
  // (from planView.test.ts) are chest 4, back 7, shoulders 9,
  // triceps 4, biceps 3, forearms 2, quads 4, hamstrings 4,
  // glutes 6, calves 2, core 4. Completed counts only effective
  // sets (RIR ≤ 2) in the trailing 7 days, credited to every
  // targeted muscle of the exercise.
  function fixtureBouts(): HistoryBout[] {
    return [
      // pullup -> back, shoulders, biceps: two effective bouts,
      // one at RIR 1 and one at RIR 2.
      histBout('pullup-1', 'pullup', NOW - DAY_MS, [repSet(1)]),
      histBout('pullup-2', 'pullup', NOW - 2 * DAY_MS, [repSet(2)]),
      // dip -> chest, shoulders, triceps: RIR 1 counts, the RIR 4
      // set is practice and counts nowhere.
      histBout('dip-1', 'dip', NOW - 3 * DAY_MS, [repSet(1)]),
      histBout('dip-practice', 'dip', NOW - 4 * DAY_MS, [repSet(4)]),
      // Holds count too: front-lever -> back, core, shoulders.
      histBout('lever-1', 'front-lever', NOW, [holdSet(1)]),
      histBout('hang-1', 'dead-hang', NOW - 5 * DAY_MS, [holdSet(1)]),
      // Outside the trailing week (exactly 7 days) and in the
      // future: never count.
      histBout('pullup-stale', 'pullup', NOW - 7 * DAY_MS, [repSet(1)]),
      histBout('dip-future', 'dip', NOW + DAY_MS, [repSet(1)]),
      // An exercise the program no longer knows loads no muscle.
      histBout('unknown-1', 'retired-exercise', NOW - DAY_MS, [repSet(1)]),
      // Multi-set bout: counted per effective set — the RIR 3 set
      // contributes nothing even though the bout did.
      histBout('pushup-1', 'pushup', NOW - 2 * DAY_MS, [repSet(1), repSet(3)]),
    ]
  }

  it('counts effective sets per muscle against planned targets (hand-computed)', () => {
    // Planned sets are the Middle program's (two per occurrence):
    // chest 12, back 12, shoulders 24, triceps 12, biceps 8,
    // forearms 4, quads 8, hamstrings 8, glutes 12, calves 4, core 4.
    expect(weeklyVolumeByMuscleGroup(fixtureBouts(), seedProgram, NOW)).toEqual([
      { muscleGroup: 'chest', completedSets: 2, plannedSets: 12, difference: -10, status: 'below' },
      { muscleGroup: 'back', completedSets: 3, plannedSets: 12, difference: -9, status: 'below' },
      { muscleGroup: 'shoulders', completedSets: 5, plannedSets: 24, difference: -19, status: 'below' },
      { muscleGroup: 'triceps', completedSets: 2, plannedSets: 12, difference: -10, status: 'below' },
      { muscleGroup: 'biceps', completedSets: 2, plannedSets: 8, difference: -6, status: 'below' },
      { muscleGroup: 'forearms', completedSets: 1, plannedSets: 4, difference: -3, status: 'below' },
      { muscleGroup: 'quads', completedSets: 0, plannedSets: 8, difference: -8, status: 'below' },
      { muscleGroup: 'hamstrings', completedSets: 0, plannedSets: 8, difference: -8, status: 'below' },
      { muscleGroup: 'glutes', completedSets: 0, plannedSets: 12, difference: -12, status: 'below' },
      { muscleGroup: 'calves', completedSets: 0, plannedSets: 4, difference: -4, status: 'below' },
      { muscleGroup: 'core', completedSets: 1, plannedSets: 4, difference: -3, status: 'below' },
    ])
  })

  it('marks met at the planned target and above past it', () => {
    // Fixture chest is 2; ten more effective dips reach the Middle
    // chest target of 12 (met), one more goes above it.
    const extra = Array.from({ length: 10 }, (_, i) =>
      histBout(`dip-extra-${i}`, 'dip', NOW - i * 3_600_000, [repSet(1)]),
    )
    const targets = weeklyVolumeByMuscleGroup([...fixtureBouts(), ...extra], seedProgram, NOW)
    expect(targets.find((t) => t.muscleGroup === 'chest')).toEqual({
      muscleGroup: 'chest',
      completedSets: 12,
      plannedSets: 12,
      difference: 0,
      status: 'met',
    })
    const over = weeklyVolumeByMuscleGroup(
      [...fixtureBouts(), ...extra, histBout('dip-over', 'dip', NOW, [repSet(1)])],
      seedProgram,
      NOW,
    )
    expect(over.find((t) => t.muscleGroup === 'chest')).toMatchObject({
      completedSets: 13,
      difference: 1,
      status: 'above',
    })
  })

  it('lists every planned muscle at zero completed with no history', () => {
    const targets = weeklyVolumeByMuscleGroup([], seedProgram, NOW)
    expect(targets).toHaveLength(11)
    expect(targets[0]).toEqual({
      muscleGroup: 'chest',
      completedSets: 0,
      plannedSets: 12,
      difference: -12,
      status: 'below',
    })
    for (const target of targets) {
      expect(target.completedSets).toBe(0)
      expect(target.status).toBe('below')
    }
  })

  it('excludes legacy and skill bouts from tier volume and groups mixed tiers', () => {
    const middle = histBout('m1', 'dip', NOW - DAY_MS, [repSet(1)])
    const complete = {
      ...histBout('c1', 'dip', NOW - 2 * DAY_MS, [repSet(1)]),
      volumeTier: 'complete' as const,
    }
    const legacy = {
      id: 'legacy-1',
      volumeTier: undefined,
      exerciseId: 'dip',
      levelId: 'dip',
      completedAt: NOW - 3 * DAY_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 } as HistorySet],
    } satisfies HistoryBout
    const skill = {
      ...histBout('skill-1', 'front-lever', NOW - DAY_MS, [holdSet(1)]),
      track: 'skill' as const,
    }
    const bouts = [middle, complete, legacy, skill]

    // Middle comparison counts only the Middle bout.
    expect(
      weeklyVolumeByMuscleGroup(bouts, seedProgram, NOW).find(
        (t) => t.muscleGroup === 'chest',
      )?.completedSets,
    ).toBe(1)
    expect(
      weeklyVolumeByMuscleGroup(bouts, completeProgram, NOW).find(
        (t) => t.muscleGroup === 'chest',
      )?.completedSets,
    ).toBe(1)

    const grouped = weeklyVolumeByTier(
      bouts,
      { middle: seedProgram, complete: completeProgram },
      NOW,
    )
    expect(grouped.map((entry) => entry.tier)).toEqual(['middle', 'complete'])
    expect(grouped.find((entry) => entry.tier === 'middle')?.boutCount).toBe(1)
    expect(grouped.find((entry) => entry.tier === 'complete')?.boutCount).toBe(1)
    expect(legacyBoutsInWeek(bouts, NOW).map((bout) => bout.id)).toEqual([
      'legacy-1',
    ])

    expect(historyBoutTier(legacy)).toBe('legacy')
    expect(historyBoutTrack(legacy)).toBe('legacy')
    expect(boutTierLabel(legacy)).toBe('Legacy minimum-dose')
    expect(boutTierLabel(complete)).toBe('Complete')
    expect(boutTierLabel(skill)).toBe('Skill')
    expect(isSkillBout(skill)).toBe(true)
    expect(isSkillBout(middle)).toBe(false)
  })

  it('keeps a partial bout in effective volume', () => {
    const partial = {
      ...histBout('partial-1', 'dip', NOW - DAY_MS, [repSet(1)]),
      partial: true,
    }
    expect(
      weeklyVolumeByMuscleGroup([partial], seedProgram, NOW).find(
        (t) => t.muscleGroup === 'chest',
      )?.completedSets,
    ).toBe(1)
  })
})

describe('progressionSeriesForExercise', () => {
  it('orders reps oldest first and takes the best set per bout', () => {
    const bouts = [
      repBout('newest', 10, { completedAt: NOW }),
      repBout('oldest', 6, {
        completedAt: NOW - 3 * DAY_MS,
        sets: [
          { kind: 'reps', reps: 6, rir: 1 },
          { kind: 'reps', reps: 8, rir: 1 },
        ],
      }),
      repBout('middle', 8, { completedAt: NOW - DAY_MS }),
      holdBout('other-exercise', 30, { completedAt: NOW - DAY_MS }),
    ]
    expect(progressionSeriesForExercise(bouts, 'pullup')).toEqual({
      exerciseId: 'pullup',
      kind: 'reps',
      points: [
        {
          boutId: 'oldest',
          completedAt: NOW - 3 * DAY_MS,
          levelId: 'pullup',
          kind: 'reps',
          value: 8,
        },
        {
          boutId: 'middle',
          completedAt: NOW - DAY_MS,
          levelId: 'pullup',
          kind: 'reps',
          value: 8,
        },
        {
          boutId: 'newest',
          completedAt: NOW,
          levelId: 'pullup',
          kind: 'reps',
          value: 10,
        },
      ],
    })
  })

  it('charts a hold exercise by longest hold and keeps added load', () => {
    const bouts = [
      holdBout('h1', 20, { completedAt: NOW - DAY_MS }),
      holdBout('h2', 30, { completedAt: NOW }),
      repBout('weighted', 8, {
        levelId: 'weighted-pullup',
        completedAt: NOW - 2 * DAY_MS,
        sets: [
          {
            kind: 'reps',
            reps: 8,
            rir: 1,
            addedLoad: { value: 5, unit: 'kg' },
          },
        ],
      }),
    ]
    expect(
      progressionSeriesForExercise(bouts, 'front-lever')?.points.map(
        (p) => p.value,
      ),
    ).toEqual([20, 30])
    expect(progressionSeriesForExercise(bouts, 'pullup')?.points[0]).toEqual({
      boutId: 'weighted',
      completedAt: NOW - 2 * DAY_MS,
      levelId: 'weighted-pullup',
      kind: 'reps',
      value: 8,
      addedLoad: { value: 5, unit: 'kg' },
    })
  })

  it('uses the majority kind and returns null for empty / unknown exercises', () => {
    const mixed = [
      repBout('r1', 6, { completedAt: NOW - 2 * DAY_MS }),
      holdBout('as-pullup-hold', 20, {
        exerciseId: 'pullup',
        levelId: 'pullup',
        completedAt: NOW - DAY_MS,
        sets: [{ kind: 'time', seconds: 20, rir: 1 }],
      }),
      repBout('r2', 9, { completedAt: NOW }),
    ]
    const series = progressionSeriesForExercise(mixed, 'pullup')
    expect(series?.kind).toBe('reps')
    expect(series?.points.map((p) => p.boutId)).toEqual(['r1', 'r2'])
    expect(progressionSeriesForExercise(mixed, 'dip')).toBeNull()
    expect(progressionSeriesForExercise([], 'pullup')).toBeNull()
  })
})

describe('exercisesWithHistory', () => {
  it('lists exercises most recent first with bout counts', () => {
    const bouts = [
      repBout('p1', 8, { completedAt: NOW - 2 * DAY_MS }),
      holdBout('h1', 20, { completedAt: NOW }),
      repBout('p2', 10, { completedAt: NOW - DAY_MS }),
    ]
    expect(exercisesWithHistory(bouts)).toEqual([
      { exerciseId: 'front-lever', boutCount: 1, latestAt: NOW },
      { exerciseId: 'pullup', boutCount: 2, latestAt: NOW - DAY_MS },
    ])
    expect(exercisesWithHistory([])).toEqual([])
  })
})
