import { expect, test, vi } from 'vitest'
import { addNote, createProject } from '../model/project'

const h = vi.hoisted(() => {
  const made: Record<string, any[]> = {}
  const node = (name: string) =>
    class {
      disposed = false
      gain = {
        value: 0,
        rampTo: vi.fn(),
        linearRampTo: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      }
      volume = { value: 0, rampTo: vi.fn() }
      frequency = {
        value: 0,
        rampTo: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      }
      delayTime = { value: 0, rampTo: vi.fn() }
      pan = {
        value: 0,
        rampTo: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      }
      triggerAttackRelease = vi.fn()
      start = vi.fn()
      stop = vi.fn()
      onended: unknown = null
      triggerRelease = vi.fn()
      releaseAll = vi.fn()
      set = vi.fn()
      constructor(...args: unknown[]) {
        ;(this as any).args = args
        ;(made[name] ??= []).push(this)
      }
      connect() {
        return this
      }
      toDestination() {
        return this
      }
      chain() {
        return this
      }
      fan() {
        return this
      }
      dispose() {
        this.disposed = true
        return this
      }
    }
  return { made, node }
})

vi.mock('tone', () => ({
  now: () => 5,
  Gain: h.node('Gain'),
  Filter: h.node('Filter'),
  Limiter: h.node('Limiter'),
  Panner: h.node('Panner'),
  ToneBufferSource: h.node('ToneBufferSource'),
  Convolver: h.node('Convolver'),
  FeedbackDelay: h.node('FeedbackDelay'),
  Distortion: h.node('Distortion'),
  MembraneSynth: h.node('MembraneSynth'),
  NoiseSynth: h.node('NoiseSynth'),
  Synth: h.node('Synth'),
  PolySynth: h.node('PolySynth'),
  getContext: () => ({
    sampleRate: 100,
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  }),
}))

import { buildRig } from './instruments'

test('releaseAll replaces the synth so queued releases and attacks cannot fire later', () => {
  vi.useFakeTimers()
  let p = createProject()
  const bass = p.tracks[1].id
  p = addNote(p, p.patterns[0].id, bass, { step: 0, lengthSteps: 8, pitch: 36, velocity: 0.8 })
  const rig = buildRig(p)
  const note = { trackId: bass, kind: 'note', pitch: 36, velocity: 0.8, lengthSteps: 8 } as const
  rig.trigger(note, 0, 0.125)
  const first = h.made.PolySynth[0]
  expect(first.triggerAttackRelease).toHaveBeenCalledTimes(1)
  rig.releaseAll()
  expect(first.releaseAll).toHaveBeenCalled()
  vi.advanceTimersByTime(60)
  vi.useRealTimers()
  expect(first.disposed).toBe(true)
  rig.trigger(note, 1, 0.125)
  const second = h.made.PolySynth[1]
  expect(second).not.toBe(first)
  expect(second.triggerAttackRelease).toHaveBeenCalledTimes(1)
  expect(first.triggerAttackRelease).toHaveBeenCalledTimes(1)
})

test('master volume scales the output, and follows later changes', async () => {
  const { setMasterVolume } = await import('../model/project')
  h.made.Gain = []
  const p = createProject()
  const rig = buildRig(setMasterVolume(p, 0.5))
  const master = h.made.Gain[0]
  const level = () => master.gain.rampTo.mock.calls.at(-1)?.[0] ?? master.gain.value
  expect(level()).toBeCloseTo(1.4 * 0.25)
  rig.sync(p)
  expect(level()).toBeCloseTo(1.4)
})

test('each track gets a panner and tone filters that follow the project', async () => {
  const { updateTrack } = await import('../model/project')
  h.made.Panner = []
  h.made.Filter = []
  const p = createProject()
  const drums = p.tracks[0].id
  const rig = buildRig(updateTrack(p, drums, { pan: -0.5, tone: -1 }))
  expect(h.made.Panner).toHaveLength(2)
  const pan = h.made.Panner[0].pan
  expect(pan.value).toBe(-0.5)
  const freqs = () => h.made.Filter.map((f: any) => f.frequency.rampTo.mock.calls.at(-1)?.[0] ?? f.frequency.value)
  expect(freqs().some((f: number) => Math.abs(f - 200) < 1)).toBe(true)
  rig.sync(updateTrack(p, drums, { pan: 0.25 }))
  expect(pan.rampTo.mock.calls.at(-1)?.[0]).toBe(0.25)
  expect(freqs().some((f: number) => Math.abs(f - 200) < 1)).toBe(false)
})

