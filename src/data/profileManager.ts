import {
  createProfileDraft,
  profileIdFromName,
  resolveExternalLowerBodyActivity,
  type CreateProfileInput,
  type ExternalLowerBodyActivity,
} from '../domain/profiles'
import type { WorkoutProgram } from '../domain/plans'
import { seedProgramForProfile } from '../domain/seedProgram'
import type { ProfileRecord } from './records'
import type { StorageRepository } from './repository'

/**
 * Profile creation and selection (task 2.5).
 *
 * This is the only place that decides which profile is "active".
 * Selection is deliberately just an in-memory pointer to a stored
 * profile id: switching profiles never writes a sheet, a bout, or
 * another profile's settings, so every profile's in-progress sheets
 * survive switching untouched (sheets are keyed by `profileId`).
 * A failed selection leaves the previous active profile in place.
 *
 * Creation goes through the pure domain draft (`createProfileDraft`)
 * and then the repository, so a blank name or an invalid activity
 * level is rejected before anything is written. New profiles are
 * selected by default; pass `{ select: false }` to create without
 * switching.
 *
 * The active profile's seed-plan variant is always derived from the
 * currently stored `externalLowerBodyActivity`, never cached, so
 * changing the setting changes the variant on the next read.
 */

export class ProfileNotFoundError extends Error {
  constructor(profileId: string) {
    super(`Unknown profile: ${profileId}`)
    this.name = 'ProfileNotFoundError'
  }
}

export interface CreateProfileOptions {
  /** Select the new profile on creation; defaults to `true`. */
  select?: boolean
}

export interface ProfileManagerOptions {
  /**
   * Generates the uniqueness suffix for a new profile id (see
   * `profileIdFromName`). Injected by tests; defaults to a short
   * random hex suffix.
   */
  nextSuffix?: () => string
}

function defaultNextSuffix(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID().replace(/-/g, '').slice(0, 8)
  }
  return Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0')
}

export class ProfileManager {
  private readonly repo: StorageRepository
  private readonly nextSuffix: () => string
  private activeProfileId: string | null = null

  constructor(repo: StorageRepository, options: ProfileManagerOptions = {}) {
    this.repo = repo
    this.nextSuffix = options.nextSuffix ?? defaultNextSuffix
  }

  /**
   * Create a generic profile, persisting it and (by default)
   * selecting it. Ids are slug + suffix; on the unlikely collision
   * with a stored profile a fresh suffix is tried instead of
   * overwriting the existing profile.
   */
  async createProfile(
    input: CreateProfileInput,
    options: CreateProfileOptions = {},
  ): Promise<ProfileRecord> {
    let lastError: unknown
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        const draft = createProfileDraft(input, (name) =>
          profileIdFromName(name, this.nextSuffix()),
        )
        if ((await this.repo.getProfile(draft.id)) !== null) {
          continue
        }
        const created = await this.repo.saveProfile(draft)
        if (options.select !== false) {
          this.activeProfileId = created.id
        }
        return created
      } catch (error) {
        // Validation errors (blank name, invalid activity) are not
        // id collisions: fail immediately rather than retrying.
        if (
          error instanceof RangeError ||
          error instanceof TypeError ||
          error instanceof SyntaxError
        ) {
          throw error
        }
        lastError = error
      }
    }
    if (lastError !== undefined) throw lastError
    throw new Error('Could not generate a unique profile id.')
  }

  /** Every stored profile, in storage order; corrupt rows are skipped. */
  async listProfiles(): Promise<ProfileRecord[]> {
    return this.repo.listProfiles()
  }

  /**
   * Select a stored profile. Throws `ProfileNotFoundError` for an
   * unknown id and leaves the previous selection unchanged, so a
   * mistyped switch can never drop the user onto a blank profile.
   */
  async selectProfile(profileId: string): Promise<ProfileRecord> {
    const profile = await this.repo.getProfile(profileId.trim())
    if (profile === null) {
      throw new ProfileNotFoundError(profileId)
    }
    this.activeProfileId = profile.id
    return profile
  }

  getActiveProfileId(): string | null {
    return this.activeProfileId
  }

  /** The selected profile, re-read so setting changes are visible. */
  async getActiveProfile(): Promise<ProfileRecord | null> {
    if (this.activeProfileId === null) return null
    const profile = await this.repo.getProfile(this.activeProfileId)
    if (profile === null) {
      // The profile was deleted underneath us; drop the stale
      // selection rather than reporting a ghost profile.
      this.activeProfileId = null
      return null
    }
    return profile
  }

  /** Seed-plan variant for the selected profile, or null if none. */
  async activeSeedProgram(): Promise<WorkoutProgram | null> {
    const active = await this.getActiveProfile()
    return active === null ? null : seedProgramForProfile(active)
  }

  /**
   * Change a profile's external lower-body activity, preserving its
   * id, name, and `createdAt`. The next `activeSeedProgram()` read
   * for that profile returns the matching variant.
   */
  async updateExternalLowerBodyActivity(
    profileId: string,
    activity: ExternalLowerBodyActivity,
  ): Promise<ProfileRecord> {
    const existing = await this.repo.getProfile(profileId.trim())
    if (existing === null) {
      throw new ProfileNotFoundError(profileId)
    }
    const resolved = resolveExternalLowerBodyActivity(activity)
    return this.repo.saveProfile({
      id: existing.id,
      name: existing.name,
      externalLowerBodyActivity: resolved,
    })
  }
}

export function createProfileManager(
  repo: StorageRepository,
  options?: ProfileManagerOptions,
): ProfileManager {
  return new ProfileManager(repo, options)
}
