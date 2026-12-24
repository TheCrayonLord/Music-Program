import * as Tone from 'tone'
import { newId, projectSampleIds } from '../model/project'
import type { Project, SampleRef } from '../model/types'
import { loadSample, saveSample } from '../storage/samples'

/** Drum hits are small; this keeps storage and backups reasonable. */
export const MAX_SAMPLE_BYTES = 3_000_000
export const MAX_SAMPLE_SECONDS = 10

/**
 * Decoded audio by sample id. An AudioBuffer is not tied to one audio context, so the same
 * buffers serve live playback and offline export.
 */
const cache = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<void>>()
/** Ids that could not be loaded or decoded; not tried again until something new is imported. */
const failed = new Set<string>()

/** True once a sample has been looked for and could not be loaded on this device. */
export function sampleUnavailable(id: string): boolean {
  return failed.has(id)
}

/** The decoded audio for a sample, if it has been loaded. */
export function sampleBuffer(id: string): AudioBuffer | undefined {
  return cache.get(id)
}

export function cacheSample(id: string, buffer: AudioBuffer): void {
  cache.set(id, buffer)
}

export function clearSampleCache(): void {
  cache.clear()
  loading.clear()
  failed.clear()
}

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  // Decoding empties the buffer it is given, so hand it a copy.
  return Tone.getContext().decodeAudioData(bytes.slice(0))
}

/**
 * Loads and decodes every sample the project uses that is not in memory yet. Samples that are
 * missing or unreadable are skipped: those sounds fall back to the built-in drum.
 */
export async function ensureSamples(p: Project): Promise<void> {
  const missing = projectSampleIds(p).filter((id) => !cache.has(id) && !failed.has(id))
  if (missing.length === 0) return
  await Promise.all(
    missing.map((id) => {
      let job = loading.get(id)
      if (!job) {
        job = (async () => {
          try {
            const stored = await loadSample(id)
            if (stored) cache.set(id, await decode(stored.bytes))
          } catch {
            // Unreadable: leave it out.
          } finally {
            if (!cache.has(id)) failed.add(id)
            loading.delete(id)
          }
        })()
        loading.set(id, job)
      }
      return job
    }),
  )
}

/**
 * Takes an audio file the person chose: checks it, stores it on the device and makes it ready
 * to play. Rejects with a message meant to be shown as it is.
 */
export async function importSample(file: File): Promise<SampleRef> {
  if (file.size > MAX_SAMPLE_BYTES) {
    throw new Error(`"${file.name}" is too large. Use a sound under 3 MB.`)
  }
  let bytes: ArrayBuffer
  let buffer: AudioBuffer
  try {
    bytes = await file.arrayBuffer()
    buffer = await decode(bytes)
  } catch {
    throw new Error(`Couldn't read "${file.name}" as audio. Try a WAV or MP3 file.`)
  }
  if (buffer.duration > MAX_SAMPLE_SECONDS) {
    throw new Error(`"${file.name}" is longer than ${MAX_SAMPLE_SECONDS} seconds.`)
  }
  const id = newId()
  const name = file.name.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim().slice(0, 60) || 'Sample'
  try {
    await saveSample({ id, name, type: file.type, bytes })
  } catch {
    throw new Error(`Couldn't save "${file.name}" on this device.`)
  }
  cache.set(id, buffer)
  return { id, name }
}
