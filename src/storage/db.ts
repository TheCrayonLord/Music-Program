import { isProject } from '../model/project'
import type { Project } from '../model/types'

const DB_NAME = 'beat-maker'
const STORE = 'projects'
const LAST_KEY = 'beat-maker:last'

export interface ProjectSummary {
  id: string
  name: string
  updatedAt: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser has no storage available'))
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, 1)
    } catch (err) {
      reject(err)
      return
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open storage'))
    request.onblocked = () => reject(new Error('Storage is busy in another tab'))
  })
}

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

export async function loadProject(id: string): Promise<Project | null> {
  try {
    const value: unknown = await run('readonly', (s) => s.get(id))
    return isProject(value) ? value : null
  } catch {
    return null
  }
}

/** Rejects when the device cannot store the project (no storage, quota, private mode). */
export async function saveProject(p: Project): Promise<void> {
  await run('readwrite', (s) => s.put(p))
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
