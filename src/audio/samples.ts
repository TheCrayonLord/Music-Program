import * as Tone from 'tone'
import { newId, projectSampleIds } from '../model/project'
import type { Project, SampleRef } from '../model/types'
import { loadSample, saveSample } from '../storage/samples'

/** Drum hits are small; this keeps storage and backups reasonable. */
export const MAX_SAMPLE_BYTES = 3_000_000
export const MAX_SAMPLE_SECONDS = 10
/** Takes and backing tracks for audio tracks may be much longer. */
export const MAX_LONG_BYTES = 40_000_000
export const MAX_LONG_SECONDS = 300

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
  reversed.delete(id)
  peaks.delete(id)
}

/** Pictures of sounds already worked out, by sample id and number of slices. */
const peaks = new Map<string, { count: number; values: number[] }>()

/** Backwards copies of sounds that are played reversed, made when first needed. */
const reversed = new Map<string, AudioBuffer>()

function reversedBuffer(id: string, buffer: AudioBuffer): AudioBuffer {
  let copy = reversed.get(id)
  if (!copy) {
    copy = Tone.getContext().createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const from = buffer.getChannelData(c)
      const to = copy.getChannelData(c)
      for (let i = 0; i < from.length; i++) to[i] = from[from.length - 1 - i]
    }
    reversed.set(id, copy)
  }
  return copy
}

/**
 * What to play for a sample with its trim and reverse applied: the buffer, where in it to
 * start (seconds) and for how long (undefined: to the end). Undefined if it is not loaded.
 */
export function sampleRegion(
  ref: SampleRef,
): { buffer: AudioBuffer; offset: number; duration: number | undefined } | undefined {
  const buffer = cache.get(ref.id)
  if (!buffer) return undefined
  const start = ref.start ?? 0
  const end = ref.end ?? 1
  if (!ref.reverse) {
    return {
      buffer,
      offset: start * buffer.duration,
      duration: end < 1 ? (end - start) * buffer.duration : undefined,
    }
  }
  // Backwards, the kept part sits mirrored: what was the end now comes first.
  return {
    buffer: reversedBuffer(ref.id, buffer),
    offset: (1 - end) * buffer.duration,
    duration: start > 0 ? (end - start) * buffer.duration : undefined,
  }
}

/** The loudest point in each of `count` equal slices of a sound, 0 to 1, for drawing it. */
export function samplePeaks(id: string, count: number): number[] | undefined {
  const buffer = cache.get(id)
  if (!buffer) return undefined
  const known = peaks.get(id)
  if (known && known.count === count) return known.values
  const data = buffer.getChannelData(0)
  const size = data.length / count
  const values = Array.from({ length: count }, (_, slice) => {
    let peak = 0
    const to = Math.min(data.length, Math.floor((slice + 1) * size))
    for (let i = Math.floor(slice * size); i < to; i++) peak = Math.max(peak, Math.abs(data[i]))
    return peak
  })
  peaks.set(id, { count, values })
  return values
}

export function clearSampleCache(): void {
  cache.clear()
  reversed.clear()
  peaks.clear()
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
export async function importSample(file: File, options?: { long?: boolean }): Promise<SampleRef> {
  const long = options?.long === true
  if (file.size > (long ? MAX_LONG_BYTES : MAX_SAMPLE_BYTES)) {
    throw new Error(`"${file.name}" is too large. Use a sound under ${long ? '40' : '3'} MB.`)
  }
  let bytes: ArrayBuffer
  let buffer: AudioBuffer
  try {
    bytes = await file.arrayBuffer()
    buffer = await decode(bytes)
  } catch {
    throw new Error(`Couldn't read "${file.name}" as audio. Try a WAV or MP3 file.`)
  }
  if (buffer.duration > (long ? MAX_LONG_SECONDS : MAX_SAMPLE_SECONDS)) {
    throw new Error(
      `"${file.name}" is longer than ${long ? '5 minutes' : `${MAX_SAMPLE_SECONDS} seconds`}.`,
    )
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
