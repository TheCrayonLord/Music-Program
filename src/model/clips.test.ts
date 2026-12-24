import { expect, test } from 'vitest'
import {
  addClip,
  addTrack,
  createProject,
  duplicateTrack,
  isProject,
  moveClip,
  projectSampleIds,
  removeClip,
  sanitizeProject,
  toggleHit,
  trimClip,
  updateTrack,
} from './project'
import { stepTriggers } from './timeline'
import { MAX_CLIPS } from './types'

const setup = () => {
  const p = addTrack(createProject(), 'audio', 'audio')
  return { p, audio: p.tracks[2].id }
}

test('an audio track is added like any other and starts empty', () => {
  const { p } = setup()
  expect(p.tracks[2]).toMatchObject({ kind: 'audio', preset: 'audio', name: 'Audio', params: null })
  expect(p.tracks[2].clips ?? []).toEqual([])
  // Kits and synth sounds do not apply to it.
  expect(updateTrack(p, p.tracks[2].id, { preset: '808' })).toBe(p)
  const plain = createProject()
  expect(addTrack(plain, 'audio', 'bass')).toBe(plain)
})

test('clips are added at a step of the song, moved, nudged and removed', () => {
  const { p, audio } = setup()
  const q = addClip(p, audio, { id: 's1', name: 'Take 1' }, 16)
  const clip = q.tracks[2].clips![0]
  expect(clip).toMatchObject({ sample: { id: 's1', name: 'Take 1' }, startStep: 16 })
  expect(clip.id).toBeTruthy()
  expect(moveClip(q, audio, clip.id, { startStep: 20 }).tracks[2].clips![0].startStep).toBe(20)
  expect(moveClip(q, audio, clip.id, { startStep: -5 }).tracks[2].clips![0].startStep).toBe(0)
  expect(moveClip(q, audio, clip.id, { startStep: 16 })).toBe(q)
  const nudged = moveClip(q, audio, clip.id, { nudge: 0.03 })
  expect(nudged.tracks[2].clips![0].nudge).toBe(0.03)
  expect(moveClip(nudged, audio, clip.id, { nudge: 9 }).tracks[2].clips![0].nudge).toBe(1)
  expect(moveClip(nudged, audio, clip.id, { nudge: 0 }).tracks[2].clips![0].nudge).toBeUndefined()
  expect(moveClip(q, audio, clip.id, { nudge: NaN })).toBe(q)
  expect(removeClip(q, audio, clip.id).tracks[2].clips).toEqual([])
  expect(removeClip(q, audio, 'nope')).toBe(q)
})

test('clips only go on audio tracks, and there is a limit to how many', () => {
  const { p, audio } = setup()
  expect(addClip(p, p.tracks[0].id, { id: 's', name: 'S' }, 0)).toBe(p)
  expect(addClip(p, audio, { id: 's', name: 'S' }, NaN)).toBe(p)
  let q = p
  for (let i = 0; i < MAX_CLIPS + 3; i++) q = addClip(q, audio, { id: `s${i}`, name: 'S' }, i)
  expect(q.tracks[2].clips).toHaveLength(MAX_CLIPS)
})

test('a clip can be trimmed and reversed like any imported sound', () => {
  const { p, audio } = setup()
  const q = addClip(p, audio, { id: 's1', name: 'Take' }, 0)
  const id = q.tracks[2].clips![0].id
  const r = trimClip(q, audio, id, { start: 0.2, reverse: true })
  expect(r.tracks[2].clips![0].sample).toEqual({ id: 's1', name: 'Take', start: 0.2, reverse: true })
  expect(trimClip(q, audio, id, { start: 0 })).toBe(q)
})

test('the audio of clips counts as used, and clips survive save, restore and duplicating', () => {
  const { p, audio } = setup()
  let q = addClip(p, audio, { id: 's1', name: 'Take' }, 8)
  q = moveClip(q, audio, q.tracks[2].clips![0].id, { nudge: -0.02 })
  expect(projectSampleIds(q)).toEqual(['s1'])
  const stored = JSON.parse(JSON.stringify(q))
  expect(isProject(stored)).toBe(true)
  const back = sanitizeProject(stored, new Map([['s1', 'n1']]))
  expect(back.tracks[2].clips![0]).toMatchObject({ sample: { id: 'n1' }, startStep: 8, nudge: -0.02 })
  expect(back.tracks[2].clips![0].id).not.toBe(q.tracks[2].clips![0].id)
  // A clip whose audio did not come along is dropped.
  expect(sanitizeProject(stored, new Map()).tracks[2].clips ?? []).toEqual([])
  const dup = duplicateTrack(q, audio)
  expect(dup.tracks[3].clips![0]).toMatchObject({ sample: { id: 's1' }, startStep: 8 })
  expect(dup.tracks[3].clips![0].id).not.toBe(q.tracks[2].clips![0].id)
  stored.tracks[2].clips[0].startStep = 'soon'
  expect(isProject(stored)).toBe(false)
})

test('older projects without audio tracks still load, and audio tracks add nothing to a step', () => {
  const { p, audio } = setup()
  expect(isProject(JSON.parse(JSON.stringify(createProject())))).toBe(true)
  const q = toggleHit(addClip(p, audio, { id: 's', name: 'S' }, 0), p.patterns[0].id, p.tracks[0].id, 'kick', 0)
  expect(stepTriggers(q, q.patterns[0].id, 0)).toHaveLength(1)
  // Drum and note edits do nothing on an audio track.
  expect(toggleHit(q, q.patterns[0].id, audio, 'kick', 0)).toBe(q)
})
