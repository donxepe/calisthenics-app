import { describe, expect, it } from 'vitest'
import { seedProgram } from './seedProgram'
import type { MicrodoseBout } from './microdosing'
import type { ProgressionBout } from './progression'
import {
  EVIDENCE_CARDS,
  adherenceSummary,
  plannedWeeklyVolume,
  repTrendSummary,
  weeklyVolumeTargets,
} from './planView'

const NOW = Date.UTC(2026, 0, 12, 12, 0, 0)
const DAY_MS = 86_400_000

function microdose(
  exerciseId: string,
  muscleGroups: MicrodoseBout['muscleGroups'],
  completedAt: number,
  rir = 1,
): MicrodoseBout {
  return {
    exerciseId,
    muscleGroups,
    completedAt,
    sets: [{ kind: 'reps', reps: 7, rir }],
  }
}

function progression(
  exerciseId: string,
  completedAt: number,
  reps: number,
): ProgressionBout {
  return {
    exerciseId,
    levelId: exerciseId,
    completedAt,
    sets: [{ kind: 'reps', reps, rir: 1 }],
  }
}

describe('evidence cards', () => {
  it('covers every required topic, each exactly once', () => {
    expect(EVIDENCE_CARDS.map((card) => card.id)).toEqual([
      'minimum-effective-dose',
      'rir-1-effort',
      'compound-bias',
      'sfr-6-8',
      'warm-up-taper',
      'scale-up-8-12-weeks',
      'experimental-caveat',
    ])
    const text = EVIDENCE_CARDS.map((card) => card.title + ' ' + card.body)
    const expectTopic = (index: number, pattern: RegExp) =>
      expect(text[index]).toMatch(pattern)
    expectTopic(0, /minimum effective dose/i)
    expectTopic(0, /2–3 bouts per week/i)
    expectTopic(1, /RIR 1/)
    expectTopic(1, /RIR 2 or harder/)
    expectTopic(2, /compound bias/i)
    expectTopic(2, /multi-joint/i)
    expectTopic(3, /6–8 rep/i)
    expectTopic(3, /stimulus-to-fatigue/i)
    expectTopic(4, /warm-up taper/i)
    expectTopic(4, /already warm/i)
    expectTopic(5, /8–12 weeks/)
    expectTopic(5, /advisory only/i)
    expectTopic(6, /experimental/i)
    expectTopic(6, /not.*proven|not proven/i)
    expectTopic(6, /does not claim.*equivalent|not.*equivalent/i)
  })

  it('never claims equivalence or inflates the dose', () => {
    const all = EVIDENCE_CARDS.map((card) => card.body).join(' ')
    expect(all).not.toMatch(/proven equivalent/i)
    expect(all).not.toMatch(/add more sets/i)
  })
})

describe('plannedWeeklyVolume', () => {
  it('counts one planned set per day occurrence per targeted muscle', () => {
    // Hand-computed from the seed program (Day A/B/C):
    // pullup x3 (back, shoulders, biceps), dip x2, pushup x2
    // (chest, shoulders, triceps), front-lever x2 (back, core,
    // shoulders), bodyweight-squat x2 (quads, glutes),
    // split-squat x2 (quads, hamstrings, glutes), hip-hinge x2
    // (hamstrings, glutes, back), hanging-leg-raise x2 (core),
    // calf-raise x2 (calves), dead-hang x2 (forearms).
    expect(plannedWeeklyVolume(seedProgram)).toEqual([
      { muscleGroup: 'chest', plannedSets: 4 },
      { muscleGroup: 'back', plannedSets: 7 },
      { muscleGroup: 'shoulders', plannedSets: 9 },
      { muscleGroup: 'triceps', plannedSets: 4 },
      { muscleGroup: 'biceps', plannedSets: 3 },
      { muscleGroup: 'forearms', plannedSets: 2 },
      { muscleGroup: 'quads', plannedSets: 4 },
      { muscleGroup: 'hamstrings', plannedSets: 4 },
      { muscleGroup: 'glutes', plannedSets: 6 },
      { muscleGroup: 'calves', plannedSets: 2 },
      { muscleGroup: 'core', plannedSets: 4 },
    ])
  })
})

