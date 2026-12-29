import { lazy, Suspense, useEffect, useState } from 'react'
import type { BoutRecord } from '../data/records'
import type { StorageRepository } from '../data/repository'
import {
  boutTierLabel,
  computePersonalRecords,
  exercisesWithHistory,
  legacyBoutsInWeek,
  lightBoutIds,
  sortBoutsNewestFirst,
  summarizeBoutSets,
  weeklyVolumeByTier,
} from '../domain/history'
import {
  levelById,
  type PlanExercise,
  type WorkoutProgram,
} from '../domain/plans'
import {
  completeProgram,
  exercisePoolById,
  LEGACY_DAY_NAMES,
  LEGACY_EXERCISE_NAMES,
  middleProgram,
  seedProgram,
} from '../domain/seedProgram'
import BackupDataSection from './BackupDataSection'

// Code-split (task 5.4): the chart only downloads when the history
// (analytics) view renders it, keeping it out of the initial bundle.
const ProgressionChart = lazy(() => import('./ProgressionChart'))

/**
 * History view (task 5.1): finished bouts, newest first, with a
 * per-exercise set summary, a light/deload flag, and delete.
 *
 * The view is read-only apart from delete: it loads the profile's
 * bouts through `getBoutsForProfile`, then derives everything
 * (ordering, set summaries, light flags via the progression
 * engine's 70%-of-weekly-peak rule, personal records, and — task
 * 5.2 — weekly volume per muscle group against planned targets)
 * from those bouts with the pure helpers in `domain/history.ts`.
 * The progression chart (task 5.4) likewise derives its series from
 * the loaded bouts, so deleting a bout or logging a new one updates
 * the trend on the next load.
 * Nothing derived is stored, so after a delete the list is reloaded
 * from the repository and records, flags, and volume recompute
 * from the remaining history — a record that lived on the deleted
 * bout falls back to the next best remaining bout.
 *
 * Exercise, day and level names come from the program; unknown
 * ids fall back to the raw id so a bout is never hidden just
 * because the plan has moved on.
 */

export interface HistoryViewProps {
  /** Persistence layer; bouts are loaded for `profileId`. */
  repository: StorageRepository
  profileId: string
  /** Program used to resolve display names; defaults to the seed program. */
  program?: WorkoutProgram
  /** Reference time ("now") for the trailing-week volume window; defaults to `Date.now()`. */
  now?: number
}

interface ProgramNames {
  exercises: Map<string, PlanExercise>
  days: Map<string, string>
}

function programNames(program: WorkoutProgram): ProgramNames {
  const exercises = new Map<string, PlanExercise>()
  const days = new Map<string, string>()
  for (const day of program.days) {
    days.set(day.id, day.name)
    for (const exercise of day.exercises) {
      if (!exercises.has(exercise.id)) exercises.set(exercise.id, exercise)
    }
  }
  // Resolve exercises the current program no longer schedules
  // (optional skills, legacy pool) and legacy day ids.
  for (const [id, exercise] of exercisePoolById()) {
    if (!exercises.has(id)) exercises.set(id, exercise)
  }
  for (const [id, name] of Object.entries(LEGACY_DAY_NAMES)) {
    if (!days.has(id)) days.set(id, name)
  }
  return { exercises, days }
}

function formatCompletedAt(completedAt: number): string {
  return new Date(completedAt).toLocaleString()
}

function recordSummary(
  record: ReturnType<typeof computePersonalRecords>[number],
): string {
  const parts: string[] = []
  if (record.bestReps !== undefined) parts.push(`Best: ${record.bestReps} reps`)
  if (record.bestHoldSeconds !== undefined) {
    parts.push(`Longest hold: ${record.bestHoldSeconds} sec`)
  }
  if (record.highestAddedLoad !== undefined) {
    parts.push(
      `Highest load: +${record.highestAddedLoad.value} ${record.highestAddedLoad.unit}`,
    )
  }
  return parts.join(' · ')
}

const VOLUME_STATUS_TEXT: Record<'below' | 'met' | 'above', string> = {
  below: 'below target',
  met: 'met target',
  above: 'above target',
}

