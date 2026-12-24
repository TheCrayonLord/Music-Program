import { beforeEach, expect, test, vi } from 'vitest'
import { addPattern, createProject, setBpm, toggleHit } from '../model/project'
import type { Project } from '../model/types'

const h = vi.hoisted(() => {
  const state = {
    cb: null as null | ((time: number) => void),
    startGate: null as null | Promise<void>,
    draws: null as null | (() => void)[],
    now: 0,
    clicks: [] as { note: unknown; time: number }[],
  }
  const transport = {
    bpm: { value: 120 },
    scheduleRepeat: vi.fn((cb: (time: number) => void) => {
      state.cb = cb
      return 7
    }),
    clear: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }
  const rig = {
    trigger: vi.fn(),
    beat: vi.fn(),
    automate: vi.fn(),
    playClip: vi.fn(),
    stopClips: vi.fn(),
    sync: vi.fn(),
    releaseAll: vi.fn(),
    dispose: vi.fn(),
  }
  return { state, transport, rig }
})

vi.mock('tone', () => ({
  start: vi.fn(() => h.state.startGate ?? Promise.resolve()),
  getTransport: () => h.transport,
  getDraw: () => ({
    schedule: (fn: () => void) => (h.state.draws ? h.state.draws.push(fn) : fn()),
  }),
  now: () => 0,
  immediate: () => h.state.now,
  Synth: class {
    toDestination() {
      return this
    }
    triggerAttackRelease(note: unknown, _dur: unknown, time: number) {
      h.state.clicks.push({ note, time })
    }
    dispose() {}
  },
}))
vi.mock('./instruments', () => ({ buildRig: vi.fn(() => h.rig) }))
vi.mock('./samples', () => ({ ensureSamples: vi.fn(async () => {}) }))

import { createEngine } from './engine'

beforeEach(() => {
  vi.clearAllMocks()
  h.state.cb = null
  h.state.startGate = null
  h.state.draws = null
  h.state.now = 0
  h.state.clicks = []
})

function fire(n: number, from = 0) {
  for (let i = 0; i < n; i++) h.state.cb!(from + i)
}

function kicks(...steps: number[]): Project {
  let p = createProject()
  for (const s of steps) p = toggleHit(p, p.patterns[0].id, p.tracks[0].id, 'kick', s)
  return p
}

test('play twice starts one transport and one repeat', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  await Promise.all([e.play('pattern', p.patterns[0].id), e.play('pattern', p.patterns[0].id)])
  await e.play('pattern', p.patterns[0].id)
  expect(h.transport.start).toHaveBeenCalledTimes(1)
  expect(h.transport.scheduleRepeat).toHaveBeenCalledTimes(1)
  expect(e.isPlaying()).toBe(true)
})

test('each tick triggers that step of the current pattern', async () => {
  const p = kicks(0, 4)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(8)
  expect(h.rig.trigger).toHaveBeenCalledTimes(2)
  expect(h.rig.trigger.mock.calls.map((c) => c[1])).toEqual([0, 4])
  expect(h.rig.trigger.mock.calls[0][0]).toMatchObject({ kind: 'drum', voice: 'kick' })
})

test('pattern mode loops the pattern', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(33)
  expect(h.rig.trigger).toHaveBeenCalledTimes(3) // steps 0, 16, 32
})

test('an edit made between ticks is heard on the next tick', async () => {
  let p = kicks()
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(1)
  p = toggleHit(p, p.patterns[0].id, p.tracks[0].id, 'snare', 1)
  fire(1, 1)
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
  expect(h.rig.trigger.mock.calls[0][0]).toMatchObject({ voice: 'snare' })
})

test('odd steps are delayed by swing', async () => {
  const p = { ...kicks(1), swing: 0.5 }
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(2) // tick times 0 and 1
  expect(h.rig.trigger.mock.calls[0][1]).toBeCloseTo(1 + 0.5 * 0.125)
})

