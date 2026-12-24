import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ decode: vi.fn() }))
vi.mock('tone', () => ({ getContext: () => ({ decodeAudioData: h.decode }) }))

import { MAX_RECORD_SECONDS, canRecord, startRecording, trimSilence } from './recorder'

test('trimSilence drops the quiet lead-in and tail but keeps a little room before the sound', () => {
  const rate = 1000
  const a = new Float32Array(1000)
  for (let i = 400; i < 600; i++) a[i] = 0.5
  const [out] = trimSilence([a], rate)
  // 5 ms kept before the first loud sample; 50 ms after the last.
  expect(out.length).toBe(200 + 5 + 50)
  expect(out[4]).toBe(0)
  expect(out[5]).toBe(0.5)
})

test('trimSilence keeps channels the same length and leaves all-quiet audio alone', () => {
  const left = new Float32Array(100)
  const right = new Float32Array(100)
  right[50] = 0.9
  const out = trimSilence([left, right], 1000)
  expect(out[0].length).toBe(out[1].length)
  expect(Math.max(...out[1])).toBeCloseTo(0.9)
  const quiet = [new Float32Array(100).fill(0.001)]
  expect(trimSilence(quiet, 1000)[0].length).toBe(100)
})

class FakeRecorder {
  static last: FakeRecorder
  state = 'inactive'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor(public stream: unknown) {
    FakeRecorder.last = this
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['abc']) })
    this.onstop?.()
  }
}

const track = { stop: vi.fn() }
beforeEach(() => {
  vi.useFakeTimers()
  track.stop.mockClear()
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) },
  })
  const loud = new Float32Array(4410).fill(0.4)
  h.decode.mockReset().mockResolvedValue({
    numberOfChannels: 1,
    sampleRate: 44100,
    getChannelData: () => loud,
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (navigator as { mediaDevices?: unknown }).mediaDevices
})

test('recording is offered only where the browser can do it', () => {
  expect(canRecord()).toBe(true)
  vi.stubGlobal('MediaRecorder', undefined)
  expect(canRecord()).toBe(false)
})

test('stopping a recording gives a WAV file and switches the microphone off', async () => {
  const take = await startRecording()
  const file = await take.stop()
  expect(file.name).toBe('Recording.wav')
  expect(file.type).toBe('audio/wav')
  expect(file.size).toBeGreaterThan(44 + 4410)
  expect(track.stop).toHaveBeenCalled()
})

test('a recording ends by itself at the time limit', async () => {
  const take = await startRecording()
  const done = vi.fn()
  take.finished.then(done)
  await vi.advanceTimersByTimeAsync(MAX_RECORD_SECONDS * 1000 + 50)
  expect(done).toHaveBeenCalled()
  expect(FakeRecorder.last.state).toBe('inactive')
  expect(track.stop).toHaveBeenCalled()
})

test('cancelling switches the microphone off and produces nothing', async () => {
  const take = await startRecording()
  take.cancel()
  expect(track.stop).toHaveBeenCalled()
  await expect(take.finished).rejects.toThrow(/cancel/i)
})

test('being refused the microphone is explained', async () => {
  ;(navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValue(
    new DOMException('no', 'NotAllowedError'),
  )
  await expect(startRecording()).rejects.toThrow(/microphone/i)
})

test('a recording with nothing in it is refused', async () => {
  h.decode.mockResolvedValue({
    numberOfChannels: 1,
    sampleRate: 44100,
    getChannelData: () => new Float32Array(4410),
  })
  const take = await startRecording()
  await expect(take.stop()).rejects.toThrow(/didn't pick up/i)
})

test('a take that comes out a touch over the limit is cut to it, so it can still be used', async () => {
  const long = new Float32Array(Math.round(44100 * (MAX_RECORD_SECONDS + 0.4))).fill(0.4)
  h.decode.mockResolvedValue({ numberOfChannels: 1, sampleRate: 44100, getChannelData: () => long })
  const take = await startRecording()
  const file = await take.stop()
  expect(file.size).toBeLessThanOrEqual(44 + 44100 * MAX_RECORD_SECONDS * 2)
})
