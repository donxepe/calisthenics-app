import { describe, expect, it } from 'vitest'
import {
  boutTier,
  boutTrack,
  emptySheet,
  isPartialBoutRecord,
  migrateBout,
  migrateProfile,
  migrateSheet,
  SCHEMA_VERSION,
  sheetKey,
} from './records'

describe('migrateProfile', () => {
  it('passes a current-schema profile through', () => {
    const profile = {
      schemaVersion: SCHEMA_VERSION,
      id: 'athlete-1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'low' as const,
      volumeTier: 'complete' as const,
      exerciseLevels: { pullup: 'scapular-pull' },
      createdAt: 100,
      updatedAt: 200,
    }
    expect(migrateProfile(profile)).toEqual(profile)
  })

  it('defaults old profiles without tier or level fields to Middle with no overrides', () => {
    const migrated = migrateProfile({
      schemaVersion: SCHEMA_VERSION,
      id: 'athlete-1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'low',
      createdAt: 100,
      updatedAt: 200,
    })
    expect(migrated?.volumeTier).toBe('middle')
    expect(migrated?.exerciseLevels).toEqual({})
    expect(
      migrateProfile({ id: 'a', name: 'A', legsActivity: 'high' })
        ?.volumeTier,
    ).toBe('middle')
  })

  it('keeps a valid tier and level overrides on legacy migration', () => {
    const migrated = migrateProfile({
      id: 'a',
      name: 'A',
      volumeTier: 'complete',
      exerciseLevels: { pullup: 'negative-pullup', bad: 42 },
    })
    expect(migrated?.volumeTier).toBe('complete')
    expect(migrated?.exerciseLevels).toEqual({ pullup: 'negative-pullup' })
  })

  it('migrates a v1 profile with legsActivity on read', () => {
    const migrated = migrateProfile({
      id: 'athlete-1',
      name: 'Athlete One',
      legsActivity: 'high',
    })
    expect(migrated).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      id: 'athlete-1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'high',
    })
  })

  it('defaults missing or unknown legacy activity to normal', () => {
    expect(
      migrateProfile({ id: 'a', name: 'A', legsActivity: 'extreme' })
        ?.externalLowerBodyActivity,
    ).toBe('normal')
    expect(
      migrateProfile({ schemaVersion: 1, id: 'a', name: 'A' })
        ?.externalLowerBodyActivity,
    ).toBe('normal')
  })

  it('returns null for corrupt profiles instead of throwing', () => {
    expect(migrateProfile(null)).toBeNull()
    expect(migrateProfile('athlete-1')).toBeNull()
    expect(migrateProfile({ id: 'a' })).toBeNull()
    expect(migrateProfile({ id: 42, name: 'A' })).toBeNull()
    expect(
      migrateProfile({
        schemaVersion: SCHEMA_VERSION + 1,
        id: 'a',
        name: 'A',
        externalLowerBodyActivity: 'low',
        createdAt: 0,
        updatedAt: 0,
      }),
    ).toBeNull()
  })
})

