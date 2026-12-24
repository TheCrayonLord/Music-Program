import { addNote, createProject, setHit } from './project'
import { STRENGTH_VELOCITY } from './types'
import type { DrumVoice, Project, Strength } from './types'

/** A short beat for the very first launch, so the app opens with something to hear and change. */
export function createDemoProject(): Project {
  let p: Project = { ...createProject('Demo beat'), bpm: 96, swing: 0.12 }
  const pattern = p.patterns[0].id
  const [drums, bass] = p.tracks.map((t) => t.id)

  const hits: [DrumVoice, number, Strength][] = [
    ['kick', 0, 3],
    ['kick', 7, 1],
    ['kick', 8, 2],
    ['kick', 10, 2],
    ['snare', 4, 2],
    ['snare', 12, 3],
    ['openHat', 14, 2],
    ...[0, 2, 4, 6, 8, 10, 12].map((s): [DrumVoice, number, Strength] => [
      'closedHat',
      s,
      s % 4 === 0 ? 2 : 1,
    ]),
  ]
  for (const [voice, step, level] of hits) p = setHit(p, pattern, drums, voice, step, level)

  // C2, C2, D#2, G1
  const notes: [step: number, length: number, pitch: number, strength: Strength][] = [
    [0, 3, 36, 2],
    [6, 2, 36, 1],
    [8, 3, 39, 2],
    [12, 4, 31, 2],
  ]
  for (const [step, lengthSteps, pitch, strength] of notes) {
    p = addNote(p, pattern, bass, { step, lengthSteps, pitch, velocity: STRENGTH_VELOCITY[strength] })
  }
  return p
}