test('a drum sound with an imported sample plays the sample; without the audio it falls back', async () => {
  const { setVoiceSample } = await import('../model/project')
  const samples = await import('./samples')
  h.made.ToneBufferSource = []
  h.made.MembraneSynth = []
  const base = createProject()
  const drums = base.tracks[0].id
  const p = setVoiceSample(base, drums, 'kick', { id: 'k1', name: 'Kick' })
  const rig = buildRig(p)
  const kick = { trackId: drums, kind: 'drum', voice: 'kick', velocity: 0.5 } as const
  const synthHits = () => h.made.MembraneSynth.reduce((n: number, m: any) => n + m.triggerAttackRelease.mock.calls.length, 0)

  rig.trigger(kick, 1, 0.125) // audio not loaded yet
  expect(h.made.ToneBufferSource).toHaveLength(0)
  expect(synthHits()).toBe(1)

  samples.cacheSample('k1', { duration: 0.3 } as AudioBuffer)
  rig.trigger(kick, 2, 0.125)
  expect(h.made.ToneBufferSource).toHaveLength(1)
  expect(h.made.ToneBufferSource[0].start).toHaveBeenCalledWith(2, 0, undefined, 0.5)
  expect(synthHits()).toBe(1)

  rig.sync(setVoiceSample(p, drums, 'kick', null))
  rig.trigger(kick, 3, 0.125)
  expect(h.made.ToneBufferSource).toHaveLength(1)
  expect(synthHits()).toBe(2)
  samples.clearSampleCache()
})

test('imported sounds stop with Stop, cut their own tail, and a closed hat chokes a sampled open hat', async () => {
  const { setVoiceSample } = await import('../model/project')
  const samples = await import('./samples')
  h.made.ToneBufferSource = []
  const base = createProject()
  const drums = base.tracks[0].id
  let p = setVoiceSample(base, drums, 'kick', { id: 'k', name: 'Kick' })
  p = setVoiceSample(p, drums, 'openHat', { id: 'o', name: 'Open' })
  samples.cacheSample('k', { duration: 8 } as AudioBuffer)
  samples.cacheSample('o', { duration: 8 } as AudioBuffer)
  const rig = buildRig(p)
  const hit = (voice: 'kick' | 'openHat' | 'closedHat', time: number) =>
    rig.trigger({ trackId: drums, kind: 'drum', voice, velocity: 1 }, time, 0.125)
  const made = () => h.made.ToneBufferSource

  hit('kick', 1)
  hit('kick', 2)
  // The second kick ends the first at the moment it starts.
  expect(made()[0].stop).toHaveBeenCalledWith(2)
  expect(made()[1].stop).not.toHaveBeenCalled()

  hit('openHat', 3)
  hit('closedHat', 4) // built-in closed hat
  expect(made()[2].stop).toHaveBeenCalledWith(4)

  rig.releaseAll()
  expect(made()[1].stop).toHaveBeenCalled()

  // A source that has finished is forgotten, not stopped again.
  hit('kick', 5)
  const finished = made()[3]
  finished.onended()
  hit('kick', 6)
  expect(finished.stop).not.toHaveBeenCalled()
  samples.clearSampleCache()
})

test('out-of-range pan and envelope values in stored data are tamed before they reach the audio', () => {
  h.made.Panner = []
  h.made.PolySynth = []
  const p = createProject()
  p.tracks[1].pan = 7
  p.tracks[1].params = { ...p.tracks[1].params!, sustain: 5, decay: -3 }
  buildRig(p)
  expect(h.made.Panner[1].pan.value).toBe(1)
  const options = h.made.PolySynth[0].args[1]
  expect(options.envelope.sustain).toBe(1)
  expect(options.envelope.decay).toBeGreaterThan(0)
})

