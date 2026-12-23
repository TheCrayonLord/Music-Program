import { expect, test } from 'vitest'
import { createProject, isProject } from './project'

test('new project has a drum track, a bass track, one 16-step pattern in the arrangement', () => {
  const p = createProject()
  expect(p.version).toBe(1)
  expect(p.bpm).toBe(120)
  expect(p.swing).toBe(0)
  expect(p.tracks.map((t) => [t.kind, t.preset])).toEqual([
    ['drums', 'clean'],
    ['synth', 'bass'],
  ])
  expect(p.patterns).toHaveLength(1)
  expect(p.patterns[0].lengthSteps).toBe(16)
  expect(p.arrangement).toEqual([p.patterns[0].id])
  expect(p.name).toBe('Untitled')
})

test('isProject accepts a new project and rejects junk', () => {
  expect(isProject(createProject())).toBe(true)
  for (const bad of [null, {}, { version: 2 }, { ...createProject(), tracks: 'x' }]) {
    expect(isProject(bad)).toBe(false)
  }
})

test('isProject rejects saved data the app could not safely play', () => {
  const good = createProject()
  const drums = good.tracks[0]
  const bass = good.tracks[1]
  const pat = good.patterns[0]
  const withTrack = (t: unknown) => ({ ...good, tracks: [t] })
  const withPattern = (x: unknown) => ({ ...good, patterns: [x] })
  const hits = Array.from({ length: 64 }, () => false)
  const bad: unknown[] = [
    { ...good, bpm: 0 },
    { ...good, bpm: 1000 },
    { ...good, swing: NaN },
    { ...good, updatedAt: 'now' },
    { ...good, arrangement: [] },
    { ...good, arrangement: ['missing'] },
    { ...good, tracks: [...Array(9)].map(() => drums) },
    withTrack({ ...drums, preset: 'bass' }),
    withTrack({ ...drums, preset: 'zzz' }),
    withTrack({ ...drums, mute: 'no' }),
    withTrack({ ...drums, volume: NaN }),
    withTrack({ ...drums, reverbSend: undefined }),
    withTrack({ ...bass, params: {} }),
    withTrack({ ...bass, params: { ...bass.params, wave: 'noise' } }),
    withTrack({ ...bass, params: { ...bass.params, cutoff: NaN } }),
    withPattern({ ...pat, notes: { t: 'x' } }),
    withPattern({ ...pat, notes: { t: [{ id: 'n', step: 0, lengthSteps: NaN, pitch: 60, velocity: 1 }] } }),
    withPattern({ ...pat, drumHits: { t: 5 } }),
    withPattern({ ...pat, drumHits: { t: { kick: [true] } } }),
    withPattern({ ...pat, drumHits: { t: { kick: 'x' } } }),
  ]
  bad.forEach((b, i) => expect(isProject(b), `case ${i}`).toBe(false))
  const ok = withPattern({
    ...pat,
    drumHits: { [drums.id]: { kick: hits } },
    notes: { [bass.id]: [{ id: 'n', step: 0, lengthSteps: 2, pitch: 60, velocity: 1 }] },
  })
  expect(isProject({ ...ok, tracks: good.tracks })).toBe(true)
})

test('ids are generated even where crypto.randomUUID is unavailable', async () => {
  const { newId } = await import('./project')
  const original = crypto.randomUUID
  // Plain-http pages (a dev server opened from a phone) have no randomUUID.
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
  try {
    const a = newId()
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(newId()).not.toBe(a)
  } finally {
    Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
  }
})
