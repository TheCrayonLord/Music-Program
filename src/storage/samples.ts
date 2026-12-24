import { openStore } from './db'

const SAMPLE_STORE = 'samples'
const openDb = () => openStore('beat-maker-samples', SAMPLE_STORE)
/** Unused samples younger than this are left alone by the sweep. */
const SWEEP_MIN_AGE_MS = 24 * 60 * 60 * 1000

/** An imported audio file, kept as the bytes the person chose. */
export interface StoredSample {
  id: string
  name: string
  /** MIME type of the file, if the browser knew it. */
  type: string
  bytes: ArrayBuffer
  /** When it was stored (ms since 1970). */
  addedAt?: number
}

function isStoredSample(v: unknown): v is StoredSample {
  if (typeof v !== 'object' || v === null) return false
  const s = v as Record<string, unknown>
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    typeof s.type === 'string' &&
    // Not `instanceof`: bytes read back from storage can belong to another realm.
    Object.prototype.toString.call(s.bytes) === '[object ArrayBuffer]'
  )
}

/** Rejects when the device cannot store the sample. */
export async function saveSample(sample: StoredSample): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAMPLE_STORE, 'readwrite')
      tx.objectStore(SAMPLE_STORE).put({ ...sample, addedAt: sample.addedAt ?? Date.now() })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('Storage error'))
      tx.onabort = () => reject(tx.error ?? new Error('Storage error'))
    })
  } finally {
    db.close()
  }
}

/** Null when the sample is not on this device or storage is not working. */
export async function loadSample(id: string): Promise<StoredSample | null> {
  try {
    const db = await openDb()
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(SAMPLE_STORE, 'readonly')
        const request = tx.objectStore(SAMPLE_STORE).get(id)
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(tx.error ?? new Error('Storage error'))
        tx.onabort = () => reject(tx.error ?? new Error('Storage error'))
      })
      return isStoredSample(value) ? value : null
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

/**
 * Deletes stored samples that are not in `used`, and returns how many. Recently stored ones
 * are kept: they may belong to a project another tab has not saved yet, or to an edit that
 * can still be undone.
 */
export async function sweepSamples(used: ReadonlySet<string>): Promise<number> {
  const db = await openDb()
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(SAMPLE_STORE, 'readwrite')
      const store = tx.objectStore(SAMPLE_STORE)
      const cutoff = Date.now() - SWEEP_MIN_AGE_MS
      let removed = 0
      const walk = store.openCursor()
      walk.onsuccess = () => {
        const cursor = walk.result
        if (!cursor) return
        const value = cursor.value as { id?: unknown; addedAt?: unknown }
        const old = typeof value.addedAt !== 'number' || value.addedAt < cutoff
        if (old && !(typeof value.id === 'string' && used.has(value.id))) {
          cursor.delete()
          removed++
        }
        cursor.continue()
      }
      tx.oncomplete = () => resolve(removed)
      tx.onerror = () => reject(tx.error ?? new Error('Storage error'))
      tx.onabort = () => reject(tx.error ?? new Error('Storage error'))
    })
  } finally {
    db.close()
  }
}
