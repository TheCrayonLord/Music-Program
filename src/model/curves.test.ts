import { expect, test } from 'vitest'
import { automationAt, clearCurve, curveOf, drawCurve, shapeCurve } from './curves'
import {
  createProject,
  duplicatePattern,
  duplicateTrack,
  isProject,
  removeTrack,
  sanitizeProject,
  setEq,
  setPatternLength,
  updateTrack,
} from './project'
import { MAX_STEPS } from './types'

const setup = () => {
  const p = createProject()
  return { p, pat: p.patterns[0].id, drums: p.tracks[0].id, bass: p.tracks[1].id }
}

test('EQ: three bands in decibels, clamped, absent when flat, kept through save and duplicate', () => {
  const { p, bass } = setup()
  expect(setEq(p, bass, 'low', 0)).toBe(p)
  const q = setEq(p, bass, 'low', 6)
  expect(q.tracks[1].eq).toEqual({ low: 6, mid: 0, high: 0 })
  expect(setEq(q, bass, 'high', -40).tracks[1].eq).toEqual({ low: 6, mid: 0, high: -12 })
  expect(setEq(q, bass, 'low', NaN)).toBe(q)
  expect(setEq(q, bass, 'low', 0).tracks[1].eq).toBeUndefined()
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  expect(sanitizeProject(stored).tracks[1].eq).toEqual({ low: 6, mid: 0, high: 0 })
  expect(duplicateTrack(q, bass).tracks[2].eq).toEqual({ low: 6, mid: 0, high: 0 })
  stored.tracks[1].eq = { low: 'lots', mid: 0, high: 0 }
  expect(isProject(stored)).toBe(false)
  const wild = JSON.parse(JSON.stringify(q))
  wild.tracks[1].eq.low = 99
  expect(sanitizeProject(wild).tracks[1].eq!.low).toBe(12)
})

test('a pattern has no curves until one is drawn; the first stroke starts from the track setting', () => {
  const { p, pat, bass } = setup()
  expect(curveOf(p.patterns[0], bass, 'volume')).toBeUndefined()
  const q = drawCurve(p, pat, bass, 'volume', { step: 4, value: 0.5 }, { step: 4, value: 0.5 })
  const curve = curveOf(q.patterns[0], bass, 'volume')!
  expect(curve).toHaveLength(MAX_STEPS)
  expect(curve[4]).toBe(0.5)
  expect(curve[3]).toBe(1) // volume curves start at full
  const toned = updateTrack(p, bass, { tone: -0.4 })
  const r = drawCurve(toned, pat, bass, 'tone', { step: 0, value: 0.2 }, { step: 0, value: 0.2 })
  expect(curveOf(r.patterns[0], bass, 'tone')![1]).toBe(-0.4)
})

test('a stroke fills every step between its ends in a straight line, in either direction', () => {
  const { p, pat, bass } = setup()
  const q = drawCurve(p, pat, bass, 'volume', { step: 8, value: 0 }, { step: 4, value: 1 })
  expect(curveOf(q.patterns[0], bass, 'volume')!.slice(4, 9)).toEqual([1, 0.75, 0.5, 0.25, 0])
})

test('strokes are clamped to the range of what they control and to the pattern', () => {
  const { p, pat, bass } = setup()
  const q = drawCurve(p, pat, bass, 'volume', { step: -3, value: -1 }, { step: 99, value: 7 })
  const curve = curveOf(q.patterns[0], bass, 'volume')!
  expect(curve[0]).toBe(0)
  expect(curve[15]).toBe(1)
  expect(Math.min(...curve)).toBe(0)
  const pan = drawCurve(p, pat, bass, 'pan', { step: 0, value: -5 }, { step: 0, value: -5 })
  expect(curveOf(pan.patterns[0], bass, 'pan')![0]).toBe(-1)
  expect(drawCurve(p, pat, bass, 'pan', { step: 0, value: NaN }, { step: 1, value: 0 })).toBe(p)
  expect(drawCurve(p, 'nope', bass, 'pan', { step: 0, value: 0 }, { step: 1, value: 0 })).toBe(p)
  expect(drawCurve(p, pat, 'nope', 'pan', { step: 0, value: 0 }, { step: 1, value: 0 })).toBe(p)
})

test('redrawing the same values changes nothing', () => {
  const { p, pat, bass } = setup()
  const q = drawCurve(p, pat, bass, 'pan', { step: 2, value: 0.5 }, { step: 2, value: 0.5 })
  expect(drawCurve(q, pat, bass, 'pan', { step: 2, value: 0.5 }, { step: 2, value: 0.5 })).toBe(q)
})

