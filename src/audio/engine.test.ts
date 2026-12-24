import { beforeEach, expect, test, vi } from 'vitest'
import { addPattern, createProject, toggleHit } from '../model/project'
import type { Project } from '../model/types'

const h = vi.hoisted(() => {
  const state = {
    cb: null as null | ((time: number) => void),
    startGate: null as null | Promise<void>,
    draws: null as null | (() => void)[],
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
  const rig = { trigger: vi.fn(), sync: vi.fn(), releaseAll: vi.fn(), dispose: vi.fn() }
  return { state, transport, rig }
})

vi.mock('tone', () => ({
  start: vi.fn(() => h.state.startGate ?? Promise.resolve()),
  getTransport: () => h.transport,
  getDraw: () => ({
    schedule: (fn: () => void) => (h.state.draws ? h.state.draws.push(fn) : fn()),
  }),
  now: () => 0,
}))
vi.mock('./instruments', () => ({ buildRig: vi.fn(() => h.rig) }))
vi.mock('./samples', () => ({ ensureSamples: vi.fn(async () => {}) }))

import { createEngine } from './engine'

beforeEach(() => {
  vi.clearAllMocks()
  h.state.cb = null
  h.state.startGate = null
  h.state.draws = null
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
