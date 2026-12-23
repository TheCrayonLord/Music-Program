import { audibleTrackIds, hitLevel, voiceLevel } from './project'
import { DRUM_VOICES, STRENGTH_VELOCITY } from './types'
import type { DrumVoice, Project } from './types'

export type Trigger =
  | { trackId: string; kind: 'drum'; voice: DrumVoice; velocity: number }
  | { trackId: string; kind: 'note'; pitch: number; velocity: number; lengthSteps: number }

/** Everything that starts sounding on one step of one pattern, in track order. */
export function stepTriggers(p: Project, patternId: string, step: number): Trigger[] {
  const pattern = p.patterns.find((pat) => pat.id === patternId)
  if (!pattern || !Number.isInteger(step) || step < 0 || step >= pattern.lengthSteps) return []
  const audible = audibleTrackIds(p)
  const out: Trigger[] = []
  for (const track of p.tracks) {
    if (!audible.has(track.id)) continue
    if (track.kind === 'drums') {
      const hits = pattern.drumHits[track.id]
      if (!hits) continue
      for (const voice of DRUM_VOICES) {
        const level = hitLevel(pattern, track.id, voice, step)
        const mix = voiceLevel(track, voice)
        // A sound turned all the way down is skipped rather than triggered silently.
        if (level !== 0 && mix > 0) {
          out.push({
            trackId: track.id,
            kind: 'drum',
            voice,
            velocity: STRENGTH_VELOCITY[level] * mix,
          })
        }
      }
    } else {
      for (const note of pattern.notes[track.id] ?? []) {
        if (note.step !== step) continue
        out.push({
          trackId: track.id,
          kind: 'note',
          pitch: note.pitch,
          velocity: note.velocity,
          lengthSteps: Math.max(1, Math.min(note.lengthSteps, pattern.lengthSteps - step)),
        })
      }
    }
  }
  return out
}

function arrangedLengths(p: Project): { patternId: string; length: number }[] {
  const byId = new Map(p.patterns.map((pat) => [pat.id, pat.lengthSteps]))
  return p.arrangement
    .filter((id) => byId.has(id))
    .map((id) => ({ patternId: id, length: byId.get(id)! }))
}

export function songLengthSteps(p: Project): number {
  return arrangedLengths(p).reduce((sum, e) => sum + e.length, 0)
}

/** The running step count at which a block of the song begins; 0 for a block that does not exist. */
export function songStartStep(p: Project, index: number): number {
  const entries = arrangedLengths(p)
  if (!Number.isInteger(index) || index <= 0 || index >= entries.length) return 0
  return entries.slice(0, index).reduce((sum, e) => sum + e.length, 0)
}

/** Where a running step count falls in the arrangement; wraps around at the end of the song. */
export function songPosition(
  p: Project,
  globalStep: number,
): { index: number; patternId: string; step: number } {
  const entries = arrangedLengths(p)
  const total = entries.reduce((sum, e) => sum + e.length, 0)
  if (total === 0) return { index: 0, patternId: p.patterns[0]?.id ?? '', step: 0 }
  let rest = ((Math.floor(globalStep) % total) + total) % total
  for (let index = 0; index < entries.length; index++) {
    if (rest < entries[index].length) {
      return { index, patternId: entries[index].patternId, step: rest }
    }
    rest -= entries[index].length
  }
  return { index: 0, patternId: entries[0].patternId, step: 0 }
}

/** Length of one sixteenth note. */
export function stepSeconds(bpm: number): number {
  return 60 / bpm / 4
}

/** Start time of a step from the top of its pattern; odd steps are pushed late by swing. */
export function stepOffsetSeconds(step: number, bpm: number, swing: number): number {
  const s = stepSeconds(bpm)
  return step * s + (step % 2 === 1 ? swing * s : 0)
}