test('a synth track with an imported sound plays it at the pitch of each note', async () => {
  const { setTrackSample } = await import('../model/project')
  const samples = await import('./samples')
  h.made.ToneBufferSource = []
  h.made.PolySynth = []
  const base = createProject()
  const bass = base.tracks[1].id
  const p = setTrackSample(base, bass, { id: 'v', name: 'Voice', root: 60 })
  const rig = buildRig(p)
  const note = (pitch: number, time: number) =>
    rig.trigger({ trackId: bass, kind: 'note', pitch, velocity: 0.5, lengthSteps: 4 }, time, 0.125)
  const synthNotes = () =>
    h.made.PolySynth.reduce((n: number, s: any) => n + s.triggerAttackRelease.mock.calls.length, 0)

  note(60, 1) // the audio is not loaded yet: the built-in sound plays
  expect(h.made.ToneBufferSource).toHaveLength(0)
  expect(synthNotes()).toBe(1)

  samples.cacheSample('v', { duration: 2 } as AudioBuffer)
  note(72, 2) // an octave above the note the sound was recorded at
  note(48, 2) // and an octave below, at the same moment: both sound
  const [up, down] = h.made.ToneBufferSource
  expect(up.args[0].playbackRate).toBeCloseTo(2)
  expect(down.args[0].playbackRate).toBeCloseTo(0.5)
  expect(up.start).toHaveBeenCalledWith(2, 0, undefined, expect.any(Number))
  // Held for the length of the note, then faded.
  expect(up.stop.mock.calls[0][0]).toBeCloseTo(2 + 4 * 0.125 * 0.95)
  expect(synthNotes()).toBe(1)

  rig.releaseAll()
  expect(down.stop).toHaveBeenCalledTimes(2)

  rig.sync(setTrackSample(p, bass, null))
  note(60, 5)
  expect(h.made.ToneBufferSource).toHaveLength(2)
  expect(synthNotes()).toBe(2)
  samples.clearSampleCache()
})

test('on each beat a track with pump ducks and swells back; other tracks are left alone', async () => {
  const { updateTrack } = await import('../model/project')
  h.made.Gain = []
  const base = createProject()
  const p = updateTrack(base, base.tracks[1].id, { pump: 0.5 })
  const rig = buildRig(p)
  rig.beat(2, 0.125)
  const ducked = h.made.Gain.filter((g: any) => g.gain.setValueAtTime.mock.calls.length > 0)
  expect(ducked).toHaveLength(1)
  const [level, at] = ducked[0].gain.setValueAtTime.mock.calls[0]
  expect(at).toBe(2)
  expect(level).toBeGreaterThan(0.4)
  expect(level).toBeLessThan(0.7)
  const [back, when] = ducked[0].gain.linearRampToValueAtTime.mock.calls[0]
  expect(back).toBe(1)
  expect(when).toBeGreaterThan(2.3)
  expect(when).toBeLessThan(2.5) // back up before the next beat

  // Turned off again, the next beat does nothing and the level is restored.
  rig.sync(updateTrack(p, base.tracks[1].id, { pump: 0 }))
  ducked[0].gain.setValueAtTime.mockClear()
  rig.beat(3, 0.125)
  expect(ducked[0].gain.setValueAtTime).not.toHaveBeenCalled()
})

test('each track has a three-band EQ that follows the project', async () => {
  const { setEq } = await import('../model/project')
  h.made.Filter = []
  const base = createProject()
  const p = setEq(setEq(base, base.tracks[0].id, 'low', 6), base.tracks[0].id, 'high', -3)
  const rig = buildRig(p)
  const bands = h.made.Filter.filter((f: any) =>
    ['lowshelf', 'peaking', 'highshelf'].includes(f.args[0]?.type),
  )
  // Two tracks, three bands each.
  expect(bands.map((f: any) => f.args[0].type).slice(0, 3)).toEqual(['lowshelf', 'peaking', 'highshelf'])
  expect(bands).toHaveLength(6)
  expect(bands.slice(0, 3).map((f: any) => f.gain.value)).toEqual([6, 0, -3])
  rig.sync(setEq(p, base.tracks[0].id, 'mid', 4))
  // Decibels cross zero, which only a straight-line ramp can do without a jump.
  expect(bands[1].gain.linearRampTo).toHaveBeenLastCalledWith(4, expect.any(Number))
})