test('ready-made shapes run across the whole pattern; clearing removes the curve entirely', () => {
  const { p, pat, bass } = setup()
  const rise = curveOf(shapeCurve(p, pat, bass, 'volume', 'rise').patterns[0], bass, 'volume')!
  expect(rise[0]).toBe(0)
  expect(rise[15]).toBe(1)
  expect(rise[8]).toBeGreaterThan(rise[7])
  const long = setPatternLength(p, pat, 32)
  const fall = curveOf(shapeCurve(long, pat, bass, 'pan', 'fall').patterns[0], bass, 'pan')!
  expect(fall[0]).toBe(1)
  expect(fall[31]).toBe(-1)
  // Tone rises from dark to fully open, not on into thin.
  const tone = curveOf(shapeCurve(p, pat, bass, 'tone', 'rise').patterns[0], bass, 'tone')!
  expect(tone[0]).toBe(-1)
  expect(tone[15]).toBe(0)
  const q = shapeCurve(p, pat, bass, 'volume', 'rise')
  const cleared = clearCurve(q, pat, bass, 'volume')
  expect(cleared.patterns[0].curves).toBeUndefined()
  expect(clearCurve(p, pat, bass, 'volume')).toBe(p)
})

test('curves follow their pattern and track: duplicated with either, gone with the track', () => {
  const { p, pat, bass } = setup()
  const q = shapeCurve(p, pat, bass, 'volume', 'fall')
  const dupPat = duplicatePattern(q, pat)
  expect(curveOf(dupPat.patterns[1], bass, 'volume')).toEqual(curveOf(q.patterns[0], bass, 'volume'))
  const dupTrack = duplicateTrack(q, bass)
  expect(curveOf(dupTrack.patterns[0], dupTrack.tracks[2].id, 'volume')).toEqual(
    curveOf(q.patterns[0], bass, 'volume'),
  )
  expect(removeTrack(q, bass).patterns[0].curves).toBeUndefined()
})

test('curves are saved and restored; broken ones are refused or tamed', () => {
  const { p, pat, bass } = setup()
  const q = shapeCurve(p, pat, bass, 'pan', 'rise')
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  const back = sanitizeProject(stored)
  expect(curveOf(back.patterns[0], back.tracks[1].id, 'pan')).toEqual(
    curveOf(q.patterns[0], bass, 'pan'),
  )
  const wild = JSON.parse(JSON.stringify(q))
  wild.patterns[0].curves[bass].pan[3] = 50
  wild.patterns[0].curves.ghost = { volume: Array(MAX_STEPS).fill(1) }
  const tamed = sanitizeProject(wild)
  expect(curveOf(tamed.patterns[0], tamed.tracks[1].id, 'pan')![3]).toBe(1)
  expect(Object.keys(tamed.patterns[0].curves!)).toHaveLength(1)
  const bad = JSON.parse(JSON.stringify(q))
  bad.patterns[0].curves[bass].pan = [1, 2]
  expect(isProject(bad)).toBe(false)
  const odd = JSON.parse(JSON.stringify(q))
  odd.patterns[0].curves[bass].wobble = Array(MAX_STEPS).fill(0)
  expect(isProject(odd)).toBe(false)
})

test('automationAt gives each curve value on a step and the one it heads towards', () => {
  const { p, pat, bass } = setup()
  const q = drawCurve(p, pat, bass, 'volume', { step: 0, value: 0 }, { step: 15, value: 1 })
  expect(automationAt(p, pat, 0)).toEqual([])
  const [first] = automationAt(q, pat, 0)
  expect(first).toMatchObject({ trackId: bass, target: 'volume', value: 0 })
  expect(first.next).toBeCloseTo(1 / 15)
  // The last step holds: the jump back to the start belongs to the next time round.
  expect(automationAt(q, pat, 15)[0]).toMatchObject({ value: 1, next: 1 })
  expect(automationAt(q, 'nope', 0)).toEqual([])
})

test('lengthening a pattern carries each curve on at the level it ended on', () => {
  const { p, pat, bass } = setup()
  const q = setPatternLength(shapeCurve(p, pat, bass, 'volume', 'fall'), pat, 32)
  const curve = curveOf(q.patterns[0], bass, 'volume')!
  expect(curve[15]).toBe(0)
  expect(curve[16]).toBe(0)
  expect(curve[63]).toBe(0)
})
