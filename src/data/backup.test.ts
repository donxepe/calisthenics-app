import 'fake-indexeddb/auto'

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  APP_ID,
  BackupParseError,
  buildExport,
  downloadExport,
  exportToFile,
  importBackup,
  parseBackup,
  serializeExport,
} from './backup'
import { createDb, type CalisthenicsDb } from './db'
import { createRepository, type StorageRepository } from './repository'
import { SCHEMA_VERSION } from './records'
import type { BoutRecord, ProfileRecord, SheetRecord } from './records'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo(): Promise<{
  db: CalisthenicsDb
  repo: StorageRepository
}> {
  const db = createDb(`calisthenics-backup-test-${++dbCounter}`)
  await db.open()
  openDbs.push(db)
  return { db, repo: createRepository(db) }
}

afterEach(async () => {
  vi.restoreAllMocks()
  delete (URL as unknown as Record<string, unknown>)['createObjectURL']
  delete (URL as unknown as Record<string, unknown>)['revokeObjectURL']
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

const FIXED_MS = Date.UTC(2026, 0, 5, 8, 0, 0)

async function seedSource(repo: StorageRepository): Promise<void> {
  await repo.saveProfile({
    id: 'athlete-1',
    name: 'Athlete One',
    externalLowerBodyActivity: 'high',
  })
  await repo.saveProfile({
    id: 'athlete-2',
    name: 'Athlete Two',
    externalLowerBodyActivity: 'low',
  })
  await repo.saveBout({
    id: 'bout-1',
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'pullup',
    completedAt: 1_700_000_000_000,
    sets: [{ kind: 'reps', reps: 8, rir: 1 }],
  })
  await repo.saveBout({
    id: 'bout-2',
    profileId: 'athlete-1',
    exerciseId: 'dip',
    levelId: 'dip',
    completedAt: 1_700_000_100_000,
    sets: [{ kind: 'reps', reps: 6, rir: 1 }],
  })
  await repo.saveSheet({
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'pullup',
    entries: [{ kind: 'reps', reps: 6, rir: 1 }],
  })
  await repo.saveSheet({
    profileId: 'athlete-1',
    exerciseId: 'dip',
    entries: [],
  })
}

function profileRecord(
  id: string,
  activity: ProfileRecord['externalLowerBodyActivity'],
): ProfileRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    name: `Name ${id}`,
    externalLowerBodyActivity: activity,
    volumeTier: 'middle',
    exerciseLevels: {},
    createdAt: 1000,
    updatedAt: 2000,
  }
}

function boutRecord(id: string, profileId: string): BoutRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    profileId,
    exerciseId: 'pullup',
    levelId: 'pullup',
    completedAt: 1_700_000_000_000,
    sets: [{ kind: 'reps', reps: 8, rir: 1 }],
  }
}

function sheetRecord(profileId: string, exerciseId: string): SheetRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: `${profileId}:${exerciseId}`,
    profileId,
    exerciseId,
    entries: [{ kind: 'reps', reps: 7, rir: 1 }],
    updatedAt: 3000,
  }
}

