import { expect, test } from 'vitest'
import {
  createProject,
  duplicateTrack,
  isProject,
  sanitizeProject,
  setTrackSample,
  setVoiceSample,
  trimSample,
} from './project'

const setup = () => {
  let p = createProject()
  const drums = p.tracks[0].id
  const bass = p.tracks[1].id
  p = setVoiceSample(p, drums, 'kick', { id: 'k', name: 'Kick' })
  p = setTrackSample(p, bass, { id: 'v', name: 'Voice' })
  return { p, drums, bass }
}

test('a drum sound can be trimmed and reversed; untouched settings are not stored', () => {
  const { p, drums } = setup()
  const q = trimSample(p, drums, 'kick', { start: 0.25, end: 0.75 })
  expect(q.tracks[0].samples!.kick).toEqual({ id: 'k', name: 'Kick', start: 0.25, end: 0.75 })
  const r = trimSample(q, drums, 'kick', { reverse: true, start: 0, end: 1 })
  expect(r.tracks[0].samples!.kick).toEqual({ id: 'k', name: 'Kick', reverse: true })
  expect(trimSample(r, drums, 'kick', { reverse: false }).tracks[0].samples!.kick).toEqual({
    id: 'k',
    name: 'Kick',
  })
  expect(trimSample(p, drums, 'kick', { start: 0 })).toBe(p)
  expect(trimSample(p, drums, 'snare', { start: 0.5 })).toBe(p) // nothing imported there
})

test('the kept part never shrinks to nothing and stays inside the sound', () => {
  const { p, drums } = setup()
  const q = trimSample(p, drums, 'kick', { start: 0.9, end: 0.2 })
  const { start, end } = q.tracks[0].samples!.kick!
  expect(end! - start!).toBeGreaterThanOrEqual(0.01)
  expect(trimSample(p, drums, 'kick', { start: -4 })).toBe(p)
  expect(trimSample(p, drums, 'kick', { end: 7 })).toBe(p)
  expect(trimSample(p, drums, 'kick', { start: NaN })).toBe(p)
  // Moving the start past the end pushes against it rather than crossing.
  const a = trimSample(p, drums, 'kick', { end: 0.5 })
  expect(trimSample(a, drums, 'kick', { start: 0.8 }).tracks[0].samples!.kick!.start).toBeCloseTo(0.49)
})

test('the sound of an instrument track is edited the same way and keeps its note', () => {
  const { p, bass } = setup()
  const q = trimSample(p, bass, 'instrument', { start: 0.1, reverse: true })
  expect(q.tracks[1].sample).toEqual({ id: 'v', name: 'Voice', root: 60, start: 0.1, reverse: true })
})

test('trims survive save, restore and duplicating; nonsense is refused', () => {
  const { p, drums, bass } = setup()
  let q = trimSample(p, drums, 'kick', { start: 0.2, reverse: true })
  q = trimSample(q, bass, 'instrument', { end: 0.6 })
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  const back = sanitizeProject(stored, new Map([['k', 'k2'], ['v', 'v2']]))
  expect(back.tracks[0].samples!.kick).toEqual({ id: 'k2', name: 'Kick', start: 0.2, reverse: true })
  expect(back.tracks[1].sample).toMatchObject({ id: 'v2', end: 0.6 })
  expect(duplicateTrack(q, drums).tracks[1].samples!.kick).toMatchObject({ start: 0.2 })
  stored.tracks[0].samples.kick.start = 'soon'
  expect(isProject(stored)).toBe(false)
  const wild = JSON.parse(JSON.stringify(q))
  wild.tracks[0].samples.kick.start = 5
  expect(sanitizeProject(wild, new Map([['k', 'k'], ['v', 'v']])).tracks[0].samples!.kick!.start).toBeLessThan(1)
})
