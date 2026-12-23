import { expect, test } from 'vitest'
import {
  addNote,
  addPattern,
  addTrack,
  createProject,
  duplicateTrack,
  getPart,
  hitLevel,
  moveTrack,
  pastePart,
  setHit,
} from './project'
import { MAX_TRACKS } from './types'

function setup() {
  let p = addPattern(createProject())
  const [a, b] = p.patterns.map((x) => x.id)
  const [drums, bass] = p.tracks.map((t) => t.id)
  p = setHit(p, a, drums, 'kick', 0, 3)
  p = setHit(p, a, drums, 'snare', 4, 2)
  p = addNote(p, a, bass, { step: 2, lengthSteps: 4, pitch: 40, velocity: 0.45 })
  return { p, a, b, drums, bass }
}

test('a drum part copied from one pattern can be pasted into another', () => {
  const { p, a, b, drums } = setup()
  const q = pastePart(p, b, drums, getPart(p, a, drums)!)
  expect(hitLevel(q.patterns[1], drums, 'kick', 0)).toBe(3)
  expect(hitLevel(q.patterns[1], drums, 'snare', 4)).toBe(2)
  // The copy is independent of the original.
  const r = setHit(q, b, drums, 'kick', 0, 0)
  expect(hitLevel(r.patterns[0], drums, 'kick', 0)).toBe(3)
})

test('a synth part is pasted with fresh note ids and replaces what was there', () => {
  const { p, a, b, bass } = setup()
  let q = addNote(p, b, bass, { step: 0, lengthSteps: 1, pitch: 60, velocity: 0.8 })
  q = pastePart(q, b, bass, getPart(p, a, bass)!)
  const pasted = q.patterns[1].notes[bass]
  expect(pasted).toHaveLength(1)
  expect(pasted[0]).toMatchObject({ step: 2, lengthSteps: 4, pitch: 40, velocity: 0.45 })
  expect(pasted[0].id).not.toBe(p.patterns[0].notes[bass][0].id)
})

test('a part can be pasted onto another track of the same kind, but not the other kind', () => {
  const { p, a, drums, bass } = setup()
  const q = addTrack(p, 'synth', 'lead')
  const lead = q.tracks[2].id
  expect(pastePart(q, a, lead, getPart(q, a, bass)!).patterns[0].notes[lead]).toHaveLength(1)
  expect(pastePart(q, a, drums, getPart(q, a, bass)!)).toBe(q)
  expect(pastePart(q, a, bass, getPart(q, a, drums)!)).toBe(q)
})

test('getPart of an unknown track or pattern is null; an empty part pastes as empty', () => {
  const { p, a, b, drums } = setup()
  expect(getPart(p, 'nope', drums)).toBeNull()
  expect(getPart(p, a, 'nope')).toBeNull()
  const q = pastePart(p, a, drums, getPart(p, b, drums)!)
  expect(hitLevel(q.patterns[0], drums, 'kick', 0)).toBe(0)
})

test('duplicating a track copies its sound and everything it plays, right after it', () => {
  const { p, a, drums, bass } = setup()
  const q = duplicateTrack(p, drums)
  expect(q.tracks.map((t) => t.name)).toEqual(['Drums', 'Drums copy', 'Bass'])
  const copy = q.tracks[1]
  expect(copy.id).not.toBe(drums)
  expect(copy.preset).toBe(p.tracks[0].preset)
  expect(hitLevel(q.patterns[0], copy.id, 'kick', 0)).toBe(3)
  const r = duplicateTrack(p, bass)
  const bassCopy = r.tracks[2]
  expect(r.patterns[0].notes[bassCopy.id][0]).toMatchObject({ step: 2, pitch: 40 })
  expect(r.patterns[0].notes[bassCopy.id][0].id).not.toBe(p.patterns[0].notes[bass][0].id)
  expect(bassCopy.params).toEqual(p.tracks[1].params)
  expect(bassCopy.params).not.toBe(p.tracks[1].params)
  expect(a).toBeTruthy()
})

test('duplicating is refused at the track limit and for unknown tracks', () => {
  let { p } = setup()
  while (p.tracks.length < MAX_TRACKS) p = addTrack(p, 'synth', 'lead')
  expect(duplicateTrack(p, p.tracks[0].id)).toBe(p)
  expect(duplicateTrack(createProject(), 'nope').tracks).toHaveLength(2)
})

test('a track moves up and down the list and stops at the ends', () => {
  const { p, drums, bass } = setup()
  const q = moveTrack(p, drums, 1)
  expect(q.tracks.map((t) => t.id)).toEqual([bass, drums])
  expect(moveTrack(q, drums, 1)).toBe(q)
  expect(moveTrack(p, drums, -1)).toBe(p)
  expect(moveTrack(q, drums, -1).tracks.map((t) => t.id)).toEqual([drums, bass])
})
