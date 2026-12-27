import Dexie, { type Table, type Transaction } from 'dexie'
import {
  migrateBout,
  migrateProfile,
  migrateSheet,
  SCHEMA_VERSION,
  type BoutRecord,
  type ProfileRecord,
  type SheetRecord,
} from './records'

/**
 * IndexedDB database via Dexie, versioned from day one (task 2.3).
 *
 * Stores and indexes — queried by profile, by exercise, and by date,
 * never by scanning a single string map:
 * - `profiles`: key `id`
 * - `sheets`: key `id` (compound `profileId:exerciseId`), indexes on
 *   `profileId` and the compound `[profileId+exerciseId]`
 * - `bouts`: key `id`, indexes on `profileId`, `exerciseId`,
 *   `completedAt` and the compound `[profileId+completedAt]`
 *
 * Version 1 is the legacy shape (no `schemaVersion` stamps); version 2
 * is the current schema. Version 2's `.upgrade()` rewrites stored rows
 * through the same pure migrators used on read, so a database written
 * by an older build is upgraded in place instead of discarded. Rows
 * that do not migrate are left untouched: the repository's read-time
 * normalization already skips them safely.
 *
 * The data layer is storage only — it performs no network access, so
 * it works offline and after a reload.
 */

export const DB_NAME = 'calisthenics-app'

/** Stores declaration shared by both schema versions. */
const STORES = {
  profiles: 'id',
  sheets: 'id, profileId, exerciseId, [profileId+exerciseId]',
  bouts: 'id, profileId, exerciseId, completedAt, [profileId+completedAt]',
} as const

export class CalisthenicsDb extends Dexie {
  profiles!: Table<ProfileRecord, string>
  sheets!: Table<SheetRecord, string>
  bouts!: Table<BoutRecord, string>

  constructor(name: string = DB_NAME) {
    super(name)
    this.version(1).stores(STORES)
    this.version(SCHEMA_VERSION)
      .stores(STORES)
      .upgrade(async (tx) => {
        await upgradeTable<ProfileRecord>(tx, 'profiles', migrateProfile)
        await upgradeTable<SheetRecord>(tx, 'sheets', migrateSheet)
        await upgradeTable<BoutRecord>(tx, 'bouts', migrateBout)
      })
  }
}

async function upgradeTable<T>(
  tx: Transaction,
  tableName: string,
  migrate: (raw: unknown) => T | null,
): Promise<void> {
  const table = tx.table(tableName)
  const rows = await table.toArray()
  const migrated = rows.flatMap((row) => {
    const next = migrate(row)
    return next === null ? [] : [next]
  })
  if (migrated.length > 0) {
    await table.bulkPut(migrated)
  }
}

/** Open a named database instance. Callers own closing it. */
export function createDb(name: string = DB_NAME): CalisthenicsDb {
  return new CalisthenicsDb(name)
}

/** Process-wide default instance for app code; tests use `createDb`. */
export const db = createDb()
