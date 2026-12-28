import 'fake-indexeddb/auto'

import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDb, type CalisthenicsDb } from '../data/db'
import { createRepository } from '../data/repository'
import {
  currentLevel,
  isDefaultRepRange,
  parseProgram,
  type WorkoutProgram,
} from '../domain/plans'
import { OPTIONAL_SKILL_EXERCISES, seedProgram } from '../domain/seedProgram'
import { countWorkingVolume } from '../domain/workingVolume'
import WorkoutView from './WorkoutView'

let dbCounter = 0
const openDbs: CalisthenicsDb[] = []

async function openRepo() {
  const db = createDb(`calisthenics-workout-${++dbCounter}`)
  await db.open()
  openDbs.push(db)
  return { db, repo: createRepository(db) }
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  while (openDbs.length > 0) {
    const db = openDbs.pop()
    if (db !== undefined) await db.close()
  }
})

function renderWorkout(repo: ReturnType<typeof createRepository>) {
  return render(
    <WorkoutView
      repository={repo}
      profileId="athlete-1"
      program={seedProgram}
      skillExercises={OPTIONAL_SKILL_EXERCISES}
    />,
  )
}

function renderGuardWorkout(
  repo: ReturnType<typeof createRepository>,
  props: { minIntervalHours?: number; dailyCap?: number } = {},
) {
  return render(
    <WorkoutView
      repository={repo}
      profileId="athlete-1"
      program={seedProgram}
      {...props}
    />,
  )
}

/**
 * A program whose current levels allow added load (the seed program
 * only allows it at its top weighted levels, which are not current),
 * so the added-load input can be exercised. `Front Lever` has a
 * current level that does not allow load, as a control.
 */
function weightedProgram(): WorkoutProgram {
  const day =       {
        id: 'weighted-day',
        name: 'Weighted Day',
        exercises: [
          {
            id: 'dip',
            name: 'Dip',
            muscleTargets: ['chest', 'shoulders', 'triceps'],
            movementType: 'multi-joint',
            ladder: {
              levels: [
                {
                  id: 'dip',
                  name: 'Dip',
                  target: { kind: 'reps', minReps: 6, maxReps: 8 },
                  cue: 'Lean slightly forward, chest down, elbows back.',
                  rirTarget: 1,
                  allowsAddedLoad: false,
                },
                {
                  id: 'weighted-dip',
                  name: 'Weighted Dip',
                  target: { kind: 'reps', minReps: 6, maxReps: 8 },
                  cue: 'Add load close to the torso, keep elbows back.',
                  rirTarget: 1,
                  allowsAddedLoad: true,
                  addedLoadUnit: 'kg',
                  addedLoadIncrement: 2.5,
                },
              ],
              currentLevelId: 'weighted-dip',
            },
            warmUp: {
              pattern: 'push',
              policy: 'standard',
              sets: [{ kind: 'reps', amount: 4, intensity: 'light' }],
            },
            workingSets: 2,
            weeklyBouts: { min: 2, max: 3 },
          },
          {
            id: 'dead-hang',
            name: 'Dead Hang',
            muscleTargets: ['forearms'],
            movementType: 'isolation',
            isolation: {
              fillsMuscleGroups: ['forearms'],
              rationale: 'Gap fill.',
            },
            ladder: {
              levels: [
                {
                  id: 'dead-hang',
                  name: 'Dead Hang',
                  target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
                  cue: 'Hang tall, shoulders down, grip firm.',
                  rirTarget: 1,
                  allowsAddedLoad: false,
                },
                {
                  id: 'weighted-dead-hang',
                  name: 'Weighted Dead Hang',
                  target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
                  cue: 'Hang tall, shoulders down, grip firm.',
                  rirTarget: 1,
                  allowsAddedLoad: true,
                  addedLoadUnit: 'lbs',
                  addedLoadIncrement: 5,
                },
              ],
              currentLevelId: 'weighted-dead-hang',
            },
            warmUp: {
              pattern: 'grip',
              policy: 'standard',
              sets: [{ kind: 'time', amount: 8, intensity: 'light' }],
            },
            workingSets: 2,
            weeklyBouts: { min: 2, max: 3 },
          },
          {
            id: 'front-lever',
            name: 'Front Lever',
            muscleTargets: ['back', 'core', 'shoulders'],
            movementType: 'multi-joint',
            ladder: {
              levels: [
                {
                  id: 'front-lever',
                  name: 'Front Lever',
                  target: { kind: 'time', minSeconds: 10, maxSeconds: 20 },
                  cue: 'Body straight, hips behind the bar, hold still.',
                  rirTarget: 1,
                  allowsAddedLoad: false,
                },
              ],
              currentLevelId: 'front-lever',
            },
            warmUp: {
              pattern: 'pull',
              policy: 'standard',
              sets: [{ kind: 'time', amount: 8, intensity: 'light' }],
            },
            workingSets: 2,
            weeklyBouts: { min: 2, max: 3 },
          },
        ],
      };
  return parseProgram({
    id: 'weighted-test',
    name: 'Weighted Test',
    volumeTier: 'middle',
    trainingDaysPerWeek: 6,
    restDaysPerWeek: 1,
    days: Array.from({ length: 6 }, (_, index) => ({
      ...day,
      id: `weighted-day-${index + 1}`,
      name: `Weighted Day ${index + 1}`,
    })),
  })
}

