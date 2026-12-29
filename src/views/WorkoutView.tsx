import { useRef, useState } from 'react'
import {
  currentLevel,
  levelById,
  progressionLevelFor,
  regressionLevelFor,
  resolveLevel,
  resolveWarmUpSets,
  type ExerciseTarget,
  type MuscleGroup,
  type PlanDay,
  type PlanExercise,
  type ProgressionLevel,
  type WorkoutProgram,
} from '../domain/plans'
import { suggestNextBout, type BoutSuggestion } from '../domain/progression'
import { seedProgram } from '../domain/seedProgram'
import { countWorkingVolume } from '../domain/workingVolume'
import {
  checkDailyCap,
  checkInterval,
  DEFAULT_DAILY_CAP,
  DEFAULT_MIN_INTERVAL_HOURS,
  isValidDailyCap,
  isValidMinIntervalHours,
  type DailyCapCheck,
  type IntervalCheck,
  type MicrodoseBout,
} from '../domain/microdosing'
import type {
  BoutRecord,
  LoggedSet,
  SheetInput,
  SheetRecord,
} from '../data/records'
import type { StorageRepository } from '../data/repository'
import DaySelector from './DaySelector'

/**
 * Workout view as today's bouts (task 4.1).
 *
 * Today's bouts are the first day of the program: one exercise, one
 * working set each, with no session timer. Exercises are expandable
 * so the movement type, current level, target, cue and warm-up plan
 * can be inspected before starting. Starting a bout loads the
 * profile's in-progress sheet for that exercise from IndexedDB, and
 * every input change writes back to that sheet, so logging survives
 * a reload.
 *
 * Interval / daily-cap guards (task 4.4): starting a bout first
 * checks the profile's finished bouts for every muscle group the
 * candidate exercise targets, using the pure `checkInterval` /
 * `checkDailyCap` rules (defaults: 2 hours, cap 2). A violation
 * does not start the bout: a warning with confirm/cancel is shown
 * instead, and confirming records the matching `intervalOverride` /
 * `dailyCapOverride` flag on the finished bout. Cancelling leaves
 * the bout unstarted. A successful start (guard satisfied, or
 * override confirmed) proceeds exactly as before.
 *
 * Suggestions (task 4.3): starting a bout also loads the profile's
 * finished bouts and computes a {@link suggestNextBout} suggestion
 * for the selected level (the plan's current level by default).
 * The suggestion is shown only as an input
 * placeholder (and as advisory text) — it is never put into the draft
 * and never written to the sheet, so starting a bout leaves the log
 * untouched until the user types a value. A suggestion for a
 * different level than the one being logged is shown as text only:
 * the inputs (and the load availability) stay bound to the selected
 * level, never to a level the suggestion merely mentions. A
 * `load-step` suggestion likewise only appears as the added-load
 * placeholder.
 *
 * Level switching (task 4.7): the expanded exercise shows the plan's
 * current level and, when a regression / progression exists,
 * one-step switches to the neighbouring level. The choice is made
 * per exercise for the next bout and is stored on the in-progress
 * sheet (`levelId`), so it survives a reload; it never rewrites the
 * plan's `currentLevelId`. Everything the bout is judged by — the
 * displayed target, cue and RIR, the input kind (reps vs seconds),
 * added-load availability, the suggestion, the sheet and the finished
 * bout's `levelId` — follows the selected level. Switching before a
 * bout starts only stores the choice. Switching a started bout
 * rebinds it to the new level: the draft and its entry are cleared
 * (an entry logged under the old kind / load rules is not carried
 * over), RIR resets to the new level's target, the suggestion is
 * recomputed for the new level, and the empty sheet is saved under
 * the new level.
 *
 * Finishing (task 4.3): `Finish bout` takes the single entry derived
 * from the draft, freezes the shown suggestion's target (when it is
 * for the logged level) as the bout's target snapshot, and calls the
 * repository's atomic `finishBout`, which stores the bout and clears
 * that exercise's sheet in one transaction. The local draft, entries
 * and suggestion for the exercise are reset only after that succeeds,
 * so a failed finish keeps the in-progress bout editable. Finishing
 * is disabled until a valid entry exists.
 *
 * Per-set inputs (task 4.2): reps or hold seconds plus RIR, defaulted
 * from the level's RIR target (1), and — only when the current level
 * allows it — an optional added load in the level's unit. A blank
 * load is bodyweight (no `addedLoad` stored); a non-positive or
 * non-numeric load is likewise stored as bodyweight while the draft
 * keeps the typed text for correction. The draft is a single set, so
 * a bout can only ever hold one working entry.
 *
 * Warm-ups are plan data only: they are rendered in a separate
 * section and are never written to a sheet. Working volume is
 * therefore counted from sheet entries alone, so warm-up sets can
 * never inflate it.
 *
 * Day selection (task 4.6): the program's days are listed in order
 * as buttons and the selected day is the one shown, so the user
 * picks the active day before starting a bout — the first day is
 * selected by default, and a `dayId` prop (or `onDayChange` from a
 * parent) seeds / follows the selection. Switching days only
 * changes which exercises are rendered: drafts, entries and
 * suggestions are keyed by exercise id and are never reset, and
 * nothing is read from or written to the repository, so an
 * in-progress sheet for a shared exercise stays on screen and a
 * sheet for an exercise on another day survives the switch.
 * Only an unconfirmed guard warning is dropped, since it never
 * started a bout on the day it was raised.
 */

export interface WorkoutViewProps {
  /** Persistence layer; sheets keyed by `profileId` + exercise id. */
  repository: StorageRepository
  profileId: string
  /** Program whose days can be selected. */
  program?: WorkoutProgram
  /** Optional skill exercises, logged separately from tier volume. */
  skillExercises?: readonly PlanExercise[]
  /**
   * Day to select; defaults to the program's first day. When the
   * prop changes, the selection follows it — a parent that wants a
   * shared selection passes its state here and handles
   * `onDayChange`; without a parent, selection is local.
   */
  dayId?: string
  /** Called when the user selects a day. */
  onDayChange?: (dayId: string) => void
  /** Minimum interval between same-muscle bouts, in hours (2–4). */
  minIntervalHours?: number
  /** Daily ceiling of effective sets per muscle group (2–4). */
  dailyCap?: number
}

