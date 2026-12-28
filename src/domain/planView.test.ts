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
      'middle-complete-tiers',
      'rir-1-effort',
      'compound-bias',
      'sfr-6-8',
      'warm-up-taper',
      'regression-ladders',
      'optional-skill-work',
      'scale-up-8-12-weeks',
      'experimental-caveat',
    ])
    const text = EVIDENCE_CARDS.map((card) => card.title + ' ' + card.body)
    const expectTopic = (index: number, pattern: RegExp) =>
      expect(text[index]).toMatch(pattern)
    expectTopic(0, /Middle/i)
    expectTopic(0, /Complete/i)
    expectTopic(0, /48 working sets/)
    expectTopic(0, /72 working sets/)
    expectTopic(1, /RIR 1/)
    expectTopic(1, /RIR 2 or harder/)
    expectTopic(2, /compound bias/i)
    expectTopic(2, /multi-joint/i)
    expectTopic(3, /6–8 rep/i)
    expectTopic(3, /stimulus-to-fatigue/i)
    expectTopic(4, /warm-up taper/i)
    expectTopic(4, /already warm/i)
    expectTopic(5, /regression/i)
    expectTopic(6, /optional skill/i)
    expectTopic(7, /8–12 weeks/)
    expectTopic(7, /advisory only/i)
    expectTopic(8, /experimental/i)
    expectTopic(8, /two-set/i)
    expectTopic(8, /not.*tested|not been tested/i)
  })

  it('never claims equivalence or inflates the dose', () => {
    const all = EVIDENCE_CARDS.map((card) => card.body).join(' ')
    expect(all).not.toMatch(/proven equivalent/i)
    expect(all).not.toMatch(/add more sets/i)
  })
})

describe('plannedWeeklyVolume', () => {
  it('counts two planned sets per day occurrence per targeted muscle', () => {
    // Hand-computed from the Middle program: every pool exercise
    // appears twice, each bout counts as two working sets.
    // chest: dip+pushup+pike (6 occ), back: pullup+table-row+hinge
    // (6), shoulders: pullup+table-row+dip+pushup+pike+shoulder
    // (12), triceps: dip+pushup+pike (6), biceps: pullup+table-row
    // (4), forearms: dead hang (2), quads: squat+split (4),
    // hamstrings: split+hinge (4), glutes: squat+split+hinge (6),
    // calves (2), core (2).
    expect(plannedWeeklyVolume(seedProgram)).toEqual([
      { muscleGroup: 'chest', plannedSets: 12 },
      { muscleGroup: 'back', plannedSets: 12 },
      { muscleGroup: 'shoulders', plannedSets: 24 },
      { muscleGroup: 'triceps', plannedSets: 12 },
      { muscleGroup: 'biceps', plannedSets: 8 },
      { muscleGroup: 'forearms', plannedSets: 4 },
      { muscleGroup: 'quads', plannedSets: 8 },
      { muscleGroup: 'hamstrings', plannedSets: 8 },
      { muscleGroup: 'glutes', plannedSets: 12 },
      { muscleGroup: 'calves', plannedSets: 4 },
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
      plannedSets: 12,
      completedSets: 2,
      difference: -10,
      status: 'below',
    })
    const back = targets.find((t) => t.muscleGroup === 'back')
    expect(back?.status).toBe('below')
    expect(back?.completedSets).toBe(0)
  })

  it('marks met and above targets', () => {
    const bouts = Array.from({ length: 13 }, (_, i) =>
      microdose('dip', ['chest'], NOW - i * 3_600_000, 1),
    )
    const targets = weeklyVolumeTargets(seedProgram, bouts, NOW)
    expect(targets.find((t) => t.muscleGroup === 'chest')).toMatchObject({
      plannedSets: 12,
      completedSets: 13,
      status: 'above',
    })
  })

  it('excludes skill bouts and bouts logged under another tier', () => {
    const targets = weeklyVolumeTargets(
      seedProgram,
      [
        { ...microdose('dip', ['chest'], NOW - DAY_MS, 1), track: 'skill' },
        {
          ...microdose('dip', ['chest'], NOW - 2 * DAY_MS, 1),
          volumeTier: 'complete',
        },
        microdose('dip', ['chest'], NOW - 3 * DAY_MS, 1),
      ],
      NOW,
    )
    expect(targets.find((t) => t.muscleGroup === 'chest')?.completedSets).toBe(1)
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
    // Pull-Up appears twice in Middle; 2 meets the Middle dose 2–2.
    expect(pullup).toMatchObject({
      name: 'Pull-Up',
      plannedBouts: 2,
      completedBouts: 2,
      min: 2,
      max: 2,
      status: 'within',
      onePerDay: true,
    })
    expect(summary.plannedBouts).toBe(24)
    expect(summary.completedBouts).toBe(2)
    expect(summary.adherencePercent).toBe(8)
    expect(summary.exercises.map((e) => e.exerciseId)[0]).toBe('pullup')
  })

  it('excludes partial bouts from completed planned bouts', () => {
    const summary = adherenceSummary(
      seedProgram,
      [
        { ...microdose('pullup', ['back'], NOW - DAY_MS), partial: true },
        microdose('pullup', ['back'], NOW - 2 * DAY_MS),
      ],
      NOW,
    )
    const pullup = summary.exercises.find((e) => e.exerciseId === 'pullup')
    expect(pullup?.completedBouts).toBe(1)
    expect(pullup?.status).toBe('below')
    expect(summary.completedBouts).toBe(1)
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
