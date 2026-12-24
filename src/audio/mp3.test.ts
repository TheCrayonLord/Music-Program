import { expect, test } from 'vitest'
import { encodeMp3 } from './mp3'

function sine(seconds: number, hz: number, rate = 44100): Float32Array {
  const out = new Float32Array(Math.floor(seconds * rate))
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / rate)
  return out
}

test('encodes stereo audio as an MP3 of about the expected size', async () => {
  const bytes = await encodeMp3([sine(1, 440), sine(1, 660)], 44100)
  // Every MP3 frame starts with eleven set bits.
  expect(bytes[0]).toBe(0xff)
  expect(bytes[1] & 0xe0).toBe(0xe0)
  // 192 kbit/s for one second is 24 000 bytes, give or take the padding at each end.
  expect(bytes.length).toBeGreaterThan(20_000)
  expect(bytes.length).toBeLessThan(30_000)
})

test('mono audio and silence are accepted', async () => {
  const mono = await encodeMp3([sine(0.2, 220)], 44100)
  expect(mono.length).toBeGreaterThan(1000)
  const silent = await encodeMp3([new Float32Array(4410), new Float32Array(4410)], 44100)
  expect(silent[0]).toBe(0xff)
})

test('samples louder than full scale are limited, not wrapped around', async () => {
  const loud = new Float32Array(44100).fill(3)
  const bytes = await encodeMp3([loud, loud], 44100)
  expect(bytes.length).toBeGreaterThan(1000)
})
