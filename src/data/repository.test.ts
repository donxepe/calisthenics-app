import 'fake-indexeddb/auto'

import Dexie, { type Table } from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { createDb, type CalisthenicsDb } from './db'
import { createRepository } from './repository'
import { emptySheet, SCHEMA_VERSION, sheetKey } from './records'
import type { BoutRecord, ProfileRecord, SheetRecord } from './records'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo(): Promise<{
  db: CalisthenicsDb
  repo: ReturnType<typeof createRepository>
  name: string
}> {
  const name = `calisthenics-test-${++dbCounter}`
  const db = createDb(name)
  await db.open()
  openDbs.push(db)
  return { db, repo: createRepository(db), name }
}

afterEach(async () => {
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

const profileInput = {
  id: 'athlete-1',
  name: 'Athlete One',
  externalLowerBodyActivity: 'high' as const,
}

const boutInput = {
  id: 'bout-1',
  profileId: 'athlete-1',
  exerciseId: 'pullup',
  dayId: 'day-a',
  levelId: 'pullup',
  completedAt: 1_700_000_000_000,
  sets: [{ kind: 'reps' as const, reps: 8, rir: 1 }],
}

describe('persistence across reload', () => {
  it('survives closing and reopening the database (offline, no network)', async () => {
    const { db, repo, name } = await openRepo()
    await repo.saveProfile(profileInput)
    await repo.saveSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      entries: [{ kind: 'reps', reps: 6, rir: 1 }],
    })
    await repo.saveBout(boutInput)
    await db.close()
    openDbs.splice(openDbs.indexOf(db), 1)

    // A fresh instance over the same IndexedDB database is a reload.
    const reopened = createDb(name)
    await reopened.open()
    openDbs.push(reopened)
    const repo2 = createRepository(reopened)

    expect(await repo2.getProfile('athlete-1')).toMatchObject({
      name: 'Athlete One',
      externalLowerBodyActivity: 'high',
      schemaVersion: SCHEMA_VERSION,
    })
    expect((await repo2.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 6, rir: 1 },
    ])
    expect(await repo2.getBoutsForProfile('athlete-1')).toEqual([
      expect.objectContaining({ id: 'bout-1', completedAt: 1_700_000_000_000 }),
    ])
  })

  it('defaults external lower-body activity to normal', async () => {
    const { repo } = await openRepo()
    const saved = await repo.saveProfile({
      id: 'athlete-2',
      name: 'Athlete Two',
    })
    expect(saved.externalLowerBodyActivity).toBe('normal')
  })

  it('finishBout stores the bout and clears the sheet atomically', async () => {
    const { repo } = await openRepo()
    await repo.saveSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: [{ kind: 'reps', reps: 7, rir: 1 }],
    })
    await repo.finishBout(boutInput)
    expect(await repo.getBout('bout-1')).toMatchObject({ id: 'bout-1' })
    expect(await repo.getSheet('athlete-1', 'pullup')).toEqual(
      emptySheet('athlete-1', 'pullup'),
    )
  })

  it('lists bouts newest first', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({ ...boutInput, id: 'old', completedAt: 100 })
    await repo.saveBout({ ...boutInput, id: 'new', completedAt: 200 })
    const bouts = await repo.getBoutsForProfile('athlete-1')
    expect(bouts.map((bout) => bout.id)).toEqual(['new', 'old'])
  })
})

describe('corrupt values fall back safely', () => {
  it('returns an empty sheet for a corrupt sheet row and keeps working', async () => {
    const { db, repo } = await openRepo()
    await db.sheets.put({
      id: sheetKey('athlete-1', 'pullup'),
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: 'not-an-array',
      updatedAt: 1,
    } as unknown as SheetRecord)

    expect(await repo.getSheet('athlete-1', 'pullup')).toEqual(
      emptySheet('athlete-1', 'pullup'),
    )
    await repo.saveSheet({
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      entries: [{ kind: 'reps', reps: 5, rir: 1 }],
    })
    expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 5, rir: 1 },
    ])
  })

  it('returns null for a corrupt profile without hiding valid ones', async () => {
    const { db, repo } = await openRepo()
    await repo.saveProfile(profileInput)
    await db.profiles.put({
      id: 'corrupt',
      name: 42,
    } as unknown as ProfileRecord)

    expect(await repo.getProfile('corrupt')).toBeNull()
    expect(await repo.getProfile('missing')).toBeNull()
    expect((await repo.listProfiles()).map((profile) => profile.id)).toEqual([
      'athlete-1',
    ])
  })

  it('skips a corrupt bout in history while keeping valid bouts', async () => {
    const { db, repo } = await openRepo()
    await repo.saveBout(boutInput)
    await db.bouts.put({
      id: 'corrupt-bout',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      completedAt: 1_700_000_000_001,
      sets: 'garbage',
    } as unknown as BoutRecord)

    expect(
      (await repo.getBoutsForProfile('athlete-1')).map((b) => b.id),
    ).toEqual(['bout-1'])
    expect(await repo.getBout('corrupt-bout')).toBeNull()
  })
})

