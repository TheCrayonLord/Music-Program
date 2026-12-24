import { isProject, newId, projectSampleIds, sanitizeProject } from '../model/project'
import type { Project } from '../model/types'
import type { StoredSample } from './samples'

const FORMAT = 'beat-maker'
/** Far larger than any real project; stops a wrong file from being read into memory. */
export const MAX_BACKUP_BYTES = 64_000_000
/** The most imported audio one backup may carry; as base64 it stays under MAX_BACKUP_BYTES. */
export const MAX_BACKUP_SAMPLE_BYTES = 45_000_000
/**
 * Per sample, as stored in the file (base64 is a third larger than the audio). Large enough
 * for the longest take or audio file an audio track accepts.
 */
const MAX_SAMPLE_CHARS = 54_000_000

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ''
  // In chunks: one huge argument list would overflow the stack.
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function fromBase64(text: string): ArrayBuffer | null {
  try {
    const binary = atob(text)
    const view = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) view[i] = binary.charCodeAt(i)
    return view.buffer
  } catch {
    return null
  }
}

/**
 * A file holding one project, for keeping somewhere safe or moving to another device.
 * `samples` is the audio of the imported sounds the project uses; without it those sounds
 * would be missing wherever the file is restored.
 */
export function projectToFile(p: Project, samples: StoredSample[] = []): File {
  const base = p.name.trim().replace(/[^A-Za-z0-9 _-]/g, '_') || 'Untitled'
  const text = JSON.stringify({
    format: FORMAT,
    version: 1,
    project: p,
    samples: samples.map((s) => ({ id: s.id, name: s.name, type: s.type, data: toBase64(s.bytes) })),
  })
  return new File([text], `${base}.beatmaker.json`, { type: 'application/json' })
}

export interface Backup {
  project: Project
  /** Audio to store before opening the project, already under the ids the project uses. */
  samples: StoredSample[]
  /** How many sounds the project used whose audio was not in the file. */
  missing: number
}

/**
 * Reads a backup file's text. The result is always a new project, rebuilt under new ids, so
 * restoring never overwrites anything on the device and a hand-edited file cannot smuggle in
 * values the app would not have made. Null when the text is not a valid project.
 */
export function backupFromText(text: string): Backup | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const wrapped = typeof data === 'object' && data !== null && 'project' in data
  const candidate = wrapped ? (data as { project: unknown }).project : data
  if (!isProject(candidate)) return null

  const wanted = new Set(projectSampleIds(candidate))
  const listed = wrapped ? (data as { samples?: unknown }).samples : undefined
  const samples: StoredSample[] = []
  const ids = new Map<string, string>()
  for (const entry of Array.isArray(listed) ? listed : []) {
    if (typeof entry !== 'object' || entry === null) continue
    const { id, name, type, data: encoded } = entry as Record<string, unknown>
    if (typeof id !== 'string' || !wanted.has(id) || ids.has(id)) continue
    if (typeof encoded !== 'string' || encoded.length > MAX_SAMPLE_CHARS) continue
    const bytes = fromBase64(encoded)
    if (!bytes || bytes.byteLength === 0) continue
    const fresh = newId()
    ids.set(id, fresh)
    samples.push({
      id: fresh,
      name: typeof name === 'string' ? name.slice(0, 60) : 'Sample',
      type: typeof type === 'string' ? type.slice(0, 100) : '',
      bytes,
    })
  }

  const project = sanitizeProject(candidate, ids)
  // Belt and braces: whatever comes out must be loadable again.
  return isProject(project) ? { project, samples, missing: wanted.size - ids.size } : null
}

/** The project in a backup file, without its sample audio. */
export function projectFromText(text: string): Project | null {
  return backupFromText(text)?.project ?? null
}