function renderWeightedWorkout(
  repo: ReturnType<typeof createRepository>,
  program: WorkoutProgram = weightedProgram(),
) {
  return render(
    <WorkoutView repository={repo} profileId="athlete-1" program={program} />,
  )
}

describe('WorkoutView', () => {
  it("shows today's bouts, two working sets each, from the first Middle day", async () => {
    const { repo } = await openRepo()
    renderWorkout(repo)

    expect(
      screen.getByRole('heading', { name: /today's bouts — middle day 1/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Pull-Up' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dip' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Calf Raise' })).toBeInTheDocument()
    // Front lever is optional skill work, shown separately.
    expect(screen.getByRole('heading', { name: 'Optional skill work' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/two working sets per bout/i)).toBeInTheDocument()
    expect(screen.getByText(/tier: middle/i)).toBeInTheDocument()
    expect(screen.getByText(/six training days plus one rest day/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rest day' })).toBeDisabled()
    expect(screen.getByText(/rest day cannot start a bout/i)).toBeInTheDocument()
  })

  it('expands an exercise with movement type and tapered warm-ups displayed separately from working volume', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Pull-Up' }))

    expect(screen.getByText(/movement type: multi-joint/i)).toBeInTheDocument()
    expect(
      screen.getByText(/targets: back, shoulders, biceps/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/target: 6–8 reps at rir 1/i)).toBeInTheDocument()
    expect(screen.getByText(/chair or box/i)).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Warm-ups' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/warm-up pattern: pull \(tapered\)/i),
    ).toBeInTheDocument()
    expect(screen.getByText('5 reps · light')).toBeInTheDocument()
    expect(screen.getByText('4 reps · moderate')).toBeInTheDocument()
    expect(screen.getByText('2 reps · heavy')).toBeInTheDocument()
    expect(
      screen.getByText(/warm-ups are shown separately and do not count as/i),
    ).toBeInTheDocument()
    // Three warm-up sets are prescribed, but none is working volume.
    expect(screen.getByText('Working volume: 0 sets')).toBeInTheDocument()
  })

  it('shows isolation exercises as isolation and isometric targets in seconds', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Calf Raise' }))
    expect(screen.getByText(/movement type: isolation/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    await user.click(screen.getByRole('button', { name: 'Expand Dead Hang' }))
    const deadHangDetails = document.getElementById('details-dead-hang')
    expect(deadHangDetails?.textContent).toMatch(/target: 10–20 seconds at rir 1/i)
    expect(deadHangDetails?.textContent).toMatch(/8 seconds · light/)
  })

  it('persists logging through a reload and restores it when the bout is started again', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    const first = renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )

    const repsInput = screen.getByLabelText('Reps')
    expect(screen.getByLabelText('RIR')).toHaveValue(1)
    await user.type(repsInput, '7')

    // The sheet is written as the user types, not on finish.
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })
    expect(screen.getByText('Working volume: 1 set')).toBeInTheDocument()

    first.unmount()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(screen.getByLabelText('Reps')).toHaveValue(7)
    expect(screen.getByLabelText('RIR')).toHaveValue(1)
    expect(screen.getByText('Working volume: 1 set')).toBeInTheDocument()
  })

  it('keeps the latest keystroke when typing a two-digit value', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    // Each keystroke fires an unawaited sheet save; the stored sheet
    // must end at the full value, never at the stale first digit.
    await user.type(screen.getByLabelText('Reps'), '78')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 78, rir: 1 },
      ])
    })
  })

  it('logs an isometric bout in seconds', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Front Lever' }),
    )
    await user.type(screen.getByLabelText('Seconds'), '15')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'front-lever')).entries).toEqual(
        [{ kind: 'time', seconds: 15, rir: 1 }],
      )
    })
  })
})

