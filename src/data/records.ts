import { z } from 'zod'
import {
  exerciseTargetSchema,
  isVolumeTier,
  volumeTierSchema,
} from '../domain/plans'
import type { ExerciseTarget, VolumeTier } from '../domain/plans'
import { externalLowerBodyActivitySchema } from '../domain/profiles'
import type { ExternalLowerBodyActivity } from '../domain/profiles'

// The activity vocabulary is owned by the domain; re-export it here
// so existing storage-layer imports keep working.
export { externalLowerBodyActivitySchema }
export type { ExternalLowerBodyActivity }
export { volumeTierSchema }
export type { VolumeTier }

/** Whether a finished bout belongs to the hypertrophy tiers or optional skill work. */
export const boutTrackSchema = z.enum(['hypertrophy', 'skill'])
export type BoutTrack = z.infer<typeof boutTrackSchema>

/**
 * Versioned storage records for the IndexedDB layer (task 2.3).
 *
 * Current schema is version 2. Every record is stamped with
 * `schemaVersion`; reads never trust the raw row — they run through
 * {@link migrateProfile} / {@link migrateBout} / {@link migrateSheet},
 * which first try the current shape and then a legacy (v1) shape, and
 * return `null` for anything malformed. A `null` means "fall back
 * safely": callers skip that row / return an empty sheet instead of
 * blanking the app (see `repository.ts`).
 *
 * v1 was the pre-versioning shape: no `schemaVersion`, flat scalar
 * fields (`reps` / `seconds` / `load` on a bout, a single pending
 * `reps` on a sheet, `legsActivity` on a profile). Migration is
 * therefore a shape translation, not just a version bump, and is
 * exercised by fixtures in `records.test.ts`.
 *
 * Storage keeps the added-load unit on each entry; nothing here
 * assumes kg or lbs.
 */

export const SCHEMA_VERSION = 2
export const LEGACY_SCHEMA_VERSION = 1

const nonEmptyString = z.string().trim().min(1)
const timestampSchema = z.number().int().min(0)
const rirSchema = z.number().int().min(0).max(4)

export const addedLoadSchema = z.object({
  value: z.number().finite().positive(),
  unit: z.enum(['kg', 'lbs']),
})
export type AddedLoad = z.infer<typeof addedLoadSchema>

/** One logged set: reps or a timed hold, at a recorded RIR. */
export const loggedSetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('reps'),
    reps: z.number().int().min(1),
    rir: rirSchema,
    addedLoad: addedLoadSchema.optional(),
  }),
  z.object({
    kind: z.literal('time'),
    seconds: z.number().int().min(1),
    rir: rirSchema,
    addedLoad: addedLoadSchema.optional(),
  }),
])
export type LoggedSet = z.infer<typeof loggedSetSchema>

export const profileRecordSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: nonEmptyString,
  name: nonEmptyString,
  /** External lower-body activity; defaults to 'normal' when unset. */
  externalLowerBodyActivity: externalLowerBodyActivitySchema.default('normal'),
  /** Volume tier; defaults to 'middle' when unset (old profiles). */
  volumeTier: volumeTierSchema.default('middle'),
  /** Per-exercise current-level overrides; defaults to none. */
  exerciseLevels: z.record(z.string().trim().min(1), z.string().trim().min(1)).default({}),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
})
export type ProfileRecord = z.infer<typeof profileRecordSchema>

export const boutRecordSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: nonEmptyString,
  profileId: nonEmptyString,
  exerciseId: nonEmptyString,
  dayId: nonEmptyString.optional(),
  levelId: nonEmptyString,
  /** Epoch milliseconds when the bout finished. */
  completedAt: timestampSchema,
  sets: z.array(loggedSetSchema).min(1),
  /** True when the bout started inside the minimum interval. */
  intervalOverride: z.boolean().optional(),
  /** True when the bout started above the daily cap for a muscle group. */
  dailyCapOverride: z.boolean().optional(),
  /** Frozen rep/time target snapshot at log time, when known. */
  target: exerciseTargetSchema.optional(),
  /** Tier the bout was logged under; absent on legacy (pre-tier) bouts. */
  volumeTier: volumeTierSchema.optional(),
  /** Hypertrophy or optional-skill work; absent on legacy bouts. */
  track: boutTrackSchema.optional(),
  /** True when finished with fewer than two working sets. */
  partial: z.boolean().optional(),
})
export type BoutRecord = z.infer<typeof boutRecordSchema>

/** Tier a bout was logged under, or `'legacy'` for pre-tier bouts. */
export function boutTier(bout: { volumeTier?: VolumeTier }): VolumeTier | 'legacy' {
  return bout.volumeTier === 'middle' || bout.volumeTier === 'complete'
    ? bout.volumeTier
    : 'legacy'
}

/** Track of a bout: hypertrophy, skill, or `'legacy'` for pre-tier bouts. */
export function boutTrack(bout: { track?: BoutTrack; volumeTier?: VolumeTier }): BoutTrack | 'legacy' {
  if (bout.track === 'hypertrophy' || bout.track === 'skill') return bout.track
  return bout.volumeTier === undefined ? 'legacy' : 'hypertrophy'
}

