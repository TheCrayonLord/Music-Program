import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createEngine } from './audio/engine'
import { createProject } from './model/project'
import type { Project } from './model/types'
import { createStore } from './state/store'
import { initialProject, tidySamples } from './startup'
import { saveProject, setLastProjectId } from './storage/db'
import { App } from './ui/App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import './ui/styles.css'

/** Storage that never answers must not leave a blank page. */
async function initialProjectOrFresh(): Promise<Project> {
  const giveUp = new Promise<Project>((resolve) => setTimeout(() => resolve(createProject()), 3000))
  return Promise.race([initialProject().catch(() => createProject()), giveUp])
}

async function boot() {
  // iPhone: play through the speaker even when the silent switch is on, like any music app.
  const audioSession = (navigator as { audioSession?: { type: string } }).audioSession
  if (audioSession) {
    try {
      audioSession.type = 'playback'
    } catch {
      // Older Safari: the silent switch still applies.
    }
  }

  const store = createStore(await initialProjectOrFresh(), saveProject)
  const engine = createEngine(() => store.getState().project)
  // Housekeeping, once the app is up: free imported sounds nothing uses any more.
  setTimeout(() => void tidySamples(), 5000)

  let openId = store.getState().project.id
  let askedToPersist = false
  setLastProjectId(openId)
  store.subscribe(() => {
    if (!askedToPersist && store.getState().canUndo) {
      // Once there is real work, ask the browser not to clear this site's storage when it
      // tidies up (Safari does so for sites left unused for a while).
      askedToPersist = true
      void navigator.storage?.persist?.().catch(() => {})
    }
    const id = store.getState().project.id
    if (id !== openId) {
      openId = id
      setLastProjectId(id)
    }
  })

  // Closing or backgrounding the tab must not lose the last half second of edits.
  const saveNow = () => void store.flush()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow()
  })
  window.addEventListener('pagehide', saveNow)

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary reload={() => window.location.reload()}>
        <App store={store} engine={engine} />
      </ErrorBoundary>
    </StrictMode>,
  )
}

void boot()