describe('countWorkingVolume', () => {
  it('counts only working entries, never warm-up sets', () => {
    expect(countWorkingVolume([])).toBe(0)
    expect(countWorkingVolume([{ kind: 'reps', reps: 7, rir: 1 }])).toBe(1)
    // Pull-Up prescribes three warm-up sets; that plan data is not
    // an entry, so it cannot raise the count.
    const pullup = seedProgram.days[0]?.exercises[0]
    expect(pullup?.warmUp.sets).toHaveLength(3)
    expect(countWorkingVolume([])).toBe(0)
  })
})

describe('per-set inputs (task 4.2)', () => {
  it('defaults every seed rep range to 6-8 at RIR 1', () => {
    const repExercises = seedProgram.days.flatMap((day) =>
      day.exercises.filter(
        (exercise) => currentLevel(exercise).target.kind === 'reps',
      ),
    )
    expect(repExercises.length).toBeGreaterThan(0)
    for (const exercise of repExercises) {
      const level = currentLevel(exercise)
      expect(isDefaultRepRange(level.target)).toBe(true)
      expect(level.rirTarget).toBe(1)
    }
    // Isometric levels are hold times, also at RIR 1.
    for (const day of seedProgram.days) {
      for (const exercise of day.exercises) {
        expect(currentLevel(exercise).rirTarget).toBe(1)
      }
    }
  })

  it('records a pull-up set without added load as bodyweight, with no load input', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(screen.getByLabelText('RIR')).toHaveValue(1)
    expect(screen.queryByLabelText(/added load/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Reps'), '7')

    await waitFor(async () => {
      const sheet = await repo.getSheet('athlete-1', 'pullup')
      expect(sheet.entries).toEqual([{ kind: 'reps', reps: 7, rir: 1 }])
      // Bodyweight default: no load value is implied or stored.
      expect(sheet.entries[0]).not.toHaveProperty('addedLoad')
    })
  })

  it('stores added load with reps and RIR where the level allows it, and restores it', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    const first = renderWeightedWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    expect(screen.getByLabelText('RIR')).toHaveValue(1)
    await user.type(screen.getByLabelText('Reps'), '8')
    await user.type(screen.getByLabelText('Added load (kg)'), '10')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        {
          kind: 'reps',
          reps: 8,
          rir: 1,
          addedLoad: { value: 10, unit: 'kg' },
        },
      ])
    })

    first.unmount()
    renderWeightedWorkout(repo)
    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    expect(screen.getByLabelText('Reps')).toHaveValue(8)
    expect(screen.getByLabelText('RIR')).toHaveValue(1)
    expect(screen.getByLabelText('Added load (kg)')).toHaveValue(10)
  })

  it('stores added load on a timed hold in the level unit', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Dead Hang' }),
    )
    await user.type(screen.getByLabelText('Seconds'), '15')
    await user.type(screen.getByLabelText('Added load (lbs)'), '5')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dead-hang')).entries).toEqual([
        {
          kind: 'time',
          seconds: 15,
          rir: 1,
          addedLoad: { value: 5, unit: 'lbs' },
        },
      ])
    })
  })

  it('shows no added-load input for a level that does not allow it', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Front Lever' }),
    )
    expect(screen.queryByLabelText(/added load/i)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Seconds'), '12')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'front-lever')).entries).toEqual(
        [{ kind: 'time', seconds: 12, rir: 1 }],
      )
    })
  })

  it('keeps two working-set entries: editing set 1 updates its entry and keeps its load', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    await screen.findByRole('heading', { name: /Working set 1/ })
    expect(
      screen.getAllByRole('heading', { name: /Working set [12]/ }),
    ).toHaveLength(2)
    expect(
      screen.queryByRole('button', { name: /add.*set/i }),
    ).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Reps'), '8')
    await user.type(screen.getByLabelText('Added load (kg)'), '10')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toHaveLength(1)
    })

    const repsInput = screen.getByLabelText('Reps')
    await user.clear(repsInput)
    await user.type(repsInput, '6')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        {
          kind: 'reps',
          reps: 6,
          rir: 1,
          addedLoad: { value: 10, unit: 'kg' },
        },
      ])
    })
    expect(screen.getByText('Working volume: 1 set')).toBeInTheDocument()
  })

  it('treats a non-positive load as bodyweight and keeps the reps entry', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    await user.type(screen.getByLabelText('Reps'), '7')
    const loadInput = screen.getByLabelText('Added load (kg)')
    await user.type(loadInput, '0')

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    await user.clear(loadInput)
    await user.type(loadInput, '2.5')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        {
          kind: 'reps',
          reps: 7,
          rir: 1,
          addedLoad: { value: 2.5, unit: 'kg' },
        },
      ])
    })
  })
})

