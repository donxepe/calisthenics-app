import {
  isEmptySheet,
  migrateBout,
  migrateProfile,
  migrateSheet,
  SCHEMA_VERSION,
  type BoutRecord,
  type ProfileRecord,
  type SheetRecord,
} from './records'
import type { StorageRepository } from './repository'

/**
 * JSON export / import (task 2.4), the only backup v1 has — there
 * is no backend, so this merge must be trustworthy.
 *
 * Export envelope:
 *
 * ```json
 * {
 *   "appId": "calisthenics-app",
 *   "schemaVersion": 2,
 *   "exportedAt": "2026-01-05T08:00:00.000Z",
 *   "profiles": [...],
 *   "sheets": [...],
 *   "bouts": [...]
 * }
 * ```
 *
 * `appId` proves the file came from this app, `schemaVersion` is
 * the storage schema the records were written with, and
 * `exportedAt` is the export timestamp. Every profile is included
 * with its settings (notably `externalLowerBodyActivity`), plus
 * its current non-empty sheets and its history.
 *
 * Import is a *merge*, never a replace:
 * - an envelope that is not JSON, is from another app, has a
 *   future `schemaVersion`, or has no usable timestamp / arrays is
 *   rejected wholesale with {@link BackupParseError} and nothing
 *   is written;
 * - records are normalized through the same `migrate*` functions
 *   the repository reads with, so an older-schema backup migrates
 *   on import and corrupt records are skipped, not fatal;
 * - bouts merge by `id`: an id already stored is skipped, so
 *   importing the same file twice never duplicates history;
 * - profiles already stored locally keep their local settings;
 *   only missing profiles are created;
 * - a sheet is restored only when the live sheet for that
 *   profile + exercise is empty, so a live sheet is never
 *   clobbered;
 * - bouts / sheets for a profile that is neither in the backup
 *   nor already stored are skipped and their ids reported in
 *   `unknownProfiles`.
 */

export const APP_ID = 'calisthenics-app'

export interface BackupExport {
  appId: typeof APP_ID
  /** Storage schema version the records were written with. */
  schemaVersion: number
  /** ISO-8601 export timestamp. */
  exportedAt: string
  profiles: ProfileRecord[]
  sheets: SheetRecord[]
  bouts: BoutRecord[]
}

/** A backup that passed envelope validation and record migration. */
export interface ParsedBackup {
  appId: typeof APP_ID
  schemaVersion: number
  exportedAt: string
  profiles: ProfileRecord[]
  sheets: SheetRecord[]
  bouts: BoutRecord[]
  /** Records that failed validation / migration and were dropped. */
  invalidRecords: number
  /** Ids of profile entries that failed validation / migration. */
  unknownProfileIds: string[]
}

export interface ImportReport {
  /** Profiles not already stored, newly created from the backup. */
  profilesAdded: number
  /** Profiles already stored; their local settings were kept. */
  profilesKept: number
  /** Bouts added because their id was not already stored. */
  boutsAdded: number
  /** Bouts skipped because their id already existed (re-import). */
  boutsSkippedDuplicate: number
  /** Sheets restored because the live sheet was empty. */
  sheetsRestored: number
  /** Sheets skipped because the live sheet already had entries. */
  sheetsSkippedLive: number
  /**
   * Profile ids referenced by skipped bouts / sheets (or by an
   * unusable profile entry) that are neither in the backup nor
   * already stored. Sorted, deduplicated — report, don't hide.
   */
  unknownProfiles: string[]
  /**
   * Records skipped for a reason other than the two specially
   * counted cases above: invalid / corrupt records, duplicates
   * within the file itself, empty imported sheets, and records
   * for unknown profiles.
   */
  skippedRecords: number
}

export class BackupParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupParseError'
  }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** Gather every profile, its settings, sheets, and history. */