export default function HistoryView({
  repository,
  profileId,
  program = seedProgram,
  now,
}: HistoryViewProps) {
  // Resolve "now" once, on first render, so re-renders keep the
  // same trailing-week window (mirrors PlanView).
  const [referenceAt] = useState<number>(() => now ?? Date.now())
  const [bouts, setBouts] = useState<BoutRecord[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // Bumped after a delete so the effect below reloads from storage
  // rather than filtering the current list locally: ordering, light
  // flags, and records must be recomputed from the remaining
  // history, exactly as after a fresh visit.
  const [reloadKey, setReloadKey] = useState(0)
  // Exercise whose progression chart is shown (task 5.4). Unset
  // until the user picks one; the most recently trained exercise
  // is charted by default, and a pick that no longer has bouts
  // (e.g. after deletes) falls back to the most recent one.
  const [selectedExerciseId, setSelectedExerciseId] = useState<
    string | undefined
  >(undefined)

  useEffect(() => {
    let cancelled = false
    async function loadBouts(): Promise<void> {
      try {
        const loaded = await repository.getBoutsForProfile(profileId)
        if (!cancelled) {
          setBouts(sortBoutsNewestFirst(loaded))
          setLoadError(null)
        }
      } catch {
        if (!cancelled) {
          setLoadError('Could not load your history. Please reload the app.')
          setBouts([])
        }
      }
    }
    void loadBouts()
    return () => {
      cancelled = true
    }
  }, [repository, profileId, reloadKey])

  async function deleteBout(id: string): Promise<void> {
    try {
      await repository.deleteBout(id)
      setDeleteError(null)
      setReloadKey((key) => key + 1)
      // The Delete button unmounts on reload, which would drop
      // keyboard focus to the document body (task 6.2). The History
      // heading persists across the reload, so move focus there
      // while the list recomputes.
      document.getElementById('history-heading')?.focus()
    } catch {
      setDeleteError('Could not delete that bout. Please try again.')
    }
  }

  const names = programNames(program)
  const ordered = bouts ?? []
  const lightIds = lightBoutIds(ordered)
  const records = computePersonalRecords(ordered)
  const exerciseSummaries = bouts === null ? [] : exercisesWithHistory(ordered)
  const chartExercise = selectedExerciseId
    ? exerciseSummaries.find(
        (summary) => summary.exerciseId === selectedExerciseId,
      )
    : undefined
  // Prefer an exercise with several bouts for the default chart, so
  // a single recent bout does not hide the trend.
  const activeExercise =
    chartExercise ??
    exerciseSummaries.find((summary) => summary.boutCount >= 2) ??
    exerciseSummaries[0]
  const weeklyVolumeByTierResult =
    bouts === null
      ? []
      : weeklyVolumeByTier(
          ordered,
          { middle: middleProgram, complete: completeProgram },
          referenceAt,
        )
  const legacyWeekBouts =
    bouts === null ? [] : legacyBoutsInWeek(ordered, referenceAt)

  return (
    <section aria-labelledby="history-heading" className="history-view">
      <h2 id="history-heading" tabIndex={-1}>
        History
      </h2>
      <p>
        Finished bouts, newest first. Deleting a bout recomputes records and
        light flags from the remaining history.
      </p>
      <div className="history-sections">
        {loadError !== null ? (
          <p role="alert">{loadError}</p>
        ) : bouts === null ? (
          <p>Loading history…</p>
        ) : (
          <>
            <section
              aria-labelledby="history-weekly-volume-heading"
              className="history-section history-weekly"
            >
              <h3 id="history-weekly-volume-heading">Weekly volume</h3>
              <p>
                Effective sets (RIR 2 or harder) in the last 7 days, against the
                planned weekly target for the tier each bout was logged under.
                Warm-up sets never count as volume; skill bouts and legacy bouts
                are excluded from tier targets.
              </p>
              {weeklyVolumeByTierResult.length === 0 ? (
                <p>No tier-tagged bouts in the last 7 days.</p>
              ) : (
                weeklyVolumeByTierResult.map((entry) => (
                  <div key={entry.tier}>
                    <h4>
                      {entry.tier === 'complete' ? 'Complete' : 'Middle'} (
                      {entry.boutCount} bouts)
                    </h4>
                    <ul className="history-volume-list">
                      {entry.rows.map((row) => (
                        <li key={row.muscleGroup}>
                          <span>
                            {`${row.muscleGroup} ${row.completedSets} of ${row.plannedSets} sets (${VOLUME_STATUS_TEXT[row.status]})`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
              {legacyWeekBouts.length > 0 && (
                <p>
                  {legacyWeekBouts.length} legacy minimum-dose bout(s) this week
                  — shown below, not compared with Middle or Complete targets.
                </p>
              )}
            </section>

            {ordered.length === 0 ? (
              <p>No bouts recorded yet.</p>
            ) : (
              <>
                {activeExercise !== undefined ? (
                  <section
                    aria-labelledby="progression-heading"
                    className="history-section history-trends"
                  >
                    <h3 id="progression-heading">Progression chart</h3>
                    <label htmlFor="progression-exercise">Exercise</label>{' '}
                    <select
                      id="progression-exercise"
                      value={activeExercise.exerciseId}
                      onChange={(event) =>
                        setSelectedExerciseId(event.target.value)
                      }
                    >
                      {exerciseSummaries.map((summary) => (
                        <option
                          key={summary.exerciseId}
                          value={summary.exerciseId}
                        >
                          {names.exercises.get(summary.exerciseId)?.name ??
                            summary.exerciseId}{' '}
                          — {summary.boutCount}{' '}
                          {summary.boutCount === 1 ? 'bout' : 'bouts'}
                        </option>
                      ))}
                    </select>
                    <Suspense fallback={<p>Loading chart…</p>}>
                      <ProgressionChart
                        bouts={ordered}
                        exerciseId={activeExercise.exerciseId}
                        exerciseName={
                          names.exercises.get(activeExercise.exerciseId)
                            ?.name ?? activeExercise.exerciseId
                        }
                      />
                    </Suspense>
                  </section>
                ) : null}

                <section
                  aria-labelledby="records-heading"
                  className="history-section history-records-section"
                >
                  <h3 id="records-heading">Personal records</h3>
                  <ul className="history-records">
                    {records.map((record) => {
                      const exercise = names.exercises.get(record.exerciseId)
                      const level = exercise
                        ? levelById(exercise, record.levelId)
                        : null
                      return (
                        <li key={`${record.exerciseId}:${record.levelId}`}>
                          <span>
                            {exercise?.name ?? record.exerciseId} —{' '}
                            {level?.name ?? record.levelId}:{' '}
                            {recordSummary(record)}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>

                <section
                  aria-labelledby="bout-details-heading"
                  className="history-section history-bouts"
                >
                  <h3 id="bout-details-heading">Bout details</h3>
                  <ul className="history-list">
                    {ordered.map((bout) => {
                      const exercise = names.exercises.get(bout.exerciseId)
                      const level = exercise
                        ? levelById(exercise, bout.levelId)
                        : null
                      const exerciseName =
                        exercise?.name ??
                        LEGACY_EXERCISE_NAMES[bout.exerciseId] ??
                        bout.exerciseId
                      const dayName =
                        (bout.dayId !== undefined
                          ? names.days.get(bout.dayId)
                          : undefined) ??
                        bout.dayId ??
                        'No day'
                      return (
                        <li key={bout.id} className="history-bout">
                          <h3>{exerciseName}</h3>
                          <p>
                            <time
                              dateTime={new Date(
                                bout.completedAt,
                              ).toISOString()}
                            >
                              {formatCompletedAt(bout.completedAt)}
                            </time>{' '}
                            · {dayName} · {level?.name ?? bout.levelId} ·{' '}
                            {boutTierLabel(bout)}
                            {bout.partial ? ' · partial' : ''}
                          </p>
                          <p>{summarizeBoutSets(bout)}</p>
                          {lightIds.has(bout.id) ? (
                            <p className="light-flag">
                              <span>Light (deload)</span> — below 70% of the
                              best set in the previous 7 days.
                            </p>
                          ) : null}
                          <button
                            type="button"
                            aria-label={`Delete ${exerciseName} bout`}
                            onClick={() => void deleteBout(bout.id)}
                          >
                            Delete
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
                {deleteError !== null ? (
                  <p role="alert">{deleteError}</p>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
      <BackupDataSection
        repository={repository}
        // A successful import may add bouts for this profile; reload
        // from storage so records, flags, volume, and the list
        // recompute from the merged history.
        onImported={() => setReloadKey((key) => key + 1)}
      />
    </section>
  )
}
