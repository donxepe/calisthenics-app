import 'fake-indexeddb/auto'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildExport, serializeExport } from '../data/backup'
import { createDb, type CalisthenicsDb } from '../data/db'
import { createRepository, type StorageRepository } from '../data/repository'
import { seedProgram } from '../domain/seedProgram'
import HistoryView from './HistoryView'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo(): Promise<{
  db: CalisthenicsDb
  repo: StorageRepository
}> {
  const db = createDb(`calisthenics-backup-ui-${++dbCounter}`)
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

const NOW = Date.UTC(2026, 0, 12, 12, 0, 0)
const DAY_MS = 86_400_000

async function seedSource(repo: StorageRepository): Promise<void> {
  await repo.saveProfile({
    id: 'athlete-1',
    name: 'Athlete One',
    externalLowerBodyActivity: 'high',
  })
  await repo.saveBout({
    id: 'pullup-peak',
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'pullup',
    completedAt: NOW - 2 * DAY_MS,
    sets: [{ kind: 'reps', reps: 10, rir: 1 }],
  })
  await repo.saveBout({
    id: 'dip-bout',
    profileId: 'athlete-1',
    exerciseId: 'dip',
    dayId: 'day-a',
    levelId: 'dip',
    completedAt: NOW - DAY_MS,
    sets: [{ kind: 'reps', reps: 6, rir: 1 }],
  })
}

function renderHistory(repo: StorageRepository) {
  return render(
    <HistoryView
      repository={repo}
      profileId="athlete-1"
      program={seedProgram}
      now={NOW}
    />,
  )
}

describe('Backup & data in HistoryView', () => {
  it('shows the Backup & data section under history', async () => {
    const { repo } = await openRepo()
    renderHistory(repo)

    expect(
      await screen.findByRole('heading', { name: 'Backup & data' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Export backup' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Import backup')).toBeInTheDocument()
  })

  it('exports one JSON file with every profile and bout', async () => {
    const { repo } = await openRepo()
    await seedSource(repo)
    const blobs: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:mock-backup'
    })
    const revokeObjectURL = vi.fn()
    ;(URL as unknown as Record<string, unknown>)['createObjectURL'] =
      createObjectURL
    ;(URL as unknown as Record<string, unknown>)['revokeObjectURL'] =
      revokeObjectURL
    const downloads: { download: string; href: string }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function (this: HTMLAnchorElement) {
        downloads.push({
          download: this.getAttribute('download') ?? '',
          href: this.getAttribute('href') ?? '',
        })
      },
    )

    renderHistory(repo)
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: 'Export backup' }),
    )

    // Wait for the async export to settle before asserting the mocks.
    expect(
      await screen.findByText(
        /Backup exported: 1 profile, 0 sheets, and 2 bouts/,
      ),
    ).toBeInTheDocument()
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(downloads).toEqual([
      {
        download: expect.stringMatching(
          /^calisthenics-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/,
        ),
        href: 'blob:mock-backup',
      },
    ])
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-backup')

    const exported = JSON.parse(await blobs[0]!.text()) as {
      appId: string
      schemaVersion: number
      exportedAt: string
      profiles: { id: string; externalLowerBodyActivity: string }[]
      bouts: { id: string }[]
    }
    expect(exported.appId).toBe('calisthenics-app')
    expect(exported.schemaVersion).toBeGreaterThanOrEqual(1)
    expect(exported.exportedAt).toBeTruthy()
    expect(exported.profiles).toEqual([
      expect.objectContaining({
        id: 'athlete-1',
        externalLowerBodyActivity: 'high',
      }),
    ])
    expect(exported.bouts.map((bout) => bout.id).sort()).toEqual([
      'dip-bout',
      'pullup-peak',
    ])
  })

  it('imports a backup through the file input and shows the merged bouts', async () => {
    const source = await openRepo()
    await seedSource(source.repo)
    const fileText = serializeExport(await buildExport(source.repo, NOW))
    const { repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })

    renderHistory(repo)
    expect(
      await screen.findByText('No bouts recorded yet.'),
    ).toBeInTheDocument()

    const user = userEvent.setup()
    await user.upload(
      screen.getByLabelText('Import backup'),
      new File([fileText], 'calisthenics-backup.json', {
        type: 'application/json',
      }),
    )

    expect(
      await screen.findByText(/Import complete: Added 2 bouts/),
    ).toBeInTheDocument()
    // The history list reloads from storage after the import.
    expect(
      await screen.findByText('1 set · 10 reps · RIR 1'),
    ).toBeInTheDocument()
    expect(screen.getByText('1 set · 6 reps · RIR 1')).toBeInTheDocument()
    expect(await repo.getBoutsForProfile('athlete-1')).toHaveLength(2)
  })

  it('re-importing the same file through the UI creates no duplicates', async () => {
    const source = await openRepo()
    await seedSource(source.repo)
    const fileText = serializeExport(await buildExport(source.repo, NOW))
    const file = new File([fileText], 'calisthenics-backup.json', {
      type: 'application/json',
    })
    const { repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })

    renderHistory(repo)
    await screen.findByText('No bouts recorded yet.')
    const user = userEvent.setup()
    const input = screen.getByLabelText('Import backup')

    await user.upload(input, file)
    expect(
      await screen.findByText(/Import complete: Added 2 bouts/),
    ).toBeInTheDocument()

    // Same file again: every bout is already stored by id.
    await user.upload(input, file)
    expect(
      await screen.findByText(
        /Import complete: Added 0 bouts, skipped 2 duplicate bouts/,
      ),
    ).toBeInTheDocument()

    expect(await repo.getBoutsForProfile('athlete-1')).toHaveLength(2)
    expect(
      screen.getAllByText('1 set · 10 reps · RIR 1'),
    ).toHaveLength(1)
    expect(screen.getAllByText('1 set · 6 reps · RIR 1')).toHaveLength(1)
  })

  it('rejects an invalid backup file and imports nothing', async () => {
    const { repo } = await openRepo()
    renderHistory(repo)
    await screen.findByText('No bouts recorded yet.')

    const user = userEvent.setup()
    await user.upload(
      screen.getByLabelText('Import backup'),
      new File(['not json'], 'bad.json', { type: 'application/json' }),
    )

    expect(
      await screen.findByText(
        /Import failed: Backup is not valid JSON\. Nothing was imported\./,
      ),
    ).toBeInTheDocument()
    expect(await repo.getBoutsForProfile('athlete-1')).toHaveLength(0)
    expect(screen.getByText('No bouts recorded yet.')).toBeInTheDocument()
  })
})
