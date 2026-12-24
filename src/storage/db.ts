import { isProject, projectSampleIds } from '../model/project'
import type { Project } from '../model/types'

const DB_NAME = 'beat-maker'
const STORE = 'projects'
const LAST_KEY = 'beat-maker:last'

export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
}

/**
 * Opens (creating if needed) a database with one object store keyed by `id`. Each kind of data
 * has its own database at version 1: raising a version would lock out a tab that is still
 * running an older copy of the app.
 */
export function openStore(name: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser has no storage available'))
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(name, 1)
    } catch (err) {
      reject(err)
      return
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(store)) {
        request.result.createObjectStore(store, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open storage'))
    request.onblocked = () => reject(new Error('Storage is busy in another tab'))
  })
}

const openDb = () => openStore(DB_NAME, STORE)

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error ?? new Error('Storage error'))
      tx.onabort = () => reject(tx.error ?? new Error('Storage error'))
    })
  } finally {
    db.close()
  }
}

/** Saved projects, newest first. Unreadable entries are left out; no storage means none. */
export async function listProjects(): Promise<ProjectSummary[]> {
  let all: unknown[]
  try {
    all = await run('readonly', (s) => s.getAll())
  } catch {
    return []
  }
  return all
    .filter(isProject)
    .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

/**
 * The id of every imported sound that any stored project uses. Null when storage could not be
 * read, which must not be mistaken for "none are used".
 */
export async function storedSampleIds(): Promise<Set<string> | null> {
  let all: unknown[]
  try {
    all = await run('readonly', (s) => s.getAll())
  } catch {
    return null
  }
  const ids = new Set<string>()
  for (const p of all) if (isProject(p)) for (const id of projectSampleIds(p)) ids.add(id)
  return ids
}

export async function loadProject(id: string): Promise<Project | null> {
  try {
    const value: unknown = await run('readonly', (s) => s.get(id))
    return isProject(value) ? value : null
  } catch {
    return null
  }
}

export const CONFLICT_MESSAGE = 'This project was changed in another tab or window.'

/**
 * Stores a project. Rejects when the device cannot store it (no storage, quota, private mode).
 *
 * `expectedUpdatedAt` is the version the caller believes is stored. If something else has
 * saved a different version since (the same project open in another tab), the save is refused
 * with CONFLICT_MESSAGE rather than silently erasing that work. The check and the write share
 * one transaction, so two tabs cannot both pass it.
 */
export async function saveProject(p: Project, expectedUpdatedAt?: number): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      let conflict = false
      const existing = store.get(p.id)
      existing.onsuccess = () => {
        const stored: unknown = existing.result
        if (
          expectedUpdatedAt !== undefined &&
          isProject(stored) &&
          stored.updatedAt !== expectedUpdatedAt
        ) {
          conflict = true
          tx.abort()
          return
        }
        store.put(p)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Storage error'))
      tx.onabort = () =>
        reject(conflict ? new Error(CONFLICT_MESSAGE) : (tx.error ?? new Error('Storage error')))
    })
  } finally {
    db.close()
  }
}

export async function deleteProject(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id))
}

export function getLastProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_KEY)
  } catch {
    return null
  }
}

export function setLastProjectId(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id)
  } catch {
    // Remembering the last project is a convenience; ignore storage refusals.
  }
}
