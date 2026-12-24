import { expect, test } from 'vitest'
import { createProject, isProject, sanitizeProject, setKey } from './project'
import { chordPitches, inScale, snapToScale } from './scale'

const cMajor = { root: 0, scale: 'major' } as const
const aMinor = { root: 9, scale: 'minor' } as const

test('a key says which pitches belong to it, in every octave', () => {
  const white = [48, 50, 52, 53, 55, 57, 59, 60]
  expect(white.every((p) => inScale(p, cMajor))).toBe(true)
  expect([49, 51, 54, 56, 58].some((p) => inScale(p, cMajor))).toBe(false)
  // A minor has the same notes as C major.
  expect(white.every((p) => inScale(p, aMinor))).toBe(true)
  expect(inScale(61, { root: 2, scale: 'major' })).toBe(true) // C sharp is in D major
})

test('with no key every pitch belongs and nothing is moved', () => {
  expect(inScale(49, null)).toBe(true)
  expect(snapToScale(49, null)).toBe(49)
})

test('snapping moves a pitch to the nearest note of the key, downwards on a tie', () => {
  expect(snapToScale(60, cMajor)).toBe(60)
  expect(snapToScale(61, cMajor)).toBe(60) // C sharp sits between C and D
  expect(snapToScale(66, { root: 0, scale: 'pentatonicMajor' })).toBe(67) // F sharp is next to G
  expect(snapToScale(65, { root: 0, scale: 'pentatonicMajor' })).toBe(64) // F is next to E
})

test('snapping stays inside the playable range', () => {
  const key = { root: 1, scale: 'pentatonicMajor' } as const
  expect(inScale(snapToScale(24, key), key)).toBe(true)
  expect(snapToScale(24, key)).toBeGreaterThanOrEqual(24)
  expect(snapToScale(95, key)).toBeLessThanOrEqual(95)
})

test('a chord stacks every other note of the key above the one tapped', () => {
  expect(chordPitches(60, cMajor)).toEqual([60, 64, 67]) // C major
  expect(chordPitches(62, cMajor)).toEqual([62, 65, 69]) // D minor
  expect(chordPitches(71, cMajor)).toEqual([71, 74, 77]) // B diminished
  expect(chordPitches(57, aMinor)).toEqual([57, 60, 64]) // A minor
  // Off the key, it is built on the nearest note of the key.
  expect(chordPitches(61, cMajor)).toEqual([60, 64, 67])
  // Notes that would be above the top of the roll are left out.
  expect(chordPitches(93, cMajor)).toEqual([93, 96])
})

test('the key is part of the project: set, cleared, saved and restored', () => {
  const p = createProject()
  expect(p.key).toBeUndefined()
  const q = setKey(p, aMinor)
  expect(q.key).toEqual(aMinor)
  expect(setKey(q, { ...aMinor })).toBe(q)
  expect(setKey(q, null).key).toBeUndefined()
  expect(setKey(p, null)).toBe(p)
  expect(setKey(p, { root: 12, scale: 'major' })).toBe(p)
  expect(setKey(p, { root: 0, scale: 'nope' as 'major' })).toBe(p)
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  expect(sanitizeProject(stored).key).toEqual(aMinor)
  stored.key = { root: 'A', scale: 'minor' }
  expect(isProject(stored)).toBe(false)
})
