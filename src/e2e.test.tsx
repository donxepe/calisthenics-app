import 'fake-indexeddb/auto'

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { createDb, type CalisthenicsDb } from './data/db'
import { createRepository, type StorageRepository } from './data/repository'

/**
 * End-to-end click-through (task 6.3) through the real `App`, with
 * fake-indexeddb standing in for the browser's IndexedDB and a
 * remount standing in for a reload:
 *
 *   log a bout -> reload -> resume the sheet -> finish -> History
 *   -> export -> import into a fresh database -> duplicate-free
 *   re-import
 *
 * The app needs no account and no backend: `fetch` is spied on (and
 * made to throw) for the whole run, and nothing in this loop is
 * allowed to call it. The Chrome version of this loop, which also
 * proves offline operation against the built PWA, lives in
 * `scripts/verify-e2e.mjs` (`npm run verify:e2e`).
 */

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo(): Promise<{
  db: CalisthenicsDb
  repo: StorageRepository
}> {
  const db = createDb(`calisthenics-e2e-${++dbCounter}`)
  await db.open()
  openDbs.push(db)
  return { db, repo: createRepository(db) }
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  delete (URL as unknown as Record<string, unknown>)['createObjectURL']
  delete (URL as unknown as Record<string, unknown>)['revokeObjectURL']
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

describe('end-to-end click-through (task 6.3)', () => {
  it('logs, reloads, finishes, checks history, exports, and imports the bout', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('the app must not call fetch: no backend in v1')
    })
    const { repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()

    // Log a bout: start Pull-Up and enter 7 reps at RIR 1.
    const first = render(<App repository={repo} profileId="athlete-1" />)
    await user.click(
      await screen.findByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    // Reload (remount): the in-progress sheet must be restored.
    first.unmount()
    render(<App repository={repo} profileId="athlete-1" />)
    await user.click(
      await screen.findByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByLabelText('Reps')).toHaveValue(7)
    expect(screen.getByLabelText('RIR')).toHaveValue(1)

    // Finish the bout and check it in History.
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      /bout saved: pull-up/i,
    )
    await user.click(screen.getByRole('button', { name: 'History' }))
    expect(
      await screen.findByText('1 set · 7 reps · RIR 1'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Best: 7 reps/)).toBeInTheDocument()

    // Export through the UI, capturing the downloaded JSON.
    const blobs: Blob[] = []
    ;(URL as unknown as Record<string, unknown>)['createObjectURL'] = vi.fn(
      (blob: Blob) => {
        blobs.push(blob)
        return 'blob:mock-backup'
      },
    )
    ;(URL as unknown as Record<string, unknown>)['revokeObjectURL'] = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.getAttribute('download')).toMatch(/\.json$/)
    })
    await user.click(screen.getByRole('button', { name: 'Export backup' }))
    expect(
      await screen.findByText(
        /Backup exported: 1 profile, 0 sheets, and 1 bout\./,
      ),
    ).toBeInTheDocument()
    const exportedText = await blobs[0]!.text()
    const exported = JSON.parse(exportedText) as {
      appId: string
      bouts: { exerciseId: string; sets: { reps?: number }[] }[]
    }
    expect(exported.appId).toBe('calisthenics-app')
    expect(exported.bouts).toHaveLength(1)
    expect(exported.bouts[0]).toMatchObject({
      exerciseId: 'pullup',
      sets: [{ reps: 7 }],
    })

    // Import into a fresh database, through the UI, starting empty.
    const fresh = await openRepo()
    await fresh.repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    cleanup()
    render(<App repository={fresh.repo} profileId="athlete-1" />)
    await user.click(await screen.findByRole('button', { name: 'History' }))
    expect(
      await screen.findByText('No bouts recorded yet.'),
    ).toBeInTheDocument()

    const file = new File([exportedText], 'calisthenics-backup.json', {
      type: 'application/json',
    })
    const input = screen.getByLabelText('Import backup')
    await user.upload(input, file)
    expect(
      await screen.findByText(/Import complete: Added 1 bout/),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('1 set · 7 reps · RIR 1'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Best: 7 reps/)).toBeInTheDocument()

    // Re-importing the same file adds nothing.
    await user.upload(input, file)
    expect(
      await screen.findByText(
        /Import complete: Added 0 bouts, skipped 1 duplicate bout/,
      ),
    ).toBeInTheDocument()
    expect(await fresh.repo.getBoutsForProfile('athlete-1')).toHaveLength(1)
    expect(screen.getAllByText('1 set · 7 reps · RIR 1')).toHaveLength(1)

    // The whole loop ran without an account or a backend call.
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('exercises Middle as the default, logs a two-set bout, switches to Complete, and labels history', async () => {
    const { repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()
    render(<App repository={repo} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Middle Day \d$/ })).toHaveLength(6)
    expect(screen.getByRole('button', { name: 'Rest day' })).toBeDisabled()

    await user.click(
      await screen.findByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(await screen.findByLabelText('Reps'), '7')
    await user.type(await screen.findByLabelText('Reps (set 2)'), '6')
    console.log('sheet after typing:', JSON.stringify(await repo.getSheet('athlete-1', 'pullup')))
    console.log('finish disabled?', (screen.getByRole('button', { name: 'Finish bout: Pull-Up' }) as HTMLButtonElement).disabled)
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
      ).toBeEnabled(),
    )
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )
    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(1)
      expect(bouts[0]).toMatchObject({
        volumeTier: 'middle',
        track: 'hypertrophy',
        partial: false,
        sets: [
          { kind: 'reps', reps: 7, rir: 1 },
          { kind: 'reps', reps: 6, rir: 1 },
        ],
      })
    })

    await user.click(screen.getByRole('button', { name: 'Plan' }))
    await user.click(screen.getByRole('button', { name: 'Complete' }))
    expect(await screen.findByText(/Active tier: Complete/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Workout' }))
    expect(
      await screen.findByRole('heading', { name: /today's bouts — complete day 1/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'History' }))
    expect(
      await screen.findByText(/2 sets · 7 reps · RIR 1, 6 reps · RIR 1/),
    ).toBeInTheDocument()
    expect(screen.getAllByText(/Middle/).length).toBeGreaterThan(0)
  })

  it('exercises a chair-assisted pull-up profile and excludes front-lever skill work from tier volume', async () => {
    const { repo } = await openRepo()
    await repo.saveProfile({
      id: 'athlete-1',
      name: 'Athlete One',
      volumeTier: 'middle',
      exerciseLevels: { pullup: 'chair-assisted-pullup' },
    })
    const user = userEvent.setup()
    render(<App repository={repo} profileId="athlete-1" />)

    await user.click(
      await screen.findByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(screen.getByText(/Suggested target: 6–8 reps at RIR 1/)).toBeInTheDocument()
    await user.type(await screen.findByLabelText('Reps'), '7')
    await user.click(
      await screen.findByRole('button', { name: 'Finish bout: Pull-Up' }),
    )
    await waitFor(async () => {
      expect((await repo.getBoutsForProfile('athlete-1'))[0]?.levelId).toBe(
        'chair-assisted-pullup',
      )
    })

    // Skill work via the optional skill section.
    await user.click(
      await screen.findByRole('button', { name: 'Start bout: Front Lever' }),
    )
    // The pull-up bout just finished, so the interval guard asks
    // for confirmation before the skill bout starts.
    await user.click(
      await screen.findByRole('button', {
        name: 'Confirm override and start bout: Front Lever',
      }),
    )
    await user.type(await screen.findByLabelText('Seconds'), '12')
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Finish bout: Front Lever' }),
      ).toBeEnabled(),
    )
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Front Lever' }),
    )
    await waitFor(async () => {
      const skill = (await repo.getBoutsForProfile('athlete-1')).find(
        (bout) => bout.exerciseId === 'front-lever',
      )
      expect(skill).toMatchObject({ track: 'skill', volumeTier: 'middle' })
    })

    await user.click(screen.getByRole('button', { name: 'History' }))
    expect(await screen.findByText(/1 set · 12 sec · RIR 1/)).toBeInTheDocument()
    expect(screen.getAllByText(/Skill/).length).toBeGreaterThan(0)
    // The skill bout does not inflate Middle weekly volume: only
    // the pull-up bout counts, so back is 1 of 12.
    expect(screen.getByText(/back 1 of 12 sets \(below target\)/)).toBeVisible()
  })
})