/** True when a bout is partial (fewer than two working sets). */
export function isPartialBoutRecord(
  bout: Pick<BoutRecord, 'sets' | 'partial'>,
): boolean {
  return bout.partial === true || bout.sets.length < 2
}

export const sheetRecordSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: nonEmptyString,
    profileId: nonEmptyString,
    exerciseId: nonEmptyString,
    dayId: nonEmptyString.optional(),
    levelId: nonEmptyString.optional(),
    entries: z.array(loggedSetSchema),
    updatedAt: timestampSchema,
  })
  .refine((sheet) => sheet.id === sheetKey(sheet.profileId, sheet.exerciseId), {
    message: 'sheet id must be sheetKey(profileId, exerciseId)',
    path: ['id'],
  })
export type SheetRecord = z.infer<typeof sheetRecordSchema>

/** Compound Dexie key for one profile's in-progress sheet per exercise. */
export function sheetKey(profileId: string, exerciseId: string): string {
  return `${profileId}:${exerciseId}`
}

/** The safe fallback shape for a missing / corrupt / empty sheet. */
export function emptySheet(profileId: string, exerciseId: string): SheetRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: sheetKey(profileId, exerciseId),
    profileId,
    exerciseId,
    entries: [],
    updatedAt: 0,
  }
}

export function isEmptySheet(sheet: SheetRecord): boolean {
  return sheet.entries.length === 0
}

// ---------------------------------------------------------------------------
// Write inputs (repository stamps `schemaVersion` and timestamps)
// ---------------------------------------------------------------------------

export interface ProfileInput {
  id: string
  name: string
  externalLowerBodyActivity?: ExternalLowerBodyActivity
  volumeTier?: VolumeTier
  exerciseLevels?: Readonly<Record<string, string>>
}

/** A finished bout as supplied by the caller; repository stamps the version. */
export type BoutInput = Omit<BoutRecord, 'schemaVersion'>

export interface SheetInput {
  profileId: string
  exerciseId: string
  dayId?: string
  levelId?: string
  entries: LoggedSet[]
}

// ---------------------------------------------------------------------------
// Migration on read
// ---------------------------------------------------------------------------

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
}

function stringField(
  raw: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = raw[key]
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined
}

function timestampField(raw: Record<string, unknown>, key: string): number {
  const value = raw[key]
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : 0
}

function activityFromLegacy(
  raw: Record<string, unknown>,
): ExternalLowerBodyActivity {
  for (const key of [
    'externalLowerBodyActivity',
    'legsActivity',
    'externalLegs',
    'lowerBodyActivity',
  ]) {
    const value = raw[key]
    if (value === 'low' || value === 'normal' || value === 'high') return value
  }
  return 'normal'
}

function legacyAddedLoad(raw: Record<string, unknown>): AddedLoad | undefined {
  const value = raw.load ?? raw.addedLoadValue
  const unit = raw.unit ?? raw.addedLoadUnit
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    (unit === 'kg' || unit === 'lbs')
  ) {
    return { value, unit }
  }
  return undefined
}

function legacySet(raw: unknown): LoggedSet | null {
  if (!isRecord(raw)) return null
  const rir = raw.rir
  if (typeof rir !== 'number' || !Number.isInteger(rir) || rir < 0 || rir > 4) {
    return null
  }
  const addedLoad = legacyAddedLoad(raw)
  if (
    typeof raw.reps === 'number' &&
    Number.isInteger(raw.reps) &&
    raw.reps >= 1
  ) {
    return {
      kind: 'reps',
      reps: raw.reps,
      rir,
      ...(addedLoad !== undefined ? { addedLoad } : {}),
    }
  }
  if (
    typeof raw.seconds === 'number' &&
    Number.isInteger(raw.seconds) &&
    raw.seconds >= 1
  ) {
    return {
      kind: 'time',
      seconds: raw.seconds,
      rir,
      ...(addedLoad !== undefined ? { addedLoad } : {}),
    }
  }
  return null
}

/**
 * Normalize a raw stored profile to the current schema, migrating a
 * v1 row on read. Returns `null` for corrupt rows (wrong type,
 * missing id/name, future schema version) so the caller can fall
 * back safely instead of throwing.
 */
export function migrateProfile(raw: unknown): ProfileRecord | null {
  const current = profileRecordSchema.safeParse(raw)
  if (current.success) return current.data
  if (!isRecord(raw)) return null
  // A record claiming the current version but failing its shape is
  // corrupt, not legacy: do not heal it into a different shape.
  if (raw.schemaVersion === SCHEMA_VERSION) return null
  // A newer-than-current record must not be guessed at: fall back.
  if (
    typeof raw.schemaVersion === 'number' &&
    raw.schemaVersion > SCHEMA_VERSION
  ) {
    return null
  }
  const id = stringField(raw, 'id')
  const name = stringField(raw, 'name')
  if (id === undefined || name === undefined) return null
  const volumeTier = isVolumeTier(raw.volumeTier) ? raw.volumeTier : 'middle'
  const exerciseLevels: Record<string, string> = {}
  if (isRecord(raw.exerciseLevels)) {
    for (const [exerciseId, levelId] of Object.entries(raw.exerciseLevels)) {
      if (
        exerciseId.trim() !== '' &&
        typeof levelId === 'string' &&
        levelId.trim() !== ''
      ) {
        exerciseLevels[exerciseId.trim()] = levelId.trim()
      }
    }
  }
  const candidate = profileRecordSchema.safeParse({
    schemaVersion: SCHEMA_VERSION,
    id,
    name,
    externalLowerBodyActivity: activityFromLegacy(raw),
    volumeTier,
    exerciseLevels,
    createdAt: timestampField(raw, 'createdAt'),
    updatedAt: timestampField(raw, 'updatedAt'),
  })
  return candidate.success ? candidate.data : null
}

