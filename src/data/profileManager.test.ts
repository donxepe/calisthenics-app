import 'fake-indexeddb/auto'

import { afterEach, describe, expect, it } from 'vitest'
import { buildExport, importBackup, serializeExport } from './backup'
import { createDb, type CalisthenicsDb } from './db'
import {
  createProfileManager,
  ProfileNotFoundError,
  type ProfileManager,
} from './profileManager'
import { createRepository, type StorageRepository } from './repository'
import { SCHEMA_VERSION, type ProfileRecord } from './records'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openManager(nextSuffix: () => string): Promise<{
  db: CalisthenicsDb
  repo: StorageRepository
  manager: ProfileManager
}> {
  const db = createDb(`calisthenics-profile-manager-test-${++dbCounter}`)
  await db.open()
  openDbs.push(db)
  const repo = createRepository(db)
  return { db, repo, manager: createProfileManager(repo, { nextSuffix }) }
}

afterEach(async () => {
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

/** Deterministic suffixes, one per creation attempt, then a fallback. */
function suffixQueue(...values: string[]): () => string {
  const queue = [...values]
  let fallback = 0
  return () => queue.shift() ?? `fallback-${++fallback}`
}

describe('profile creation', () => {
  it('creates a generic profile, defaults the activity, and selects it', async () => {
    const { manager, repo } = await openManager(suffixQueue('a1'))

    const created = await manager.createProfile({ name: '  Athlete One  ' })

    expect(created).toMatchObject({
      id: 'athlete-one-a1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'normal',
      volumeTier: 'middle',
      exerciseLevels: {},
    })
    expect(manager.getActiveProfileId()).toBe('athlete-one-a1')
    expect(await manager.getActiveProfile()).toMatchObject({
      id: 'athlete-one-a1',
      externalLowerBodyActivity: 'normal',
    })
    expect(await repo.getProfile('athlete-one-a1')).not.toBeNull()
    expect((await manager.listProfiles()).map((p) => p.id)).toEqual([
      'athlete-one-a1',
    ])
  })

  it('keeps an explicit activity level and can create without selecting', async () => {
    const { manager } = await openManager(suffixQueue('low1', 'high1'))

    const low = await manager.createProfile({
      name: 'Low',
      externalLowerBodyActivity: 'low',
    })
    const high = await manager.createProfile(
      { name: 'High', externalLowerBodyActivity: 'high' },
      { select: false },
    )

    expect(low.externalLowerBodyActivity).toBe('low')
    expect(high.externalLowerBodyActivity).toBe('high')
    // Creating without selecting leaves the previously selected profile.
    expect(manager.getActiveProfileId()).toBe(low.id)
    expect(await manager.getActiveProfile()).toMatchObject({ id: low.id })
  })

  it('rejects a blank name or an invalid activity and stores nothing', async () => {
    const { manager, repo } = await openManager(suffixQueue('x1'))

    await expect(manager.createProfile({ name: '   ' })).rejects.toThrow(
      RangeError,
    )
    await expect(
      manager.createProfile({
        name: 'Athlete',
        externalLowerBodyActivity: 'extreme' as never,
      }),
    ).rejects.toThrow(RangeError)

    expect(await repo.listProfiles()).toEqual([])
    expect(manager.getActiveProfileId()).toBeNull()
  })

  it('retries with a fresh suffix instead of overwriting an existing profile', async () => {
    const { manager, repo } = await openManager(suffixQueue('dup', 'unique'))
    await repo.saveProfile({
      id: 'athlete-dup',
      name: 'Existing Athlete',
      externalLowerBodyActivity: 'low',
    })

    const created = await manager.createProfile({ name: 'Athlete' })

    expect(created.id).toBe('athlete-unique')
    expect(await repo.getProfile('athlete-dup')).toMatchObject({
      name: 'Existing Athlete',
      externalLowerBodyActivity: 'low',
    })
    expect((await repo.listProfiles()).map((p) => p.id).sort()).toEqual([
      'athlete-dup',
      'athlete-unique',
    ])
  })
})

describe('profile selection', () => {
  it('starts with no active profile or seed program', async () => {
    const { manager } = await openManager(suffixQueue('a1'))
    expect(manager.getActiveProfileId()).toBeNull()
    expect(await manager.getActiveProfile()).toBeNull()
    expect(await manager.activeSeedProgram()).toBeNull()
  })

  it('selects a stored profile and reports an unknown id without switching', async () => {
    const { manager } = await openManager(suffixQueue('a1', 'b2'))
    const first = await manager.createProfile({ name: 'First' })
    const second = await manager.createProfile({ name: 'Second' })

    await expect(manager.selectProfile('  ghost  ')).rejects.toBeInstanceOf(
      ProfileNotFoundError,
    )
    expect(manager.getActiveProfileId()).toBe(second.id)

    const selected = await manager.selectProfile(first.id)
    expect(selected).toMatchObject({ id: first.id, name: 'First' })
    expect(manager.getActiveProfileId()).toBe(first.id)
  })
})

describe('switching profiles', () => {
  it('preserves every profile\u2019s in-progress sheets', async () => {
    const { manager, repo } = await openManager(suffixQueue('a1', 'b2'))
    const first = await manager.createProfile({
      name: 'First',
      externalLowerBodyActivity: 'low',
    })
    const second = await manager.createProfile({
      name: 'Second',
      externalLowerBodyActivity: 'high',
    })

    await repo.saveSheet({
      profileId: first.id,
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      entries: [{ kind: 'reps', reps: 6, rir: 1 }],
    })
    await repo.saveSheet({
      profileId: second.id,
      exerciseId: 'dip',
      dayId: 'day-a',
      levelId: 'dip',
      entries: [{ kind: 'reps', reps: 7, rir: 1 }],
    })

    // Switch away and back: selection alone must not write sheets.
    await manager.selectProfile(second.id)
    await manager.selectProfile(first.id)
    await manager.selectProfile(second.id)

    expect((await repo.getSheet(first.id, 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 6, rir: 1 },
    ])
    expect((await repo.getSheet(second.id, 'dip')).entries).toEqual([
      { kind: 'reps', reps: 7, rir: 1 },
    ])
    expect((await repo.listActiveSheets(first.id)).map((s) => s.id)).toEqual([
      `${first.id}:pullup`,
    ])
    expect((await repo.listActiveSheets(second.id)).map((s) => s.id)).toEqual([
      `${second.id}:dip`,
    ])
  })
})

describe('seed-plan variants', () => {
  it('follows the active profile\u2019s activity and updates when it changes', async () => {
    const { manager } = await openManager(suffixQueue('a1', 'b2'))
    const low = await manager.createProfile({
      name: 'Low',
      externalLowerBodyActivity: 'low',
    })
    const high = await manager.createProfile({
      name: 'High',
      externalLowerBodyActivity: 'high',
    })

    expect((await manager.activeSeedProgram())?.id).toBe('middle-program-high')
    await manager.selectProfile(low.id)
    expect((await manager.activeSeedProgram())?.id).toBe('middle-program-low')
    await manager.selectProfile(high.id)

    const before = await manager.getActiveProfile()
    const updated = await manager.updateExternalLowerBodyActivity(
      high.id,
      'normal',
    )
    expect(updated).toMatchObject({
      id: high.id,
      name: 'High',
      externalLowerBodyActivity: 'normal',
    })
    // An activity change preserves identity and creation time.
    expect(updated.createdAt).toBe(before?.createdAt)
    expect((await manager.activeSeedProgram())?.id).toBe('middle-program')
  })

  it('rejects activity updates for unknown profiles and invalid levels', async () => {
    const { manager } = await openManager(suffixQueue('a1'))
    const created = await manager.createProfile({ name: 'Athlete' })

    await expect(
      manager.updateExternalLowerBodyActivity('ghost', 'low'),
    ).rejects.toBeInstanceOf(ProfileNotFoundError)
    await expect(
      manager.updateExternalLowerBodyActivity(created.id, 'extreme' as never),
    ).rejects.toThrow(RangeError)

    // The failed updates left the stored setting untouched.
    expect((await manager.getActiveProfile())?.externalLowerBodyActivity).toBe(
      'normal',
    )
  })
})

describe('export and import with profiles', () => {
  it('derives the program from tier, activity, and level overrides', async () => {
    const { manager } = await openManager(suffixQueue('a1'))
    const created = await manager.createProfile({
      name: 'Athlete',
      volumeTier: 'complete',
      exerciseLevels: { pullup: 'scapular-pull' },
    })
    expect(created.volumeTier).toBe('complete')
    expect(created.exerciseLevels).toEqual({ pullup: 'scapular-pull' })
    const program = await manager.activeSeedProgram()
    expect(program?.id).toBe('complete-program')
    expect(program?.volumeTier).toBe('complete')
    const pullup = program?.days
      .flatMap((day) => day.exercises)
      .find((exercise) => exercise.id === 'pullup')
    expect(pullup?.ladder.currentLevelId).toBe('scapular-pull')
  })

  it('selects a tier and a current level, validating levels against the ladder', async () => {
    const { manager } = await openManager(suffixQueue('a1'))
    const created = await manager.createProfile({ name: 'Athlete' })

    const tiered = await manager.setVolumeTier(created.id, 'complete')
    expect(tiered.volumeTier).toBe('complete')
    expect((await manager.activeSeedProgram())?.id).toBe('complete-program')

    const leveled = await manager.setExerciseLevel(
      created.id,
      'pullup',
      'chair-assisted-pullup',
    )
    expect(leveled.exerciseLevels).toEqual({
      pullup: 'chair-assisted-pullup',
    })
    expect(leveled.volumeTier).toBe('complete')

    await expect(
      manager.setExerciseLevel(created.id, 'pullup', 'no-such-level'),
    ).rejects.toThrow(RangeError)
    await expect(
      manager.setExerciseLevel(created.id, 'no-such-exercise', 'pullup'),
    ).rejects.toThrow(RangeError)
    await expect(manager.setVolumeTier('ghost', 'complete')).rejects.toBeInstanceOf(
      ProfileNotFoundError,
    )
    await expect(
      manager.setVolumeTier(created.id, 'minimum' as never),
    ).rejects.toThrow(RangeError)

    // Failed updates left the stored settings untouched.
    const after = await manager.getActiveProfile()
    expect(after?.volumeTier).toBe('complete')
    expect(after?.exerciseLevels).toEqual({
      pullup: 'chair-assisted-pullup',
    })
  })

  it('exports every profile\u2019s settings, sheets, and history', async () => {
    const { manager, repo } = await openManager(
      suffixQueue('low1', 'norm1', 'high1'),
    )
    const low = await manager.createProfile({
      name: 'Low',
      externalLowerBodyActivity: 'low',
    })
    const normal = await manager.createProfile({ name: 'Normal' })
    const high = await manager.createProfile({
      name: 'High',
      externalLowerBodyActivity: 'high',
    })

    await repo.saveSheet({
      profileId: low.id,
      exerciseId: 'pullup',
      entries: [{ kind: 'reps', reps: 6, rir: 1 }],
    })
    await repo.saveBout({
      id: 'bout-1',
      profileId: high.id,
      exerciseId: 'dip',
      levelId: 'dip',
      completedAt: 1_700_000_000_000,
      sets: [{ kind: 'reps', reps: 8, rir: 1 }],
    })

    const backup = await buildExport(repo, Date.UTC(2026, 0, 5, 8, 0, 0))

    expect(backup.profiles).toHaveLength(3)
    expect(backup.profiles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: low.id,
          externalLowerBodyActivity: 'low',
        }),
        expect.objectContaining({
          id: normal.id,
          externalLowerBodyActivity: 'normal',
        }),
        expect.objectContaining({
          id: high.id,
          externalLowerBodyActivity: 'high',
        }),
      ]),
    )
    expect(backup.sheets).toEqual([
      expect.objectContaining({ profileId: low.id, exerciseId: 'pullup' }),
    ])
    expect(backup.bouts.map((bout) => bout.id)).toEqual(['bout-1'])
    expect(serializeExport(backup)).toContain('"externalLowerBodyActivity"')
  })

  it('skips and reports an unknown profile, keeping local settings', async () => {
    const { manager, repo } = await openManager(suffixQueue('a1'))
    const known = await manager.createProfile({
      name: 'Known',
      externalLowerBodyActivity: 'low',
    })

    const knownProfile: ProfileRecord = {
      schemaVersion: SCHEMA_VERSION,
      id: known.id,
      name: 'Known',
      // The backup claims 'high'; the local setting must win.
      externalLowerBodyActivity: 'high',
      volumeTier: 'middle',
      exerciseLevels: {},
      createdAt: 1000,
      updatedAt: 2000,
    }
    const backup = {
      appId: 'calisthenics-app',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [
        knownProfile,
        // Corrupt entry: a name that is not a string.
        { id: 'bad-profile', name: 42 },
      ],
      sheets: [
        {
          schemaVersion: SCHEMA_VERSION,
          id: 'ghost-1:pullup',
          profileId: 'ghost-1',
          exerciseId: 'pullup',
          entries: [{ kind: 'reps', reps: 7, rir: 1 }],
          updatedAt: 3000,
        },
      ],
      bouts: [
        {
          schemaVersion: SCHEMA_VERSION,
          id: 'ghost-bout',
          profileId: 'ghost-1',
          exerciseId: 'pullup',
          levelId: 'pullup',
          completedAt: 1_700_000_000_000,
          sets: [{ kind: 'reps', reps: 8, rir: 1 }],
        },
        {
          schemaVersion: SCHEMA_VERSION,
          id: 'ok-bout',
          profileId: known.id,
          exerciseId: 'pullup',
          levelId: 'pullup',
          completedAt: 1_700_000_000_000,
          sets: [{ kind: 'reps', reps: 8, rir: 1 }],
        },
      ],
    }

    const report = await importBackup(repo, backup)

    expect(report.unknownProfiles).toEqual(['bad-profile', 'ghost-1'])
    expect(report).toMatchObject({
      profilesAdded: 0,
      profilesKept: 1,
      boutsAdded: 1,
      sheetsRestored: 0,
    })
    expect(await repo.getBout('ghost-bout')).toBeNull()
    expect(await repo.getBout('ok-bout')).not.toBeNull()
    expect((await repo.getSheet('ghost-1', 'pullup')).entries).toEqual([])
    expect(await repo.getProfile('bad-profile')).toBeNull()
    expect(await repo.getProfile(known.id)).toMatchObject({
      externalLowerBodyActivity: 'low',
    })
  })

  it('imports a profile\u2019s settings from a backup, then selects it', async () => {
    const { manager, repo } = await openManager(suffixQueue('a1'))
    const report = await importBackup(repo, {
      appId: 'calisthenics-app',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [
        {
          schemaVersion: SCHEMA_VERSION,
          id: 'imported-1',
          name: 'Imported',
          externalLowerBodyActivity: 'high',
          createdAt: 1000,
          updatedAt: 2000,
        },
      ],
      sheets: [],
      bouts: [],
    })
    expect(report.profilesAdded).toBe(1)
    const selected = await manager.selectProfile('imported-1')
    expect(selected.externalLowerBodyActivity).toBe('high')
    expect((await manager.activeSeedProgram())?.id).toBe('middle-program-high')
  })
})
