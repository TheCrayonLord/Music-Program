import { expect, test } from 'vitest'
import { wavFileName } from './exportFile'

test('file name keeps letters, digits, spaces, _ and -; everything else becomes _', () => {
  expect(wavFileName('Untitled')).toBe('Untitled.wav')
  expect(wavFileName('My Song_2 - final')).toBe('My Song_2 - final.wav')
  expect(wavFileName('a/b\\c:d?.e')).toBe('a_b_c_d__e.wav')
  expect(wavFileName('Café ☕')).toBe('Caf_ _.wav')
})

test('an empty name still gives a usable file name', () => {
  expect(wavFileName('')).toBe('Untitled.wav')
  expect(wavFileName('   ')).toBe('Untitled.wav')
})
