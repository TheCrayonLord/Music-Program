import { expect, test } from 'vitest'
import { createProject, duplicateTrack, isProject, sanitizeProject, updateTrack } from './project'
import { toneFilter } from './types'

test('pan and tone are centred/off by default, clamp to -1..1, and ignore bad input', () => {
  const p = createProject()
  const id = p.tracks[0].id
  expect(p.tracks[0].pan ?? 0).toBe(0)
  expect(p.tracks[0].tone ?? 0).toBe(0)
  expect(updateTrack(p, id, { pan: -0.5 }).tracks[0].pan).toBe(-0.5)
  expect(updateTrack(p, id, { pan: 9 }).tracks[0].pan).toBe(1)
  expect(updateTrack(p, id, { tone: -9 }).tracks[0].tone).toBe(-1)
  expect(updateTrack(p, id, { pan: NaN })).toBe(p)
  expect(updateTrack(p, id, { pan: 0 })).toBe(p)
  expect(updateTrack(p, id, { tone: 0 })).toBe(p)
})

test('pan and tone survive save, restore and duplicating the track; bad values are refused or tamed', () => {
  const p = createProject()
  const id = p.tracks[0].id
  const q = updateTrack(p, id, { pan: 0.4, tone: -0.3 })
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  expect(sanitizeProject(stored).tracks[0]).toMatchObject({ pan: 0.4, tone: -0.3 })
  expect(duplicateTrack(q, id).tracks[1]).toMatchObject({ pan: 0.4, tone: -0.3 })
  stored.tracks[0].pan = 'left'
  expect(isProject(stored)).toBe(false)
  const wild = JSON.parse(JSON.stringify(q))
  wild.tracks[0].pan = 40
  expect(sanitizeProject(wild).tracks[0].pan).toBe(1)
  expect(isProject(JSON.parse(JSON.stringify(p)))).toBe(true)
})

test('tone maps to a low-pass when turned down and a high-pass when turned up', () => {
  expect(toneFilter(0)).toEqual({ lowpass: 20000, highpass: 10 })
  const dark = toneFilter(-1)
  expect(dark.highpass).toBe(10)
  expect(dark.lowpass).toBeCloseTo(200)
  const thin = toneFilter(1)
  expect(thin.lowpass).toBe(20000)
  expect(thin.highpass).toBeCloseTo(4000)
  expect(toneFilter(-0.5).lowpass).toBeCloseTo(2000)
  expect(toneFilter(NaN)).toEqual({ lowpass: 20000, highpass: 10 })
})

test('pump is a 0 to 1 amount per track that is kept through save, restore and duplicate', () => {
  const p = createProject()
  const id = p.tracks[1].id
  expect(updateTrack(p, id, { pump: 0 })).toBe(p)
  const q = updateTrack(p, id, { pump: 0.6 })
  expect(q.tracks[1].pump).toBe(0.6)
  expect(updateTrack(q, id, { pump: 9 }).tracks[1].pump).toBe(1)
  expect(updateTrack(q, id, { pump: -1 }).tracks[1].pump).toBe(0)
  expect(updateTrack(q, id, { pump: NaN })).toBe(q)
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  expect(sanitizeProject(stored).tracks[1].pump).toBe(0.6)
  expect(duplicateTrack(q, id).tracks[2].pump).toBe(0.6)
  stored.tracks[1].pump = 'lots'
  expect(isProject(stored)).toBe(false)
})
