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
      'Middle and Complete tiers',
      'Effort over volume — RIR 1',
      'Compound bias',
      '6–8 rep stimulus-to-fatigue default',
      'Warm-up taper',
      'Regression ladders',
      'Optional skill work',
      'Volume review after 8–12 weeks',
      'Experimental: two-set mini-bouts are not proven',
    ]) {
      expect(
        screen.getAllByRole('heading', { name: title }).length,
      ).toBeGreaterThan(0)
    }
    expect(screen.getAllByText(/48 working sets/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/72 working sets/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/RIR 2 or harder/i).length).toBeGreaterThan(0)
    expect(
      screen.getByText(/multi-joint movements lead every day/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/6–8 rep range at RIR 1/i)).toBeInTheDocument()
    expect(screen.getByText(/already warm/i)).toBeInTheDocument()
    expect(screen.getByText(/advisory only/i)).toBeInTheDocument()
    expect(screen.getByText(/two-set mini-bout.*not been tested/i)).toBeInTheDocument()
    expect(screen.getByText(/does not claim two-set mini-bouts are equivalent/i)).toBeInTheDocument()
  })

  it('shows weekly volume targets against effective completions', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'dip-1',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'middle-day-1',
      levelId: 'dip',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      volumeTier: 'middle',
      track: 'hypertrophy',
    })
    // Practice set (RIR 4): completed bout, not effective volume.
    await repo.saveBout({
      id: 'dip-2',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'middle-day-1',
      levelId: 'dip',
      completedAt: NOW - 2 * DAY_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 4 }],
      volumeTier: 'middle',
      track: 'hypertrophy',
    })
    renderPlan(repo)

    // Use the chest row: one effective dip completion, one
    // practice set excluded. Middle chest is planned 12 sets.
    const chestRow = (await screen.findByText('chest')).closest('li')
    expect(chestRow).not.toBeNull()
    expect(chestRow).toHaveTextContent(
      'Planned: 12 sets · Completed: 1 sets (below target)',
    )
    expect(screen.getByText('back')).toBeInTheDocument()
  })

  it('shows planned-vs-completed adherence and a falling rep trend', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'pullup-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'middle-day-1',
      levelId: 'chair-assisted-pullup',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 10, rir: 1 }],
      volumeTier: 'middle',
      track: 'hypertrophy',
    })
    await repo.saveBout({
      id: 'pullup-2',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'middle-day-1',
      levelId: 'chair-assisted-pullup',
      completedAt: NOW - DAY_MS + 3_600_000,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      volumeTier: 'middle',
      track: 'hypertrophy',
    })
    renderPlan(repo)

    expect(
      await screen.findByText(/overall: 2 of 24 planned bouts completed/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/reps are falling across the day/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/planned: 2 bouts · completed: 2 bouts \(within dose/i),
    ).toBeInTheDocument()
  })

  it('shows a holding trend and per-exercise dose when the week is clean', async () => {
    const { repo } = await openRepo()
    await repo.saveBout({
      id: 'pullup-1',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'middle-day-1',
      levelId: 'chair-assisted-pullup',
      completedAt: NOW - DAY_MS,
      sets: [{ kind: 'reps', reps: 8, rir: 1 }],
      volumeTier: 'middle',
      track: 'hypertrophy',
    })
    renderPlan(repo)

    expect(
      await screen.findByText(/reps are holding across the day/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/overall: 1 of 24 planned bouts completed/i),
    ).toBeInTheDocument()
  })

  it('lists program days in order with compound counts', async () => {
    const { repo } = await openRepo()
    renderPlan(repo)

    expect(
      await screen.findByRole('heading', { name: 'Program days' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Middle Day 1' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Middle Day 2' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Middle Day 6' })).toBeInTheDocument()
    // Middle Day 1: 3 multi-joint, 1 isolation.
    expect(screen.getAllByText('3 multi-joint · 1 isolation')).toHaveLength(6)
    expect(screen.getAllByText(/six training days plus one rest day/i).length).toBeGreaterThan(0)
    expect(screen.getByText('Pull-up bar (required)')).toBeInTheDocument()
    expect(screen.getByText('Rings (optional)')).toBeInTheDocument()
    expect(screen.getByText(/front lever \(skill\)/i)).toBeInTheDocument()
  })
})

describe('App plan navigation', () => {
  it('switches to the plan view from the Workout view', async () => {
    const { db, repo } = await openRepo()
    await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()
    render(<App repository={repo} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Plan' }))
    expect(
      await screen.findByRole('heading', { name: 'Why this works' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Middle and Complete tiers' }),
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
      .getAllByRole('button', { name: /^Middle Day \d$/ })
      .map((button) => button.textContent)
    expect(dayButtons).toEqual([
      'Middle Day 1',
      'Middle Day 2',
      'Middle Day 3',
      'Middle Day 4',
      'Middle Day 5',
      'Middle Day 6',
    ])
    expect(screen.getByRole('button', { name: 'Middle Day 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('Selected day: Middle Day 1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Middle Day 3' }))
    expect(screen.getByRole('button', { name: 'Middle Day 3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Middle Day 1' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByText('Selected day: Middle Day 3')).toBeInTheDocument()
    // Selecting a day does not hide the other days from the plan.
    expect(screen.getByRole('heading', { name: 'Middle Day 1' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Middle Day 2' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Middle Day 3' })).toBeInTheDocument()
  })

  it('honours a dayId prop as the initial selection', async () => {
    const { repo } = await openRepo()
    render(
      <PlanView
        repository={repo}
        profileId="athlete-1"
        program={seedProgram}
        dayId="middle-day-2"
        now={NOW}
      />,
    )

    expect(await screen.findByText('Selected day: Middle Day 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Middle Day 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})
