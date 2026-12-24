import { expect, test } from 'vitest'
import {
  clearPatternTrack,
  createProject,
  duplicatePattern,
  hitLevel,
  isProject,
  removeTrack,
  addTrack,
  setHit,
  toggleHit,
} from './project'
import { stepTriggers } from './timeline'

function ids() {
  const p = createProject()
  return { p, pat: p.patterns[0].id, drums: p.tracks[0].id }
}

test('a hit can be soft, normal or loud, and plays at that strength', () => {
  const { p, pat, drums } = ids()
  let q = setHit(p, pat, drums, 'kick', 0, 1)
  q = setHit(q, pat, drums, 'kick', 1, 2)
  q = setHit(q, pat, drums, 'kick', 2, 3)
  expect([0, 1, 2, 3].map((s) => hitLevel(q.patterns[0], drums, 'kick', s))).toEqual([1, 2, 3, 0])
  const v = (s: number) => stepTriggers(q, pat, s)[0].velocity
  expect(v(0)).toBeLessThan(v(1))
  expect(v(1)).toBe(0.8)
  expect(v(2)).toBe(1)
  expect(q.patterns[0].drumHits[drums]!.kick!.slice(0, 4)).toEqual([true, true, true, false])
})

test('level 0 removes the hit; the same level again changes nothing', () => {
  const { p, pat, drums } = ids()
  const q = setHit(p, pat, drums, 'kick', 0, 3)
  expect(setHit(q, pat, drums, 'kick', 0, 3)).toBe(q)
  const r = setHit(q, pat, drums, 'kick', 0, 0)
  expect(hitLevel(r.patterns[0], drums, 'kick', 0)).toBe(0)
  expect(stepTriggers(r, pat, 0)).toEqual([])
  expect(setHit(p, pat, drums, 'kick', 0, 0)).toBe(p)
})

test('toggling a loud hit off and on again gives a normal hit', () => {
  const { p, pat, drums } = ids()
  let q = setHit(p, pat, drums, 'kick', 0, 3)
  q = toggleHit(toggleHit(q, pat, drums, 'kick', 0), pat, drums, 'kick', 0)
  expect(hitLevel(q.patterns[0], drums, 'kick', 0)).toBe(2)
})

test('bad input is refused', () => {
  const { p, pat, drums } = ids()
  const bass = p.tracks[1].id
  expect(setHit(p, pat, bass, 'kick', 0, 3)).toBe(p)
  expect(setHit(p, pat, drums, 'kick', 64, 3)).toBe(p)
  expect(setHit(p, pat, drums, 'kick', 0, 4 as 3)).toBe(p)
  expect(setHit(p, pat, drums, 'cowbell' as 'kick', 0, 3)).toBe(p)
})

test('projects saved before accents existed still load, and play at normal strength', () => {
  const { p, pat, drums } = ids()
  const old = toggleHit(p, pat, drums, 'snare', 4)
  const stored = JSON.parse(JSON.stringify(old))
  for (const pattern of stored.patterns) delete pattern.hitLevels
  expect(isProject(stored)).toBe(true)
  expect(stepTriggers(stored, pat, 4)[0].velocity).toBe(0.8)
})

test('accented projects survive a save and load; malformed strengths are rejected', () => {
  const { p, pat, drums } = ids()
  const q = JSON.parse(JSON.stringify(setHit(p, pat, drums, 'kick', 0, 3)))
  expect(isProject(q)).toBe(true)
  q.patterns[0].hitLevels[drums].kick = 'loud'
  expect(isProject(q)).toBe(false)
})

test('duplicating a pattern keeps strengths; clearing or deleting the track drops them', () => {
  const { p, pat, drums } = ids()
  const q = addTrack(setHit(p, pat, drums, 'kick', 0, 1), 'drums', '808')
  const copy = duplicatePattern(q, pat)
  expect(hitLevel(copy.patterns[1], drums, 'kick', 0)).toBe(1)
  expect(clearPatternTrack(q, pat, drums).patterns[0].hitLevels?.[drums]).toBeUndefined()
  expect(removeTrack(q, drums).patterns[0].hitLevels?.[drums]).toBeUndefined()
})
