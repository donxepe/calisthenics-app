import type { PlanDay } from '../domain/plans'

export interface DaySelectorProps {
  /** Program days, in program order. */
  days: readonly Pick<PlanDay, 'id' | 'name'>[]
  /** Id of the currently selected day; `undefined` when no day is selected. */
  selectedDayId: string | undefined
  /** Called with the id of the day the user selected. */
  onSelect: (dayId: string) => void
}

/**
 * Day selection for the workout and plan views (task 4.6).
 *
 * The days are listed in program order, one button per day. The
 * selected day is marked with both `aria-pressed` and `aria-current`
 * so the active day is discoverable without relying on styling.
 * Buttons contain only the day name: the accessible name stays the
 * day name a user would look for, and selecting a day is purely a
 * view change — callers keep in-progress sheets in state/storage
 * keyed by exercise, so switching days never discards a sheet.
 */
export default function DaySelector({
  days,
  selectedDayId,
  onSelect,
}: DaySelectorProps) {
  if (days.length === 0) return null
  return (
    <nav aria-label="Program days" className="day-selector">
      <ul>
        {days.map((day) => {
          const selected = day.id === selectedDayId
          return (
            <li key={day.id}>
              <button
                type="button"
                aria-pressed={selected}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(day.id)}
              >
                {day.name}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
