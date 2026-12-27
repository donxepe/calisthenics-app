import {
  progressionSeriesForExercise,
  type HistoryBout,
} from '../domain/history'

/**
 * Progression chart (task 5.4).
 *
 * A hand-rolled SVG line chart — the design's fallback for a chart
 * library, chosen so this view adds no dependency and stays testable
 * in jsdom. It is loaded by `HistoryView` through `React.lazy`, so
 * Vite emits it as a separate chunk that only downloads when the
 * history (analytics) view is opened.
 *
 * The chart plots the pure series from `domain/history.ts`
 * (one point per bout, the bout's best set, oldest first), so it
 * recomputes from whatever bouts the view currently holds: deleting
 * a bout or logging a new one changes the trend on the next load,
 * without anything being stored. The same points are also rendered
 * as a text list, so the trend is readable without the SVG.
 */

export interface ProgressionChartProps {
  /** Finished bouts; filtered to `exerciseId` by the series builder. */
  bouts: readonly HistoryBout[]
  exerciseId: string
  /** Display name for the exercise, for headings and labels. */
  exerciseName: string
}

const WIDTH = 640
const HEIGHT = 260
const PAD_LEFT = 48
const PAD_RIGHT = 16
const PAD_TOP = 28
const PAD_BOTTOM = 40

function formatChartDate(completedAt: number): string {
  const date = new Date(completedAt)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

function unitLabel(kind: 'reps' | 'time'): string {
  return kind === 'reps' ? 'reps' : 'sec'
}

export default function ProgressionChart({
  bouts,
  exerciseId,
  exerciseName,
}: ProgressionChartProps) {
  const series = progressionSeriesForExercise(bouts, exerciseId)
  if (series === null || series.points.length < 2) {
    return (
      <p>
        No progression chart yet for {exerciseName}. Log at least two bouts for
        this exercise to see its trend.
      </p>
    )
  }

  const values = series.points.map((point) => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  // Pad the domain so points never sit on the axis; a flat series
  // (all values equal) gets a symmetric window around the value.
  const pad = span === 0 ? 1 : span * 0.1
  const domainMin = min - pad
  const domainMax = max + pad

  const plotWidth = WIDTH - PAD_LEFT - PAD_RIGHT
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM
  const xForIndex = (index: number): number =>
    PAD_LEFT + (index / (series.points.length - 1)) * plotWidth
  const yForValue = (value: number): number =>
    PAD_TOP + ((domainMax - value) / (domainMax - domainMin)) * plotHeight
  const coordinates = series.points.map((point, index) => ({
    x: xForIndex(index),
    y: yForValue(point.value),
  }))
  const polylinePoints = coordinates
    .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ')
  const ticks = [domainMin, (domainMin + domainMax) / 2, domainMax]

  const trendSummary = series.points
    .map((point) => `${point.value} ${unitLabel(series.kind)}`)
    .join(', ')
  const ariaLabel = `${exerciseName} progression over ${series.points.length} bouts: ${trendSummary}`

  return (
    <figure className="progression-chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        role="img"
        aria-label={ariaLabel}
      >
        <line
          x1={PAD_LEFT}
          y1={PAD_TOP}
          x2={PAD_LEFT}
          y2={PAD_TOP + plotHeight}
          stroke="currentColor"
        />
        <line
          x1={PAD_LEFT}
          y1={PAD_TOP + plotHeight}
          x2={PAD_LEFT + plotWidth}
          y2={PAD_TOP + plotHeight}
          stroke="currentColor"
        />
        {ticks.map((tick) => (
          <text
            key={tick}
            x={PAD_LEFT - 6}
            y={yForValue(tick) + 4}
            textAnchor="end"
            fontSize={12}
          >
            {tick.toFixed(span === 0 ? 0 : 1)}
          </text>
        ))}
        <text
          x={PAD_LEFT + plotWidth / 2}
          y={HEIGHT - 8}
          textAnchor="middle"
          fontSize={12}
        >
          Date
        </text>
        <polyline
          points={polylinePoints}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        />
        {series.points.map((point, index) => {
          const coordinate = coordinates[index]
          return coordinate === undefined ? null : (
            <g key={point.boutId}>
              <circle cx={coordinate.x} cy={coordinate.y} r={4}>
                <title>
                  {`${formatChartDate(point.completedAt)}: ${point.value} ${unitLabel(point.kind)}`}
                </title>
              </circle>
              <text
                x={coordinate.x}
                y={coordinate.y - 10}
                textAnchor="middle"
                fontSize={12}
              >
                {point.value}
              </text>
              <text
                x={coordinate.x}
                y={PAD_TOP + plotHeight + 18}
                textAnchor="middle"
                fontSize={12}
              >
                {formatChartDate(point.completedAt)}
              </text>
            </g>
          )
        })}
      </svg>
      <figcaption>
        {exerciseName}: best {unitLabel(series.kind)} per bout, oldest to
        newest.
      </figcaption>
      <ul className="progression-chart-points">
        {series.points.map((point) => (
          <li key={point.boutId}>
            {formatChartDate(point.completedAt)} — {point.value}{' '}
            {unitLabel(point.kind)}
            {point.addedLoad !== undefined
              ? ` · +${point.addedLoad.value} ${point.addedLoad.unit}`
              : ''}
          </li>
        ))}
      </ul>
    </figure>
  )
}