describe('suggestion placeholders and finish bout (task 4.3)', () => {
  it('shows an advance suggestion as a placeholder only, never written to the log', async () => {
    const { repo } = await openRepo()
    // 7 reps met the 6–8 target below the top, so the next
    // suggestion advances the floor to 7–8.
    await repo.saveBout({
      id: 'prev-pullup',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'middle-day-1',
      levelId: 'chair-assisted-pullup',
      completedAt: 1_700_000_000_000,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )

    const repsInput = (await waitFor(() => {
      const input = screen.getByLabelText('Reps')
      expect(input).toHaveAttribute('placeholder', '7')
      return input
    })) as HTMLInputElement
    expect(
      screen.getByText(/suggested target: 7–8 reps at rir 1/i),
    ).toBeInTheDocument()
    // Placeholder only: the input stays empty and nothing was logged.
    expect(repsInput.value).toBe('')
    expect(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    ).toBeDisabled()
    expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([])
    expect(await repo.getBoutsForProfile('athlete-1')).toHaveLength(1)
  })

  it('shows the starting suggestion for an exercise with no history, without logging it', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Front Lever' }),
    )

    const secondsInput = (await waitFor(() => {
      const input = screen.getByLabelText('Seconds')
      expect(input).toHaveAttribute('placeholder', '10')
      return input
    })) as HTMLInputElement
    expect(
      screen.getByText(/suggested target: 10–20 seconds at rir 1/i),
    ).toBeInTheDocument()
    expect(secondsInput.value).toBe('')
    expect((await repo.getSheet('athlete-1', 'front-lever')).entries).toEqual(
      [],
    )
  })

  it('shows a load-step suggestion as the added-load placeholder only', async () => {
    const { repo } = await openRepo()
    // Top of the range with 10 kg: one 2.5 kg increment suggests 12.5 kg.
    await repo.saveBout({
      id: 'prev-dip',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'weighted-day',
      levelId: 'weighted-dip',
      completedAt: 1_700_000_000_000,
      sets: [
        {
          kind: 'reps',
          reps: 8,
          rir: 1,
          addedLoad: { value: 10, unit: 'kg' },
        },
      ],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))

    const loadInput = (await waitFor(() => {
      const input = screen.getByLabelText('Added load (kg)')
      expect(input).toHaveAttribute('placeholder', '12.5')
      return input
    })) as HTMLInputElement
    expect(loadInput.value).toBe('')
    expect((screen.getByLabelText('Reps') as HTMLInputElement).value).toBe('')
    expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([])
  })

  it('finishing saves a bout and clears the sheet', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )

    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(1)
      expect(bouts[0]).toMatchObject({
        profileId: 'athlete-1',
        exerciseId: 'pullup',
        dayId: 'middle-day-1',
        levelId: 'chair-assisted-pullup',
        sets: [{ kind: 'reps', reps: 7, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
        volumeTier: 'middle',
        track: 'hypertrophy',
        partial: true,
      })
      expect(bouts[0]?.completedAt).toBeGreaterThan(0)
      // The sheet was cleared, not left with the finished entry.
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([])
    })
    expect(screen.getByRole('status')).toHaveTextContent(/bout saved: pull-up/i)
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    ).toBeInTheDocument()

    // Restarting starts empty: the finished value is not restored.
    // Restarting this soon after finishing is a second bout inside
    // the interval, so the guard asks for confirmation first.
    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /minimum interval/i,
    )
    await user.click(
      screen.getByRole('button', {
        name: 'Confirm override and start bout: Pull-Up',
      }),
    )
    expect(
      (await screen.findByLabelText('Reps')) as HTMLInputElement,
    ).toHaveProperty('value', '')
  })

  it('finishing one exercise does not clear another exercise sheet', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toHaveLength(
        1,
      )
    })

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    await user.type(screen.getByLabelText('Reps'), '6')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        { kind: 'reps', reps: 6, rir: 1 },
      ])
    })

    // Resume Pull-Up (restoring its sheet) and finish only that bout.
    // The guard checks history before starting, so wait for the
    // inputs to appear rather than assuming a synchronous start.
    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByLabelText('Reps')).toHaveValue(7)
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )

    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([])
      expect((await repo.getSheet('athlete-1', 'dip')).entries).toEqual([
        { kind: 'reps', reps: 6, rir: 1 },
      ])
    })
    const bouts = await repo.getBoutsForProfile('athlete-1')
    expect(bouts.map((bout) => bout.exerciseId)).toEqual(['pullup'])
  })
})

