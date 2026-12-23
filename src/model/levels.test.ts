import { expect, test } from 'vitest'
import {
  createProject,
  duplicateTrack,
  isProject,
  sanitizeProject,
  setHit,
  setMasterVolume,
  setVoiceLevel,
  voiceLevel,
} from './project'
import { stepTriggers } from './timeline'

function withKickAndHat() {
  let p = createProject()
  const pat = p.patterns[0].id
  const drums = p.tracks[0].id
  p = setHit(p, pat, drums, 'kick', 0, 2)
  p = setHit(p, pat, drums, 'closedHat', 0, 2)
  return { p, pat, drums }
}

test('each drum sound has its own level, full by default', () => {
  const { p, pat, drums } = withKickAndHat()
  expect(voiceLevel(p.tracks[0], 'closedHat')).toBe(1)
  const q = setVoiceLevel(p, drums, 'closedHat', 0.5)
  expect(voiceLevel(q.tracks[0], 'closedHat')).toBe(0.5)
  expect(voiceLevel(q.tracks[0], 'kick')).toBe(1)
  const [kick, hat] = stepTriggers(q, pat, 0)
  expect(kick.velocity).toBe(0.8)
  expect(hat.velocity).toBeCloseTo(0.4)
})

test('a drum sound turned all the way down does not play', () => {
  const { p, pat, drums } = withKickAndHat()
  const q = setVoiceLevel(p, drums, 'closedHat', 0)
  expect(stepTriggers(q, pat, 0).map((t) => t.kind === 'drum' && t.voice)).toEqual(['kick'])
})

test('levels are clamped, and bad input changes nothing', () => {
  const { p, drums } = withKickAndHat()
  expect(voiceLevel(setVoiceLevel(p, drums, 'kick', 7).tracks[0], 'kick')).toBe(1)
  expect(voiceLevel(setVoiceLevel(p, drums, 'kick', -1).tracks[0], 'kick')).toBe(0)
  expect(setVoiceLevel(p, drums, 'kick', NaN)).toBe(p)
  expect(setVoiceLevel(p, drums, 'kick', 1)).toBe(p)
  expect(setVoiceLevel(p, p.tracks[1].id, 'kick', 0.5)).toBe(p)
  expect(setVoiceLevel(p, drums, 'cowbell' as 'kick', 0.5)).toBe(p)
})

test('master volume is full by default, clamps, and ignores bad input', () => {
  const p = createProject()
  expect(p.masterVolume ?? 1).toBe(1)
  expect(setMasterVolume(p, 0.5).masterVolume).toBe(0.5)
  expect(setMasterVolume(p, 9).masterVolume ?? 1).toBe(1)
  expect(setMasterVolume(p, -3).masterVolume).toBe(0)
  expect(setMasterVolume(p, NaN)).toBe(p)
  expect(setMasterVolume(p, 1)).toBe(p)
})

test('projects without these settings still load; with them they survive save, restore and duplicate', () => {
  const { p, drums } = withKickAndHat()
  expect(isProject(JSON.parse(JSON.stringify(p)))).toBe(true)
  const q = setMasterVolume(setVoiceLevel(p, drums, 'closedHat', 0.3), 0.6)
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  const restored = sanitizeProject(stored)
  expect(restored.masterVolume).toBe(0.6)
  expect(voiceLevel(restored.tracks[0], 'closedHat')).toBe(0.3)
  expect(voiceLevel(duplicateTrack(q, drums).tracks[1], 'closedHat')).toBe(0.3)
})

test('malformed levels are rejected on load and tamed on restore', () => {
  const { p } = withKickAndHat()
  const a = JSON.parse(JSON.stringify(p))
  a.masterVolume = 'loud'
  expect(isProject(a)).toBe(false)
  const b = JSON.parse(JSON.stringify(p))
  b.tracks[0].voiceLevels = { kick: 'x' }
  expect(isProject(b)).toBe(false)
  const c = JSON.parse(JSON.stringify(p))
  c.tracks[0].voiceLevels = { kick: 50, cowbell: 0.5 }
  c.masterVolume = 50
  const tamed = sanitizeProject(c)
  expect(tamed.masterVolume).toBe(1)
  expect(tamed.tracks[0].voiceLevels).toEqual({ kick: 1 })
})
