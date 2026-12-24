import { PITCH_MAX, PITCH_MIN } from './types'
import type { MusicalKey, ScaleName } from './types'

/** Semitones above the root for each scale. */
export const SCALES: Record<ScaleName, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  pentatonicMajor: [0, 2, 4, 7, 9],
  pentatonicMinor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
}

export const SCALE_NAMES = Object.keys(SCALES) as ScaleName[]

export function isKey(v: unknown): v is MusicalKey {
  if (typeof v !== 'object' || v === null) return false
  const k = v as Record<string, unknown>
  return (
    typeof k.root === 'number' &&
    Number.isInteger(k.root) &&
    k.root >= 0 &&
    k.root <= 11 &&
    typeof k.scale === 'string' &&
    Object.hasOwn(SCALES, k.scale)
  )
}

/** Whether a pitch is one of the key's notes. With no key, every pitch is. */
export function inScale(pitch: number, key: MusicalKey | null | undefined): boolean {
  if (!key) return true
  return SCALES[key.scale].includes((((pitch - key.root) % 12) + 12) % 12)
}

/** The nearest pitch that is in the key and on the roll; the lower one when two are as near. */
export function snapToScale(pitch: number, key: MusicalKey | null | undefined): number {
  if (!key) return pitch
  for (let d = 0; d < 12; d++) {
    for (const candidate of [pitch - d, pitch + d]) {
      if (candidate >= PITCH_MIN && candidate <= PITCH_MAX && inScale(candidate, key)) {
        return candidate
      }
    }
  }
  return pitch
}

/**
 * The three-note chord of the key that starts on a pitch: that note and every other note of
 * the key above it. Notes above the top of the roll are left out.
 */
export function chordPitches(pitch: number, key: MusicalKey): number[] {
  const out = [snapToScale(pitch, key)]
  let next = out[0]
  for (let i = 0; i < 2; i++) {
    let passed = 0
    while (passed < 2) {
      next++
      if (next > PITCH_MAX) return out
      if (inScale(next, key)) passed++
    }
    out.push(next)
  }
  return out
}