export async function buildExport(
  repo: StorageRepository,
  exportedAtMs: number = Date.now(),
): Promise<BackupExport> {
  const profiles = (await repo.listProfiles()).sort((a, b) =>
    a.id.localeCompare(b.id),
  )
  const sheets: SheetRecord[] = []
  const bouts: BoutRecord[] = []
  for (const profile of profiles) {
    // Only non-empty sheets are worth backing up; an empty sheet
    // restores to nothing and `listActiveSheets` skips corrupt rows.
    sheets.push(...(await repo.listActiveSheets(profile.id)))
    bouts.push(...(await repo.getBoutsForProfile(profile.id)))
  }
  sheets.sort((a, b) => a.id.localeCompare(b.id))
  bouts.sort(
    (a, b) => a.completedAt - b.completedAt || a.id.localeCompare(b.id),
  )
  return {
    appId: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date(exportedAtMs).toISOString(),
    profiles,
    sheets,
    bouts,
  }
}

export function serializeExport(backup: BackupExport): string {
  return JSON.stringify(backup, null, 2)
}

/** `calisthenics-backup-2026-01-05T08-00-00-000Z.json` */
export function backupFileName(exportedAt: string): string {
  return `calisthenics-backup-${exportedAt.replace(/[:.]/g, '-')}.json`
}

/** Download the export as exactly one JSON file. */
export function downloadExport(
  backup: BackupExport,
  filename: string = backupFileName(backup.exportedAt),
): void {
  const blob = new Blob([serializeExport(backup)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    URL.revokeObjectURL(url)
  }
}

/** Build the export and download it as one file. */
export async function exportToFile(
  repo: StorageRepository,
  options: { exportedAtMs?: number; filename?: string } = {},
): Promise<BackupExport> {
  const backup = await buildExport(repo, options.exportedAtMs)
  downloadExport(backup, options.filename)
  return backup
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function extractId(raw: unknown): string | undefined {
  if (!isRecord(raw)) return undefined
  return typeof raw.id === 'string' && raw.id.trim() !== ''
    ? raw.id.trim()
    : undefined
}

/**
 * Validate the envelope and migrate every record. Throws
 * {@link BackupParseError} for a wholesale-bad file (bad JSON,
 * wrong app, future schema version, unusable timestamp or
 * non-array sections); per-record corruption is counted in
 * `invalidRecords` instead of failing the whole import.
 */
export function parseBackup(input: string | unknown): ParsedBackup {
  let data: unknown = input
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input)
    } catch {
      throw new BackupParseError('Backup is not valid JSON.')
    }
  }
  if (!isRecord(data)) {
    throw new BackupParseError('Backup must be a JSON object.')
  }
  if (data.appId !== APP_ID) {
    throw new BackupParseError(
      `Backup app id ${String(data.appId)} does not match ${APP_ID}.`,
    )
  }
  if (
    typeof data.schemaVersion !== 'number' ||
    !Number.isInteger(data.schemaVersion) ||
    data.schemaVersion < 1 ||
    data.schemaVersion > SCHEMA_VERSION
  ) {
    throw new BackupParseError(
      `Backup schemaVersion ${String(data.schemaVersion)} is not supported.`,
    )
  }
  if (
    typeof data.exportedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.exportedAt))
  ) {
    throw new BackupParseError('Backup has no usable exportedAt timestamp.')
  }
  const { profiles: rawProfiles, sheets: rawSheets, bouts: rawBouts } = data
  if (!Array.isArray(rawProfiles)) {
    throw new BackupParseError('Backup profiles must be an array.')
  }
  if (!Array.isArray(rawSheets)) {
    throw new BackupParseError('Backup sheets must be an array.')
  }
  if (!Array.isArray(rawBouts)) {
    throw new BackupParseError('Backup bouts must be an array.')
  }

  let invalidRecords = 0
  const unknownProfileIds: string[] = []
  const profiles: ProfileRecord[] = []
  for (const raw of rawProfiles) {
    const profile = migrateProfile(raw)
    if (profile === null) {
      invalidRecords += 1
      const id = extractId(raw)
      if (id !== undefined) unknownProfileIds.push(id)
    } else profiles.push(profile)
  }
  const sheets: SheetRecord[] = []
  for (const raw of rawSheets) {
    const sheet = migrateSheet(raw)
    if (sheet === null) invalidRecords += 1
    else sheets.push(sheet)
  }
  const bouts: BoutRecord[] = []
  for (const raw of rawBouts) {
    const bout = migrateBout(raw)
    if (bout === null) invalidRecords += 1
    else bouts.push(bout)
  }

  return {
    appId: APP_ID,
    schemaVersion: data.schemaVersion,
    exportedAt: data.exportedAt,
    profiles,
    sheets,
    bouts,
    invalidRecords,
    unknownProfileIds,
  }
}