describe('weeklyVolumeTargets', () => {
  it('compares planned sets with effective sets in the trailing week', () => {
    const targets = weeklyVolumeTargets(
      seedProgram,
      [
        // Two effective chest bouts (RIR 1 and 2) and one practice
        // set (RIR 4, not volume) and one future bout (ignored).
        microdose('dip', ['chest', 'shoulders', 'triceps'], NOW - DAY_MS, 1),
        microdose(
          'dip',
          ['chest', 'shoulders', 'triceps'],
          NOW - 2 * DAY_MS,
          2,
        ),
        microdose(
          'dip',
          ['chest', 'shoulders', 'triceps'],
          NOW - 3 * DAY_MS,
          4,
        ),
        microdose('dip', ['chest', 'shoulders', 'triceps'], NOW + DAY_MS, 1),
      ],
      NOW,
    )
    const chest = targets.find((t) => t.muscleGroup === 'chest')
    expect(chest).toEqual({
      muscleGroup: 'chest',
      plannedSets: 4,
      completedSets: 2,
      difference: -2,
      status: 'below',
    })
    const back = targets.find((t) => t.muscleGroup === 'back')
    expect(back?.status).toBe('below')
    expect(back?.completedSets).toBe(0)
  })

  it('marks met and above targets', () => {
    const bouts = Array.from({ length: 5 }, (_, i) =>
      microdose('dip', ['chest'], NOW - i * DAY_MS, 1),
    )
    const targets = weeklyVolumeTargets(seedProgram, bouts, NOW)
    expect(targets.find((t) => t.muscleGroup === 'chest')).toMatchObject({
      plannedSets: 4,
      completedSets: 5,
      status: 'above',
    })
  })
})

describe('adherenceSummary', () => {
  it('reports planned occurrences against trailing-week bouts per exercise', () => {
    const summary = adherenceSummary(
      seedProgram,
      [
        microdose('pullup', ['back'], NOW - DAY_MS),
        microdose('pullup', ['back'], NOW - 2 * DAY_MS),
        // Outside the trailing week and future: ignored.
        microdose('pullup', ['back'], NOW - 7 * DAY_MS),
        microdose('pullup', ['back'], NOW + DAY_MS),
      ],
      NOW,
    )
    const pullup = summary.exercises.find((e) => e.exerciseId === 'pullup')
    // Pull-Up appears on all three days; 2 of the dose range 2–3.
    expect(pullup).toMatchObject({
      name: 'Pull-Up',
      plannedBouts: 3,
      completedBouts: 2,
      min: 2,
      max: 3,
      status: 'within',
      onePerDay: true,
    })
    expect(summary.plannedBouts).toBe(21)
    expect(summary.completedBouts).toBe(2)
    expect(summary.adherencePercent).toBe(10)
    expect(summary.exercises.map((e) => e.exerciseId)[0]).toBe('pullup')
  })

  it('flags below-dose exercises with no completions', () => {
    const summary = adherenceSummary(seedProgram, [], NOW)
    expect(summary.completedBouts).toBe(0)
    expect(summary.adherencePercent).toBe(0)
    for (const exercise of summary.exercises) {
      expect(exercise.status).toBe('below')
      expect(exercise.completedBouts).toBe(0)
    }
  })
})

describe('repTrendSummary', () => {
  it('reports no-history when nothing was completed this week', () => {
    expect(
      repTrendSummary([progression('pullup', NOW - 8 * DAY_MS, 8)], NOW),
    ).toEqual({
      totalBouts: 0,
      degradedBouts: 0,
      degradedExerciseIds: [],
      trend: 'no-history',
    })
  })

  it('reports holding when later bouts stay at or above 80% of the earlier best', () => {
    const summary = repTrendSummary(
      [
        progression('pullup', NOW - DAY_MS, 10),
        progression('pullup', NOW - DAY_MS + 3_600_000, 8),
      ],
      NOW,
    )
    expect(summary).toMatchObject({
      totalBouts: 2,
      degradedBouts: 0,
      trend: 'holding',
    })
  })

  it('reports falling when a later bout drops below 80% of the earlier best', () => {
    const summary = repTrendSummary(
      [
        progression('pullup', NOW - DAY_MS, 10),
        progression('pullup', NOW - DAY_MS + 3_600_000, 7),
        progression('dip', NOW - 2 * DAY_MS, 7),
      ],
      NOW,
    )
    expect(summary).toMatchObject({
      totalBouts: 3,
      degradedBouts: 1,
      degradedExerciseIds: ['pullup'],
      trend: 'falling',
    })
  })
})
