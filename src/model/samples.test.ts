import { expect, test } from 'vitest'
import {
  createProject,
  duplicateTrack,
  isProject,
  projectSampleIds,
  sanitizeProject,
  setTrackSample,
  setVoiceSample,
} from './project'

const ref = { id: 'sample-1', name: 'My kick' }

test('a drum sound can be replaced by an imported sample and put back', () => {
  const p = createProject()
  const drums = p.tracks[0].id
  const q = setVoiceSample(p, drums, 'kick', ref)
  expect(q.tracks[0].samples).toEqual({ kick: ref })
  expect(projectSampleIds(q)).toEqual(['sample-1'])
  const r = setVoiceSample(q, drums, 'kick', null)
  expect(r.tracks[0].samples?.kick).toBeUndefined()
  expect(projectSampleIds(r)).toEqual([])
  expect(setVoiceSample(p, drums, 'kick', null)).toBe(p)
  expect(setVoiceSample(q, drums, 'kick', { ...ref })).toBe(q)
})

test('samples are refused on synth tracks, unknown sounds and with bad references', () => {
  const p = createProject()
  expect(setVoiceSample(p, p.tracks[1].id, 'kick', ref)).toBe(p)
  expect(setVoiceSample(p, p.tracks[0].id, 'cowbell' as 'kick', ref)).toBe(p)
  expect(setVoiceSample(p, p.tracks[0].id, 'kick', { id: '', name: 'x' })).toBe(p)
  expect(setVoiceSample(p, p.tracks[0].id, 'kick', { id: 'constructor', name: 'x' })).toBe(p)
  const long = setVoiceSample(p, p.tracks[0].id, 'kick', { id: 'a', name: 'n'.repeat(500) })
  expect(long.tracks[0].samples!.kick!.name.length).toBeLessThanOrEqual(60)
})

test('each sample id is listed once across tracks; duplicating a track keeps its samples', () => {
  let p = createProject()
  const drums = p.tracks[0].id
  p = setVoiceSample(p, drums, 'kick', ref)
  p = setVoiceSample(p, drums, 'snare', { id: 'sample-2', name: 'Snare' })
  p = duplicateTrack(p, drums)
  expect(p.tracks[1].samples).toEqual(p.tracks[0].samples)
  expect(projectSampleIds(p).sort()).toEqual(['sample-1', 'sample-2'])
})

test('sample references survive save and load; malformed ones are rejected', () => {
  const p = setVoiceSample(createProject(), createProject().tracks[0].id, 'kick', ref)
  const q = setVoiceSample(createProject(), '', 'kick', ref)
  expect(q.tracks[0].samples).toBeUndefined()
  const base = createProject()
  const withSample = setVoiceSample(base, base.tracks[0].id, 'kick', ref)
  const stored = JSON.parse(JSON.stringify(withSample))
  expect(isProject(stored)).toBe(true)
  stored.tracks[0].samples.kick = 'sample-1'
  expect(isProject(stored)).toBe(false)
  expect(p).toBeTruthy()
})

test('restoring keeps only samples that came in the file, under their new ids', () => {
  const base = createProject()
  let p = setVoiceSample(base, base.tracks[0].id, 'kick', ref)
  p = setVoiceSample(p, base.tracks[0].id, 'snare', { id: 'missing', name: 'Gone' })
  const restored = sanitizeProject(JSON.parse(JSON.stringify(p)), new Map([['sample-1', 'new-1']]))
  expect(restored.tracks[0].samples).toEqual({ kick: { id: 'new-1', name: 'My kick' } })
  expect(sanitizeProject(JSON.parse(JSON.stringify(p))).tracks[0].samples ?? {}).toEqual({})
})

test('only sounds a drum track can actually play count as used', () => {
  const base = createProject()
  const p = setVoiceSample(base, base.tracks[0].id, 'kick', ref)
  const odd = JSON.parse(JSON.stringify(p))
  odd.tracks[0].samples.cowbell = { id: 'stray', name: 'x' }
  odd.tracks[1].samples = { kick: { id: 'on-synth', name: 'x' } }
  expect(projectSampleIds(odd)).toEqual(['sample-1'])
  odd.tracks[0].samples.kick.name = 'n'.repeat(5000)
  expect(isProject(odd)).toBe(false)
})

// --- a sound file as a playable instrument ---

test('a synth track can play an imported sound instead of its built-in one', () => {
  const p = createProject()
  const bass = p.tracks[1].id
  const q = setTrackSample(p, bass, { id: 'voice', name: 'My voice' })
  expect(q.tracks[1].sample).toEqual({ id: 'voice', name: 'My voice', root: 60 })
  expect(projectSampleIds(q)).toEqual(['voice'])
  expect(setTrackSample(q, bass, { id: 'voice', name: 'My voice', root: 60 })).toBe(q)
  const tuned = setTrackSample(q, bass, { id: 'voice', name: 'My voice', root: 48 })
  expect(tuned.tracks[1].sample?.root).toBe(48)
  expect(setTrackSample(q, bass, { id: 'voice', name: 'x', root: 500 }).tracks[1].sample?.root).toBe(96)
  const back = setTrackSample(q, bass, null)
  expect(back.tracks[1].sample).toBeUndefined()
  expect(setTrackSample(p, bass, null)).toBe(p)
  // Drum tracks take sounds per drum, not one for the whole track.
  expect(setTrackSample(p, p.tracks[0].id, { id: 'voice', name: 'x' })).toBe(p)
})

test('an instrument sample survives save, load, duplicate and restore under a new id', () => {
  const base = createProject()
  const p = setTrackSample(base, base.tracks[1].id, { id: 'voice', name: 'My voice', root: 52 })
  const stored = JSON.parse(JSON.stringify(p))
  expect(isProject(stored)).toBe(true)
  expect(duplicateTrack(p, base.tracks[1].id).tracks[2].sample).toEqual(p.tracks[1].sample)
  const restored = sanitizeProject(stored, new Map([['voice', 'fresh']]))
  expect(restored.tracks[1].sample).toEqual({ id: 'fresh', name: 'My voice', root: 52 })
  expect(sanitizeProject(stored).tracks[1].sample).toBeUndefined()
  stored.tracks[1].sample.root = 'C'
  expect(isProject(stored)).toBe(false)
})
