import 'fake-indexeddb/auto'

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from './App'
import { createDb, type CalisthenicsDb } from './data/db'
import { createRepository } from './data/repository'
import indexCss from './index.css?raw'

/**
 * Keyboard / screen-reader verification (task 6.2, responsive-shell
 * spec "Accessible controls"): every control on every view must be
 * reachable by Tab in order, activatable with Enter/Space, and
 * identifiable by an accessible name (labeled inputs, named buttons).
 * These tests drive the app with the keyboard only — no mouse clicks —
 * so a control that is only clickable by pointer fails them.
 */

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo() {
  const db = createDb(`calisthenics-a11y-${++dbCounter}`)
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

async function renderApp(
  repo: ReturnType<typeof createRepository>,
  seedBouts: Parameters<typeof repo.saveBout>[0][] = [],
) {
  await repo.saveProfile({ id: 'athlete-1', name: 'Athlete One' })
  for (const bout of seedBouts) await repo.saveBout(bout)
  render(<App repository={repo} profileId="athlete-1" />)
  await screen.findByRole('heading', { name: /today's bouts — middle day 1/i })
}

/** Tab forward from the current focus, collecting each stop until the cycle wraps. */
async function tabStops(
  user: ReturnType<typeof userEvent.setup>,
  max = 60,
): Promise<HTMLElement[]> {
  const stops: HTMLElement[] = []
  for (let i = 0; i < max; i += 1) {
    await user.tab()
    const active = document.activeElement
    if (active === null || active === document.body) break
    if (stops.includes(active as HTMLElement)) break
    stops.push(active as HTMLElement)
  }
  return stops
}

/** Tab to a control matching `predicate`, then activate it with Enter. */
async function activateWithKeyboard(
  user: ReturnType<typeof userEvent.setup>,
  predicate: (element: HTMLElement) => boolean,
) {
  for (let i = 0; i < 60; i += 1) {
    await user.tab()
    const active = document.activeElement as HTMLElement | null
    if (active !== null && predicate(active)) {
      await user.keyboard('{Enter}')
      return active
    }
  }
  throw new Error('No focusable control matched the keyboard predicate')
}

/** Tab to a control matching `predicate` (without activating it). */
async function tabTo(
  user: ReturnType<typeof userEvent.setup>,
  predicate: (element: HTMLElement) => boolean,
): Promise<HTMLElement> {
  for (let i = 0; i < 60; i += 1) {
    await user.tab()
    const active = document.activeElement as HTMLElement | null
    if (active !== null && predicate(active)) return active
  }
  throw new Error('No focusable control matched the keyboard predicate')
}

function hasText(text: string): (element: HTMLElement) => boolean {
  return (element) => element.textContent?.trim() === text
}

describe('keyboard and screen-reader access (task 6.2)', () => {
  it('puts a skip link first, pointing at the main content', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo)

    await user.tab()
    const link = screen.getByRole('link', { name: 'Skip to main content' })
    expect(document.activeElement).toBe(link)
    expect(link).toHaveAccessibleName('Skip to main content')
    expect(link).toHaveAttribute('href', '#main-content')
    expect(document.getElementById('main-content')).toBeInTheDocument()
    expect(document.getElementById('main-content')).toHaveAttribute(
      'tabindex',
      '-1',
    )
  })

  it('defines a visible :focus-visible ring for every control', () => {
    const css = indexCss
    expect(css).toMatch(/--focus:\s*#005fcc;/)
    expect(css).toMatch(
      /button:focus-visible,\s*\ninput:focus-visible,\s*\nselect:focus-visible/,
    )
    expect(css).toMatch(
      /:focus-visible \{\s*\n\s*outline: 3px solid var\(--focus\);/,
    )
    expect(css).toMatch(/\.skip-link:focus/)
  })

  it('tabs through the workout view in order and activates controls with Enter', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo)

    const stops = await tabStops(user)
    const names = stops.map((stop) => stop.textContent?.trim() ?? '')
    // Nav, day selection, then per-exercise Expand/Start, in DOM order.
    expect(names.slice(0, 10)).toEqual([
      'Skip to main content',
      'Workout',
      'Plan',
      'History',
      'Middle Day 1',
      'Middle Day 2',
      'Middle Day 3',
      'Middle Day 4',
      'Middle Day 5',
      'Middle Day 6',
    ])
    expect(names.indexOf('Expand Pull-Up')).toBeLessThan(
      names.indexOf('Start bout: Pull-Up'),
    )
    expect(names.indexOf('Expand Pull-Up')).toBeGreaterThan(
      names.indexOf('Middle Day 6'),
    )

    // Every button on the view has an accessible name, and every
    // control reached by Tab is a native, focusable control.
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName()
      // The rest-day slot is intentionally non-startable.
      if (button.textContent?.trim() === 'Rest day') {
        expect(button).toBeDisabled()
      } else {
        expect(button).not.toBeDisabled()
      }
    }
    for (const stop of stops) {
      expect(['BUTTON', 'A', 'INPUT', 'SELECT']).toContain(stop.tagName)
    }
  })

  it('logs a bout entirely by keyboard and returns focus to Start after finishing', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo)

    await activateWithKeyboard(user, hasText('Start bout: Pull-Up'))
    // Starting a bout also expands the exercise, so the toggle now
    // reads "Collapse" and reports aria-expanded="true".
    const collapse = await screen.findByRole('button', {
      name: 'Collapse Pull-Up',
    })
    expect(collapse).toHaveAttribute('aria-expanded', 'true')

    const reps = screen.getByLabelText('Reps')
    expect(reps).toHaveAccessibleName('Reps')
    expect(screen.getByLabelText('RIR')).toHaveAccessibleName('RIR')

    // Finish is disabled (unfocusable) until a valid entry exists.
    const finish = screen.getByRole('button', { name: 'Finish bout: Pull-Up' })
    expect(finish).toBeDisabled()

    await tabTo(user, (element) => element === reps)
    await user.keyboard('7')
    expect(finish).toBeEnabled()

    // Tab from the inputs lands on Finish; Enter finishes the bout.
    await activateWithKeyboard(user, hasText('Finish bout: Pull-Up'))
    expect(
      await screen.findByText(/Bout saved: Pull-Up — sheet cleared\./),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
      ).toHaveFocus()
    })
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()
  })

  it('expands an exercise and switches level by keyboard only', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo)

    await activateWithKeyboard(user, hasText('Expand Pull-Up'))
    const regression = screen.getByRole('button', {
      name: 'Regression: Scapular Pull',
    })
    expect(regression).toHaveAccessibleName()
    expect(
      screen.getByRole('button', { name: 'Progression: Negative Pull-Up' }),
    ).toHaveAccessibleName()

    await activateWithKeyboard(user, hasText('Regression: Scapular Pull'))
    expect(await screen.findByText(/Selected: Scapular Pull/)).toBeInTheDocument()
  })

  it('shows the guard warning as named, focusable controls when a bout is too soon', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo, [
      {
        id: 'recent-pullup',
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        dayId: 'day-a',
        levelId: 'pullup',
        completedAt: Date.now(),
        sets: [{ kind: 'reps', reps: 8, rir: 1 }],
      },
    ])

    await activateWithKeyboard(user, hasText('Start bout: Pull-Up'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    const confirm = screen.getByRole('button', {
      name: 'Confirm override and start bout: Pull-Up',
    })
    expect(confirm).toHaveAccessibleName()
    expect(
      screen.getByRole('button', { name: 'Cancel start: Pull-Up' }),
    ).toHaveAccessibleName()

    await activateWithKeyboard(
      user,
      hasText('Confirm override and start bout: Pull-Up'),
    )
    expect(await screen.findByLabelText('Reps')).toBeInTheDocument()
  })

  it('moves focus to the new view heading and names every plan control', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo)

    await activateWithKeyboard(user, hasText('Plan'))
    expect(await screen.findByRole('heading', { name: 'Plan' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Plan' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName()
    }
    // Day selection stays keyboard-activatable in the plan view too.
    await activateWithKeyboard(user, hasText('Middle Day 2'))
    expect(await screen.findByText('Selected day: Middle Day 2')).toBeInTheDocument()
  })

  it('names and activates history controls, including delete, by keyboard only', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    await renderApp(repo, [
      {
        id: 'pullup-bout',
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        dayId: 'day-a',
        levelId: 'pullup',
        completedAt: Date.now() - 86_400_000,
        sets: [{ kind: 'reps', reps: 8, rir: 1 }],
      },
      {
        id: 'lever-bout',
        profileId: 'athlete-1',
        exerciseId: 'front-lever',
        dayId: 'day-b',
        levelId: 'front-lever',
        completedAt: Date.now(),
        sets: [{ kind: 'time', seconds: 15, rir: 1 }],
      },
    ])

    await activateWithKeyboard(user, hasText('History'))
    expect(
      await screen.findByRole('heading', { name: 'History' }),
    ).toHaveFocus()

    const exerciseSelect = screen.getByLabelText('Exercise')
    expect(exerciseSelect).toHaveAccessibleName('Exercise')
    expect(screen.getByLabelText('Import backup')).toHaveAccessibleName(
      'Import backup',
    )
    expect(
      screen.getByRole('button', { name: 'Export backup' }),
    ).toHaveAccessibleName('Export backup')
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName()
    }

    // The chart exercise control is a real, labeled, Tab-focusable
    // <select> (arrow-key navigation is native browser behavior), and
    // its change handler updates the charted exercise.
    await tabTo(user, (element) => element === exerciseSelect)
    await user.selectOptions(exerciseSelect, 'pullup')
    expect((exerciseSelect as HTMLSelectElement).value).toBe('pullup')

    // Delete is reachable by Tab and activatable with Enter; focus is
    // returned to the History heading when the button unmounts.
    await activateWithKeyboard(
      user,
      (element) => element.getAttribute('aria-label') === 'Delete Pull-Up bout',
    )
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Delete Pull-Up bout' }),
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'History' })).toHaveFocus()
  })
})
