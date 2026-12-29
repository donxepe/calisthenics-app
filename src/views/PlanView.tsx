import { useEffect, useState } from 'react'
import type { BoutRecord } from '../data/records'
import type { StorageRepository } from '../data/repository'
import {
  assessDay,
  programWeeklyBouts,
  programWeeklyWorkingSets,
  type VolumeTier,
  type MuscleGroup,
  type WorkoutProgram,
} from '../domain/plans'
import {
  EVIDENCE_CARDS,
  adherenceSummary,
  repTrendSummary,
  weeklyVolumeTargets,
} from '../domain/planView'
import { type MicrodoseBout, type MicrodoseSet } from '../domain/microdosing'
import type {
  ProgressionBout,
  ProgressionLoggedSet,
} from '../domain/progression'
import {
  EQUIPMENT_SUMMARY,
  OPTIONAL_SKILL_EXERCISES,
  seedProgram,
} from '../domain/seedProgram'
import DaySelector from './DaySelector'

/**
 * Plan view (task 4.5): why the program is built this way, what a
 * week of it should contain, and whether the last week matched.
 *
 * - Evidence cards: the rationale data in `domain/planView.ts`
 *   (Middle/Complete tiers, RIR 1, compound bias, 6–8 rep default,
 *   warm-up taper, regression ladders, optional skill work,
 *   8–12 week volume review, experimental caveat).
 * - Weekly volume targets: planned working sets per muscle group
 *   against effective sets (RIR ≤ 2) completed in the trailing 7
 *   days.
 * - Planned vs. completed adherence: planned day occurrences versus
 *   bouts completed in the trailing 7 days, per exercise and in
 *   total, plus whether reps are holding or falling across the day
 *   (bouts degraded below 80% of an earlier same-day bout).
 *
 * The view is read-only: it loads the profile's finished bouts once
 * and derives everything through pure helpers. It never starts,
 * edits, or finishes a bout — that stays in the workout view.
 *
 * Day selection (task 4.6): the "Program days" section lists the
 * program's days in order as selectable buttons (first day selected
 * by default, seeded / followed from a `dayId` prop with
 * `onDayChange` when a parent shares the selection between views).
 * Selecting a day marks it as the active day without removing the
 * other days from the listing — the plan still shows every day's
 * exercises, with the selected day called out explicitly.
 */

export interface PlanViewProps {
  /** Persistence layer; bouts are loaded for `profileId`. */
  repository: StorageRepository
  profileId: string
  /** Program to explain; defaults to the seed program. */
  program?: WorkoutProgram
  /** Called when the user selects a volume tier. */
  onTierChange?: (tier: VolumeTier) => void
  /** Called when the user picks a current level for an exercise. */
  onLevelChange?: (exerciseId: string, levelId: string) => void
  /** Day to select; defaults to the program's first day. */
  dayId?: string
  /** Called when the user selects a day. */
  onDayChange?: (dayId: string) => void
  /** Reference time ("now") for trailing-week windows; defaults to `Date.now()`. */
  now?: number
}

const VOLUME_STATUS_TEXT: Record<'below' | 'met' | 'above', string> = {
  below: 'below target',
  met: 'met target',
  above: 'above target',
}

const DOSE_STATUS_TEXT: Record<'below' | 'within' | 'above', string> = {
  below: 'below dose',
  within: 'within dose',
  above: 'above dose',
}

function movementTypeLabel(type: 'multi-joint' | 'isolation'): string {
  return type === 'multi-joint' ? 'Multi-joint' : 'Isolation'
}

function muscleGroupsByExerciseId(
  program: WorkoutProgram,
): Map<string, MuscleGroup[]> {
  const byId = new Map<string, MuscleGroup[]>()
  for (const day of program.days) {
    for (const exercise of day.exercises) {
      if (!byId.has(exercise.id)) {
        byId.set(exercise.id, [...exercise.muscleTargets])
      }
    }
  }
  return byId
}

function toMicrodoseBout(
  bout: BoutRecord,
  muscleGroups: MuscleGroup[] | undefined,
): MicrodoseBout {
  return {
    exerciseId: bout.exerciseId,
    muscleGroups: muscleGroups ?? [],
    completedAt: bout.completedAt,
    ...(bout.volumeTier !== undefined ? { volumeTier: bout.volumeTier } : {}),
    ...(bout.track !== undefined ? { track: bout.track } : {}),
    ...(bout.partial !== undefined ? { partial: bout.partial } : {}),
    sets: bout.sets.map((set): MicrodoseSet =>
      set.kind === 'reps'
        ? { kind: 'reps', reps: set.reps, rir: set.rir }
        : { kind: 'time', seconds: set.seconds, rir: set.rir },
    ),
  }
}

