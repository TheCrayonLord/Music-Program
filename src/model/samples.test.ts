import { expect, test } from 'vitest'
import {
  createProject,
  duplicateTrack,
  isProject,
  projectSampleIds,
  sanitizeProject,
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
