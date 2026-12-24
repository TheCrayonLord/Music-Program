import { expect, test } from 'vitest'
import {
  addNote,
  addPattern,
  addTrack,
  audibleTrackIds,
  clearPatternTrack,
  createProject,
  duplicatePattern,
  removeNote,
  removePattern,
  removeTrack,
  renamePattern,
  renameProject,
  setArrangement,
  setBpm,
  setPatternLength,
  setSwing,
  toggleHit,
  updateNote,
  updateTrack,
} from './project'

const ids = (p: ReturnType<typeof createProject>) => ({
  pat: p.patterns[0].id,
  drums: p.tracks[0].id,
  bass: p.tracks[1].id,
})

test('setBpm clamps and ignores NaN', () => {
  const p = createProject()
  expect(setBpm(p, 10).bpm).toBe(40)
  expect(setBpm(p, 999).bpm).toBe(240)
  expect(setBpm(p, 128.6).bpm).toBe(129)
  expect(setBpm(p, NaN)).toBe(p)
})

test('setSwing clamps to 0–0.6', () => {
  const p = createProject()
  expect(setSwing(p, -1).swing).toBe(0)
  expect(setSwing(p, 2).swing).toBe(0.6)
  expect(setSwing(p, 0.3).swing).toBe(0.3)
  expect(setSwing(p, NaN)).toBe(p)
})

test('renameProject trims and falls back to Untitled', () => {
  const p = createProject()
  expect(renameProject(p, '  My Song ').name).toBe('My Song')
  expect(renameProject(p, '   ').name).toBe('Untitled')
})

test('edits do not mutate the input', () => {
  const p = createProject()
  const snap = structuredClone(p)
  const { pat, drums, bass } = ids(p)
  toggleHit(p, pat, drums, 'kick', 0)
  addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  updateTrack(p, drums, { volume: 0.1 })
  addPattern(p)
  expect(p).toEqual(snap)
})

test('toggleHit turns a step on, and twice returns it to off', () => {
  const p = createProject()
  const { pat, drums } = ids(p)
  const on = toggleHit(p, pat, drums, 'kick', 4)
  const hits = on.patterns[0].drumHits[drums].kick!
  expect(hits).toHaveLength(64)
  expect(hits[4]).toBe(true)
  expect(hits.filter(Boolean)).toHaveLength(1)
  const off = toggleHit(on, pat, drums, 'kick', 4)
  expect(off.patterns[0].drumHits[drums].kick![4]).toBe(false)
})

test('toggleHit ignores unknown ids, synth tracks and out-of-range steps', () => {
  const p = createProject()
  const { pat, drums, bass } = ids(p)
  expect(toggleHit(p, 'nope', drums, 'kick', 0)).toBe(p)
  expect(toggleHit(p, pat, 'nope', 'kick', 0)).toBe(p)
  expect(toggleHit(p, pat, bass, 'kick', 0)).toBe(p)
  expect(toggleHit(p, pat, drums, 'kick', 64)).toBe(p)
  expect(toggleHit(p, pat, drums, 'kick', -1)).toBe(p)
})

test('addNote stores a clamped, rounded note with an id', () => {
  const p = createProject()
  const { pat, bass } = ids(p)
  const q = addNote(p, pat, bass, { step: 70.4, lengthSteps: 0, pitch: 200, velocity: 3 })
  const [n] = q.patterns[0].notes[bass]
  expect(n).toMatchObject({ step: 63, lengthSteps: 1, pitch: 96, velocity: 1 })
  expect(typeof n.id).toBe('string')
})

