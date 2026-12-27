import type { LoggedSet } from '../data/records'

/**
 * Working volume for a bout's in-progress sheet.
 *
 * Warm-ups are plan data, never sheet entries, so counting sheet
 * entries counts only working sets: warm-ups cannot inflate volume
 * no matter how many the plan prescribes.
 */
export function countWorkingVolume(entries: readonly LoggedSet[]): number {
  return entries.length
}
