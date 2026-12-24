import { beforeEach, expect, test, vi } from 'vitest'
import { createProject, setVoiceSample } from '../model/project'

const h = vi.hoisted(() => ({
  decode: vi.fn(),
  save: vi.fn(),
  load: vi.fn(),
}))
vi.mock('tone', () => ({
  getContext: () => ({
    decodeAudioData: h.decode,
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (c: number) => data[c],
      }
    },
  }),
}))
vi.mock('../storage/samples', () => ({ saveSample: h.save, loadSample: h.load }))

import {
  MAX_SAMPLE_BYTES,
  MAX_SAMPLE_SECONDS,
  clearSampleCache,
  ensureSamples,
  importSample,
  cacheSample,
  sampleBuffer,
  samplePeaks,
  sampleRegion,
  sampleUnavailable,
} from './samples'

const audio = (duration = 0.5) => ({ duration }) as AudioBuffer
const file = (name: string, size = 10) => {
  const f = new File([new Uint8Array(Math.min(size, 64))], name, { type: 'audio/wav' })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

beforeEach(() => {
  clearSampleCache()
  h.decode.mockReset().mockResolvedValue(audio())
  h.save.mockReset().mockResolvedValue(undefined)
  h.load.mockReset().mockResolvedValue(null)
})

test('an imported file is decoded, stored and ready to play, named after the file', async () => {
  const ref = await importSample(file('Fat Kick 01.wav'))
  expect(ref.name).toBe('Fat Kick 01')
  expect(ref.id).toBeTruthy()
  expect(sampleBuffer(ref.id)).toBeTruthy()
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: ref.id, name: 'Fat Kick 01', type: 'audio/wav' }))
})

test('files that are too big, too long or not audio are refused with a reason and not stored', async () => {
  await expect(importSample(file('big.wav', MAX_SAMPLE_BYTES + 1))).rejects.toThrow(/too large/i)
  expect(h.decode).not.toHaveBeenCalled()
  h.decode.mockResolvedValue(audio(MAX_SAMPLE_SECONDS + 1))
  await expect(importSample(file('long.wav'))).rejects.toThrow(/longer than/i)
  h.decode.mockRejectedValue(new Error('EncodingError'))
  await expect(importSample(file('notes.txt'))).rejects.toThrow(/couldn't read/i)
  expect(h.save).not.toHaveBeenCalled()
})

test('a sample that cannot be stored is refused, so it never silently vanishes later', async () => {
  h.save.mockRejectedValue(new Error('quota'))
  await expect(importSample(file('kick.wav'))).rejects.toThrow(/couldn't save/i)
})

test('ensureSamples loads what a project needs from storage once, and shrugs off missing ones', async () => {
  const base = createProject()
  let p = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'a', name: 'A' })
  p = setVoiceSample(p, base.tracks[0].id, 'snare', { id: 'gone', name: 'Gone' })
  h.load.mockImplementation(async (id: string) =>
    id === 'a' ? { id, name: 'A', type: 'audio/wav', bytes: new ArrayBuffer(4) } : null,
  )
  await ensureSamples(p)
  expect(sampleBuffer('a')).toBeTruthy()
  expect(sampleBuffer('gone')).toBeUndefined()
  await ensureSamples(p)
  expect(h.load.mock.calls.filter((c) => c[0] === 'a')).toHaveLength(1)
})

test('a project without samples never touches storage', async () => {
  await ensureSamples(createProject())
  expect(h.load).not.toHaveBeenCalled()
})

test('a stored sample that no longer decodes does not break loading the others', async () => {
  const base = createProject()
  let p = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'bad', name: 'Bad' })
  p = setVoiceSample(p, base.tracks[0].id, 'snare', { id: 'ok', name: 'Ok' })
  h.load.mockImplementation(async (id: string) => ({ id, name: id, type: '', bytes: new ArrayBuffer(4) }))
  h.decode.mockImplementation(async () => {
    if (h.decode.mock.calls.length === 1) throw new Error('bad data')
    return audio()
  })
  await ensureSamples(p)
  expect([sampleBuffer('bad'), sampleBuffer('ok')].filter(Boolean)).toHaveLength(1)
})

test('a sample that could not be loaded is not fetched again on every edit, and is reported missing', async () => {
  const base = createProject()
  const p = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'gone', name: 'Gone' })
  expect(sampleUnavailable('gone')).toBe(false)
  await ensureSamples(p)
  await ensureSamples(p)
  await ensureSamples(p)
  expect(h.load).toHaveBeenCalledTimes(1)
  expect(sampleUnavailable('gone')).toBe(true)
})

const ramp = () => {
  const data = Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7])
  return {
    numberOfChannels: 1,
    length: 8,
    sampleRate: 4,
    duration: 2,
    getChannelData: () => data,
  } as unknown as AudioBuffer
}

test('an untrimmed sound plays whole; a trimmed one from its start for the kept length', () => {
  cacheSample('r', ramp())
  expect(sampleRegion({ id: 'r', name: 'R' })).toEqual({ buffer: sampleBuffer('r'), offset: 0, duration: undefined })
  const cut = sampleRegion({ id: 'r', name: 'R', start: 0.25, end: 0.75 })!
  expect(cut.offset).toBeCloseTo(0.5)
  expect(cut.duration).toBeCloseTo(1)
  expect(sampleRegion({ id: 'nope', name: 'X' })).toBeUndefined()
})

test('a reversed sound plays the same kept part backwards', () => {
  cacheSample('r', ramp())
  const back = sampleRegion({ id: 'r', name: 'R', reverse: true, start: 0.25 })!
  expect(Array.from(back.buffer.getChannelData(0))).toEqual([7, 6, 5, 4, 3, 2, 1, 0])
  // The kept part is the last three quarters, which comes first when played backwards.
  expect(back.offset).toBeCloseTo(0)
  expect(back.duration).toBeCloseTo(1.5)
  // The reversed copy is made once.
  expect(sampleRegion({ id: 'r', name: 'R', reverse: true })!.buffer).toBe(back.buffer)
})

test('samplePeaks gives the loudest point of each slice, for drawing the sound', () => {
  cacheSample('r', ramp())
  expect(samplePeaks('r', 4)).toEqual([1, 3, 5, 7])
  expect(samplePeaks('nope', 4)).toBeUndefined()
})

test('a long recording or backing track may be far larger than a drum sound, within limits', async () => {
  h.decode.mockResolvedValue(audio(120))
  await expect(importSample(file('Vocal.wav', 12_000_000))).rejects.toThrow(/too large/)
  const ref = await importSample(file('Vocal.wav', 12_000_000), { long: true })
  expect(ref.name).toBe('Vocal')
  h.decode.mockResolvedValue(audio(400))
  await expect(importSample(file('Epic.wav', 1000), { long: true })).rejects.toThrow(/longer than 5 minutes/)
  await expect(importSample(file('Huge.wav', 50_000_000), { long: true })).rejects.toThrow(/under 40 MB/)
})

test('the picture of a sound is worked out once, not on every look', () => {
  const buffer = ramp()
  const read = vi.spyOn(buffer, 'getChannelData')
  cacheSample('p', buffer)
  const first = samplePeaks('p', 4)
  expect(samplePeaks('p', 4)).toBe(first)
  expect(read).toHaveBeenCalledTimes(1)
  // New audio under the same id is looked at afresh.
  cacheSample('p', ramp())
  expect(samplePeaks('p', 4)).not.toBe(first)
})
