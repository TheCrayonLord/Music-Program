import { isProject, newId } from '../model/project'
import type { Project } from '../model/types'

const FORMAT = 'beat-maker'
/** Far larger than any real project; stops a wrong file from being read into memory. */
export const MAX_BACKUP_BYTES = 5_000_000

/** A file holding one project, for keeping somewhere safe or moving to another device. */
export function projectToFile(p: Project): File {
  const base = p.name.trim().replace(/[^A-Za-z0-9 _-]/g, '_') || 'Untitled'
  const text = JSON.stringify({ format: FORMAT, version: 1, project: p })
  return new File([text], `${base}.beatmaker.json`, { type: 'application/json' })
}

/**
 * Reads a backup file's text. The result is always a new project (new id), so restoring never
 * overwrites anything already on the device. Null when the text is not a valid project.
 */
export function projectFromText(text: string): Project | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const candidate =
    typeof data === 'object' && data !== null && 'project' in data
      ? (data as { project: unknown }).project
      : data
  if (!isProject(candidate)) return null
  return { ...candidate, id: newId(), updatedAt: Date.now() }
}