interface Draft {
  /** Raw primary value (reps or seconds); `''` when not entered yet. */
  primary: string
  /** Raw RIR value; defaults to the level's RIR target (1). */
  rir: string
  /**
   * Raw added-load value; `''` when blank (bodyweight) or when the
   * current level does not allow added load.
   */
  load: string
}

/** A guard violation awaiting the user's confirmation for one exercise. */
interface PendingGuard {
  exerciseId: string
  intervalChecks: IntervalCheck[]
  capChecks: DailyCapCheck[]
}

/** Override flags confirmed for a bout, recorded when it finishes. */
interface GuardOverrides {
  intervalOverride?: true
  dailyCapOverride?: true
}

function parsePositiveInt(value: string): number | null {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null
}

function parseRir(value: string): number | null {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 4 ? parsed : null
}

/**
 * Parse the optional added-load draft. Blank, non-numeric, or
 * non-positive values all mean "no load stored" — bodyweight — so an
 * invalid optional field never discards the essential reps/RIR data.
 */
function parseAddedLoad(
  value: string,
  unit: 'kg' | 'lbs',
): { value: number; unit: 'kg' | 'lbs' } | undefined {
  if (value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0
    ? { value: parsed, unit }
    : undefined
}

function draftToEntry(draft: Draft, level: ProgressionLevel): LoggedSet | null {
  const primary = parsePositiveInt(draft.primary)
  const rir = parseRir(draft.rir)
  if (primary === null || rir === null) return null
  const addedLoad =
    level.allowsAddedLoad && level.addedLoadUnit !== undefined
      ? parseAddedLoad(draft.load, level.addedLoadUnit)
      : undefined
  const loadFields = addedLoad !== undefined ? { addedLoad } : {}
  return level.target.kind === 'reps'
    ? { kind: 'reps', reps: primary, rir, ...loadFields }
    : { kind: 'time', seconds: primary, rir, ...loadFields }
}

function emptyDraft(level: ProgressionLevel): Draft {
  return { primary: '', rir: String(level.rirTarget), load: '' }
}

function entryToDraft(entry: LoggedSet, allowsAddedLoad: boolean): Draft {
  return {
    primary: String(entry.kind === 'reps' ? entry.reps : entry.seconds),
    rir: String(entry.rir),
    // A load recorded under a level that allowed it must not reappear
    // if the current level no longer allows added load.
    load:
      allowsAddedLoad && entry.addedLoad !== undefined
        ? String(entry.addedLoad.value)
        : '',
  }
}

function formatTarget(target: ExerciseTarget): string {
  return target.kind === 'reps'
    ? `${target.minReps}–${target.maxReps} reps`
    : `${target.minSeconds}–${target.maxSeconds} seconds`
}

function movementTypeLabel(exercise: PlanExercise): string {
  return exercise.movementType === 'multi-joint' ? 'Multi-joint' : 'Isolation'
}

/** Floor (min reps / min seconds) of a target, as placeholder text. */
function targetFloor(target: ExerciseTarget): string {
  return String(target.kind === 'reps' ? target.minReps : target.minSeconds)
}

/**
 * Placeholder for the primary input: the suggested floor when a
 * suggestion exists for the level actually being logged, otherwise
 * the current level's floor. A suggestion for another level (level-up
 * / step-down) is advisory text only — its floor may even be in the
 * other kind — so it must not become this input's placeholder.
 */
function primaryPlaceholder(
  suggestion: BoutSuggestion | undefined,
  level: ProgressionLevel,
): string {
  if (
    suggestion !== undefined &&
    suggestion.levelId === level.id &&
    suggestion.target.kind === level.target.kind
  ) {
    return targetFloor(suggestion.target)
  }
  return targetFloor(level.target)
}

/** Added-load placeholder, only for a `load-step` suggestion at this level. */
function loadPlaceholder(
  suggestion: BoutSuggestion | undefined,
  level: ProgressionLevel,
): string | undefined {
  if (
    suggestion !== undefined &&
    suggestion.levelId === level.id &&
    suggestion.addedLoad !== undefined &&
    level.allowsAddedLoad &&
    suggestion.addedLoad.unit === level.addedLoadUnit
  ) {
    return String(suggestion.addedLoad.value)
  }
  return undefined
}

const SUGGESTION_REASON_TEXT: Record<BoutSuggestion['reason'], string> = {
  'no-history': 'starting target — no previous bout yet',
  advance: 'one step up from your last bout',
  'at-top': 'hold at the top of the range',
  'level-up': 'two days at the top — try the next level',
  'miss-repeat': 'repeat this target (retry after a miss)',
  'step-down': 'step down to an easier level',
  'load-step': 'one load increment up, back to the starting reps',
}

/** Advisory text for a suggestion; never a value written to the log. */
function suggestionText(
  exercise: PlanExercise,
  suggestion: BoutSuggestion,
  selected: ProgressionLevel = currentLevel(exercise),
): string {
  const parts = [
    `Suggested target: ${formatTarget(suggestion.target)} at RIR ${suggestion.rirTarget} (${SUGGESTION_REASON_TEXT[suggestion.reason]})`,
  ]
  const suggestedLevel = levelById(exercise, suggestion.levelId)
  if (suggestedLevel !== undefined && suggestion.levelId !== selected.id) {
    parts.push(`level: ${suggestedLevel.name}`)
  }
  if (suggestion.addedLoad !== undefined) {
    parts.push(
      `added load: ${suggestion.addedLoad.value} ${suggestion.addedLoad.unit}`,
    )
  }
  return parts.join(' · ')
}

/**
 * The level a bout is bound to for an exercise: the per-exercise
 * selection when one was made, otherwise the plan's current level.
 * `selectedLevelIds` is keyed by exercise id, so switching a day
 * (which reuses exercises by id) never loses a choice.
 */
function selectedLevelFor(
  exercise: PlanExercise,
  selectedLevelIds: Record<string, string>,
): ProgressionLevel {
  return resolveLevel(exercise, selectedLevelIds[exercise.id])
}

/**
 * Focus an exercise's Start/Resume button after the working set that
 * held focus unmounts (task 6.2). Deferred one frame so the state
 * reset from finishing has been committed; falls back to a timer
 * where `requestAnimationFrame` is unavailable.
 */
function focusStartButton(exerciseId: string): void {
  const focus = (): void => {
    document.getElementById(`start-bout-${exerciseId}`)?.focus()
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(focus)
  } else {
    setTimeout(focus, 0)
  }
}

export default function WorkoutView({
  repository,
  profileId,
  program = seedProgram,
  skillExercises = [],
  dayId,
  onDayChange,
  minIntervalHours,
  dailyCap,
}: WorkoutViewProps) {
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
  const day: PlanDay | undefined =
    program.days.find((candidate) => candidate.id === selectedDayId) ??
    program.days[0]
  // Out-of-range configuration falls back to the domain defaults
  // rather than crashing the guard checks.
  const resolvedMinIntervalHours = isValidMinIntervalHours(minIntervalHours)
    ? minIntervalHours
    : DEFAULT_MIN_INTERVAL_HOURS
  const resolvedDailyCap = isValidDailyCap(dailyCap)
    ? dailyCap
    : DEFAULT_DAILY_CAP
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [startedId, setStartedId] = useState<string | null>(null)
  // Two drafts per started bout (one per working set), in set order.
  const [drafts, setDrafts] = useState<Record<string, Draft[]>>({})
  const [entriesByExercise, setEntriesByExercise] = useState<
    Record<string, LoggedSet[]>
  >({})
  const [suggestions, setSuggestions] = useState<
    Record<string, BoutSuggestion>
  >({})
  const [finishingId, setFinishingId] = useState<string | null>(null)
  const [finishedMessage, setFinishedMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pendingGuard, setPendingGuard] = useState<PendingGuard | null>(null)
  const [pendingOverrides, setPendingOverrides] = useState<
    Record<string, GuardOverrides>
  >({})
  // Per-exercise level chosen for the next bout (task 4.7). Absent
  // means the plan's current level; the choice is persisted on the
  // exercise's sheet so a reload restores it.
  const [selectedLevelIds, setSelectedLevelIds] = useState<
    Record<string, string>
  >({})

  /**
   * Per-exercise chain of in-flight sheet saves. Every keystroke
   * fires `handleDraftChange` without awaiting it, so without this
   * chain two rapid saves for the same exercise could land out of
   * order and leave the older (stale) entry in the sheet. Chaining
   * on the previous save — success or failure — keeps the stored
   * sheet in the same order the user typed it.
   */
  const sheetSaves = useRef(new Map<string, Promise<unknown>>())

  function saveSheetSerialized(
    exerciseId: string,
    input: SheetInput,
  ): Promise<SheetRecord> {
    const previous = sheetSaves.current.get(exerciseId) ?? Promise.resolve()
    const run = previous.then(
      () => repository.saveSheet(input),
      () => repository.saveSheet(input),
    )
    sheetSaves.current.set(
      exerciseId,
      run.catch(() => undefined),
    )
    return run
  }

  /**
   * Select another day. Deliberately touches none of the
   * per-exercise draft / entry / suggestion state and no storage:
   * switching days must not discard an in-progress sheet.
   */
  function selectDay(nextDayId: string): void {
    if (nextDayId === selectedDayId) return
    setSelectedDayId(nextDayId)
    // A guard warning belongs to the day it was raised; it never
    // started a bout, so dropping it cannot lose a sheet.
    setPendingGuard(null)
    onDayChange?.(nextDayId)
  }

  /**
   * Switch the level for the next bout of `exercise` (task 4.7).
   * Before a bout starts this only records and persists the choice.
   * For a started bout it rebinds the live bout: the old draft and
   * entry are dropped (they were logged under the old level's kind
   * and load rules), RIR resets to the new level, the suggestion is
   * recomputed for the new level, and the empty sheet is saved under
   * the new `levelId`.
   */
  async function handleSelectLevel(
    exercise: PlanExercise,
    nextLevel: ProgressionLevel,
  ): Promise<void> {
    if (nextLevel.id === selectedLevelFor(exercise, selectedLevelIds).id) {
      return
    }
    setSelectedLevelIds((previous) => ({
      ...previous,
      [exercise.id]: nextLevel.id,
    }))
    if (startedId !== exercise.id) {
      try {
        await saveSheetSerialized(exercise.id, {
          profileId,
          exerciseId: exercise.id,
          ...(day !== undefined ? { dayId: day.id } : {}),
          levelId: nextLevel.id,
          entries: [],
        })
        setSaveError(null)
      } catch {
        // The in-memory choice still applies for this session; the
        // next save (starting / typing) retries the persistence.
        setSaveError('Could not save the selected level. Please try again.')
      }
      return
    }
    // Started bout: rebind in place rather than discarding the bout.
    setDrafts((previous) => ({
      ...previous,
      [exercise.id]: [emptyDraft(nextLevel), emptyDraft(nextLevel)],
    }))
    setEntriesByExercise((previous) => ({ ...previous, [exercise.id]: [] }))
    try {
      const bouts = await repository.getBoutsForProfile(profileId)
      setSuggestions((previous) => ({
        ...previous,
        [exercise.id]: suggestNextBout(exercise, bouts, nextLevel.id),
      }))
      setSaveError(null)
    } catch {
      // A stale suggestion for the old level must not pose as the
      // new level's placeholder; drop it instead.
      setSuggestions((previous) => {
        const next = { ...previous }
        delete next[exercise.id]
        return next
      })
      setSaveError(
        'Could not load the suggestion for the new level. Please try again.',
      )
    }
    try {
      await saveSheetSerialized(exercise.id, {
        profileId,
        exerciseId: exercise.id,
        ...(day !== undefined ? { dayId: day.id } : {}),
        levelId: nextLevel.id,
        entries: [],
      })
      setSaveError(null)
    } catch {
      setSaveError('Could not save the in-progress bout. Please try again.')
    }
  }

  async function loadStartedBout(
    exercise: PlanExercise,
    bouts: BoutRecord[],
  ): Promise<void> {
    setExpandedId(exercise.id)
    setStartedId(exercise.id)
    setFinishedMessage(null)
    setPendingGuard(null)
    // The level binding the bout, resolved from the stored sheet
    // (below) or the session selection; used for the suggestion too.
    let level: ProgressionLevel = selectedLevelFor(exercise, selectedLevelIds)
    try {
      const sheet = await repository.getSheet(profileId, exercise.id)
      // A sheet saved under a chosen level restores that choice (it
      // may predate this session); otherwise the session's selection
      // — or the plan's current level — binds the bout.
      const storedLevel =
        sheet.levelId !== undefined ? levelById(exercise, sheet.levelId) : null
      level = storedLevel ?? level
      if (storedLevel !== null && selectedLevelIds[exercise.id] !== level.id) {
        setSelectedLevelIds((previous) => ({
          ...previous,
          [exercise.id]: level.id,
        }))
      }
      setEntriesByExercise((previous) => ({
        ...previous,
        [exercise.id]: sheet.entries,
      }))
      // Restore one draft per stored entry, padded to two drafts so
      // both working sets are always editable.
      const restored = sheet.entries.map((entry) =>
        entryToDraft(entry, level.allowsAddedLoad),
      )
      while (restored.length < 2) restored.push(emptyDraft(level))
      setDrafts((previous) => ({
        ...previous,
        [exercise.id]: restored.slice(0, 2),
      }))
      setSaveError(null)
    } catch {
      setSaveError('Could not load the in-progress bout. Please try again.')
      return
    }
    // Suggestion is display-only: compute it from finished bouts and
    // keep it in state for placeholders. Nothing is written to the
    // sheet here, so starting a bout cannot log a suggested value.
    setSuggestions((previous) => ({
      ...previous,
      [exercise.id]: suggestNextBout(exercise, bouts, level.id),
    }))
  }

  async function handleStart(exercise: PlanExercise): Promise<void> {
    // A bout already started in this view keeps its live draft;
    // reloading would discard keystrokes whose save is still in flight.
    if (startedId === exercise.id) return
    // Guard first: a violation must not start the bout.
    let bouts: BoutRecord[]
    try {
      bouts = await repository.getBoutsForProfile(profileId)
    } catch {
      setExpandedId(exercise.id)
      setSaveError(
        'Could not check the interval and daily cap. Please try again.',
      )
      return
    }
    const guards = evaluateGuardsNow(
      exercise,
      bouts,
      program,
      resolvedMinIntervalHours,
      resolvedDailyCap,
    )
    if (guards.intervalChecks.length > 0 || guards.capChecks.length > 0) {
      setExpandedId(exercise.id)
      setPendingGuard({
        exerciseId: exercise.id,
        intervalChecks: guards.intervalChecks,
        capChecks: guards.capChecks,
      })
      setSaveError(null)
      return
    }
    await loadStartedBout(exercise, bouts)
  }

  async function handleConfirmGuard(): Promise<void> {
    if (pendingGuard === null) return
    const exercise =
      day?.exercises.find(
        (candidate) => candidate.id === pendingGuard.exerciseId,
      ) ??
      skillExercises.find(
        (candidate) => candidate.id === pendingGuard.exerciseId,
      )
    if (exercise === undefined) {
      setPendingGuard(null)
      return
    }
    // Fetch before clearing the warning, so a failed history load
    // leaves the confirmation on screen instead of losing it.
    let bouts: BoutRecord[]
    try {
      bouts = await repository.getBoutsForProfile(profileId)
    } catch {
      setSaveError(
        'Could not check the interval and daily cap. Please try again.',
      )
      return
    }
    const overrides: GuardOverrides = {}
    if (pendingGuard.intervalChecks.length > 0) {
      overrides.intervalOverride = true
    }
    if (pendingGuard.capChecks.length > 0) {
      overrides.dailyCapOverride = true
    }
    setPendingOverrides((previous) => ({
      ...previous,
      [exercise.id]: overrides,
    }))
    await loadStartedBout(exercise, bouts)
  }

  function handleCancelGuard(): void {
    setPendingGuard(null)
  }

  async function handleFinish(
    exercise: PlanExercise,
    isSkill = false,
  ): Promise<void> {
    if (finishingId !== null) return
    const level = selectedLevelFor(exercise, selectedLevelIds)
    // Derive from the live drafts so a finish immediately after typing
    // does not depend on the sheet save still being in flight.
    const draftList = drafts[exercise.id]
    const sets =
      draftList !== undefined
        ? draftList.flatMap((draft) => {
            const entry = draftToEntry(draft, level)
            return entry === null ? [] : [entry]
          })
        : (entriesByExercise[exercise.id] ?? [])
    if (sets.length === 0) {
      setSaveError('Enter reps or seconds and RIR before finishing the bout.')
      return
    }
    const partial = sets.length < 2
    const suggestion = suggestions[exercise.id]
    setFinishingId(exercise.id)
    setSaveError(null)
    try {
      const overrides = pendingOverrides[exercise.id]
      await repository.finishBout({
        id: `bout-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        profileId,
        exerciseId: exercise.id,
        ...(!isSkill && day !== undefined ? { dayId: day.id } : {}),
        levelId: level.id,
        completedAt: Date.now(),
        // Frozen copy of the logged working sets (one or two).
        sets: sets.map((set) => ({ ...set })),
        volumeTier: program.volumeTier,
        track: isSkill ? 'skill' : 'hypertrophy',
        partial,
        // A confirmed guard override is recorded on the finished bout.
        ...(overrides?.intervalOverride
          ? { intervalOverride: true as const }
          : {}),
        ...(overrides?.dailyCapOverride
          ? { dailyCapOverride: true as const }
          : {}),
        // Freeze the target that was shown as the suggestion for this
        // level; a suggestion for another level is advisory only and
        // never judged against this bout.
        target:
          suggestion !== undefined && suggestion.levelId === level.id
            ? { ...suggestion.target }
            : { ...level.target },
      })
      // Only now — after the atomic save cleared the sheet — reset
      // the local in-progress state for this exercise.
      setDrafts((previous) => ({
        ...previous,
        [exercise.id]: [emptyDraft(level), emptyDraft(level)],
      }))
      setEntriesByExercise((previous) => ({ ...previous, [exercise.id]: [] }))
      setSuggestions((previous) => {
        const next = { ...previous }
        delete next[exercise.id]
        return next
      })
      setPendingOverrides((previous) => {
        const next = { ...previous }
        delete next[exercise.id]
        return next
      })
      setStartedId(null)
      setFinishedMessage(`Bout saved: ${exercise.name} — sheet cleared.`)
      // The Finish button unmounts with the working set, which would
      // drop keyboard focus to the document body. Return it to this
      // exercise's Start/Resume button (task 6.2) once the reset has
      // been committed.
      focusStartButton(exercise.id)
    } catch {
      setSaveError('Could not finish the bout. Please try again.')
    } finally {
      setFinishingId(null)
    }
  }

  async function handleDraftChange(
    exercise: PlanExercise,
    setIndex: number,
    next: Draft,
  ): Promise<void> {
    const current = drafts[exercise.id] ?? [
      emptyDraft(selectedLevelFor(exercise, selectedLevelIds)),
      emptyDraft(selectedLevelFor(exercise, selectedLevelIds)),
    ]
    const updated = [...current]
    updated[setIndex] = next
    setDrafts((previous) => ({ ...previous, [exercise.id]: updated }))
    const level = selectedLevelFor(exercise, selectedLevelIds)
    const entries = updated.flatMap((draft) => {
      const entry = draftToEntry(draft, level)
      return entry === null ? [] : [entry]
    })
    setEntriesByExercise((previous) => ({
      ...previous,
      [exercise.id]: entries,
    }))
    try {
      await saveSheetSerialized(exercise.id, {
        profileId,
        exerciseId: exercise.id,
        ...(day?.exercises.some((candidate) => candidate.id === exercise.id)
          ? { dayId: day.id }
          : {}),
        levelId: level.id,
        entries,
      })
      setSaveError(null)
    } catch {
      setSaveError('Could not save the in-progress bout. Please try again.')
    }
  }

  if (day === undefined) {
    return (
      <section aria-labelledby="today-bouts-heading">
        <h2 id="today-bouts-heading" tabIndex={-1}>
          Today's bouts
        </h2>
        <p>No bouts planned for today.</p>
      </section>
    )
  }

  return (
    <section aria-labelledby="today-bouts-heading" className="workout-view">
      <h2 id="today-bouts-heading" tabIndex={-1}>
        Today's bouts — {day.name}
      </h2>
      <p>
        Two working sets per bout. Tier:{' '}
        {program.volumeTier === 'complete' ? 'Complete' : 'Middle'} — six
        training days plus one rest day. Start a bout when you are ready.
      </p>
      <dl className="daily-summary" aria-label="Daily workout summary">
        <div>
          <dt>Day</dt>
          <dd>{day.name}</dd>
        </div>
        <div>
          <dt>Tier</dt>
          <dd>{program.volumeTier === 'complete' ? 'Complete' : 'Middle'}</dd>
        </div>
        <div>
          <dt>Bouts</dt>
          <dd>{day.exercises.length}</dd>
        </div>
        <div>
          <dt>Working sets / bout</dt>
          <dd>2</dd>
        </div>
      </dl>
      <DaySelector
        days={program.days}
        selectedDayId={day.id}
        onSelect={selectDay}
      />
      <div className="rest-day">
        <button type="button" disabled aria-disabled="true">
          Rest day
        </button>{' '}
        <span>
          Rest day — no bouts planned. The rest day cannot start a bout.
        </span>
      </div>
      {saveError !== null && <p role="alert">{saveError}</p>}
      {finishedMessage !== null && <p role="status">{finishedMessage}</p>}
      <ul className="bout-list">
        {day.exercises.map((exercise) => {
          const level = selectedLevelFor(exercise, selectedLevelIds)
          // The plan's current level, shown alongside a different
          // selection so the two are never confused.
          const planLevel = currentLevel(exercise)
          const regression = regressionLevelFor(exercise, level.id)
          const progression = progressionLevelFor(exercise, level.id)
          const expanded = expandedId === exercise.id
          const started = startedId === exercise.id
          // Fallback draft for a not-yet-started exercise; starting a
          // bout always replaces it (see handleStart).
          const draftList: Draft[] = drafts[exercise.id] ?? [
            emptyDraft(level),
            emptyDraft(level),
          ]
          const entries = entriesByExercise[exercise.id] ?? []
          const warmUps = resolveWarmUpSets(exercise)
          const suggestion = suggestions[exercise.id]
          const detailsId = `details-${exercise.id}`
          return (
            <li key={exercise.id} className="bout">
              <h3>{exercise.name}</h3>
              <p>{movementTypeLabel(exercise)}</p>
              <div className="bout-summary">
                <p className="bout-target">
                  Target: {formatTarget(level.target)} · RIR {level.rirTarget}
                </p>
                <p className="bout-meta">
                  {exercise.muscleTargets.join(', ')} ·{' '}
                  {movementTypeLabel(exercise)}
                </p>
              </div>
              <div className="bout-actions">
                <button
                  type="button"
                  className="details-toggle"
                  aria-expanded={expanded}
                  aria-controls={detailsId}
                  onClick={() => setExpandedId(expanded ? null : exercise.id)}
                >
                  {expanded
                    ? `Collapse ${exercise.name}`
                    : `Expand ${exercise.name}`}
                </button>
                <button
                  type="button"
                  id={`start-bout-${exercise.id}`}
                  onClick={() => void handleStart(exercise)}
                >
                  {started
                    ? `Resume bout: ${exercise.name}`
                    : `Start bout: ${exercise.name}`}
                </button>
              </div>
              {expanded && (
                <div id={detailsId} className="bout-details">
                  <p>Targets: {exercise.muscleTargets.join(', ')}</p>
                  <p>Movement type: {movementTypeLabel(exercise)}</p>
                  <p>Level: {level.name}</p>
                  {planLevel.id !== level.id && (
                    <p>Planned current level: {planLevel.name}</p>
                  )}
                  <p>
                    Target: {formatTarget(level.target)} at RIR{' '}
                    {level.rirTarget}
                  </p>
                  <p>Cue: {level.cue}</p>
                  <p>
                    Working volume: {countWorkingVolume(entries)}{' '}
                    {countWorkingVolume(entries) === 1 ? 'set' : 'sets'}
                  </p>

                  <section
                    aria-label={`Level selection for ${exercise.name}`}
                    className="level-selection"
                  >
                    <h4>Level for next bout</h4>
                    <p>
                      Selected: {level.name}
                      {level.allowsAddedLoad
                        ? ` — added load available (${level.addedLoadUnit}).`
                        : ' — added load not available at this level.'}
                    </p>
                    <p>
                      Switching changes the target, cue, and added-load
                      availability for the next bout.
                    </p>
                    <div className="bout-actions">
                      {regression !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectLevel(exercise, regression)
                          }
                        >
                          Regression: {regression.name}
                        </button>
                      )}
                      {progression !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectLevel(exercise, progression)
                          }
                        >
                          Progression: {progression.name}
                        </button>
                      )}
                      {planLevel.id !== level.id && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectLevel(exercise, planLevel)
                          }
                        >
                          Use current level: {planLevel.name}
                        </button>
                      )}
                    </div>
                  </section>

                  <section aria-label={`Warm-ups for ${exercise.name}`}>
                    <h4>Warm-ups</h4>
                    <p>
                      Warm-up pattern: {exercise.warmUp.pattern} (
                      {exercise.warmUp.policy})
                    </p>
                    {warmUps.length === 0 ? (
                      <p>
                        Already warm — no warm-up sets. Warm-ups do not count as
                        volume.
                      </p>
                    ) : (
                      <>
                        <p>
                          Warm-ups are shown separately and do not count as
                          working volume.
                        </p>
                        <ul>
                          {warmUps.map((warmUp, index) => (
                            <li key={`${exercise.id}-warmup-${index}`}>
                              {warmUp.amount}{' '}
                              {warmUp.kind === 'reps' ? 'reps' : 'seconds'} ·{' '}
                              {warmUp.intensity}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>

                  {started && (
                    <section
                      aria-label={`Working sets for ${exercise.name}`}
                      className="working-set"
                    >
                      <h4>Working sets</h4>
                      <p>
                        Two working sets. Target: {formatTarget(level.target)}{' '}
                        at RIR {level.rirTarget}. Finishing with only one set
                        saves a partial bout.
                      </p>
                      {suggestion !== undefined && (
                        <p>
                          Suggestion:{' '}
                          {suggestionText(exercise, suggestion, level)} — shown
                          as placeholders only; nothing is logged until you
                          enter a value.
                        </p>
                      )}
                      {[0, 1].map((setIndex) => {
                        const setDraft =
                          draftList[setIndex] ?? emptyDraft(level)
                        const suffix = setIndex === 0 ? '' : '-2'
                        const primaryLabel =
                          setIndex === 0
                            ? level.target.kind === 'reps'
                              ? 'Reps'
                              : 'Seconds'
                            : `${level.target.kind === 'reps' ? 'Reps' : 'Seconds'} (set 2)`
                        return (
                          <div key={setIndex} className="working-set-entry">
                            <h5>Working set {setIndex + 1}</h5>
                            <div>
                              <label
                                htmlFor={`primary${suffix}-${exercise.id}`}
                              >
                                {primaryLabel}
                              </label>{' '}
                              <input
                                id={`primary${suffix}-${exercise.id}`}
                                type="number"
                                inputMode="numeric"
                                min={1}
                                step={1}
                                placeholder={primaryPlaceholder(
                                  suggestion,
                                  level,
                                )}
                                value={setDraft.primary}
                                onChange={(event) =>
                                  void handleDraftChange(exercise, setIndex, {
                                    ...setDraft,
                                    primary: event.target.value,
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label htmlFor={`rir${suffix}-${exercise.id}`}>
                                {setIndex === 0 ? 'RIR' : 'RIR (set 2)'}
                              </label>{' '}
                              <input
                                id={`rir${suffix}-${exercise.id}`}
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={4}
                                step={1}
                                value={setDraft.rir}
                                onChange={(event) =>
                                  void handleDraftChange(exercise, setIndex, {
                                    ...setDraft,
                                    rir: event.target.value,
                                  })
                                }
                              />
                            </div>
                            {level.allowsAddedLoad &&
                              level.addedLoadUnit !== undefined && (
                                <div>
                                  <label
                                    htmlFor={`added-load${suffix}-${exercise.id}`}
                                  >
                                    {setIndex === 0
                                      ? `Added load (${level.addedLoadUnit})`
                                      : `Added load (set 2, ${level.addedLoadUnit})`}
                                  </label>{' '}
                                  <input
                                    id={`added-load${suffix}-${exercise.id}`}
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    step="any"
                                    {...(setIndex === 0 &&
                                    loadPlaceholder(suggestion, level) !==
                                      undefined
                                      ? {
                                          placeholder: loadPlaceholder(
                                            suggestion,
                                            level,
                                          ),
                                        }
                                      : {})}
                                    value={setDraft.load}
                                    onChange={(event) =>
                                      void handleDraftChange(
                                        exercise,
                                        setIndex,
                                        {
                                          ...setDraft,
                                          load: event.target.value,
                                        },
                                      )
                                    }
                                  />{' '}
                                  <span>
                                    Optional — leave blank for bodyweight.
                                  </span>
                                </div>
                              )}
                          </div>
                        )
                      })}
                      <p>Bout in progress — entries are saved as you type.</p>
                      <button
                        type="button"
                        disabled={
                          entries.length === 0 || finishingId === exercise.id
                        }
                        onClick={() => void handleFinish(exercise)}
                      >
                        {finishingId === exercise.id
                          ? `Finishing bout: ${exercise.name}`
                          : `Finish bout: ${exercise.name}`}
                      </button>
                      {entries.length === 0 && (
                        <p>Enter a value to finish this bout.</p>
                      )}
                    </section>
                  )}
                  {pendingGuard?.exerciseId === exercise.id && (
                    <section
                      aria-label={`Warning before starting ${exercise.name}`}
                      className="guard-warning"
                      role="alert"
                    >
                      <h4>Warning: guard override needed</h4>
                      <p>
                        Starting {exercise.name} now would override a
                        microdosing guard. Confirming records the override on
                        the finished bout.
                      </p>
                      <ul>
                        {pendingGuard.intervalChecks.map((check) => (
                          <li key={`interval-${check.muscleGroup}`}>
                            {check.muscleGroup}: only{' '}
                            {formatInterval(check.intervalMs ?? 0)} since the
                            last bout — less than the {check.minIntervalHours}{' '}
                            hour{check.minIntervalHours === 1 ? '' : 's'}{' '}
                            minimum interval.
                            {check.nextAllowedAt !== null &&
                              ` Earliest next bout: ${new Date(
                                check.nextAllowedAt,
                              ).toLocaleTimeString()}.`}
                          </li>
                        ))}
                        {pendingGuard.capChecks.map((check) => (
                          <li key={`cap-${check.muscleGroup}`}>
                            Daily cap reached for {check.muscleGroup}:{' '}
                            {check.count} effective sets today (cap {check.cap}
                            ). Starting another bout exceeds the daily cap.
                          </li>
                        ))}
                      </ul>
                      <div className="bout-actions">
                        <button
                          type="button"
                          onClick={() => void handleConfirmGuard()}
                        >
                          Confirm override and start bout: {exercise.name}
                        </button>
                        <button type="button" onClick={handleCancelGuard}>
                          Cancel start: {exercise.name}
                        </button>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {skillExercises.length > 0 && (
        <section aria-labelledby="skill-heading" className="skill-work">
          <h3 id="skill-heading">Optional skill work</h3>
          <p>
            Skill bouts are logged separately and do not count toward tier
            weekly volume, adherence, or muscle-group targets.
          </p>
          <ul className="skill-list">
            {skillExercises.map((exercise) => {
              const level = selectedLevelFor(exercise, selectedLevelIds)
              const started = startedId === exercise.id
              const expanded = expandedId === exercise.id
              const planLevel = currentLevel(exercise)
              const regression = regressionLevelFor(exercise, level.id)
              const progression = progressionLevelFor(exercise, level.id)
              const warmUps = resolveWarmUpSets(exercise)
              const detailsId = `details-${exercise.id}`
              const draftList: Draft[] = drafts[exercise.id] ?? [
                emptyDraft(level),
                emptyDraft(level),
              ]
              const entries = entriesByExercise[exercise.id] ?? []
              return (
                <li key={exercise.id} className="bout skill-bout">
                  <h3>{exercise.name}</h3>
                  <div className="bout-summary">
                    <p className="bout-target">
                      Skill · Target: {formatTarget(level.target)} · RIR{' '}
                      {level.rirTarget}
                    </p>
                    <p className="bout-meta">Level: {level.name}</p>
                  </div>
                  <div className="bout-actions">
                    <button
                      type="button"
                      className="details-toggle"
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      onClick={() =>
                        setExpandedId(expanded ? null : exercise.id)
                      }
                    >
                      {expanded
                        ? `Collapse ${exercise.name}`
                        : `Expand ${exercise.name}`}
                    </button>
                    <button
                      type="button"
                      id={`start-bout-${exercise.id}`}
                      onClick={() => void handleStart(exercise)}
                    >
                      {started
                        ? `Resume bout: ${exercise.name}`
                        : `Start bout: ${exercise.name}`}
                    </button>
                  </div>
                  {expanded && (
                    <div id={detailsId} className="bout-details">
                      <p>Cue: {level.cue}</p>
                      <section aria-label={`Warm-ups for ${exercise.name}`}>
                        <h4>Warm-ups</h4>
                        <p>
                          Warm-up pattern: {exercise.warmUp.pattern} (
                          {exercise.warmUp.policy})
                        </p>
                        {warmUps.length === 0 ? (
                          <p>Already warm — no warm-up sets.</p>
                        ) : (
                          <ul>
                            {warmUps.map((warmUp, index) => (
                              <li key={`${exercise.id}-warmup-${index}`}>
                                {warmUp.amount}{' '}
                                {warmUp.kind === 'reps' ? 'reps' : 'seconds'} ·{' '}
                                {warmUp.intensity}
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                      <section
                        aria-label={`Level selection for ${exercise.name}`}
                        className="level-selection"
                      >
                        <h4>Level for next bout</h4>
                        <p>Selected: {level.name}</p>
                        <div className="bout-actions">
                          {regression !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleSelectLevel(exercise, regression)
                              }
                            >
                              Regression: {regression.name}
                            </button>
                          )}
                          {progression !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleSelectLevel(exercise, progression)
                              }
                            >
                              Progression: {progression.name}
                            </button>
                          )}
                          {planLevel.id !== level.id && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleSelectLevel(exercise, planLevel)
                              }
                            >
                              Use current level: {planLevel.name}
                            </button>
                          )}
                        </div>
                      </section>
                      {pendingGuard?.exerciseId === exercise.id && (
                        <section
                          aria-label={`Warning before starting ${exercise.name}`}
                          className="guard-warning"
                          role="alert"
                        >
                          <h4>Warning: guard override needed</h4>
                          <p>
                            Starting {exercise.name} now would override a
                            microdosing guard. Confirming records the override
                            on the finished bout.
                          </p>
                          <ul>
                            {pendingGuard.intervalChecks.map((check) => (
                              <li key={`interval-${check.muscleGroup}`}>
                                {check.muscleGroup}: only{' '}
                                {formatInterval(check.intervalMs ?? 0)} since
                                the last bout — less than the{' '}
                                {check.minIntervalHours} hour
                                {check.minIntervalHours === 1 ? '' : 's'}{' '}
                                minimum interval.
                                {check.nextAllowedAt !== null &&
                                  ` Earliest next bout: ${new Date(
                                    check.nextAllowedAt,
                                  ).toLocaleTimeString()}.`}
                              </li>
                            ))}
                            {pendingGuard.capChecks.map((check) => (
                              <li key={`cap-${check.muscleGroup}`}>
                                Daily cap reached for {check.muscleGroup}:{' '}
                                {check.count} effective sets today (cap{' '}
                                {check.cap}
                                ). Starting another bout exceeds the daily cap.
                              </li>
                            ))}
                          </ul>
                          <div className="bout-actions">
                            <button
                              type="button"
                              onClick={() => void handleConfirmGuard()}
                            >
                              Confirm override and start bout: {exercise.name}
                            </button>
                            <button type="button" onClick={handleCancelGuard}>
                              Cancel start: {exercise.name}
                            </button>
                          </div>
                        </section>
                      )}
                    </div>
                  )}
                  {started && (
                    <section
                      aria-label={`Working sets for ${exercise.name}`}
                      className="working-set"
                    >
                      {suggestions[exercise.id] !== undefined && (
                        <p>
                          Suggestion:{' '}
                          {suggestionText(
                            exercise,
                            suggestions[exercise.id] as BoutSuggestion,
                            level,
                          )}
                        </p>
                      )}
                      {[0, 1].map((setIndex) => {
                        const setDraft =
                          draftList[setIndex] ?? emptyDraft(level)
                        const suffix = setIndex === 0 ? '' : '-2'
                        return (
                          <div key={setIndex} className="working-set-entry">
                            <h5>Working set {setIndex + 1}</h5>
                            <div>
                              <label
                                htmlFor={`primary${suffix}-${exercise.id}`}
                              >
                                {setIndex === 0
                                  ? level.target.kind === 'reps'
                                    ? 'Reps'
                                    : 'Seconds'
                                  : `${level.target.kind === 'reps' ? 'Reps' : 'Seconds'} (set 2)`}
                              </label>{' '}
                              <input
                                id={`primary${suffix}-${exercise.id}`}
                                type="number"
                                inputMode="numeric"
                                min={1}
                                step={1}
                                placeholder={
                                  setIndex === 0
                                    ? primaryPlaceholder(
                                        suggestions[exercise.id],
                                        level,
                                      )
                                    : undefined
                                }
                                value={setDraft.primary}
                                onChange={(event) =>
                                  void handleDraftChange(exercise, setIndex, {
                                    ...setDraft,
                                    primary: event.target.value,
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label htmlFor={`rir${suffix}-${exercise.id}`}>
                                {setIndex === 0 ? 'RIR' : 'RIR (set 2)'}
                              </label>{' '}
                              <input
                                id={`rir${suffix}-${exercise.id}`}
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={4}
                                step={1}
                                value={setDraft.rir}
                                onChange={(event) =>
                                  void handleDraftChange(exercise, setIndex, {
                                    ...setDraft,
                                    rir: event.target.value,
                                  })
                                }
                              />
                            </div>
                          </div>
                        )
                      })}
                      <button
                        type="button"
                        disabled={
                          entries.length === 0 || finishingId === exercise.id
                        }
                        onClick={() => void handleFinish(exercise, true)}
                      >
                        {`Finish bout: ${exercise.name}`}
                      </button>
                    </section>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </section>
  )
}

/**
 * First occurrence of each exercise id in the program, with its
 * muscle groups. Finished bouts only carry an exercise id, so the
 * guard resolves muscles through the plan, mirroring the
 * `MicrodoseBout` contract.
 */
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
    sets: bout.sets.map((set) =>
      set.kind === 'reps'
        ? { kind: 'reps', reps: set.reps, rir: set.rir }
        : { kind: 'time', seconds: set.seconds, rir: set.rir },
    ),
  }
}

/** Interval and daily-cap violations for starting `exercise` now. */
function evaluateGuardsNow(
  exercise: PlanExercise,
  bouts: BoutRecord[],
  program: WorkoutProgram,
  minIntervalHours: number,
  dailyCap: number,
): { intervalChecks: IntervalCheck[]; capChecks: DailyCapCheck[] } {
  return evaluateGuards(
    exercise,
    bouts,
    program,
    Date.now(),
    minIntervalHours,
    dailyCap,
  )
}

/**
 * Interval and daily-cap violations for starting `exercise` at
 * `at`. Every targeted muscle group is checked: a violation on any
 * one of them blocks the start until confirmed.
 */
function evaluateGuards(
  exercise: PlanExercise,
  bouts: BoutRecord[],
  program: WorkoutProgram,
  at: number,
  minIntervalHours: number,
  dailyCap: number,
): { intervalChecks: IntervalCheck[]; capChecks: DailyCapCheck[] } {
  const muscleGroups = muscleGroupsByExerciseId(program)
  const microdoseBouts = bouts.map((bout) =>
    toMicrodoseBout(bout, muscleGroups.get(bout.exerciseId)),
  )
  const intervalChecks: IntervalCheck[] = []
  const capChecks: DailyCapCheck[] = []
  for (const muscleGroup of exercise.muscleTargets) {
    const interval = checkInterval(
      microdoseBouts,
      muscleGroup,
      at,
      minIntervalHours,
    )
    if (!interval.satisfied) intervalChecks.push(interval)
    const cap = checkDailyCap(microdoseBouts, muscleGroup, at, dailyCap)
    if (cap.reached) capChecks.push(cap)
  }
  return { intervalChecks, capChecks }
}

/** "45 minutes", "1 hour", or "1 hour 30 minutes" for an elapsed span. */
function formatInterval(milliseconds: number): string {
  const totalMinutes = Math.max(0, Math.round(milliseconds / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hourText = `${hours} hour${hours === 1 ? '' : 's'}`
  return minutes === 0 ? hourText : `${hourText} ${minutes} minutes`
}