describe('buildExport', () => {
  it('exports one envelope with app id, schema version, timestamp, and every profile’s settings', async () => {
    const { repo } = await openRepo()
    await seedSource(repo)

    const backup = await buildExport(repo, FIXED_MS)

    expect(backup.appId).toBe(APP_ID)
    expect(backup.schemaVersion).toBe(SCHEMA_VERSION)
    expect(backup.exportedAt).toBe('2026-01-05T08:00:00.000Z')
    expect(backup.profiles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'athlete-1',
          externalLowerBodyActivity: 'high',
        }),
        expect.objectContaining({
          id: 'athlete-2',
          externalLowerBodyActivity: 'low',
        }),
      ]),
    )
    expect(backup.bouts.map((bout) => bout.id)).toEqual(['bout-1', 'bout-2'])
    // Empty sheets are not worth backing up.
    expect(backup.sheets).toEqual([
      expect.objectContaining({
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        entries: [{ kind: 'reps', reps: 6, rir: 1 }],
      }),
    ])

    // The serialized form round-trips through the parser.
    const parsed = parseBackup(serializeExport(backup))
    expect(parsed.profiles).toHaveLength(2)
    expect(parsed.bouts).toHaveLength(2)
  })

  it('round-trips tier, level overrides, and bout tier/track fields', async () => {
    const { repo } = await openRepo()
    await repo.saveProfile({
      id: 'athlete-1',
      name: 'Athlete One',
      volumeTier: 'complete',
      exerciseLevels: { pullup: 'scapular-pull' },
    })
    await repo.saveBout({
      id: 'bout-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      levelId: 'scapular-pull',
      completedAt: 1_700_000_000_000,
      sets: [
        { kind: 'reps', reps: 8, rir: 1 },
        { kind: 'reps', reps: 7, rir: 1 },
      ],
      volumeTier: 'complete',
      track: 'hypertrophy',
      partial: false,
    })
    await repo.saveBout({
      id: 'bout-2',
      profileId: 'athlete-1',
      exerciseId: 'front-lever',
      levelId: 'front-lever',
      completedAt: 1_700_000_100_000,
      sets: [{ kind: 'time', seconds: 12, rir: 1 }],
      volumeTier: 'complete',
      track: 'skill',
      partial: true,
    })

    const backup = await buildExport(repo, FIXED_MS)
    expect(backup.profiles[0]).toMatchObject({
      volumeTier: 'complete',
      exerciseLevels: { pullup: 'scapular-pull' },
    })
    const parsed = parseBackup(serializeExport(backup))
    expect(parsed.profiles[0]?.volumeTier).toBe('complete')
    expect(parsed.profiles[0]?.exerciseLevels).toEqual({
      pullup: 'scapular-pull',
    })
    expect(parsed.bouts.find((bout) => bout.id === 'bout-1')).toMatchObject({
      volumeTier: 'complete',
      track: 'hypertrophy',
    })
    expect(parsed.bouts.find((bout) => bout.id === 'bout-2')).toMatchObject({
      track: 'skill',
      partial: true,
    })
  })

  it('imports old backups without tier fields as Middle with no overrides', async () => {
    const { repo } = await openRepo()
    const report = await importBackup(repo, {
      appId: APP_ID,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [
        {
          schemaVersion: SCHEMA_VERSION,
          id: 'legacy-1',
          name: 'Legacy',
          externalLowerBodyActivity: 'low',
          createdAt: 1000,
          updatedAt: 2000,
        },
      ],
      sheets: [],
      bouts: [],
    })
    expect(report.profilesAdded).toBe(1)
    expect(await repo.getProfile('legacy-1')).toMatchObject({
      volumeTier: 'middle',
      exerciseLevels: {},
    })
  })
})

describe('exportToFile / downloadExport', () => {
  it('downloads exactly one file', async () => {
    const { repo } = await openRepo()
    await seedSource(repo)

    const createObjectURL = vi.fn(() => 'blob:mock-backup')
    const revokeObjectURL = vi.fn()
    ;(URL as unknown as Record<string, unknown>)['createObjectURL'] =
      createObjectURL
    ;(URL as unknown as Record<string, unknown>)['revokeObjectURL'] =
      revokeObjectURL
    const clicks: { download: string; href: string }[] = []
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {
        const anchor = document.querySelector('a[download]')
        clicks.push({
          download: anchor?.getAttribute('download') ?? '',
          href: anchor?.getAttribute('href') ?? '',
        })
      })

    const backup = await exportToFile(repo, { exportedAtMs: FIXED_MS })

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-backup')
    expect(clicks).toEqual([
      {
        download: 'calisthenics-backup-2026-01-05T08-00-00-000Z.json',
        href: 'blob:mock-backup',
      },
    ])
    expect(backup.appId).toBe(APP_ID)
    expect(document.querySelector('a[download]')).toBeNull()

    // downloadExport reuses the same single-file path.
    await downloadExport(backup)
    expect(createObjectURL).toHaveBeenCalledTimes(2)
  })
})

