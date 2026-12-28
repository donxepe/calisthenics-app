import { z } from 'zod'
import {
  DEFAULT_VOLUME_TIER,
  resolveVolumeTier,
  volumeTierSchema,
} from './plans'
import type { VolumeTier } from './plans'

export { volumeTierSchema, DEFAULT_VOLUME_TIER, resolveVolumeTier }
export type { VolumeTier }

/**
 * Generic profiles (task 2.5).
 *
 * Profiles are deliberately generic: no named user programs are
 * hard-coded anywhere. A profile is just a name plus the settings
 * that adapt the seed program — today that is the optional external
 * lower-body activity (`low` / `normal` / `high`, defaulting to
 * `normal`). The seed-plan variant a profile gets is derived from
 * that one setting (see `seedProgramForProfile` in `seedProgram.ts`),
 * never from a profile's name or id.
 *
 * A profile also carries a volume tier (`middle` / `complete`,
 * defaulting to `middle`) and per-exercise current-level overrides
 * (`exerciseLevels`, exercise id → level id). The tier and activity
 * select the program; overrides set each exercise's current level,
 * falling back to the plan level when an override is missing. Old
 * profiles without these fields read as Middle with no overrides.
 *
 * This module is pure domain logic: no IndexedDB, no React, no
 * clock. Persistence lives in `src/data/profileManager.ts`, which
 * composes these helpers with the repository. The activity enum is
 * defined here (not in the storage layer) so the domain owns the
 * vocabulary; `src/data/records.ts` re-exports it.
 */

export const externalLowerBodyActivitySchema = z.enum(['low', 'normal', 'high'])
export type ExternalLowerBodyActivity = z.infer<
  typeof externalLowerBodyActivitySchema
>

export const EXTERNAL_LOWER_BODY_ACTIVITIES: readonly ExternalLowerBodyActivity[] =
  ['low', 'normal', 'high']

export const DEFAULT_EXTERNAL_LOWER_BODY_ACTIVITY: ExternalLowerBodyActivity =
  'normal'

/** Human-readable labels for the activity setting, in display order. */
export const EXTERNAL_LOWER_BODY_ACTIVITY_LABELS: Record<
  ExternalLowerBodyActivity,
  string
> = {
  low: 'Low external lower-body activity',
  normal: 'Normal external lower-body activity',
  high: 'High external lower-body activity',
}

export function isExternalLowerBodyActivity(
  value: unknown,
): value is ExternalLowerBodyActivity {
  return value === 'low' || value === 'normal' || value === 'high'
}

/**
 * Resolve an optional activity value: `undefined` means the setting
 * was not supplied and defaults to `normal`. Any other value must be
 * one of the three levels; silently coercing a typo such as `'High'`
 * to `normal` would pick the wrong seed variant, so it throws.
 */
export function resolveExternalLowerBodyActivity(
  value?: unknown,
): ExternalLowerBodyActivity {
  if (value === undefined) return DEFAULT_EXTERNAL_LOWER_BODY_ACTIVITY
  if (isExternalLowerBodyActivity(value)) return value
  throw new RangeError(
    `externalLowerBodyActivity must be one of ${EXTERNAL_LOWER_BODY_ACTIVITIES.join(', ')}; got ${JSON.stringify(value) ?? String(value)}`,
  )
}

/** Kebab-case slug for a profile name, e.g. "Athlete One" -> "athlete-one". */
export function slugifyProfileName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug === '' ? 'profile' : slug
}

/**
 * Build a stable, human-readable profile id from a name plus a
 * uniqueness suffix supplied by the caller (the persistence layer
 * retries with a fresh suffix when an id is already taken). A
 * suffix is only appended when non-empty.
 */
export function profileIdFromName(name: string, suffix: string): string {
  const base = slugifyProfileName(name)
  const trimmedSuffix = suffix.trim()
  return trimmedSuffix === '' ? base : `${base}-${trimmedSuffix}`
}

export interface CreateProfileInput {
  /** Profile name; trimmed, must not be blank. */
  name: string
  /** Optional external lower-body activity; `normal` when omitted. */
  externalLowerBodyActivity?: ExternalLowerBodyActivity
  /** Optional volume tier; `middle` when omitted. */
  volumeTier?: VolumeTier
  /** Optional per-exercise current-level overrides (exercise id → level id). */
  exerciseLevels?: Readonly<Record<string, string>>
}

/** The validated, persistence-ready shape of a new profile. */
export interface ProfileDraft {
  id: string
  name: string
  externalLowerBodyActivity: ExternalLowerBodyActivity
  volumeTier: VolumeTier
  exerciseLevels: Record<string, string>
}

/**
 * Validate a new profile without persisting it. Id generation is
 * injected as `nextId` (a slug + suffix, see `profileIdFromName`)
 * so callers can de-duplicate against stored profiles and tests can
 * be deterministic. The name is trimmed; a blank name or an invalid
 * activity throws instead of being stored.
 */
export function createProfileDraft(
  input: CreateProfileInput,
  nextId: (name: string) => string,
): ProfileDraft {
  if (typeof input.name !== 'string' || input.name.trim() === '') {
    throw new RangeError('Profile name must not be blank.')
  }
  const name = input.name.trim()
  const externalLowerBodyActivity = resolveExternalLowerBodyActivity(
    input.externalLowerBodyActivity,
  )
  const volumeTier = resolveVolumeTier(input.volumeTier)
  const exerciseLevels: Record<string, string> = {}
  if (input.exerciseLevels !== undefined) {
    for (const [exerciseId, levelId] of Object.entries(input.exerciseLevels)) {
      if (
        typeof exerciseId !== 'string' ||
        exerciseId.trim() === '' ||
        typeof levelId !== 'string' ||
        levelId.trim() === ''
      ) {
        throw new RangeError(
          'exerciseLevels entries must map a non-blank exercise id to a non-blank level id.',
        )
      }
      exerciseLevels[exerciseId.trim()] = levelId.trim()
    }
  }
  const id = nextId(name).trim()
  if (id === '') {
    throw new RangeError('Generated profile id must not be blank.')
  }
  return { id, name, externalLowerBodyActivity, volumeTier, exerciseLevels }
}
