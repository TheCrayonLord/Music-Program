import { expect, test } from 'vitest'
import { DRUM_KITS, SYNTH_PRESETS } from '../audio/presets'
import { PRESET_LABELS } from '../ui/labels'
import { addTrack, createProject, isProject, sanitizeProject, updateTrack } from './project'
import { DRUM_KITS_LIST, DRUM_VOICES, SYNTH_PRESET_LIST } from './types'

test('there are six drum kits and ten synth sounds, each fully defined and labelled', () => {
  expect(DRUM_KITS_LIST).toHaveLength(6)
  expect(SYNTH_PRESET_LIST).toHaveLength(10)
  for (const kit of DRUM_KITS_LIST) {
    expect(PRESET_LABELS[kit]).toBeTruthy()
    for (const voice of DRUM_VOICES) {
      const v = DRUM_KITS[kit].voices[voice]
      expect(v.decay).toBeGreaterThan(0)
      expect(v.level).toBeGreaterThan(0)
      expect(v.level).toBeLessThanOrEqual(1)
    }
  }
  for (const preset of SYNTH_PRESET_LIST) {
    expect(PRESET_LABELS[preset]).toBeTruthy()
    expect(SYNTH_PRESETS[preset].cutoff).toBeGreaterThan(0)
  }
  expect(new Set(Object.values(PRESET_LABELS)).size).toBe(16)
})

test('every sound can be put on a track, saved, loaded and restored from a file', () => {
  for (const preset of [...DRUM_KITS_LIST, ...SYNTH_PRESET_LIST]) {
    const kind = (DRUM_KITS_LIST as readonly string[]).includes(preset) ? 'drums' : 'synth'
    const p = addTrack(createProject(), kind, preset)
    const track = p.tracks[2]
    expect(track.preset).toBe(preset)
    expect(track.name).toBeTruthy()
    const stored = JSON.parse(JSON.stringify(p))
    expect(isProject(stored)).toBe(true)
    expect(sanitizeProject(stored).tracks[2].params).toEqual(track.params)
  }
})

test('the extra shaping a sound comes with is kept when its knobs are turned', () => {
  const p = addTrack(createProject(), 'synth', 'strings')
  const strings = p.tracks[2]
  expect(strings.params).toMatchObject({ thick: true })
  const q = updateTrack(p, strings.id, { params: { ...strings.params!, cutoff: 1000 } })
  expect(q.tracks[2].params).toMatchObject({ thick: true, cutoff: 1000, sustain: strings.params!.sustain })
})

test('malformed shaping values are refused on load', () => {
  const p = addTrack(createProject(), 'synth', 'bell')
  const a = JSON.parse(JSON.stringify(p))
  a.tracks[2].params.sustain = 'long'
  expect(isProject(a)).toBe(false)
  const b = JSON.parse(JSON.stringify(p))
  b.tracks[2].params.thick = 'yes'
  expect(isProject(b)).toBe(false)
})