/**
 * Merge a backup into storage. Re-importing the same file is a
 * no-op for bouts already present, keeps local profile settings,
 * and never overwrites a live sheet. See the module docs for the
 * full merge contract.
 */
export async function importBackup(
  repo: StorageRepository,
  input: string | unknown,
): Promise<ImportReport> {
  const parsed = parseBackup(input)
  const report: ImportReport = {
    profilesAdded: 0,
    profilesKept: 0,
    boutsAdded: 0,
    boutsSkippedDuplicate: 0,
    sheetsRestored: 0,
    sheetsSkippedLive: 0,
    unknownProfiles: [],
    skippedRecords: parsed.invalidRecords,
  }
  const unknown = new Set<string>()
  for (const id of parsed.unknownProfileIds) unknown.add(id)
  const noteUnknown = (profileId: string | undefined) => {
    if (profileId !== undefined) unknown.add(profileId)
  }

  // Profiles first, so bouts / sheets may reference the profiles
  // this very import creates. Local profiles keep their settings.
  const knownProfileIds = new Set(
    (await repo.listProfiles()).map((profile) => profile.id),
  )
  const seenProfileIds = new Set<string>()
  for (const profile of parsed.profiles) {
    if (seenProfileIds.has(profile.id)) {
      report.skippedRecords += 1
      continue
    }
    seenProfileIds.add(profile.id)
    if (knownProfileIds.has(profile.id)) {
      report.profilesKept += 1
    } else {
      await repo.restoreProfile(profile)
      knownProfileIds.add(profile.id)
      report.profilesAdded += 1
    }
  }

  // Bouts merge by id — the first import wins, re-imports skip.
  const seenBoutIds = new Set<string>()
  for (const bout of parsed.bouts) {
    if (seenBoutIds.has(bout.id)) {
      report.skippedRecords += 1
      continue
    }
    seenBoutIds.add(bout.id)
    if (!knownProfileIds.has(bout.profileId)) {
      noteUnknown(bout.profileId)
      report.skippedRecords += 1
      continue
    }
    if ((await repo.getBout(bout.id)) !== null) {
      report.boutsSkippedDuplicate += 1
      continue
    }
    await repo.restoreBout(bout)
    report.boutsAdded += 1
  }

  // Sheets restore only into an empty live sheet.
  const seenSheetIds = new Set<string>()
  for (const sheet of parsed.sheets) {
    if (seenSheetIds.has(sheet.id)) {
      report.skippedRecords += 1
      continue
    }
    seenSheetIds.add(sheet.id)
    if (!knownProfileIds.has(sheet.profileId)) {
      noteUnknown(sheet.profileId)
      report.skippedRecords += 1
      continue
    }
    if (isEmptySheet(sheet)) {
      report.skippedRecords += 1
      continue
    }
    const live = await repo.getSheet(sheet.profileId, sheet.exerciseId)
    if (!isEmptySheet(live)) {
      report.sheetsSkippedLive += 1
      continue
    }
    await repo.restoreSheet(sheet)
    report.sheetsRestored += 1
  }

  report.unknownProfiles = [...unknown].sort()
  return report
}
