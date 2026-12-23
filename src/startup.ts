import { createDemoProject } from './model/demo'
import { createProject } from './model/project'
import type { Project } from './model/types'
import { getLastProjectId, listProjects, loadProject, saveProject } from './storage/db'

const SEEN_KEY = 'beat-maker:seen'

function seenBefore(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null
  } catch {
    // No way to remember (private mode): never show the demo over and over.
    return true
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // Nothing to do.
  }
}

/**
 * The project the user had open last, else their newest. With nothing saved, the very first
 * launch gets the demo beat and later ones an empty project.
 */
export async function initialProject(): Promise<Project> {
  const lastId = getLastProjectId()
  const last = lastId ? await loadProject(lastId) : null
  if (last) return last
  for (const summary of await listProjects()) {
    const project = await loadProject(summary.id)
    if (project) return project
  }
  if (seenBefore()) return createProject()
  const demo = createDemoProject()
  try {
    // Saved straight away so it is still there after a reload, and only then counted as
    // shown: a launch on which storage is not working must not use the demo up.
    await saveProject(demo)
    markSeen()
  } catch {
    // Storage is not working; the demo is still better than an empty screen.
  }
  return demo
}
