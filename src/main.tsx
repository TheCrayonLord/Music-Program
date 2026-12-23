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

async function boot() {
  const store = createStore(await initialProject(), saveProject)
  const engine = createEngine(() => store.getState().project)

  let openId = store.getState().project.id
  setLastProjectId(openId)
  store.subscribe(() => {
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