test('a volume curve glides a gain of its own from each step to the next', () => {
  h.made.Gain = []
  const p = createProject()
  const bass = p.tracks[1].id
  const rig = buildRig(p)
  rig.automate([{ trackId: bass, target: 'volume', value: 0.5, next: 0.75 }], 2, 0.125)
  const moved = h.made.Gain.filter((g: any) => g.gain.linearRampToValueAtTime.mock.calls.length > 0)
  expect(moved).toHaveLength(1)
  const gain = moved[0].gain
  // The first step of a curve starts on its value at once (squared, like the volume slider)...
  expect(gain.setValueAtTime).toHaveBeenCalledWith(0.25, 2)
  expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.5625, 2.125)
  // ...and later steps reach theirs quickly but without a click.
  gain.setValueAtTime.mockClear()
  rig.automate([{ trackId: bass, target: 'volume', value: 0.2, next: 0.2 }], 2.125, 0.125)
  expect(gain.setValueAtTime).not.toHaveBeenCalled()
  const [value, at] = gain.linearRampToValueAtTime.mock.calls.at(-2)!
  expect(value).toBeCloseTo(0.04)
  expect(at).toBeGreaterThan(2.125)
  expect(at).toBeLessThan(2.14)
})

test('tone and pan curves take over the knob, and hand back when the curve ends or on Stop', async () => {
  const { updateTrack } = await import('../model/project')
  h.made.Panner = []
  h.made.Filter = []
  const base = createProject()
  const bass = base.tracks[1].id
  const p = updateTrack(base, bass, { pan: 0.3 })
  const rig = buildRig(p)
  const panner = h.made.Panner[1]
  const lowpass = h.made.Filter.filter((f: any) => f.args[0]?.type === 'lowpass' && f.args[0]?.Q)[1]
  rig.automate(
    [
      { trackId: bass, target: 'pan', value: -1, next: -0.5 },
      { trackId: bass, target: 'tone', value: -1, next: 0 },
    ],
    1,
    0.125,
  )
  expect(panner.pan.setValueAtTime).toHaveBeenCalledWith(-1, 1)
  expect(panner.pan.linearRampToValueAtTime).toHaveBeenLastCalledWith(-0.5, 1.125)
  expect(lowpass.frequency.setValueAtTime).toHaveBeenCalledWith(200, 1)
  expect(lowpass.frequency.exponentialRampToValueAtTime).toHaveBeenLastCalledWith(20000, 1.125)

  // While a curve is in charge, an unrelated edit must not yank the setting back.
  panner.pan.rampTo.mockClear()
  rig.sync(updateTrack(p, bass, { volume: 0.5 }))
  expect(panner.pan.rampTo).not.toHaveBeenCalled()

  // The next pattern has no pan curve: back to the knob.
  rig.automate([], 1.125, 0.125)
  expect(panner.pan.linearRampToValueAtTime.mock.calls.at(-1)![0]).toBe(0.3)

  rig.automate([{ trackId: bass, target: 'pan', value: 1, next: 1 }], 1.25, 0.125)
  rig.releaseAll()
  // From wherever the curve had it, not from a reset.
  expect(panner.pan.cancelAndHoldAtTime).toHaveBeenCalled()
  expect(panner.pan.linearRampToValueAtTime.mock.calls.at(-1)![0]).toBe(0.3)
})

test('a track rebuilt while its curve plays starts the curve afresh on the new nodes', async () => {
  const { updateTrack } = await import('../model/project')
  h.made.Gain = []
  const p = createProject()
  const drums = p.tracks[0].id
  const rig = buildRig(p)
  const point = { trackId: drums, target: 'volume', value: 0, next: 0 } as const
  rig.automate([point], 1, 0.125)
  const before = h.made.Gain.length
  rig.sync(updateTrack(p, drums, { preset: '808' })) // a new kit means new nodes
  rig.automate([point], 1.125, 0.125)
  const fresh = h.made.Gain.slice(before).filter((g: any) => g.gain.setValueAtTime.mock.calls.length)
  expect(fresh).toHaveLength(1)
  expect(fresh[0].gain.setValueAtTime).toHaveBeenCalledWith(0, 1.125)
})

