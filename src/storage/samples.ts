import { SAMPLE_STORE, openDb } from './db'

/** An imported audio file, kept as the bytes the person chose. */
export interface StoredSample {
  id: string
  name: string
  /** MIME type of the file, if the browser knew it. */
  type: string
  bytes: ArrayBuffer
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
      tx.objectStore(SAMPLE_STORE).put(sample)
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