describe('migrateBout', () => {
  it('passes a current-schema bout through', () => {
    const bout = {
      schemaVersion: SCHEMA_VERSION,
      id: 'bout-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      levelId: 'pullup',
      completedAt: 1_700_000_000_000,
      sets: [{ kind: 'reps' as const, reps: 8, rir: 1 }],
    }
    expect(migrateBout(bout)).toEqual(bout)
  })

  it('keeps tier, track, and partial fields on current bouts and labels legacy bouts', () => {
    const tagged = {
      schemaVersion: SCHEMA_VERSION,
      id: 'bout-2',
      profileId: 'athlete-1',
      exerciseId: 'front-lever',
      levelId: 'front-lever',
      completedAt: 1_700_000_000_000,
      sets: [{ kind: 'time' as const, seconds: 12, rir: 1 }],
      volumeTier: 'complete' as const,
      track: 'skill' as const,
      partial: true,
    }
    expect(migrateBout(tagged)).toEqual(tagged)
    expect(boutTier(tagged)).toBe('complete')
    expect(boutTrack(tagged)).toBe('skill')
    expect(isPartialBoutRecord(tagged)).toBe(true)

    const legacy = {
      schemaVersion: SCHEMA_VERSION,
      id: 'bout-3',
      volumeTier: undefined,
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      levelId: 'pullup',
      completedAt: 1_700_000_000_000,
      sets: [{ kind: 'reps' as const, reps: 8, rir: 1 }],
    }
    expect(boutTier(legacy)).toBe('legacy')
    expect(boutTrack(legacy)).toBe('legacy')
    expect(isPartialBoutRecord(legacy)).toBe(true)
    expect(
      isPartialBoutRecord({
        sets: [
          { kind: 'reps', reps: 8, rir: 1 },
          { kind: 'reps', reps: 6, rir: 1 },
        ],
      }),
    ).toBe(false)
  })

  it('migrates a v1 flat rep bout: date, load and day become sets/completedAt/dayId', () => {
    const migrated = migrateBout({
      id: 'bout-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      levelId: 'weighted-pullup',
      day: 'day-a',
      date: '2026-01-05T08:00:00.000Z',
      reps: 8,
      rir: 1,
      load: 10,
      unit: 'kg',
    })
    expect(migrated).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      id: 'bout-1',
      dayId: 'day-a',
      completedAt: Date.parse('2026-01-05T08:00:00.000Z'),
      sets: [
        { kind: 'reps', reps: 8, rir: 1, addedLoad: { value: 10, unit: 'kg' } },
      ],
    })
  })

  it('migrates a v1 hold bout into a time set', () => {
    const migrated = migrateBout({
      id: 'bout-2',
      profileId: 'athlete-1',
      exerciseId: 'front-lever',
      levelId: 'front-lever',
      date: '2026-01-05T09:00:00.000Z',
      seconds: 15,
      rir: 1,
    })
    expect(migrated?.sets).toEqual([{ kind: 'time', seconds: 15, rir: 1 }])
  })

  it('returns null for corrupt bouts', () => {
    expect(migrateBout(undefined)).toBeNull()
    expect(
      migrateBout({
        id: 'b',
        profileId: 'p',
        exerciseId: 'pullup',
        levelId: 'pullup',
        reps: 8,
        rir: 1,
      }),
    ).toBeNull() // no date / completedAt
    expect(
      migrateBout({
        id: 'b',
        profileId: 'p',
        exerciseId: 'pullup',
        levelId: 'pullup',
        date: '2026-01-05T08:00:00.000Z',
        reps: 0,
        rir: 1,
      }),
    ).toBeNull()
    expect(
      migrateBout({
        id: 'b',
        profileId: 'p',
        exerciseId: 'pullup',
        levelId: 'pullup',
        date: '2026-01-05T08:00:00.000Z',
        reps: 8,
        rir: 'one',
      }),
    ).toBeNull()
    expect(
      migrateBout({
        schemaVersion: 3,
        id: 'b',
        profileId: 'p',
        exerciseId: 'pullup',
        levelId: 'pullup',
        completedAt: 1,
        sets: [{ kind: 'reps', reps: 8, rir: 1 }],
      }),
    ).toBeNull()
  })
})

describe('migrateSheet', () => {
  it('passes a current-schema sheet through', () => {
    const sheet = {
      schemaVersion: SCHEMA_VERSION,
      id: sheetKey('athlete-1', 'pullup'),
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: [{ kind: 'reps' as const, reps: 6, rir: 1 }],
      updatedAt: 42,
    }
    expect(migrateSheet(sheet)).toEqual(sheet)
  })

  it('migrates a v1 flat pending entry into entries', () => {
    const migrated = migrateSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      reps: 6,
      rir: 1,
    })
    expect(migrated).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      id: sheetKey('athlete-1', 'pullup'),
      entries: [{ kind: 'reps', reps: 6, rir: 1 }],
    })
  })

  it('migrates a v1 legacy sets array', () => {
    const migrated = migrateSheet({
      profileId: 'athlete-1',
      exerciseId: 'front-lever',
      day: 'day-a',
      sets: [{ seconds: 12, rir: 1 }],
    })
    expect(migrated).toMatchObject({
      id: sheetKey('athlete-1', 'front-lever'),
      dayId: 'day-a',
      entries: [{ kind: 'time', seconds: 12, rir: 1 }],
    })
  })

  it('keeps an empty sheet empty (the safe fallback shape)', () => {
    expect(migrateSheet(emptySheet('athlete-1', 'pullup'))).toEqual(
      emptySheet('athlete-1', 'pullup'),
    )
  })

  it('returns null for corrupt sheets', () => {
    expect(migrateSheet(null)).toBeNull()
    expect(migrateSheet({ profileId: 'athlete-1' })).toBeNull()
    expect(
      migrateSheet({
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        entries: [{ kind: 'reps', reps: 6, rir: 99 }],
      }),
    ).toBeNull()
    expect(
      migrateSheet({
        schemaVersion: SCHEMA_VERSION,
        id: 'wrong-key',
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        entries: [],
        updatedAt: 0,
      }),
    ).toBeNull()
  })
})
