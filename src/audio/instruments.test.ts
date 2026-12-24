import { expect, test, vi } from 'vitest'
import { addNote, createProject } from '../model/project'

const h = vi.hoisted(() => {
  const made: Record<string, any[]> = {}
  const node = (name: string) =>
    class {
      disposed = false
      gain = { value: 0, rampTo: vi.fn() }
      volume = { value: 0, rampTo: vi.fn() }
      frequency = { value: 0, rampTo: vi.fn() }
      delayTime = { value: 0, rampTo: vi.fn() }
      pan = { value: 0, rampTo: vi.fn() }
      triggerAttackRelease = vi.fn()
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
  Gain: h.node('Gain'),
  Filter: h.node('Filter'),
  Limiter: h.node('Limiter'),
  Panner: h.node('Panner'),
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
