import 'fake-indexeddb/auto'

import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from './App'
import { createDb } from './data/db'
import { createRepository } from './data/repository'

afterEach(() => {
  cleanup()
})

describe('App', () => {
  it('renders the workout view for the active profile', async () => {
    const db = createDb('calisthenics-app-test')
    await db.open()
    const repository = createRepository(db)
    await repository.saveProfile({ id: 'athlete-1', name: 'Athlete One' })

    render(<App repository={repository} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /calisthenics/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pull-Up' })).toBeInTheDocument()
    await db.close()
  })

  it('keeps the selected day when switching between workout and plan views', async () => {
    const db = createDb('calisthenics-app-day-selection')
    await db.open()
    const repository = createRepository(db)
    await repository.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()

    render(<App repository={repository} profileId="athlete-1" />)

    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    expect(
      screen.getByRole('heading', { name: /today's bouts — middle day 2/i }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Plan' }))
    expect(
      await screen.findByText('Selected day: Middle Day 2'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Workout' }))
    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 2/i }),
    ).toBeInTheDocument()
    await db.close()
  })
})

describe('App tier switching', () => {
  it('switching tier reloads the Complete program and resets the selected day', async () => {
    const db = createDb('calisthenics-app-tier')
    await db.open()
    const repository = createRepository(db)
    await repository.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
    const user = userEvent.setup()
    render(<App repository={repository} profileId="athlete-1" />)
    expect(
      await screen.findByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    await user.click(screen.getByRole('button', { name: 'Plan' }))
    await user.click(screen.getByRole('button', { name: 'Complete' }))
    expect(await screen.findByText(/Active tier: Complete/)).toBeInTheDocument()
    expect((await repository.getProfile('athlete-1'))?.volumeTier).toBe('complete')
    await user.click(screen.getByRole('button', { name: 'Workout' }))
    expect(
      await screen.findByRole('heading', { name: /today's bouts — complete day 1/i }),
    ).toBeInTheDocument()
    await db.close()
  })
})
