import { createDemoProject } from './model/demo'
import { createProject } from './model/project'
import type { Project } from './model/types'
import { getLastProjectId, listProjects, loadProject } from './storage/db'

const SEEN_KEY = 'beat-maker:seen'

/** True the first time the app is ever opened on this device (as far as we can tell). */
function firstLaunch(): boolean {
  try {
    const seen = localStorage.getItem(SEEN_KEY) !== null
    localStorage.setItem(SEEN_KEY, '1')
    return !seen
  } catch {
    return false
  }
}

/**
 * The project the user had open last, else their newest. With nothing saved, the very first
 * launch gets the demo beat and later ones an empty project.
 */
export async function initialProject(): Promise<Project> {
  const first = firstLaunch()
  const lastId = getLastProjectId()
  const last = lastId ? await loadProject(lastId) : null
  if (last) return last
  for (const summary of await listProjects()) {
    const project = await loadProject(summary.id)
    if (project) return project
  }
  return first ? createDemoProject() : createProject()
}