test('addNote on the same step and pitch replaces the existing note', () => {
  let p = createProject()
  const { pat, bass } = ids(p)
  p = addNote(p, pat, bass, { step: 2, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  p = addNote(p, pat, bass, { step: 2, lengthSteps: 4, pitch: 40, velocity: 0.8 })
  expect(p.patterns[0].notes[bass]).toHaveLength(1)
  expect(p.patterns[0].notes[bass][0].lengthSteps).toBe(4)
})

test('addNote ignores drum tracks', () => {
  const p = createProject()
  const { pat, drums } = ids(p)
  expect(addNote(p, pat, drums, { step: 0, lengthSteps: 1, pitch: 40, velocity: 0.8 })).toBe(p)
})

test('updateNote patches and clamps; removeNote deletes', () => {
  let p = createProject()
  const { pat, bass } = ids(p)
  p = addNote(p, pat, bass, { step: 2, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  const id = p.patterns[0].notes[bass][0].id
  p = updateNote(p, pat, bass, id, { step: 5, pitch: 10, lengthSteps: 3 })
  expect(p.patterns[0].notes[bass][0]).toMatchObject({ id, step: 5, pitch: 24, lengthSteps: 3 })
  expect(updateNote(p, pat, bass, 'nope', { step: 1 })).toBe(p)
  p = removeNote(p, pat, bass, id)
  expect(p.patterns[0].notes[bass]).toEqual([])
})

test('addTrack appends a track and stops at 8', () => {
  let p = createProject()
  p = addTrack(p, 'synth', 'lead')
  expect(p.tracks).toHaveLength(3)
  expect(p.tracks[2]).toMatchObject({ kind: 'synth', preset: 'lead', name: 'Lead' })
  expect(p.tracks[2].params).not.toBeNull()
  for (let i = 0; i < 5; i++) p = addTrack(p, 'drums', '808')
  expect(p.tracks).toHaveLength(8)
  expect(addTrack(p, 'drums', '808')).toBe(p)
})

test('addTrack rejects a preset that does not fit the kind', () => {
  const p = createProject()
  expect(addTrack(p, 'drums', 'bass')).toBe(p)
  expect(addTrack(p, 'synth', '808')).toBe(p)
})

test('updateTrack patches and clamps 0–1 fields', () => {
  const p = createProject()
  const { drums } = ids(p)
  const q = updateTrack(p, drums, { volume: 2, reverbSend: -1, delaySend: 0.4, mute: true, name: 'Kit' })
  expect(q.tracks[0]).toMatchObject({ volume: 1, reverbSend: 0, delaySend: 0.4, mute: true, name: 'Kit' })
  expect(updateTrack(p, 'nope', { volume: 0 })).toBe(p)
})

test('mute wins over solo; any solo silences the rest', () => {
  let p = addTrack(createProject(), 'synth', 'lead')
  const [a, b, c] = p.tracks.map((t) => t.id)
  expect(audibleTrackIds(p)).toEqual(new Set([a, b, c]))
  p = updateTrack(p, a, { solo: true })
  expect(audibleTrackIds(p)).toEqual(new Set([a]))
  p = updateTrack(p, a, { mute: true })
  expect(audibleTrackIds(p)).toEqual(new Set())
  p = updateTrack(p, b, { solo: true })
  expect(audibleTrackIds(p)).toEqual(new Set([b]))
})

test('removeTrack drops its pattern data and refuses the last track', () => {
  let p = createProject()
  const { pat, drums, bass } = ids(p)
  p = toggleHit(p, pat, drums, 'kick', 0)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  p = removeTrack(p, drums)
  expect(p.tracks.map((t) => t.id)).toEqual([bass])
  expect(p.patterns[0].drumHits).not.toHaveProperty(drums)
  p = removeTrack(p, bass)
  expect(p.tracks).toHaveLength(1)
})

test('addPattern appends an empty 16-step pattern to the arrangement', () => {
  const p = addPattern(createProject())
  expect(p.patterns).toHaveLength(2)
  expect(p.patterns[1]).toMatchObject({ name: 'Pattern 2', lengthSteps: 16 })
  expect(p.arrangement).toEqual([p.patterns[0].id, p.patterns[1].id])
})

test('duplicatePattern copies the data under a new id', () => {
  let p = createProject()
  const { pat, drums } = ids(p)
  p = toggleHit(p, pat, drums, 'snare', 4)
  p = duplicatePattern(p, pat)
  expect(p.patterns).toHaveLength(2)
  expect(p.patterns[1].id).not.toBe(pat)
  expect(p.patterns[1].drumHits[drums].snare![4]).toBe(true)
  expect(p.arrangement).toEqual([pat, p.patterns[1].id])
  // the copy is independent
  const q = toggleHit(p, p.patterns[1].id, drums, 'snare', 4)
  expect(q.patterns[0].drumHits[drums].snare![4]).toBe(true)
})

test('removePattern drops it from the arrangement and refuses the last one', () => {
  let p = addPattern(createProject())
  const [first, second] = p.patterns.map((x) => x.id)
  p = setArrangement(p, [first, second, first])
  p = removePattern(p, first)
  expect(p.arrangement).toEqual([second])
  expect(removePattern(p, second)).toBe(p)
})

test('removing the only pattern in the arrangement leaves the arrangement non-empty', () => {
  let p = addPattern(createProject())
  const [first, second] = p.patterns.map((x) => x.id)
  p = setArrangement(p, [first])
  p = removePattern(p, first)
  expect(p.arrangement).toEqual([second])
})

test('setPatternLength keeps data beyond the new length', () => {
  let p = createProject()
  const { pat, drums } = ids(p)
  p = setPatternLength(p, pat, 64)
  p = toggleHit(p, pat, drums, 'kick', 40)
  p = setPatternLength(p, pat, 16)
  expect(p.patterns[0].lengthSteps).toBe(16)
  expect(p.patterns[0].drumHits[drums].kick![40]).toBe(true)
})

test('setArrangement drops unknown ids and refuses an empty result', () => {
  const p = addPattern(createProject())
  const [a, b] = p.patterns.map((x) => x.id)
  expect(setArrangement(p, [b, 'nope', a, b]).arrangement).toEqual([b, a, b])
  expect(setArrangement(p, [])).toBe(p)
  expect(setArrangement(p, ['nope'])).toBe(p)
})

test('renamePattern trims and ignores an empty name', () => {
  const p = createProject()
  const { pat } = ids(p)
  expect(renamePattern(p, pat, ' Verse ').patterns[0].name).toBe('Verse')
  expect(renamePattern(p, pat, '  ')).toBe(p)
})

test('clearPatternTrack empties one track in one pattern only', () => {
  let p = createProject()
  const { pat, drums, bass } = ids(p)
  p = toggleHit(p, pat, drums, 'kick', 0)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  const q = clearPatternTrack(p, pat, drums)
  expect(q.patterns[0].drumHits).not.toHaveProperty(drums)
  expect(q.patterns[0].notes[bass]).toHaveLength(1)
  expect(clearPatternTrack(q, pat, drums)).toBe(q)
})

// --- review fixes ---

test('updateTrack keeps sound settings sane', () => {
  const p = createProject()
  const { bass } = ids(p)
  const before = p.tracks[1].params!
  const q = updateTrack(p, bass, {
    params: { wave: 'noise' as never, cutoff: NaN, attack: -1, release: Infinity },
  })
  expect(q.tracks[1].params).toEqual({ ...before, attack: 0.001 })
  const r = updateTrack(p, bass, { params: { wave: 'square', cutoff: 50000, attack: 9, release: 0 } })
  expect(r.tracks[1].params).toEqual({ wave: 'square', cutoff: 10000, attack: 1, release: 0.05 })
})

test('updateTrack ignores undefined keys and returns the same project for a no-op', () => {
  const p = createProject()
  const { drums } = ids(p)
  expect(updateTrack(p, drums, {})).toBe(p)
  expect(updateTrack(p, drums, { name: undefined, mute: undefined })).toBe(p)
  expect(updateTrack(p, drums, { volume: p.tracks[0].volume })).toBe(p)
  expect(updateTrack(p, drums, { preset: 'bass' })).toBe(p)
})

test('notes with non-finite numbers are refused, not moved to step 0', () => {
  let p = createProject()
  const { pat, bass } = ids(p)
  expect(addNote(p, pat, bass, { step: NaN, lengthSteps: 1, pitch: 40, velocity: 0.8 })).toBe(p)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  p = addNote(p, pat, bass, { step: 5, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  const moving = p.patterns[0].notes[bass][1].id
  const q = updateNote(p, pat, bass, moving, { step: NaN })
  expect(q).toBe(p)
  expect(updateNote(p, pat, bass, moving, {})).toBe(p)
})

test('updateNote landing on another note replaces it', () => {
  let p = createProject()
  const { pat, bass } = ids(p)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  p = addNote(p, pat, bass, { step: 5, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  const moving = p.patterns[0].notes[bass][1].id
  p = updateNote(p, pat, bass, moving, { step: 0 })
  expect(p.patterns[0].notes[bass].map((n) => n.id)).toEqual([moving])
})

test('setArrangement with the same list returns the same project', () => {
  const p = createProject()
  expect(setArrangement(p, [...p.arrangement])).toBe(p)
})

test('toggleHit refuses an unknown voice', () => {
  const p = createProject()
  const { pat, drums } = ids(p)
  expect(toggleHit(p, pat, drums, 'cowbell' as never, 0)).toBe(p)
})

test('removeTrack drops notes too, and duplicatePattern gives notes new ids', () => {
  let p = createProject()
  const { pat, drums, bass } = ids(p)
  p = addNote(p, pat, bass, { step: 0, lengthSteps: 1, pitch: 36, velocity: 0.8 })
  const d = duplicatePattern(p, pat)
  expect(d.patterns[1].notes[bass][0].id).not.toBe(d.patterns[0].notes[bass][0].id)
  const r = removeTrack(p, bass)
  expect(r.patterns[0].notes).not.toHaveProperty(bass)
  expect(removeTrack(r, drums)).toBe(r)
})
