import { MAX_STEPS, PITCH_MAX, PITCH_MIN } from '../model/types'
import type { Note } from '../model/types'

export const ROW_H = 24
export const STEP_W = 32
export { PITCH_MAX, PITCH_MIN }

/** Height of the whole roll: one row per pitch, highest at the top. */
export const ROLL_HEIGHT = (PITCH_MAX - PITCH_MIN + 1) * ROW_H

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export function cellAt(x: number, y: number): { step: number; pitch: number } {
  return {
    step: clamp(Math.floor(x / STEP_W), 0, MAX_STEPS - 1),
    pitch: clamp(PITCH_MAX - Math.floor(y / ROW_H), PITCH_MIN, PITCH_MAX),
  }
}

export function noteRect(n: Note): { x: number; y: number; w: number; h: number } {
  return { x: n.step * STEP_W, y: (PITCH_MAX - n.pitch) * ROW_H, w: n.lengthSteps * STEP_W, h: ROW_H }
}

/**
 * The note under a point, topmost first. `edge` is true on the note's right end (the resize
 * handle): the last 10 px, or the last third of a note too short to spare 10. With `steps`
 * (the pattern length), only the part of a note inside the pattern counts.
 */
export function hitNote(
  notes: Note[],
  x: number,
  y: number,
  steps: number = MAX_STEPS,
): { note: Note; edge: boolean } | null {
  for (let i = notes.length - 1; i >= 0; i--) {
    const r = noteRect(notes[i])
    const w = Math.min(r.w, steps * STEP_W - r.x)
    if (x >= r.x && x < r.x + w && y >= r.y && y < r.y + r.h) {
      return { note: notes[i], edge: x >= r.x + w - Math.min(10, w / 3) }
    }
  }
  return null
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

/** MIDI 48 is C3. */
export function pitchName(pitch: number): string {
  return `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`
}

export function isBlackKey(pitch: number): boolean {
  return NOTE_NAMES[pitch % 12].length > 1
}
