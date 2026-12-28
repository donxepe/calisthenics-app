import 'fake-indexeddb/auto'

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App'
import { createDb, type CalisthenicsDb } from '../data/db'
import { createRepository } from '../data/repository'
import { seedProgram } from '../domain/seedProgram'
import HistoryView from './HistoryView'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo() {
  const db = createDb(`calisthenics-history-${++dbCounter}`)
  await db.open()
  openDbs.push(db)
  return { db, repo: createRepository(db) }
}

afterEach(async () => {
  cleanup()
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

const NOW = Date.UTC(2026, 0, 12, 12, 0, 0)
const DAY_MS = 86_400_000

async function seedHistory(
  repo: ReturnType<typeof createRepository>,
): Promise<void> {
  // Peak: 10 reps two days ago — and the record holder.
  await repo.saveBout({
    id: 'pullup-peak',
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'chair-assisted-pullup',
    volumeTier: 'middle',
    track: 'hypertrophy',
    completedAt: NOW - 2 * DAY_MS,
    sets: [{ kind: 'reps', reps: 10, rir: 1 }],
  })
  // 8 reps three days ago: the next-best record once the peak goes.
  await repo.saveBout({
    id: 'pullup-next',
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'chair-assisted-pullup',
    volumeTier: 'middle',
    track: 'hypertrophy',
    completedAt: NOW - 3 * DAY_MS,
    sets: [{ kind: 'reps', reps: 8, rir: 1 }],
  })
  // 6 reps yesterday: below 70% of the 10-rep peak, so light.
  await repo.saveBout({
    id: 'pullup-light',
    profileId: 'athlete-1',
    exerciseId: 'pullup',
    dayId: 'day-a',
    levelId: 'chair-assisted-pullup',
    volumeTier: 'middle',
    track: 'hypertrophy',
    completedAt: NOW - DAY_MS,
    sets: [{ kind: 'reps', reps: 6, rir: 1 }],
  })
  // Newest bout overall: a hold, so ordering must put it first.
  await repo.saveBout({
    id: 'lever-hold',
    profileId: 'athlete-1',
    exerciseId: 'front-lever',
    dayId: 'day-b',
    levelId: 'front-lever',
    volumeTier: 'middle',
    track: 'skill',
    completedAt: NOW,
    sets: [{ kind: 'time', seconds: 20, rir: 1 }],
  })
}

function renderHistory(repo: ReturnType<typeof createRepository>) {
  return render(
    <HistoryView
      repository={repo}
      profileId="athlete-1"
      program={seedProgram}
      now={NOW}
    />,
  )
}

describe('HistoryView', () => {
  it('lists bouts newest first with date, day, exercise, and set summary', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    renderHistory(repo)

    await screen.findByRole('heading', { name: 'History' })
    // Wait for the async load before touching the rendered list.
    await screen.findByText('1 set · 20 sec · RIR 1')
    // The first <ul> is Personal records; the bout list follows it.
    // Order bouts by their headings instead: newest first means the
    // hold, then the light bout, then the peak, then the 8-rep bout.
    const boutList = screen.getByText('1 set · 20 sec · RIR 1').closest('ul')
    expect(boutList).not.toBeNull()
    const headings = within(boutList as HTMLElement)
      .getAllByRole('heading')
      .map((heading) => heading.textContent)
    expect(headings).toEqual(['Front Lever', 'Pull-Up', 'Pull-Up', 'Pull-Up'])
    const boutTexts = within(boutList as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '')
    expect(boutTexts[0]).toContain('Day B')
    expect(boutTexts[0]).toContain('Skill')
    expect(boutTexts[1]).toContain('Middle')
    expect(boutTexts[0]).toContain('1 set · 20 sec · RIR 1')
    expect(boutTexts[1]).toContain('1 set · 6 reps · RIR 1')
    expect(boutTexts[2]).toContain('1 set · 10 reps · RIR 1')
    expect(boutTexts[3]).toContain('1 set · 8 reps · RIR 1')
  })

  it('flags light bouts and shows personal records', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    renderHistory(repo)

    await screen.findByRole('heading', { name: 'Personal records' })
    expect(
      screen.getByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 10 reps/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Front Lever — Front Lever: Longest hold: 20 sec/),
    ).toBeInTheDocument()
    // Only the 6-rep bout is light.
    expect(screen.getAllByText(/Light \(deload\)/)).toHaveLength(1)
  })

  it('deleting a bout removes it and recomputes records and light flags', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    const user = userEvent.setup()
    renderHistory(repo)

    await screen.findByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 10 reps/)
    expect(screen.getAllByText(/Light \(deload\)/)).toHaveLength(1)

    // Delete the record-holding peak bout (the 10-rep entry).
    const peakItem = screen.getByText('1 set · 10 reps · RIR 1').closest('li')
    expect(peakItem).not.toBeNull()
    await user.click(
      within(peakItem as HTMLElement).getByRole('button', {
        name: 'Delete Pull-Up bout',
      }),
    )

    // The bout is gone from storage...
    expect(await repo.getBout('pullup-peak')).toBeNull()
    // ...and the record falls back to the next best remaining bout
    // once the view has reloaded from the remaining history.
    expect(
      await screen.findByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 8 reps/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('1 set · 10 reps · RIR 1'),
    ).not.toBeInTheDocument()
    // ...and the light flag recomputes: 6 is 75% of the new 8-rep
    // peak, so the light bout is no longer flagged.
    expect(screen.queryByText(/Light \(deload\)/)).not.toBeInTheDocument()
  })

  it('shows weekly volume per muscle group against planned targets', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    renderHistory(repo)

    await screen.findByRole('heading', { name: 'Weekly volume' })
    // Three pull-ups (back, shoulders, biceps), effective and in
    // the trailing week; the front-lever skill bout is excluded.
    // Middle planned targets: back 12, biceps 8, core 4, chest 12.
    expect(screen.getByText(/back 3 of 12 sets \(below target\)/)).toBeVisible()
    expect(screen.getByText(/biceps 3 of 8 sets \(below target\)/)).toBeVisible()
    expect(screen.getByText(/core 0 of 4 sets \(below target\)/)).toBeVisible()
    expect(screen.getByText(/chest 0 of 12 sets \(below target\)/)).toBeVisible()
    expect(screen.getByText(/Middle \(3 bouts\)/)).toBeVisible()
  })

  it('recomputes weekly volume after deleting a bout', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    const user = userEvent.setup()
    renderHistory(repo)

    await screen.findByText(/back 3 of 12 sets/)
    const peakItem = screen.getByText('1 set · 10 reps · RIR 1').closest('li')
    expect(peakItem).not.toBeNull()
    await user.click(
      within(peakItem as HTMLElement).getByRole('button', {
        name: 'Delete Pull-Up bout',
      }),
    )

    // Reload from the remaining history: back drops 3 -> 2.
    expect(
      await screen.findByText(/back 2 of 12 sets \(below target\)/),
    ).toBeVisible()
    expect(
      screen.getByText(/biceps 2 of 8 sets \(below target\)/),
    ).toBeVisible()
  })

  it('shows a progression chart for an exercise with several bouts', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    renderHistory(repo)

    // Pull-Up has three bouts (8, 10, then 6 reps, oldest first) —
    // the code-split chart renders their trend by default.
    expect(
      await screen.findByRole('img', {
        name: /Pull-Up progression over 3 bouts: 8 reps, 10 reps, 6 reps/,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('2026-01-09 — 8 reps')).toBeInTheDocument()
    expect(screen.getByText('2026-01-10 — 10 reps')).toBeInTheDocument()
    expect(screen.getByText('2026-01-11 — 6 reps')).toBeInTheDocument()
  })

  it('switches the chart by exercise and reports too few bouts', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    const user = userEvent.setup()
    renderHistory(repo)

    await screen.findByRole('img', { name: /Pull-Up progression/ })
    await user.selectOptions(screen.getByLabelText('Exercise'), 'front-lever')
    // Front Lever has a single bout, so no trend can be drawn yet.
    expect(
      await screen.findByText(/No progression chart yet for Front Lever/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Exercise'), 'pullup')
    expect(
      await screen.findByRole('img', { name: /Pull-Up progression/ }),
    ).toBeInTheDocument()
  })

  it('shows an empty state when no bouts exist', async () => {
    const { repo } = await openRepo()
    renderHistory(repo)

    expect(
      await screen.findByText('No bouts recorded yet.'),
    ).toBeInTheDocument()
  })

  it('updates the displayed record when a new best bout is logged', async () => {
    const { repo } = await openRepo()
    await seedHistory(repo)
    const firstRender = renderHistory(repo)
    await screen.findByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 10 reps/)
    expect(
      screen.getByText(/Front Lever — Front Lever: Longest hold: 20 sec/),
    ).toBeInTheDocument()
    firstRender.unmount()

    // New bests for all three record kinds, logged after the first
    // visit: reps at the Pull-Up level, a hold, and added load at
    // the Weighted Pull-Up level.
    await repo.saveBout({
      id: 'pullup-new-best',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'middle-day-1',
      levelId: 'chair-assisted-pullup',
      completedAt: NOW + DAY_MS,
      sets: [{ kind: 'reps', reps: 12, rir: 1 }],
    })
    await repo.saveBout({
      id: 'lever-new-best',
      profileId: 'athlete-1',
      exerciseId: 'front-lever',
      dayId: 'day-b',
      levelId: 'front-lever',
      completedAt: NOW + DAY_MS,
      sets: [{ kind: 'time', seconds: 30, rir: 1 }],
    })
    await repo.saveBout({
      id: 'weighted-new-best',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'weighted-pullup',
      completedAt: NOW + DAY_MS,
      sets: [
        {
          kind: 'reps',
          reps: 8,
          rir: 1,
          addedLoad: { value: 10, unit: 'kg' },
        },
      ],
    })

    // Revisiting history reloads from storage, so every record
    // reflects the new best; the old values no longer show.
    renderHistory(repo)
    expect(
      await screen.findByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 12 reps/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Front Lever — Front Lever: Longest hold: 30 sec/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /Weighted Pull-Up: Best: 8 reps · Highest load: \+10 kg/,
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Pull-Up — Chair-Assisted Pull-Up: Best: 10 reps/),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Longest hold: 20 sec/)).not.toBeInTheDocument()
  })
})

describe('App history navigation', () => {
  it('switches to the history view from the Workout view', async () => {
    const { db, repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()
    render(<App repository={repo} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'History' }))
    expect(
      await screen.findByRole('heading', { name: 'History' }),
    ).toBeInTheDocument()
    await db.close()
  })
})
