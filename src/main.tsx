import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createEngine } from './audio/engine'
import { createProject } from './model/project'
import type { Project } from './model/types'
import { createStore } from './state/store'
import {
  getLastProjectId,
  listProjects,
  loadProject,
  saveProject,
  setLastProjectId,
} from './storage/db'
import { App } from './ui/App'
import './ui/styles.css'

/** The project the user had open last, else their newest, else a fresh one. */
async function initialProject(): Promise<Project> {
  const lastId = getLastProjectId()
  const last = lastId ? await loadProject(lastId) : null
  if (last) return last
  for (const summary of await listProjects()) {
    const project = await loadProject(summary.id)
    if (project) return project
  }
  return createProject()
}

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
      <App store={store} engine={engine} />
    </StrictMode>,
  )
}

void boot()
