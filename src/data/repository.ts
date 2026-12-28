import {
  boutRecordSchema,
  emptySheet,
  isEmptySheet,
  migrateBout,
  migrateProfile,
  migrateSheet,
  profileRecordSchema,
  sheetKey,
  sheetRecordSchema,
  SCHEMA_VERSION,
  type BoutInput,
  type BoutRecord,
  type ProfileInput,
  type ProfileRecord,
  type SheetInput,
  type SheetRecord,
} from './records'
import type { CalisthenicsDb } from './db'

/**
 * Thin repository over Dexie — the only path app code uses to touch
 * storage (task 2.3).
 *
 * Read contract (corrupt-data safety, per `local-persistence` spec):
 * - Reads never throw on malformed rows. `getSheet` returns the empty
 *   sheet shape, `getProfile` returns `null`, and list reads skip
 *   corrupt rows, all while leaving the rest of the data untouched.
 * - Reads normalize through `migrate*` in `records.ts`, so older
 *   schema versions are migrated on read as well as by the Dexie
 *   upgrade.
 *
 * Write contract: writes are app-controlled, so invalid input is a
 * programmer error and throws (via the record schemas) rather than
 * being stored. Every write stamps `schemaVersion` (and timestamps).
 *
 * Everything is async and local — no network access is involved, so
 * data survives a reload and works offline.
 */

export class StorageRepository {
  private readonly db: CalisthenicsDb

  constructor(db: CalisthenicsDb) {
    this.db = db
  }

  // Profiles -----------------------------------------------------------

  async saveProfile(input: ProfileInput): Promise<ProfileRecord> {
    const now = Date.now()
    // Updating an existing profile (e.g. changing its external
    // lower-body activity) preserves the original `createdAt`; only
    // `updatedAt` moves. A corrupt stored row is treated as new.
    const existing = migrateProfile(await this.db.profiles.get(input.id))
    const record = profileRecordSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      id: input.id,
      name: input.name,
      externalLowerBodyActivity: input.externalLowerBodyActivity ?? 'normal',
      volumeTier: input.volumeTier ?? existing?.volumeTier ?? 'middle',
      exerciseLevels: input.exerciseLevels
        ? { ...input.exerciseLevels }
        : (existing?.exerciseLevels ?? {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    })
    await this.db.profiles.put(record)
    return record
  }

  /** `null` when the profile is missing or its stored row is corrupt. */
  async getProfile(id: string): Promise<ProfileRecord | null> {
    const raw = await this.db.profiles.get(id)
    return raw === undefined ? null : migrateProfile(raw)
  }

  /** All valid profiles; corrupt rows are skipped, never fatal. */
  async listProfiles(): Promise<ProfileRecord[]> {
    const rows = await this.db.profiles.toArray()
    return rows.flatMap((row) => {
      const profile = migrateProfile(row)
      return profile === null ? [] : [profile]
    })
  }

  async deleteProfile(id: string): Promise<void> {
    await this.db.profiles.delete(id)
  }

  // In-progress sheets -------------------------------------------------

  async saveSheet(input: SheetInput): Promise<SheetRecord> {
    const record = sheetRecordSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      id: sheetKey(input.profileId, input.exerciseId),
      profileId: input.profileId,
      exerciseId: input.exerciseId,
      ...(input.dayId !== undefined ? { dayId: input.dayId } : {}),
      ...(input.levelId !== undefined ? { levelId: input.levelId } : {}),
      entries: input.entries,
      updatedAt: Date.now(),
    })
    await this.db.sheets.put(record)
    return record
  }

  /**
   * Always resolves to a valid sheet: a missing or corrupt stored
   * row falls back to the empty sheet for that key, so callers can
   * render/edit immediately instead of handling a failure.
   */
  async getSheet(profileId: string, exerciseId: string): Promise<SheetRecord> {
    const raw = await this.db.sheets.get(sheetKey(profileId, exerciseId))
    if (raw === undefined) return emptySheet(profileId, exerciseId)
    return migrateSheet(raw) ?? emptySheet(profileId, exerciseId)
  }

  /** Sheets with at least one entry for a profile; empty/corrupt rows omitted. */
  async listActiveSheets(profileId: string): Promise<SheetRecord[]> {
    const rows = await this.db.sheets
      .where('profileId')
      .equals(profileId)
      .toArray()
    return rows.flatMap((row) => {
      const sheet = migrateSheet(row)
      return sheet !== null && !isEmptySheet(sheet) ? [sheet] : []
    })
  }

  async clearSheet(profileId: string, exerciseId: string): Promise<void> {
    await this.db.sheets.delete(sheetKey(profileId, exerciseId))
  }

  // Finished bouts -----------------------------------------------------

  async saveBout(input: BoutInput): Promise<BoutRecord> {
    const record = boutRecordSchema.parse({
      ...input,
      schemaVersion: SCHEMA_VERSION,
    })
    await this.db.bouts.put(record)
    return record
  }

  /**
   * Finish a bout atomically: store the finished bout and clear that
   * profile's in-progress sheet for the exercise in one transaction,
   * so a reload can never see one without the other.
   */
  async finishBout(input: BoutInput): Promise<BoutRecord> {
    const record = boutRecordSchema.parse({
      ...input,
      schemaVersion: SCHEMA_VERSION,
    })
    await this.db.transaction('rw', this.db.bouts, this.db.sheets, async () => {
      await this.db.bouts.put(record)
      await this.db.sheets.delete(sheetKey(input.profileId, input.exerciseId))
    })
    return record
  }

  /** `null` when the bout is missing or its stored row is corrupt. */
  async getBout(id: string): Promise<BoutRecord | null> {
    const raw = await this.db.bouts.get(id)
    return raw === undefined ? null : migrateBout(raw)
  }

  /** One profile's bouts, newest first; corrupt rows are skipped. */
  async getBoutsForProfile(profileId: string): Promise<BoutRecord[]> {
    // Query by `profileId` only (not the compound date index) so a
    // legacy row that migrates on read — without a `completedAt`
    // index entry yet — is still found, then sort after migrating.
    const rows = await this.db.bouts
      .where('profileId')
      .equals(profileId)
      .toArray()
    return rows
      .flatMap((row) => {
        const bout = migrateBout(row)
        return bout === null || bout.profileId !== profileId ? [] : [bout]
      })
      .sort((a, b) => b.completedAt - a.completedAt)
  }

  async deleteBout(id: string): Promise<void> {
    await this.db.bouts.delete(id)
  }

  // Restoring already-validated records (backup import) -----------------

  /**
   * Store a record that is already stamped with the current
   * `schemaVersion`, preserving its timestamps exactly as given.
   * Unlike the `save*` methods these do not refresh `createdAt` /
   * `updatedAt` or re-derive ids; callers (the JSON import in
   * `backup.ts`) validate and migrate first and are responsible
   * for dedupe / live-sheet protection decisions before calling.
   */
  async restoreProfile(record: ProfileRecord): Promise<void> {
    await this.db.profiles.put(profileRecordSchema.parse(record))
  }

  async restoreBout(record: BoutRecord): Promise<void> {
    await this.db.bouts.put(boutRecordSchema.parse(record))
  }

  async restoreSheet(record: SheetRecord): Promise<void> {
    await this.db.sheets.put(sheetRecordSchema.parse(record))
  }
}

export function createRepository(db: CalisthenicsDb): StorageRepository {
  return new StorageRepository(db)
}
