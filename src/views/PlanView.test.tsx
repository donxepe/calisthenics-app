import 'fake-indexeddb/auto'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { createDb, type CalisthenicsDb } from '../data/db'
import { createRepository } from '../data/repository'
import { seedProgram } from '../domain/seedProgram'
import App from '../App'
import PlanView from './PlanView'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo() {
  const db = createDb(`calisthenics-plan-${++dbCounter}`)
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

function renderPlan(repo: ReturnType<typeof createRepository>) {
  return render(
    <PlanView
      repository={repo}
      profileId="athlete-1"
      program={seedProgram}
      now={NOW}
    />,
  )
}

describe('PlanView', () => {
  it('shows evidence cards covering every required principle and the caveat', async () => {
    const { repo } = await openRepo()
    renderPlan(repo)

    expect(
      await screen.findByRole('heading', { name: 'Plan' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Why this works' }),
    ).toBeInTheDocument()
    for (const title of [
      'Minimum effective dose',
      'Effort over volume — RIR 1',
      'Compound bias',
      '6–8 rep stimulus-to-fatigue default',
      'Warm-up taper',
      'Scale up only after 8–12 weeks',
      'Experimental: microdosing is not proven',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    }
    expect(screen.getByText(/2–3 bouts per week/i)).toBeInTheDocument()
    expect(screen.getAllByText(/RIR 2 or harder/i).length).toBeGreaterThan(0)
    expect(
      screen.getByText(/multi-joint movements lead every day/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/6–8 rep range at RIR 1/i)).toBeInTheDocument()
    expect(screen.getByText(/already warm/i)).toBeInTheDocument()
    expect(screen.getByText(/advisory only/i)).toBeInTheDocument()
    expect(
      screen.getByText(/no trial has tested splitting/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/does not claim microdosing is equivalent/i),
    ).toBeInTheDocument()
  })

  it('shows weekly volume targets against effective completions', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'dip-1',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'day-a',
      levelId: 'dip',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
    })
    // Practice set (RIR 4): completed bout, not effective volume.
    await repo.saveBout({
      id: 'dip-2',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'day-a',
      levelId: 'dip',
      completedAt: NOW - 2 * DAY_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 4 }],
    })
    renderPlan(repo)

    // Back is planned 7 sets (pull-up x3 + front lever x2 +
    // hip hinge x2); only the dip completion does not touch it,
    // so its completed count stays 0 in this fixture. Use the
    // chest row instead: one effective dip completion, one
    // practice set excluded.
    const chestRow = (await screen.findByText('chest')).closest('li')
    expect(chestRow).not.toBeNull()
    expect(chestRow).toHaveTextContent(
      'Planned: 4 sets · Completed: 1 sets (below target)',
    )
    expect(screen.getByText('back')).toBeInTheDocument()
  })

  it('shows planned-vs-completed adherence and a falling rep trend', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'pullup-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 10, rir: 1 }],
    })
    await repo.saveBout({
      id: 'pullup-2',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: NOW - DAY_MS + 3_600_000,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
    })
    renderPlan(repo)

    expect(
      await screen.findByText(/overall: 2 of 21 planned bouts completed/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/reps are falling across the day/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/planned: 3 bouts · completed: 2 bouts \(within dose/i),
    ).toBeInTheDocument()
  })

  it('shows a holding trend and per-exercise dose when the week is clean', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'pullup-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 8, rir: 1 }],
    })
    renderPlan(repo)

    expect(
      await screen.findByText(/reps are holding across the day/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/overall: 1 of 21 planned bouts completed/i),
    ).toBeInTheDocument()
  })

  it('lists program days in order with compound counts', async () => {
    const { repo } = await openRepo()
    renderPlan(repo)

    expect(
      await screen.findByRole('heading', { name: 'Program days' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day A' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day B' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day C' })).toBeInTheDocument()
    // Day A: 5 multi-joint, 2 isolation.
    expect(screen.getByText('5 multi-joint · 2 isolation')).toBeInTheDocument()
  })
})

describe('App plan navigation', () => {
  it('switches to the plan view from the Workout view', async () => {
    const { db, repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()
    render(<App repository={repo} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — day a/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Plan' }))
    expect(
      await screen.findByRole('heading', { name: 'Why this works' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Minimum effective dose' }),
    ).toBeInTheDocument()
    await db.close()
  })
})

describe('day selection (task 4.6)', () => {
  it('lists program days in order, selects the first by default, and selection marks the active day', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderPlan(repo)

    expect(
      await screen.findByRole('heading', { name: 'Program days' }),
    ).toBeInTheDocument()
    const dayButtons = screen
      .getAllByRole('button', { name: /^Day [ABC]$/ })
      .map((button) => button.textContent)
    expect(dayButtons).toEqual(['Day A', 'Day B', 'Day C'])
    expect(screen.getByRole('button', { name: 'Day A' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('Selected day: Day A')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Day C' }))
    expect(screen.getByRole('button', { name: 'Day C' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Day A' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByText('Selected day: Day C')).toBeInTheDocument()
    // Selecting a day does not hide the other days from the plan.
    expect(screen.getByRole('heading', { name: 'Day A' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day B' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Day C' })).toBeInTheDocument()
  })

  it('honours a dayId prop as the initial selection', async () => {
    const { repo } = await openRepo()
    render(
      <PlanView
        repository={repo}
        profileId="athlete-1"
        program={seedProgram}
        dayId="day-b"
        now={NOW}
      />,
    )

    expect(await screen.findByText('Selected day: Day B')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Day B' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})
