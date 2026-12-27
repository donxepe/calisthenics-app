import { useEffect, useRef, useState } from 'react'
import { db } from './data/db'
import type { ProfileRecord } from './data/records'
import { createRepository, type StorageRepository } from './data/repository'
import { seedProgramForProfile } from './domain/seedProgram'
import HistoryView from './views/HistoryView'
import PlanView from './views/PlanView'
import WorkoutView from './views/WorkoutView'

export interface AppProps {
  /** Injected for tests; the real app uses the module-level Dexie db. */
  repository?: StorageRepository
  /** Injected for tests; otherwise the first stored profile is used. */
  profileId?: string
}

const DEFAULT_PROFILE_ID = 'default-profile'

/** Heading id of each view's main heading (task 6.2 focus target). */
const VIEW_HEADING_IDS = {
  workout: 'today-bouts-heading',
  plan: 'plan-heading',
  history: 'history-heading',
} as const

export default function App({ repository, profileId }: AppProps) {
  const [repo] = useState<StorageRepository>(
    () => repository ?? createRepository(db),
  )
  const [activeProfile, setActiveProfile] = useState<ProfileRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'workout' | 'plan' | 'history'>('workout')
  // Active program day (task 4.6), shared between the workout and
  // plan views; `undefined` until the user selects one, so each
  // view defaults to the program's first day. Kept here (not in the
  // views) so unmounting one view when switching does not lose it.
  const [selectedDayId, setSelectedDayId] = useState<string | undefined>(
    undefined,
  )

  // Move keyboard focus to the new view's heading when the view
  // changes (task 6.2): the nav button stays mounted, so focus would
  // otherwise stay on it and neither keyboard nor screen-reader users
  // would be told the content changed. The initial view is not
  // focused — only user-initiated switches move focus.
  const previousView = useRef(view)
  useEffect(() => {
    if (previousView.current === view) return
    previousView.current = view
    document
      .getElementById(VIEW_HEADING_IDS[view])
      ?.focus({ preventScroll: false })
  }, [view])

  useEffect(() => {
    let cancelled = false
    async function loadProfile(): Promise<void> {
      try {
        if (profileId !== undefined) {
          const profile = await repo.getProfile(profileId)
          if (!cancelled) setActiveProfile(profile)
          return
        }
        const profiles = await repo.listProfiles()
        const first = profiles[0]
        if (first !== undefined) {
          if (!cancelled) setActiveProfile(first)
          return
        }
        const created = await repo.saveProfile({
          id: DEFAULT_PROFILE_ID,
          name: 'Default',
        })
        if (!cancelled) setActiveProfile(created)
      } catch {
        if (!cancelled) {
          setError('Could not load the workout. Please reload the app.')
        }
      }
    }
    void loadProfile()
    return () => {
      cancelled = true
    }
  }, [repo, profileId])

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <main id="main-content" tabIndex={-1}>
        <h1>Calisthenics</h1>
        <nav aria-label="Views">
          <button
            type="button"
            aria-current={view === 'workout' ? 'page' : undefined}
            onClick={() => setView('workout')}
          >
            Workout
          </button>{' '}
          <button
            type="button"
            aria-current={view === 'plan' ? 'page' : undefined}
            onClick={() => setView('plan')}
          >
            Plan
          </button>{' '}
          <button
            type="button"
            aria-current={view === 'history' ? 'page' : undefined}
            onClick={() => setView('history')}
          >
            History
          </button>
        </nav>
        {error !== null ? (
          <p role="alert">{error}</p>
        ) : activeProfile === null ? (
          <p>Loading workout…</p>
        ) : view === 'plan' ? (
          <PlanView
            repository={repo}
            profileId={activeProfile.id}
            program={seedProgramForProfile(activeProfile)}
            dayId={selectedDayId}
            onDayChange={setSelectedDayId}
          />
        ) : view === 'history' ? (
          <HistoryView
            repository={repo}
            profileId={activeProfile.id}
            program={seedProgramForProfile(activeProfile)}
          />
        ) : (
          <WorkoutView
            repository={repo}
            profileId={activeProfile.id}
            program={seedProgramForProfile(activeProfile)}
            dayId={selectedDayId}
            onDayChange={setSelectedDayId}
          />
        )}
      </main>
    </>
  )
}