/**
 * Normalize a raw stored bout, migrating a v1 flat row
 * (`date` + `reps`/`seconds` + `load`/`unit`) into the current
 * `completedAt` + `sets` shape. Returns `null` for corrupt rows.
 */
export function migrateBout(raw: unknown): BoutRecord | null {
  const current = boutRecordSchema.safeParse(raw)
  if (current.success) return current.data
  if (!isRecord(raw)) return null
  // A record claiming the current version but failing its shape is
  // corrupt, not legacy: do not heal it into a different shape.
  if (raw.schemaVersion === SCHEMA_VERSION) return null
  if (
    typeof raw.schemaVersion === 'number' &&
    raw.schemaVersion > SCHEMA_VERSION
  ) {
    return null
  }
  const id = stringField(raw, 'id')
  const profileId = stringField(raw, 'profileId')
  const exerciseId = stringField(raw, 'exerciseId')
  const levelId = stringField(raw, 'levelId') ?? stringField(raw, 'level')
  const dayId = stringField(raw, 'dayId') ?? stringField(raw, 'day')
  const completedAt =
    typeof raw.completedAt === 'number' && Number.isInteger(raw.completedAt)
      ? raw.completedAt
      : typeof raw.date === 'string'
        ? Date.parse(raw.date)
        : Number.NaN
  if (
    id === undefined ||
    profileId === undefined ||
    exerciseId === undefined ||
    levelId === undefined ||
    !Number.isFinite(completedAt) ||
    completedAt < 0
  ) {
    return null
  }
  const set = legacySet(raw)
  if (set === null) return null
  const candidate = boutRecordSchema.safeParse({
    schemaVersion: SCHEMA_VERSION,
    id,
    profileId,
    exerciseId,
    ...(dayId !== undefined ? { dayId } : {}),
    levelId,
    completedAt,
    sets: [set],
    ...(raw.intervalOverride === true ? { intervalOverride: true } : {}),
    ...(raw.dailyCapOverride === true ? { dailyCapOverride: true } : {}),
    ...(raw.target !== undefined ? { target: raw.target } : {}),
  })
  return candidate.success ? candidate.data : null
}

/**
 * Normalize a raw stored sheet, migrating a v1 row — either a flat
 * pending entry (`reps`/`seconds`) or a legacy `sets` array — into
 * the current `entries` shape. Returns `null` for corrupt rows.
 */
export function migrateSheet(raw: unknown): SheetRecord | null {
  const current = sheetRecordSchema.safeParse(raw)
  if (current.success) return current.data
  if (!isRecord(raw)) return null
  // A record claiming the current version but failing its shape is
  // corrupt, not legacy: do not heal it into a different shape.
  if (raw.schemaVersion === SCHEMA_VERSION) return null
  if (
    typeof raw.schemaVersion === 'number' &&
    raw.schemaVersion > SCHEMA_VERSION
  ) {
    return null
  }
  const profileId = stringField(raw, 'profileId')
  const exerciseId = stringField(raw, 'exerciseId')
  if (profileId === undefined || exerciseId === undefined) return null

  let entries: unknown[]
  if (Array.isArray(raw.entries)) {
    entries = raw.entries
  } else if (Array.isArray(raw.sets)) {
    entries = raw.sets
  } else if (typeof raw.reps === 'number' || typeof raw.seconds === 'number') {
    entries = [raw]
  } else {
    return null
  }

  const parsedEntries = entries.map((entry) => {
    const alreadyCurrent = loggedSetSchema.safeParse(entry)
    if (alreadyCurrent.success) return alreadyCurrent.data
    return legacySet(entry)
  })
  if (parsedEntries.some((entry) => entry === null)) return null

  const dayId = stringField(raw, 'dayId') ?? stringField(raw, 'day')
  const levelId = stringField(raw, 'levelId') ?? stringField(raw, 'level')
  const candidate = sheetRecordSchema.safeParse({
    schemaVersion: SCHEMA_VERSION,
    id: sheetKey(profileId, exerciseId),
    profileId,
    exerciseId,
    ...(dayId !== undefined ? { dayId } : {}),
    ...(levelId !== undefined ? { levelId } : {}),
    entries: parsedEntries as LoggedSet[],
    updatedAt: timestampField(raw, 'updatedAt'),
  })
  return candidate.success ? candidate.data : null
}

export type { ExerciseTarget }