describe('importBackup', () => {
  it('imports a backup, and importing it twice creates no duplicate bouts', async () => {
    const source = await openRepo()
    await seedSource(source.repo)
    const file = serializeExport(await buildExport(source.repo, FIXED_MS))

    const { repo } = await openRepo()
    const first = await importBackup(repo, file)
    expect(first).toMatchObject({
      profilesAdded: 2,
      profilesKept: 0,
      boutsAdded: 2,
      boutsSkippedDuplicate: 0,
      sheetsRestored: 1,
      sheetsSkippedLive: 0,
      unknownProfiles: [],
    })
    expect(await repo.getProfile('athlete-1')).toMatchObject({
      externalLowerBodyActivity: 'high',
    })
    expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 6, rir: 1 },
    ])

    const second = await importBackup(repo, file)
    expect(second).toMatchObject({
      profilesAdded: 0,
      profilesKept: 2,
      boutsAdded: 0,
      boutsSkippedDuplicate: 2,
      sheetsRestored: 0,
      // The sheet restored by the first import is now live.
      sheetsSkippedLive: 1,
    })
    const bouts = await repo.getBoutsForProfile('athlete-1')
    expect(bouts.map((bout) => bout.id).sort()).toEqual(['bout-1', 'bout-2'])
  })

  it('does not clobber a live sheet, but restores into an empty one', async () => {
    const source = await openRepo()
    await seedSource(source.repo)
    const file = serializeExport(await buildExport(source.repo, FIXED_MS))

    const { repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    await repo.saveSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: [{ kind: 'reps', reps: 9, rir: 0 }],
    })
    const report = await importBackup(repo, file)
    expect(report).toMatchObject({ sheetsRestored: 0, sheetsSkippedLive: 1 })
    expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 9, rir: 0 },
    ])

    const { repo: emptyRepo } = await openRepo()
    await emptyRepo.saveSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: [],
    })
    const emptyReport = await importBackup(emptyRepo, file)
    expect(emptyReport.sheetsRestored).toBe(1)
    expect((await emptyRepo.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 6, rir: 1 },
    ])
  })

  it('keeps local profile settings when the profile already exists', async () => {
    const { repo } = await openRepo()
    await repo.saveProfile({
      id: 'athlete-1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'low',
    })
    const backup = {
      appId: APP_ID,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [profileRecord('athlete-1', 'high')],
      sheets: [],
      bouts: [boutRecord('bout-1', 'athlete-1')],
    }

    const report = await importBackup(repo, backup)
    expect(report).toMatchObject({
      profilesAdded: 0,
      profilesKept: 1,
      boutsAdded: 1,
    })
    expect(await repo.getProfile('athlete-1')).toMatchObject({
      externalLowerBodyActivity: 'low',
    })
  })

  it('skips and reports unknown profiles and their bouts/sheets', async () => {
    const { repo } = await openRepo()
    const backup = {
      appId: APP_ID,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [
        profileRecord('known-1', 'normal'),
        { id: 'bad-profile', name: 42 },
      ],
      sheets: [sheetRecord('ghost-1', 'pullup')],
      bouts: [
        boutRecord('ghost-bout', 'ghost-1'),
        boutRecord('ok-bout', 'known-1'),
      ],
    }

    const report = await importBackup(repo, backup)
    expect(report.unknownProfiles).toEqual(['bad-profile', 'ghost-1'])
    expect(report).toMatchObject({
      profilesAdded: 1,
      boutsAdded: 1,
      sheetsRestored: 0,
    })
    expect(await repo.getBout('ghost-bout')).toBeNull()
    expect(await repo.getBout('ok-bout')).not.toBeNull()
  })

  it('migrates an older-schema backup on import', async () => {
    const { repo } = await openRepo()
    const legacy = {
      appId: APP_ID,
      schemaVersion: 1,
      exportedAt: '2026-01-05T08:00:00.000Z',
      profiles: [
        { id: 'legacy-1', name: 'Legacy Athlete', legsActivity: 'high' },
      ],
      sheets: [{ profileId: 'legacy-1', exerciseId: 'dip', reps: 6, rir: 1 }],
      bouts: [
        {
          id: 'legacy-bout',
          profileId: 'legacy-1',
          exerciseId: 'pullup',
          levelId: 'pullup',
          date: '2026-01-05T08:00:00.000Z',
          reps: 8,
          rir: 1,
        },
      ],
    }

    const report = await importBackup(repo, legacy)
    expect(report).toMatchObject({
      profilesAdded: 1,
      boutsAdded: 1,
      sheetsRestored: 1,
    })
    expect(await repo.getProfile('legacy-1')).toMatchObject({
      externalLowerBodyActivity: 'high',
      schemaVersion: SCHEMA_VERSION,
    })
    expect((await repo.getBoutsForProfile('legacy-1'))[0]?.sets).toEqual([
      { kind: 'reps', reps: 8, rir: 1 },
    ])
  })

  it('rejects a wholesale-bad file and writes nothing', async () => {
    const { repo } = await openRepo()
    const badFiles: unknown[] = [
      'not json',
      {
        appId: 'someone-else',
        schemaVersion: SCHEMA_VERSION,
        exportedAt: '2026-01-05T08:00:00.000Z',
        profiles: [],
        sheets: [],
        bouts: [],
      },
      {
        appId: APP_ID,
        schemaVersion: SCHEMA_VERSION + 1,
        exportedAt: '2026-01-05T08:00:00.000Z',
        profiles: [],
        sheets: [],
        bouts: [],
      },
      {
        appId: APP_ID,
        schemaVersion: SCHEMA_VERSION,
        exportedAt: 'not-a-date',
        profiles: [],
        sheets: [],
        bouts: [],
      },
      {
        appId: APP_ID,
        schemaVersion: SCHEMA_VERSION,
        exportedAt: '2026-01-05T08:00:00.000Z',
        profiles: 'nope',
        sheets: [],
        bouts: [],
      },
    ]
    for (const bad of badFiles) {
      await expect(importBackup(repo, bad)).rejects.toBeInstanceOf(
        BackupParseError,
      )
    }
    expect(await repo.listProfiles()).toEqual([])
  })
})
