import { expect, test } from 'vitest'
import { createDemoProject } from '../model/demo'
import { projectFromText, projectToFile } from './backup'

test('a project written to a file reads back the same, as a new project', async () => {
  const p = createDemoProject()
  const file = projectToFile(p)
  expect(file.name).toBe('Demo beat.beatmaker.json')
  const back = projectFromText(await file.text())!
  expect(back.id).not.toBe(p.id)
  expect(back).toMatchObject({ name: p.name, bpm: p.bpm, swing: p.swing })
  expect(back.tracks.map(({ id: _id, ...t }) => t)).toEqual(p.tracks.map(({ id: _id, ...t }) => t))
})

test('odd characters in the name are kept out of the file name', () => {
  expect(projectToFile({ ...createDemoProject(), name: 'a/b:c?' }).name).toBe('a_b_c_.beatmaker.json')
  expect(projectToFile({ ...createDemoProject(), name: '   ' }).name).toBe('Untitled.beatmaker.json')
})

test('files that are not a project are refused', () => {
  expect(projectFromText('not json')).toBeNull()
  expect(projectFromText('{"hello":1}')).toBeNull()
  expect(projectFromText('null')).toBeNull()
  const broken = JSON.parse(JSON.stringify(createDemoProject()))
  broken.tracks[0].volume = 'loud'
  expect(projectFromText(JSON.stringify({ format: 'beat-maker', project: broken }))).toBeNull()
})

test('a bare project without the wrapper is accepted too', () => {
  const p = createDemoProject()
  expect(projectFromText(JSON.stringify(p))?.name).toBe('Demo beat')
})

// --- review: hostile or sloppy files ---

import { addNote, createProject, isProject, setHit } from '../model/project'
import { stepTriggers } from '../model/timeline'

function fileText(mutate: (raw: any) => void, base = createDemoProject()): string {
  const raw = JSON.parse(JSON.stringify(base))
  mutate(raw)
  return JSON.stringify({ format: 'beat-maker', version: 1, project: raw })
}

test('ids in a restored file are replaced, so odd ones cannot break the app', () => {
  const text = fileText((raw) => {
    const old = raw.tracks[1].id
    raw.tracks[1].id = 'constructor'
    for (const pat of raw.patterns) {
      pat.notes.constructor = pat.notes[old]
      delete pat.notes[old]
    }
  })
  const p = projectFromText(text)
  // Either refused outright or made safe; never passed through as is.
  if (p) {
    expect(p.tracks.every((t) => !(t.id in {}))).toBe(true)
    expect(isProject(JSON.parse(JSON.stringify(p)))).toBe(true)
    expect(() => stepTriggers(p, p.patterns[0].id, 0)).not.toThrow()
  }
})

test('a restored project keeps what it plays under its new ids', () => {
  const demo = createDemoProject()
  const p = projectFromText(fileText(() => {}, demo))!
  expect(p.tracks.map((t) => t.id)).not.toEqual(demo.tracks.map((t) => t.id))
  expect(p.patterns[0].id).not.toBe(demo.patterns[0].id)
  expect(p.arrangement).toEqual([p.patterns[0].id])
  const sound = (q: typeof demo) =>
    Array.from({ length: 16 }, (_, s) =>
      stepTriggers(q, q.patterns[0].id, s).map(({ trackId: _t, ...rest }) => rest),
    )
  expect(sound(p)).toEqual(sound(demo))
})

test('duplicate ids, overlong names and absurd note counts are tamed or refused', () => {
  expect(projectFromText(fileText((raw) => (raw.tracks[1].id = raw.tracks[0].id)))).toBeNull()
  const long = projectFromText(
    fileText((raw) => {
      raw.name = 'n'.repeat(5000)
      raw.tracks[0].name = 't'.repeat(5000)
      raw.patterns[0].name = 'p'.repeat(5000)
    }),
  )!
  expect(long.name.length).toBeLessThanOrEqual(60)
  expect(long.tracks[0].name.length).toBeLessThanOrEqual(40)
  expect(long.patterns[0].name.length).toBeLessThanOrEqual(40)

  let big = createProject()
  const bass = big.tracks[1].id
  big = addNote(big, big.patterns[0].id, bass, { step: 0, lengthSteps: 1, pitch: 40, velocity: 0.8 })
  const many = projectFromText(
    fileText((raw) => {
      const one = raw.patterns[0].notes[bass][0]
      raw.patterns[0].notes[bass] = Array.from({ length: 20000 }, (_, i) => ({ ...one, id: `n${i}` }))
    }, big),
  )!
  expect(many.patterns[0].notes[many.tracks[1].id].length).toBeLessThanOrEqual(1024)
})