describe('older-schema fixture migrates on read', () => {
  it('migrates v1 rows written directly to the tables', async () => {
    const { db, repo } = await openRepo()
    await db.profiles.put({
      id: 'legacy-1',
      name: 'Legacy Athlete',
      legsActivity: 'high',
    } as unknown as ProfileRecord)
    await db.bouts.put({
      id: 'legacy-bout',
      profileId: 'legacy-1',
      exerciseId: 'pullup',
      levelId: 'weighted-pullup',
      day: 'day-a',
      date: '2026-01-05T08:00:00.000Z',
      reps: 8,
      rir: 1,
      load: 10,
      unit: 'kg',
    } as unknown as BoutRecord)
    await db.sheets.put({
      // `id` is the table key even in v1; only the entry shape is legacy.
      id: sheetKey('legacy-1', 'dip'),
      profileId: 'legacy-1',
      exerciseId: 'dip',
      reps: 6,
      rir: 1,
    } as unknown as SheetRecord)

    expect(await repo.getProfile('legacy-1')).toMatchObject({
      externalLowerBodyActivity: 'high',
      schemaVersion: SCHEMA_VERSION,
    })
    expect((await repo.getBoutsForProfile('legacy-1'))[0]).toMatchObject({
      id: 'legacy-bout',
      dayId: 'day-a',
      completedAt: Date.parse('2026-01-05T08:00:00.000Z'),
      sets: [
        { kind: 'reps', reps: 8, rir: 1, addedLoad: { value: 10, unit: 'kg' } },
      ],
    })
    expect((await repo.getSheet('legacy-1', 'dip')).entries).toEqual([
      { kind: 'reps', reps: 6, rir: 1 },
    ])
  })

  it('upgrades a v1 database opened with the current schema', async () => {
    const name = `calisthenics-test-upgrade-${++dbCounter}`
    class LegacyDb extends Dexie {
      profiles!: Table<Record<string, unknown>, string>
      sheets!: Table<Record<string, unknown>, string>
      bouts!: Table<Record<string, unknown>, string>

      constructor(dbName: string) {
        super(dbName)
        this.version(1).stores({
          profiles: 'id',
          sheets: 'id, profileId, exerciseId, [profileId+exerciseId]',
          bouts:
            'id, profileId, exerciseId, completedAt, [profileId+completedAt]',
        })
      }
    }
    const legacy = new LegacyDb(name)
    await legacy.open()
    await legacy.profiles.put({
      id: 'legacy-1',
      name: 'Legacy Athlete',
      legsActivity: 'low',
    })
    await legacy.bouts.put({
      id: 'legacy-bout',
      profileId: 'legacy-1',
      exerciseId: 'front-lever',
      levelId: 'front-lever',
      date: '2026-01-05T09:00:00.000Z',
      seconds: 15,
      rir: 1,
    })
    await legacy.close()

    const upgraded = createDb(name)
    await upgraded.open()
    openDbs.push(upgraded)
    const repo = createRepository(upgraded)

    expect(await repo.getProfile('legacy-1')).toMatchObject({
      externalLowerBodyActivity: 'low',
      schemaVersion: SCHEMA_VERSION,
    })
    expect((await upgraded.profiles.get('legacy-1'))?.schemaVersion).toBe(
      SCHEMA_VERSION,
    )
    expect((await repo.getBoutsForProfile('legacy-1'))[0]?.sets).toEqual([
      { kind: 'time', seconds: 15, rir: 1 },
    ])
  })
})
