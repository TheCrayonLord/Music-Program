import { expect, test } from 'vitest'
import { encodeWav } from './wav'

test('encodes a valid 16-bit stereo WAV', () => {
  const bytes = encodeWav([new Float32Array([0, 1, -1]), new Float32Array([0, 0.5, 2])], 44100)
  const v = new DataView(bytes.buffer)
  expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
  expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')
  expect(bytes.length).toBe(44 + 3 * 2 * 2)
  expect(v.getUint32(4, true)).toBe(bytes.length - 8)
  expect(v.getUint16(22, true)).toBe(2)
  expect(v.getUint32(24, true)).toBe(44100)
  expect(v.getUint16(34, true)).toBe(16)
  expect(v.getUint32(40, true)).toBe(12)
  expect(v.getInt16(44 + 4, true)).toBe(32767) // L sample 1 = +1
  expect(v.getInt16(44 + 8, true)).toBe(-32768) // L sample 2 = -1
  expect(v.getInt16(44 + 10, true)).toBe(32767) // R sample 2 = 2, clipped
})

test('NaN samples become silence and mono works', () => {
  const bytes = encodeWav([new Float32Array([NaN, 0.5])], 22050)
  const v = new DataView(bytes.buffer)
  expect(v.getUint16(22, true)).toBe(1)
  expect(v.getInt16(44, true)).toBe(0)
  expect(bytes.length).toBe(44 + 4)
})