test('trimmed and reversed imported sounds start from the kept part and stop at its end', async () => {
  const { setTrackSample, setVoiceSample, trimSample } = await import('../model/project')
  const samples = await import('./samples')
  h.made.ToneBufferSource = []
  let p = createProject()
  const drums = p.tracks[0].id
  const bass = p.tracks[1].id
  p = setVoiceSample(p, drums, 'kick', { id: 'tk', name: 'Kick' })
  p = trimSample(p, drums, 'kick', { start: 0.5 })
  p = setTrackSample(p, bass, { id: 'tv', name: 'Voice', root: 60 })
  p = trimSample(p, bass, 'instrument', { start: 0.25, end: 0.5 })
  const data = new Float32Array(8)
  const buffer = { duration: 2, length: 8, sampleRate: 4, numberOfChannels: 1, getChannelData: () => data }
  samples.cacheSample('tk', buffer as unknown as AudioBuffer)
  samples.cacheSample('tv', buffer as unknown as AudioBuffer)
  const rig = buildRig(p)
  rig.trigger({ trackId: drums, kind: 'drum', voice: 'kick', velocity: 0.5 }, 1, 0.125)
  expect(h.made.ToneBufferSource[0].start).toHaveBeenCalledWith(1, 1, undefined, 0.5)
  // An octave up plays twice as fast, so half a second of sound lasts a quarter.
  rig.trigger({ trackId: bass, kind: 'note', pitch: 72, velocity: 0.5, lengthSteps: 16 }, 2, 0.125)
  const note = h.made.ToneBufferSource[1]
  expect(note.start).toHaveBeenCalledWith(2, 0.5, undefined, expect.any(Number))
  expect(note.stop.mock.calls[0][0]).toBeCloseTo(2.25)
})

async function audioRig(sample: Record<string, unknown> = {}, nudge?: number) {
  const { addClip, addTrack, moveClip, trimClip } = await import('../model/project')
  const samples = await import('./samples')
  h.made.ToneBufferSource = []
  let p = addTrack(createProject(), 'audio', 'audio')
  const audio = p.tracks[2].id
  p = addClip(p, audio, { id: 'take', name: 'Take' }, 0)
  const id = p.tracks[2].clips![0].id
  if (Object.keys(sample).length) p = trimClip(p, audio, id, sample)
  if (nudge) p = moveClip(p, audio, id, { nudge })
  const data = new Float32Array(40)
  samples.cacheSample('take', {
    duration: 10, length: 40, sampleRate: 4, numberOfChannels: 1, getChannelData: () => data,
  } as unknown as AudioBuffer)
  return { rig: buildRig(p), audio, clip: p.tracks[2].clips![0], made: () => h.made.ToneBufferSource }
}

test('a clip plays from its start, on its step', async () => {
  const { rig, audio, clip, made } = await audioRig()
  rig.playClip(audio, clip, 5, 0)
  expect(made()).toHaveLength(1)
  expect(made()[0].start).toHaveBeenCalledWith(5, 0, undefined, 1)
})

test('a clip nudged later starts later; nudged earlier, it starts on time but further in', async () => {
  const late = await audioRig({}, 0.2)
  late.rig.playClip(late.audio, late.clip, 5, 0)
  expect(late.made()[0].start).toHaveBeenCalledWith(5.2, 0, undefined, 1)
  const early = await audioRig({}, -0.1)
  early.rig.playClip(early.audio, early.clip, 5, 0)
  const [time, offset] = early.made()[0].start.mock.calls[0]
  expect(time).toBe(5)
  expect(offset).toBeCloseTo(0.1)
})

test('joining a clip part-way plays it from that point, and not at all once it is over', async () => {
  const { rig, audio, clip, made } = await audioRig({ start: 0.5 }) // the last 5 seconds are kept
  rig.playClip(audio, clip, 5, 2)
  const [time, offset, duration] = made()[0].start.mock.calls[0]
  expect(time).toBe(5)
  expect(offset).toBeCloseTo(7)
  expect(duration).toBeUndefined()
  rig.playClip(audio, clip, 9, 6)
  expect(made()).toHaveLength(1)
})

test('stopClips and Stop silence the clips that are playing', async () => {
  const { rig, audio, clip, made } = await audioRig()
  rig.playClip(audio, clip, 5, 0)
  rig.stopClips(8)
  expect(made()[0].stop).toHaveBeenCalledWith(8)
  rig.playClip(audio, clip, 9, 0)
  rig.releaseAll()
  expect(made()[1].stop).toHaveBeenCalled()
})