function toProgressionBout(bout: BoutRecord): ProgressionBout {
  return {
    exerciseId: bout.exerciseId,
    levelId: bout.levelId,
    completedAt: bout.completedAt,
    sets: bout.sets.map((set): ProgressionLoggedSet =>
      set.kind === 'reps'
        ? {
            kind: 'reps',
            reps: set.reps,
            rir: set.rir,
            ...(set.addedLoad !== undefined
              ? { addedLoad: { ...set.addedLoad } }
              : {}),
          }
        : {
            kind: 'time',
            seconds: set.seconds,
            rir: set.rir,
            ...(set.addedLoad !== undefined
              ? { addedLoad: { ...set.addedLoad } }
              : {}),
          },
    ),
    ...(bout.target !== undefined ? { target: { ...bout.target } } : {}),
  }
}

export default function PlanView({
  repository,
  profileId,
  program = seedProgram,
  onTierChange,
  onLevelChange,
  dayId,
  onDayChange,
  now,
}: PlanViewProps) {
  const [levelOverrides, setLevelOverrides] = useState<Record<string, string>>(
    {},
  )
  const [selectedDayId, setSelectedDayId] = useState<string | undefined>(
    () => dayId ?? program.days[0]?.id,
  )
  // Follow a changed `dayId` prop (parent-controlled selection)
  // during render, before commit. An unchanged prop leaves a
  // local selection made without a parent untouched.
  const [previousDayId, setPreviousDayId] = useState<string | undefined>(dayId)
  if (dayId !== previousDayId) {
    setPreviousDayId(dayId)
    if (dayId !== undefined) setSelectedDayId(dayId)
  }
  const selectedDay =
    program.days.find((candidate) => candidate.id === selectedDayId) ??
    program.days[0]
  // Resolve "now" once, on first render, so re-renders keep the
  // same trailing-week window.
  const [referenceAt] = useState<number>(() => now ?? Date.now())
  const [bouts, setBouts] = useState<BoutRecord[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function loadBouts(): Promise<void> {
      try {
        const loaded = await repository.getBoutsForProfile(profileId)
        if (!cancelled) {
          setBouts(loaded)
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
  }, [repository, profileId])

  const muscleGroups = muscleGroupsByExerciseId(program)
  const microdoseBouts =
    bouts?.map((bout) =>
      toMicrodoseBout(bout, muscleGroups.get(bout.exerciseId)),
    ) ?? []
  const progressionBouts = bouts?.map(toProgressionBout) ?? []
  const targets = weeklyVolumeTargets(program, microdoseBouts, referenceAt)
  const adherence = adherenceSummary(program, microdoseBouts, referenceAt)
  const trend = repTrendSummary(progressionBouts, referenceAt)
  // Distinct exercises, first-appearance order, for the level picker.
  const distinctExercises = program.days
    .flatMap((day) => day.exercises)
    .filter(
      (exercise, index, all) =>
        all.findIndex((candidate) => candidate.id === exercise.id) === index,
    )

  return (
    <section aria-labelledby="plan-heading" className="plan-view">
      <h2 id="plan-heading" tabIndex={-1}>
        Plan
      </h2>
      <p>
        {program.name} — why it works, what a week contains, and how it went.
      </p>
      <p>
        Six training days plus one rest day · {programWeeklyBouts(program)}{' '}
        bouts · {programWeeklyWorkingSets(program)} working sets per week (two
        per bout).
      </p>
      <div className="plan-overview" aria-label="Program overview">
        <span>{program.name}</span>
        <span>{programWeeklyBouts(program)} bouts / week</span>
        <span>{programWeeklyWorkingSets(program)} working sets / week</span>
      </div>

      <div className="plan-sections">
        <section
          aria-labelledby="tier-heading"
          className="plan-section plan-tier"
        >
          <h3 id="tier-heading">Volume tier</h3>
          <div className="tier-selector">
            {(['middle', 'complete'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                aria-pressed={program.volumeTier === tier}
                onClick={() => onTierChange?.(tier)}
              >
                {tier === 'middle' ? 'Middle' : 'Complete'}
              </button>
            ))}
          </div>
          <p>
            Active tier:{' '}
            {program.volumeTier === 'complete' ? 'Complete' : 'Middle'}. Middle
            is 48 working sets per week; Complete is 72.
          </p>
          <div className="rest-day">
            <button type="button" disabled aria-disabled="true">
              Rest day
            </button>{' '}
            <span>
              Rest day — no bouts planned. The rest day cannot start a bout.
            </span>
          </div>
        </section>

        <section
          aria-labelledby="level-picker-heading"
          className="plan-section plan-levels"
        >
          <h3 id="level-picker-heading">Current levels</h3>
          <p>
            Choose the current level for each exercise. Suggestions start from
            these levels.
          </p>
          <ul className="level-picker">
            {distinctExercises.map((exercise) => {
              const selected =
                levelOverrides[exercise.id] ?? exercise.ladder.currentLevelId
              return (
                <li key={exercise.id}>
                  <label htmlFor={`level-${exercise.id}`}>
                    Current level for {exercise.name}
                  </label>{' '}
                  <select
                    id={`level-${exercise.id}`}
                    value={selected}
                    onChange={(event) => {
                      setLevelOverrides((previous) => ({
                        ...previous,
                        [exercise.id]: event.target.value,
                      }))
                      onLevelChange?.(exercise.id, event.target.value)
                    }}
                  >
                    {exercise.ladder.levels.map((level) => (
                      <option key={level.id} value={level.id}>
                        {level.name}
                      </option>
                    ))}
                  </select>
                </li>
              )
            })}
          </ul>
        </section>

        <section
          aria-labelledby="equipment-heading"
          className="plan-section plan-program-support"
        >
          <h3 id="equipment-heading">Equipment</h3>
          <ul>
            {EQUIPMENT_SUMMARY.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="plan-skill-heading"
          className="plan-section plan-program-support"
        >
          <h3 id="plan-skill-heading">Optional skill work</h3>
          <p>
            Optional skill exercises are separate from the 12-exercise
            hypertrophy pool and do not count toward tier weekly volume,
            adherence, or muscle-group targets.
          </p>
          <ul>
            {OPTIONAL_SKILL_EXERCISES.map((exercise) => (
              <li key={exercise.id}>{exercise.name} (skill)</li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="evidence-heading"
          className="plan-section plan-rationale"
        >
          <h3 id="evidence-heading">Why this works</h3>
          <div className="evidence-cards">
            {EVIDENCE_CARDS.map((card) => (
              <article
                key={card.id}
                className="evidence-card"
                aria-label={card.title}
              >
                <h4>{card.title}</h4>
                <p>{card.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="weekly-volume-heading"
          className="plan-section plan-volume"
        >
          <h3 id="weekly-volume-heading">Weekly volume targets</h3>
          <p>
            Planned working sets per muscle group for one week of the program.
            Completed counts effective sets only (RIR 2 or harder) in the
            trailing 7 days; warm-up sets never count as volume.
          </p>
          {loadError !== null ? (
            <p role="alert">{loadError}</p>
          ) : bouts === null ? (
            <p>Loading weekly volume…</p>
          ) : (
            <ul className="weekly-volume-list">
              {targets.map((target) => (
                <li key={target.muscleGroup} className="weekly-volume-row">
                  <span>{target.muscleGroup}</span>{' '}
                  <span>
                    Planned: {target.plannedSets} sets · Completed:{' '}
                    {target.completedSets} sets (
                    {VOLUME_STATUS_TEXT[target.status]})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="adherence-heading"
          className="plan-section plan-trends"
        >
          <h3 id="adherence-heading">Planned vs. completed adherence</h3>
          <p>
            Planned bouts are day occurrences in the program. Completed bouts
            are finished bouts in the trailing 7 days, regardless of RIR.
          </p>
          {loadError !== null ? (
            <p role="alert">{loadError}</p>
          ) : bouts === null ? (
            <p>Loading adherence…</p>
          ) : (
            <>
              <p>
                Overall: {adherence.completedBouts} of {adherence.plannedBouts}{' '}
                planned bouts completed ({adherence.adherencePercent}% of
                planned).
              </p>
              <p>
                {trend.trend === 'no-history'
                  ? 'No completed bouts yet, so there is no rep trend to report.'
                  : trend.trend === 'falling'
                    ? `Reps are falling across the day: ${trend.degradedBouts} of ${trend.totalBouts} bouts this week fell below 80% of an earlier bout of the same exercise that day.`
                    : `Reps are holding across the day: none of ${trend.totalBouts} bouts this week fell below 80% of an earlier bout of the same exercise that day.`}
              </p>
              <ul className="adherence-list">
                {adherence.exercises.map((exercise) => (
                  <li key={exercise.exerciseId}>
                    <span>{exercise.name}</span>{' '}
                    <span>
                      Planned: {exercise.plannedBouts} bouts · Completed:{' '}
                      {exercise.completedBouts} bouts (
                      {DOSE_STATUS_TEXT[exercise.status]}, dose {exercise.min}–
                      {exercise.max} per week,{' '}
                      {exercise.onePerDay
                        ? 'one per day'
                        : `${exercise.distinctDays} distinct days`}
                      )
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section
          aria-labelledby="program-days-heading"
          className="plan-section plan-program"
        >
          <h3 id="program-days-heading">Program days</h3>
          <DaySelector
            days={program.days}
            selectedDayId={selectedDay?.id}
            onSelect={(nextDayId) => {
              setSelectedDayId(nextDayId)
              onDayChange?.(nextDayId)
            }}
          />
          {selectedDay !== undefined && <p>Selected day: {selectedDay.name}</p>}
          <ul className="program-days">
            {program.days.map((day) => {
              const assessment = assessDay(day)
              return (
                <li
                  key={day.id}
                  className={
                    day.id === selectedDay?.id
                      ? 'program-day selected-day'
                      : 'program-day'
                  }
                >
                  <h4>{day.name}</h4>
                  <p>
                    {assessment.multiJointCount} multi-joint ·{' '}
                    {assessment.isolationCount} isolation
                  </p>
                  <ul>
                    {day.exercises.map((exercise) => (
                      <li key={exercise.id}>
                        {exercise.name} —{' '}
                        {movementTypeLabel(exercise.movementType)}
                      </li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </section>
  )
}