test('isProject refuses duplicate track or pattern ids and ids that clash with built-in names', () => {
  const p = setHit(createProject(), createProject().patterns[0].id, 'x', 'kick', 0, 2)
  const raw = () => JSON.parse(JSON.stringify(p))
  const a = raw()
  a.tracks[1].id = a.tracks[0].id
  expect(isProject(a)).toBe(false)
  const b = raw()
  b.tracks[0].id = 'constructor'
  expect(isProject(b)).toBe(false)
  const c = raw()
  c.patterns.push({ ...c.patterns[0] })
  expect(isProject(c)).toBe(false)
  expect(isProject(raw())).toBe(true)
})

// --- imported samples travel with the backup ---

import { setVoiceSample } from '../model/project'
import { backupFromText } from './backup'

function withSample() {
  const base = createProject()
  const p = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'old-id', name: 'My kick' })
  const bytes = new Uint8Array(1000).map((_, i) => (i * 7) % 256).buffer
  return { p, sample: { id: 'old-id', name: 'My kick', type: 'audio/wav', bytes } }
}

test('a backup carries the audio of imported samples, under new ids on restore', async () => {
  const { p, sample } = withSample()
  const back = backupFromText(await projectToFile(p, [sample]).text())!
  expect(back.samples).toHaveLength(1)
  const restored = back.samples[0]
  expect(restored.id).not.toBe('old-id')
  expect(restored).toMatchObject({ name: 'My kick', type: 'audio/wav' })
  expect([...new Uint8Array(restored.bytes)]).toEqual([...new Uint8Array(sample.bytes)])
  expect(back.project.tracks[0].samples).toEqual({ kick: { id: restored.id, name: 'My kick' } })
})

test('a sample whose audio is not in the file is dropped from the project, not left dangling', async () => {
  const { p } = withSample()
  const back = backupFromText(await projectToFile(p, []).text())!
  expect(back.samples).toEqual([])
  expect(back.project.tracks[0].samples ?? {}).toEqual({})
})

test('junk in the samples list is ignored without losing the project', async () => {
  const { p, sample } = withSample()
  const raw = JSON.parse(await projectToFile(p, [sample]).text())
  raw.samples.push({ id: 'x', name: 'bad', type: 'audio/wav', data: '!!!not base64!!!' }, 42, null, {
    id: 5,
  })
  raw.samples.push(...Array.from({ length: 500 }, (_, i) => ({ ...raw.samples[0], id: `extra${i}` })))
  const back = backupFromText(JSON.stringify(raw))!
  expect(back.project.tracks[0].samples?.kick?.name).toBe('My kick')
  // Only samples the project actually uses are kept.
  expect(back.samples).toHaveLength(1)
})

test('a long take in a backup comes back on restore, and missing sounds are counted', async () => {
  const { addClip, addTrack, createProject } = await import('../model/project')
  let p = addTrack(createProject(), 'audio', 'audio')
  p = addClip(p, p.tracks[2].id, { id: 'long', name: 'Vocal' }, 0)
  p = addClip(p, p.tracks[2].id, { id: 'gone', name: 'Lost' }, 16)
  // Five megabytes: far beyond a drum sound, well within a take.
  const bytes = new Uint8Array(5_000_000).fill(7).buffer
  const text = await projectToFile(p, [{ id: 'long', name: 'Vocal', type: 'audio/wav', bytes }]).text()
  const back = backupFromText(text)!
  expect(back.samples).toHaveLength(1)
  expect(back.samples[0].bytes.byteLength).toBe(5_000_000)
  expect(back.project.tracks[2].clips).toHaveLength(1)
  expect(back.missing).toBe(1)
})