test('song mode follows the arrangement across patterns', async () => {
  let p = addPattern(kicks())
  const [a, b] = p.patterns.map((x) => x.id)
  p = toggleHit(p, b, p.tracks[0].id, 'clap', 0)
  const e = createEngine(() => p)
  const seen: (string | null)[] = []
  e.onStep((pos) => seen.push(pos ? `${pos.index}:${pos.step}` : null))
  await e.play('song', a)
  fire(17)
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
  expect(h.rig.trigger.mock.calls[0][0]).toMatchObject({ voice: 'clap' })
  expect(seen.at(-1)).toBe('1:0')
  expect(seen[15]).toBe('0:15')
})

test('stop notifies onStep(null) and a later play restarts from step 0', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  const seen: (number | null)[] = []
  e.onStep((pos) => seen.push(pos ? pos.step : null))
  await e.play('pattern', p.patterns[0].id)
  fire(3)
  e.stop()
  expect(e.isPlaying()).toBe(false)
  expect(h.transport.stop).toHaveBeenCalledTimes(1)
  expect(h.transport.clear).toHaveBeenCalledWith(7)
  expect(h.rig.releaseAll).toHaveBeenCalled()
  expect(seen).toEqual([0, 1, 2, null])
  await e.play('pattern', p.patterns[0].id)
  fire(1)
  expect(seen.at(-1)).toBe(0)
  expect(h.transport.start).toHaveBeenCalledTimes(2)
})

test('stop while the audio context is still unlocking cancels that play', async () => {
  let open!: () => void
  h.state.startGate = new Promise<void>((r) => (open = r))
  const p = kicks(0)
  const e = createEngine(() => p)
  const pending = e.play('pattern', p.patterns[0].id)
  e.stop()
  open()
  await pending
  expect(h.transport.start).not.toHaveBeenCalled()
  expect(e.isPlaying()).toBe(false)
})

test('setPattern switches the looped pattern while playing', async () => {
  let p = addPattern(kicks(0))
  const [a, b] = p.patterns.map((x) => x.id)
  const e = createEngine(() => p)
  await e.play('pattern', a)
  e.setPattern(b)
  fire(1)
  expect(h.rig.trigger).not.toHaveBeenCalled()
})

test('a late tick after stop does nothing', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  const cb = h.state.cb!
  e.stop()
  cb(0)
  expect(h.rig.trigger).not.toHaveBeenCalled()
})

test('the tempo follows the project', async () => {
  let p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  expect(h.transport.bpm.value).toBe(120)
  p = { ...p, bpm: 90 }
  fire(1)
  expect(h.transport.bpm.value).toBe(90)
})

// --- review fixes ---

test('a playhead update that arrives after stop is dropped', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  const seen: unknown[] = []
  e.onStep((pos) => seen.push(pos))
  h.state.draws = []
  await e.play('pattern', p.patterns[0].id)
  fire(1)
  e.stop()
  h.state.draws.forEach((fn) => fn())
  expect(seen).toEqual([null])
})

test('a project change during playback reaches the rig on the next tick', async () => {
  let p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(1)
  h.rig.sync.mockClear()
  fire(1, 1)
  expect(h.rig.sync).not.toHaveBeenCalled()
  p = { ...p, bpm: 100 }
  fire(1, 2)
  expect(h.rig.sync).toHaveBeenCalledWith(p)
})

test('preview triggers one sound, and does nothing after dispose', async () => {
  const p = kicks()
  const e = createEngine(() => p)
  e.preview(p.tracks[0].id, { voice: 'snare' })
  await Promise.resolve()
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
  expect(h.rig.trigger.mock.calls[0][0]).toMatchObject({ kind: 'drum', voice: 'snare' })
  const { dispose, preview } = e
  dispose()
  expect(h.rig.dispose).toHaveBeenCalled()
  preview(p.tracks[1].id, { pitch: 60 })
  await Promise.resolve()
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
})

test('a play that cannot start audio leaves the engine stopped', async () => {
  h.state.startGate = Promise.reject(new Error('blocked'))
  const p = kicks(0)
  const e = createEngine(() => p)
  await expect(e.play('pattern', p.patterns[0].id)).rejects.toThrow('blocked')
  expect(e.isPlaying()).toBe(false)
})