describe('interval guard and daily cap (task 4.4)', () => {
  // Noon UTC, so seeded bouts hours earlier stay on the same UTC day.
  const GUARD_NOW = Date.UTC(2026, 0, 5, 12, 0, 0)
  const HOUR_MS = 3_600_000
  const MINUTE_MS = 60_000

  function mockNow(): void {
    vi.spyOn(Date, 'now').mockReturnValue(GUARD_NOW)
  }

  it('flags a second bout inside the interval and records the override on confirm', async () => {
    const { repo } = await openRepo()
    mockNow()
    await repo.saveBout({
      id: 'prev-pullup',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: GUARD_NOW - 45 * MINUTE_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderGuardWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )

    const warning = await screen.findByRole('alert')
    expect(warning).toHaveTextContent(
      /back: only 45 minutes since the last bout/i,
    )
    expect(warning).toHaveTextContent(/less than the 2 hours minimum interval/i)
    // The bout is not started until the override is confirmed.
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: 'Confirm override and start bout: Pull-Up',
      }),
    )
    await user.type(await screen.findByLabelText('Reps'), '7')
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )

    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(2)
      expect(bouts[0]).toMatchObject({
        exerciseId: 'pullup',
        completedAt: GUARD_NOW,
        intervalOverride: true,
      })
      // Only the interval was overridden, not the daily cap.
      expect(bouts[0]).not.toHaveProperty('dailyCapOverride')
      expect(bouts[1]?.intervalOverride).toBeUndefined()
    })
  })

  it('cancelling the interval warning leaves the bout unstarted', async () => {
    const { repo } = await openRepo()
    mockNow()
    await repo.saveBout({
      id: 'prev-pullup',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: GUARD_NOW - 45 * MINUTE_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderGuardWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /minimum interval/i,
    )

    await user.click(
      screen.getByRole('button', { name: 'Cancel start: Pull-Up' }),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    ).toBeInTheDocument()
    expect(await repo.getBoutsForProfile('athlete-1')).toHaveLength(1)
  })

  it('starts without a warning once the interval is satisfied', async () => {
    const { repo } = await openRepo()
    mockNow()
    await repo.saveBout({
      id: 'prev-pullup',
      profileId: 'athlete-1',
      exerciseId: 'pullup',
      dayId: 'day-a',
      levelId: 'pullup',
      completedAt: GUARD_NOW - 3 * HOUR_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderGuardWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByLabelText('Reps')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/guard override/i)).not.toBeInTheDocument()
  })

  it('warns at the daily cap and records a daily-cap override on confirm', async () => {
    const { repo } = await openRepo()
    mockNow()
    // Two effective chest sets today, both outside the interval.
    for (const [id, completedAt] of [
      ['dip-1', GUARD_NOW - 3 * HOUR_MS],
      ['dip-2', GUARD_NOW - 4 * HOUR_MS],
    ] as const) {
      await repo.saveBout({
        id,
        profileId: 'athlete-1',
        exerciseId: 'dip',
        dayId: 'day-a',
        levelId: 'dip',
        completedAt,
        sets: [{ kind: 'reps', reps: 7, rir: 1 }],
        target: { kind: 'reps', minReps: 6, maxReps: 8 },
      })
    }
    const user = userEvent.setup()
    renderGuardWorkout(repo, { dailyCap: 2 })

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))

    const warning = await screen.findByRole('alert')
    expect(warning).toHaveTextContent(
      /daily cap reached for chest: 2 effective sets today \(cap 2\)/i,
    )
    expect(warning).not.toHaveTextContent(/minimum interval/i)
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', {
        name: 'Confirm override and start bout: Dip',
      }),
    )
    await user.type(await screen.findByLabelText('Reps'), '7')
    await user.click(screen.getByRole('button', { name: 'Finish bout: Dip' }))

    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(3)
      expect(bouts[0]).toMatchObject({
        exerciseId: 'dip',
        dailyCapOverride: true,
      })
      expect(bouts[0]).not.toHaveProperty('intervalOverride')
    })
  })

  it('starts without a cap warning below the daily cap', async () => {
    const { repo } = await openRepo()
    mockNow()
    await repo.saveBout({
      id: 'dip-1',
      profileId: 'athlete-1',
      exerciseId: 'dip',
      dayId: 'day-a',
      levelId: 'dip',
      completedAt: GUARD_NOW - 3 * HOUR_MS,
      sets: [{ kind: 'reps', reps: 7, rir: 1 }],
      target: { kind: 'reps', minReps: 6, maxReps: 8 },
    })
    const user = userEvent.setup()
    renderGuardWorkout(repo, { dailyCap: 2 })

    await user.click(screen.getByRole('button', { name: 'Start bout: Dip' }))
    expect(await screen.findByLabelText('Reps')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('day selection (task 4.6)', () => {
  it('lists six program days in order, selects the first by default, and switching changes the bout list', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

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
    expect(screen.getByRole('button', { name: 'Middle Day 1' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Middle Day 2' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    expect(
      screen.getByRole('heading', { name: /today's bouts — middle day 2/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Push-Up' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Split Squat' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dead Hang' })).toBeInTheDocument()
    // Day 1-only exercises are gone from the bout list.
    expect(
      screen.queryByRole('heading', { name: 'Dip' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Hip Hinge' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Middle Day 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await user.click(screen.getByRole('button', { name: 'Middle Day 3' }))
    expect(
      screen.getByRole('heading', { name: /today's bouts — middle day 3/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Pike Push-Up' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Calf Raise' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Bodyweight Squat' }),
    ).not.toBeInTheDocument()
  })

  it('selecting a day before starting a bout records that day when the bout finishes', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    await user.click(
      screen.getByRole('button', { name: 'Start bout: Push-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Push-Up' }),
    )

    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(1)
      expect(bouts[0]).toMatchObject({
        exerciseId: 'pushup',
        dayId: 'middle-day-2',
      })
    })
  })

  it('switching days keeps an in-progress sheet for a shared exercise', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    // Pull-Up is on Middle Day 3 too: the started bout stays on screen.
    await user.click(screen.getByRole('button', { name: 'Middle Day 3' }))
    expect(screen.getByLabelText('Reps')).toHaveValue(7)
    expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
      { kind: 'reps', reps: 7, rir: 1 },
    ])

    await user.click(screen.getByRole('button', { name: 'Middle Day 1' }))
    expect(screen.getByLabelText('Reps')).toHaveValue(7)
  })

  it('switching away and back does not discard a sheet for an exercise off the selected day', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    // Hip Hinge is on Middle Days 3 and 6.
    await user.click(screen.getByRole('button', { name: 'Middle Day 3' }))
    await user.click(
      screen.getByRole('button', { name: 'Start bout: Hip Hinge' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'hip-hinge')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    await user.click(screen.getByRole('button', { name: 'Middle Day 2' }))
    expect(
      screen.queryByRole('heading', { name: 'Hip Hinge' }),
    ).not.toBeInTheDocument()
    // The sheet survived the switch even though the bout is not listed.
    expect((await repo.getSheet('athlete-1', 'hip-hinge')).entries).toEqual([
      { kind: 'reps', reps: 7, rir: 1 },
    ])

    await user.click(screen.getByRole('button', { name: 'Middle Day 3' }))
    expect(screen.getByLabelText('Reps')).toHaveValue(7)
  })
})

describe('level switching (task 4.7)', () => {
  it('switching to a regression before starting changes target, cue and input kind', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Pull-Up' }))
    expect(screen.getByText('Level: Chair-Assisted Pull-Up')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Regression: Scapular Pull' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Progression: Negative Pull-Up' }),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Regression: Scapular Pull' }),
    )

    expect(screen.getByText('Level: Scapular Pull')).toBeInTheDocument()
    expect(
      screen.getByText('Planned current level: Chair-Assisted Pull-Up'),
    ).toBeInTheDocument()
    const pullupDetails = document.getElementById('details-pullup')
    expect(pullupDetails?.textContent).toMatch(/target: 10–20 seconds at rir 1/i)
    expect(pullupDetails?.textContent).toMatch(/cue: hang and pull the scapulae down/i)
    expect(
      screen.getByRole('button', { name: 'Regression: Dead Hang' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Progression: Chair-Assisted Pull-Up',
      }),
    ).toBeInTheDocument()
    // The choice is stored on the sheet, so it survives a reload.
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).levelId).toBe(
        'scapular-pull',
      )
    })

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    const secondsInput = (await waitFor(() => {
      const input = screen.getByLabelText('Seconds')
      expect(input).toHaveAttribute('placeholder', '10')
      return input
    })) as HTMLInputElement
    expect(secondsInput.value).toBe('')
    expect(screen.queryByLabelText(/added load/i)).not.toBeInTheDocument()

    await user.type(secondsInput, '15')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'time', seconds: 15, rir: 1 },
      ])
    })
  })

  it('switching to a progression enables added load and finishes at that level', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Pull-Up' }))
    await user.click(
      screen.getByRole('button', { name: 'Progression: Negative Pull-Up' }),
    )
    await user.click(
      screen.getByRole('button', { name: 'Progression: Pull-Up' }),
    )
    await user.click(
      screen.getByRole('button', { name: 'Progression: Weighted Pull-Up' }),
    )

    expect(screen.getByText('Level: Weighted Pull-Up')).toBeInTheDocument()
    expect(screen.getByText(/target: 6–8 reps at rir 1/i)).toBeInTheDocument()
    expect(screen.getByText(/cue: keep the load close/i)).toBeInTheDocument()
    expect(screen.getByText(/added load available \(kg\)/i)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Progression:/ }),
    ).not.toBeInTheDocument()
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).levelId).toBe(
        'weighted-pullup',
      )
    })

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await user.type(screen.getByLabelText('Added load (kg)'), '10')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        {
          kind: 'reps',
          reps: 7,
          rir: 1,
          addedLoad: { value: 10, unit: 'kg' },
        },
      ])
    })

    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )
    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(1)
      expect(bouts[0]).toMatchObject({
        exerciseId: 'pullup',
        levelId: 'weighted-pullup',
        sets: [
          {
            kind: 'reps',
            reps: 7,
            rir: 1,
            addedLoad: { value: 10, unit: 'kg' },
          },
        ],
      })
    })
  })

  it('switching a started bout rebinds it, clearing the old-kind entry', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWorkout(repo)

    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    await user.type(screen.getByLabelText('Reps'), '7')
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).entries).toEqual([
        { kind: 'reps', reps: 7, rir: 1 },
      ])
    })

    // The bout is expanded and started: switching to the hold-based
    // regression must not carry the 7-rep entry into a seconds bout.
    await user.click(
      screen.getByRole('button', { name: 'Regression: Scapular Pull' }),
    )
    await waitFor(async () => {
      const sheet = await repo.getSheet('athlete-1', 'pullup')
      expect(sheet.levelId).toBe('scapular-pull')
      expect(sheet.entries).toEqual([])
    })
    expect((screen.getByLabelText('Seconds') as HTMLInputElement).value).toBe(
      '',
    )
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/added load/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Seconds'), '12')
    await user.click(
      screen.getByRole('button', { name: 'Finish bout: Pull-Up' }),
    )
    await waitFor(async () => {
      const bouts = await repo.getBoutsForProfile('athlete-1')
      expect(bouts).toHaveLength(1)
      expect(bouts[0]).toMatchObject({
        exerciseId: 'pullup',
        levelId: 'scapular-pull',
        sets: [{ kind: 'time', seconds: 12, rir: 1 }],
      })
    })
  })

  it('shows no regression or progression controls for a single-level ladder', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    renderWeightedWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Front Lever' }))
    expect(screen.getByText('Level: Front Lever')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Regression:/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^Progression:/ }),
    ).not.toBeInTheDocument()
  })

  it('restores a persisted level choice when the bout is started again', async () => {
    const { repo } = await openRepo()
    const user = userEvent.setup()
    const first = renderWorkout(repo)

    await user.click(screen.getByRole('button', { name: 'Expand Pull-Up' }))
    await user.click(
      screen.getByRole('button', { name: 'Regression: Scapular Pull' }),
    )
    await waitFor(async () => {
      expect((await repo.getSheet('athlete-1', 'pullup')).levelId).toBe(
        'scapular-pull',
      )
    })

    first.unmount()
    renderWorkout(repo)
    await user.click(
      screen.getByRole('button', { name: 'Start bout: Pull-Up' }),
    )
    expect(await screen.findByLabelText('Seconds')).toBeInTheDocument()
    expect(screen.getByText('Level: Scapular Pull')).toBeInTheDocument()
  })
})
