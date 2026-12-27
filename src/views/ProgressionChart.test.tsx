import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { HistoryBout } from '../domain/history'
import ProgressionChart from './ProgressionChart'

afterEach(cleanup)

const NOW = Date.UTC(2026, 0, 12, 12, 0, 0)
const DAY_MS = 86_400_000

function repBout(id: string, reps: number, completedAt: number): HistoryBout {
  return {
    id,
    exerciseId: 'pullup',
    levelId: 'pullup',
    completedAt,
    sets: [{ kind: 'reps', reps, rir: 1 }],
  }
}

function holdBout(
  id: string,
  seconds: number,
  completedAt: number,
): HistoryBout {
  return {
    id,
    exerciseId: 'front-lever',
    levelId: 'front-lever',
    completedAt,
    sets: [{ kind: 'time', seconds, rir: 1 }],
  }
}

describe('ProgressionChart', () => {
  it('renders the trend for an exercise with several bouts', () => {
    // Deliberately out of order: the chart sorts oldest first.
    const bouts = [
      repBout('newest', 10, NOW),
      repBout('oldest', 6, NOW - 3 * DAY_MS),
      repBout('middle', 8, NOW - DAY_MS),
    ]
    render(
      <ProgressionChart
        bouts={bouts}
        exerciseId="pullup"
        exerciseName="Pull-Up"
      />,
    )

    const chart = screen.getByRole('img', {
      name: /Pull-Up progression over 3 bouts: 6 reps, 8 reps, 10 reps/,
    })
    expect(chart.querySelector('polyline')).not.toBeNull()
    expect(chart.querySelectorAll('circle')).toHaveLength(3)
    // The text list carries the same trend, oldest to newest.
    const list = screen
      .getByText(/Pull-Up: best reps per bout/)
      .closest('figure')
    expect(list).not.toBeNull()
    expect(
      within(list as HTMLElement)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      '2026-01-09 — 6 reps',
      '2026-01-11 — 8 reps',
      '2026-01-12 — 10 reps',
    ])
  })

  it('charts holds in seconds for a time-based exercise', () => {
    render(
      <ProgressionChart
        bouts={[holdBout('h1', 20, NOW - DAY_MS), holdBout('h2', 30, NOW)]}
        exerciseId="front-lever"
        exerciseName="Front Lever"
      />,
    )
    expect(
      screen.getByRole('img', {
        name: /Front Lever progression over 2 bouts: 20 sec, 30 sec/,
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('2026-01-11 — 20 sec')).toBeInTheDocument()
    expect(screen.getByText('2026-01-12 — 30 sec')).toBeInTheDocument()
  })

  it('shows an empty state with fewer than two bouts', () => {
    render(
      <ProgressionChart
        bouts={[repBout('only', 8, NOW)]}
        exerciseId="pullup"
        exerciseName="Pull-Up"
      />,
    )
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(
      screen.getByText(/No progression chart yet for Pull-Up/),
    ).toBeInTheDocument()
  })
})
