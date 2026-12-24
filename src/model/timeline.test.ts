import { expect, test } from 'vitest'
import { songStartStep } from './timeline'
import {
  addNote,
  addPattern,
  createProject,
  setArrangement,
  setPatternLength,
  toggleHit,
  updateTrack,
  addTrack,
} from './project'
import {
  songLengthSteps,
  songPosition,
  stepOffsetSeconds,
  stepSeconds,
  stepTriggers,
} from './timeline'

function setup() {
  const p = createProject()
  return { p, pat: p.patterns[0].id, drums: p.tracks[0].id, bass: p.tracks[1].id }
}

test('drum hit and note appear on their step only', () => {
  let { p, pat, drums, bass } = setup()
  p = toggleHit(p, pat, drums, 'kick', 4)
  p = addNote(p, pat, bass, { step: 4, lengthSteps: 2, pitch: 36, velocity: 0.5 })
  expect(stepTriggers(p, pat, 4)).toEqual([
    { trackId: drums, kind: 'drum', voice: 'kick', velocity: 0.8 },
    { trackId: bass, kind: 'note', pitch: 36, velocity: 0.5, lengthSteps: 2 },
  ])
  expect(stepTriggers(p, pat, 5)).toEqual([])
  expect(stepTriggers(p, pat, 3)).toEqual([])
})

test('muted and non-solo tracks produce nothing', () => {
  let { p, pat, drums, bass } = setup()
  p = toggleHit(p, pat, drums, 'kick', 0)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  const muted = updateTrack(p, drums, { mute: true })
  expect(stepTriggers(muted, pat, 0).map((t) => t.trackId)).toEqual([bass])
  const solo = updateTrack(p, drums, { solo: true })
  expect(stepTriggers(solo, pat, 0).map((t) => t.trackId)).toEqual([drums])
})

test('data past the pattern length is silent, and comes back when the pattern grows', () => {
  let { p, pat, drums, bass } = setup()
  p = setPatternLength(p, pat, 64)
  p = toggleHit(p, pat, drums, 'kick', 40)
  p = addNote(p, pat, bass, { step: 20, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  expect(stepTriggers(p, pat, 40)).toHaveLength(1)
  const short = setPatternLength(p, pat, 16)
  expect(stepTriggers(short, pat, 40)).toEqual([])
  expect(stepTriggers(short, pat, 20)).toEqual([])
  const long = setPatternLength(short, pat, 64)
  expect(stepTriggers(long, pat, 40)).toHaveLength(1)
  expect(stepTriggers(long, pat, 20)).toHaveLength(1)
})

test('a note running past the end is cut at the end', () => {
  let { p, pat, bass } = setup()
  p = addNote(p, pat, bass, { step: 14, lengthSteps: 8, pitch: 36, velocity: 0.8 })
  const [t] = stepTriggers(p, pat, 14)
  expect(t).toMatchObject({ kind: 'note', lengthSteps: 2 })
})

test('unknown pattern, negative and fractional steps produce nothing', () => {
  let { p, pat, drums } = setup()
  p = toggleHit(p, pat, drums, 'kick', 0)
  expect(stepTriggers(p, 'nope', 0)).toEqual([])
  expect(stepTriggers(p, pat, -1)).toEqual([])
  expect(stepTriggers(p, pat, 0.5)).toEqual([])
})

test('a removed track with leftover pattern data produces nothing', () => {
  let { p, pat, drums } = setup()
  p = toggleHit(p, pat, drums, 'kick', 0)
  const orphaned = { ...p, tracks: p.tracks.filter((t) => t.id !== drums) }
  expect(stepTriggers(orphaned, pat, 0)).toEqual([])
})

test('song position across mixed lengths and repeats', () => {
  let p = addPattern(createProject())
  const [a, b] = p.patterns.map((x) => x.id)
  p = setPatternLength(p, b, 64)
  p = setArrangement(p, [a, b, a])
  expect(songLengthSteps(p)).toBe(96)
  expect(songPosition(p, 0)).toEqual({ index: 0, patternId: a, step: 0 })
  expect(songPosition(p, 15)).toEqual({ index: 0, patternId: a, step: 15 })
  expect(songPosition(p, 16)).toEqual({ index: 1, patternId: b, step: 0 })
  expect(songPosition(p, 79)).toEqual({ index: 1, patternId: b, step: 63 })
  expect(songPosition(p, 80)).toEqual({ index: 2, patternId: a, step: 0 })
  expect(songPosition(p, 96)).toEqual({ index: 0, patternId: a, step: 0 })
})

test('timing', () => {
  expect(stepSeconds(120)).toBeCloseTo(0.125)
  expect(stepOffsetSeconds(2, 120, 0.5)).toBeCloseTo(0.25)
  expect(stepOffsetSeconds(3, 120, 0.5)).toBeCloseTo(0.4375)
})

test('several tracks trigger together', () => {
  let p = addTrack(createProject(), 'synth', 'lead')
  const pat = p.patterns[0].id
  const [, bass, lead] = p.tracks.map((t) => t.id)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  p = addNote(p, pat, lead, { step: 0, lengthSteps: 1, pitch: 72, velocity: 0.8 })
  expect(stepTriggers(p, pat, 0).map((t) => t.trackId)).toEqual([bass, lead])
})

test('songStartStep is the step count before a block', () => {
  let p = addPattern(createProject())
  const [a, b] = p.patterns.map((x) => x.id)
  p = setPatternLength(p, a, 32)
  p = setArrangement(p, [a, b, a])
  expect(songStartStep(p, 0)).toBe(0)
  expect(songStartStep(p, 1)).toBe(32)
  expect(songStartStep(p, 2)).toBe(48)
  expect(songStartStep(p, 9)).toBe(0)
  expect(songStartStep(p, -1)).toBe(0)
})