test('song playback can start from a later block and still wraps to the first', async () => {
  const p = addPattern(kicks())
  const [a] = p.patterns.map((x) => x.id)
  const e = createEngine(() => p)
  const seen: (string | null)[] = []
  e.onStep((pos) => seen.push(pos ? `${pos.index}:${pos.step}` : null))
  await e.play('song', a, 1)
  fire(17)
  expect(seen[0]).toBe('1:0')
  expect(seen[16]).toBe('0:0')
})

test('play makes sure imported samples are loaded before the first step', async () => {
  const { ensureSamples } = await import('./samples')
  const p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  expect(ensureSamples).toHaveBeenCalledWith(p)
})

test('the metronome clicks on every beat while it is on, higher on the first', async () => {
  const p = createProject()
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(8)
  expect(h.state.clicks).toEqual([])
  e.setMetronome(true)
  fire(16, 8) // steps 8..15, then 0..7
  expect(h.state.clicks.map((c) => c.time)).toEqual([8, 12, 16, 20])
  const [, , downbeat, beat] = h.state.clicks
  expect(downbeat.note).not.toEqual(beat.note)
  e.setMetronome(false)
  fire(8, 24)
  expect(h.state.clicks).toHaveLength(4)
})

test('nearestStep says which step a tap belongs to: the one just played or the one coming', async () => {
  const p = setBpm(createProject(), 120) // a step is 0.125 s
  const e = createEngine(() => p)
  expect(e.nearestStep()).toBeNull()
  await e.play('pattern', p.patterns[0].id)
  h.state.cb!(10) // step 0 sounds at t=10
  h.state.cb!(10.125) // step 1 at 10.125
  h.state.now = 10.14
  expect(e.nearestStep()).toMatchObject({ step: 1, upcoming: false })
  h.state.now = 10.2 // closer to step 2 (10.25), which has not been sent to the speakers yet
  expect(e.nearestStep()).toMatchObject({ step: 2, upcoming: true })
  h.state.now = 10.04
  expect(e.nearestStep()).toMatchObject({ step: 0, upcoming: false })
  e.stop()
  expect(e.nearestStep()).toBeNull()
})

test('nearestStep wraps to the start of the pattern at its end', async () => {
  const p = setBpm(createProject(), 120)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  for (let i = 0; i < 16; i++) h.state.cb!(i * 0.125)
  h.state.now = 15 * 0.125 + 0.1
  expect(e.nearestStep()).toMatchObject({ step: 0, upcoming: true, patternId: p.patterns[0].id })
})

test('the rig is told about every beat, for effects that move in time with the song', async () => {
  const p = createProject()
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(9)
  expect(h.rig.beat.mock.calls.map((c) => c[0])).toEqual([0, 4, 8])
})

test('nearestStep allows for swing: a tap on the late off-beat belongs to it', async () => {
  const p = { ...setBpm(createProject(), 120), swing: 0.6 } // odd steps sound 0.075 s late
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  h.state.cb!(10)
  h.state.cb!(10.125) // step 1 really sounds at 10.2
  h.state.now = 10.2
  expect(e.nearestStep()).toMatchObject({ step: 1 })
})

test('every step hands the pattern\'s curves to the rig, on the unswung grid', async () => {
  const { drawCurve } = await import('../model/curves')
  let p = { ...setBpm(createProject(), 120), swing: 0.5 }
  p = drawCurve(p, p.patterns[0].id, p.tracks[1].id, 'volume', { step: 0, value: 0 }, { step: 15, value: 1 })
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  h.rig.automate.mockClear()
  h.state.cb!(10)
  h.state.cb!(10.125)
  expect(h.rig.automate).toHaveBeenCalledTimes(2)
  const [points, time, stepSec] = h.rig.automate.mock.calls[1]
  expect(points[0]).toMatchObject({ trackId: p.tracks[1].id, target: 'volume' })
  expect(points[0].value).toBeCloseTo(1 / 15)
  expect(time).toBe(10.125)
  expect(stepSec).toBeCloseTo(0.125)
})

