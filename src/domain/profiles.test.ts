import { describe, expect, it } from 'vitest'
import {
  createProfileDraft,
  DEFAULT_VOLUME_TIER,
  DEFAULT_EXTERNAL_LOWER_BODY_ACTIVITY,
  isExternalLowerBodyActivity,
  profileIdFromName,
  resolveVolumeTier,
  resolveExternalLowerBodyActivity,
  slugifyProfileName,
} from './profiles'

describe('volume tier', () => {
  it('defaults an unset tier to Middle', () => {
    expect(DEFAULT_VOLUME_TIER).toBe('middle')
    expect(resolveVolumeTier()).toBe('middle')
    expect(resolveVolumeTier(undefined)).toBe('middle')
    expect(resolveVolumeTier('complete')).toBe('complete')
  })

  it('rejects unknown tiers instead of coercing them', () => {
    for (const bad of ['minimum', 'Middle', '', 1, null]) {
      expect(() => resolveVolumeTier(bad)).toThrow(RangeError)
    }
  })
})

describe('external lower-body activity', () => {
  it('defaults an unset setting to normal', () => {
    expect(DEFAULT_EXTERNAL_LOWER_BODY_ACTIVITY).toBe('normal')
    expect(resolveExternalLowerBodyActivity()).toBe('normal')
    expect(resolveExternalLowerBodyActivity(undefined)).toBe('normal')
  })

  it('accepts low, normal, and high', () => {
    for (const activity of ['low', 'normal', 'high'] as const) {
      expect(resolveExternalLowerBodyActivity(activity)).toBe(activity)
      expect(isExternalLowerBodyActivity(activity)).toBe(true)
    }
  })

  it('rejects anything else instead of coercing it to normal', () => {
    for (const bad of ['High', 'extreme', '', 1, null, true, {}]) {
      expect(() => resolveExternalLowerBodyActivity(bad)).toThrow(RangeError)
      expect(isExternalLowerBodyActivity(bad)).toBe(false)
    }
  })
})

describe('profile ids', () => {
  it('slugifies names and appends a non-empty suffix', () => {
    expect(slugifyProfileName('Athlete One')).toBe('athlete-one')
    expect(slugifyProfileName('  Sam -- Smith! ')).toBe('sam-smith')
    expect(slugifyProfileName('!!!')).toBe('profile')
    expect(profileIdFromName('Athlete One', 'ab12cd34')).toBe(
      'athlete-one-ab12cd34',
    )
    expect(profileIdFromName('Athlete One', '')).toBe('athlete-one')
  })
})

describe('createProfileDraft', () => {
  it('trims the name and defaults the activity to normal', () => {
    const draft = createProfileDraft({ name: '  Athlete One  ' }, (name) =>
      profileIdFromName(name, 'x1'),
    )
    expect(draft).toEqual({
      id: 'athlete-one-x1',
      name: 'Athlete One',
      externalLowerBodyActivity: 'normal',
      volumeTier: 'middle',
      exerciseLevels: {},
    })
  })

  it('keeps an explicit activity level', () => {
    const draft = createProfileDraft(
      { name: 'Athlete', externalLowerBodyActivity: 'high' },
      (name) => profileIdFromName(name, 'y2'),
    )
    expect(draft.externalLowerBodyActivity).toBe('high')
  })

  it('keeps an explicit tier and level overrides', () => {
    const draft = createProfileDraft(
      {
        name: 'Athlete',
        volumeTier: 'complete',
        exerciseLevels: { pullup: 'scapular-pull' },
      },
      (name) => profileIdFromName(name, 'y2'),
    )
    expect(draft.volumeTier).toBe('complete')
    expect(draft.exerciseLevels).toEqual({ pullup: 'scapular-pull' })
  })

  it('rejects a blank name and an invalid activity', () => {
    const nextId = (name: string) => profileIdFromName(name, 'z3')
    expect(() => createProfileDraft({ name: '   ' }, nextId)).toThrow(
      RangeError,
    )
    expect(() =>
      createProfileDraft(
        { name: 'Athlete', externalLowerBodyActivity: 'extreme' as never },
        nextId,
      ),
    ).toThrow(RangeError)
    expect(() =>
      createProfileDraft(
        { name: 'Athlete', volumeTier: 'minimum' as never },
        nextId,
      ),
    ).toThrow(RangeError)
    expect(() =>
      createProfileDraft(
        { name: 'Athlete', exerciseLevels: { pullup: ' ' } },
        nextId,
      ),
    ).toThrow(RangeError)
  })
})