test('a count-in clicks one bar before anything plays, even with the metronome off', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  const steps = vi.fn()
  e.onStep(steps)
  await e.play('pattern', p.patterns[0].id, 0, true)
  expect(e.startTime()).toBeNull()
  fire(16)
  expect(h.rig.trigger).not.toHaveBeenCalled()
  expect(h.rig.automate).not.toHaveBeenCalled()
  expect(steps).not.toHaveBeenCalled()
  expect(h.state.clicks.map((c) => c.time)).toEqual([0, 4, 8, 12])
  h.state.cb!(16)
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
  expect(steps).toHaveBeenCalledWith(expect.objectContaining({ step: 0 }))
  // Where the music itself began, for lining a recording up with it.
  expect(e.startTime()).toBe(16)
  expect(h.state.clicks).toHaveLength(4)
})

test('without a count-in the first step plays at once', async () => {
  const p = kicks(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  h.state.cb!(3)
  expect(h.rig.trigger).toHaveBeenCalledTimes(1)
  expect(e.startTime()).toBe(3)
  e.stop()
  expect(e.startTime()).toBeNull()
})

test('a tap just before the count-in ends belongs to the first step; earlier ones are ignored', async () => {
  const p = setBpm(createProject(), 120)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id, 0, true)
  for (let i = 0; i < 14; i++) h.state.cb!(10 + i * 0.125)
  h.state.now = 11.7
  expect(e.nearestStep()).toBeNull()
  h.state.cb!(11.75)
  h.state.cb!(11.875) // the last count-in step; step 0 comes at 12.0
  h.state.now = 11.97
  expect(e.nearestStep()).toEqual({ patternId: p.patterns[0].id, step: 0, upcoming: true })
})

async function withClip(startStep: number) {
  const { addClip, addTrack } = await import('../model/project')
  let p = setBpm(addPattern(createProject()), 120) // two 16-step patterns: 32 steps
  p = addTrack(p, 'audio', 'audio')
  const audio = p.tracks[2].id
  p = addClip(p, audio, { id: 's', name: 'Take' }, startStep)
  return { p, audio, clip: p.tracks[2].clips![0] }
}

test('in a song, a clip starts when the song reaches its step', async () => {
  const { p, audio, clip } = await withClip(4)
  const e = createEngine(() => p)
  await e.play('song', p.patterns[0].id)
  fire(4)
  expect(h.rig.playClip).not.toHaveBeenCalled()
  h.state.cb!(4)
  expect(h.rig.playClip).toHaveBeenCalledTimes(1)
  expect(h.rig.playClip).toHaveBeenCalledWith(audio, clip, 4, 0)
})

test('starting part-way through the song joins a clip that is already running', async () => {
  const { p, audio, clip } = await withClip(4)
  const e = createEngine(() => p)
  await e.play('song', p.patterns[0].id, 1) // the second block starts on step 16
  h.state.cb!(7)
  expect(h.rig.playClip).toHaveBeenCalledTimes(1)
  const [track, which, time, into] = h.rig.playClip.mock.calls[0]
  expect([track, which, time]).toEqual([audio, clip, 7])
  expect(into).toBeCloseTo(12 * 0.125)
  h.state.cb!(7.125)
  expect(h.rig.playClip).toHaveBeenCalledTimes(1)
})

test('when the song comes round again, clips stop and start over', async () => {
  const { p } = await withClip(0)
  const e = createEngine(() => p)
  await e.play('song', p.patterns[0].id)
  fire(32)
  expect(h.rig.playClip).toHaveBeenCalledTimes(1)
  expect(h.rig.stopClips).not.toHaveBeenCalled()
  h.state.cb!(32)
  expect(h.rig.stopClips).toHaveBeenCalledWith(32)
  expect(h.rig.playClip).toHaveBeenCalledTimes(2)
})

test('clips are not played while a single pattern loops', async () => {
  const { p } = await withClip(0)
  const e = createEngine(() => p)
  await e.play('pattern', p.patterns[0].id)
  fire(20)
  expect(h.rig.playClip).not.toHaveBeenCalled()
})
