import { expect, test } from 'vitest'
import type { Note } from '../model/types'
import { cellAt, hitNote, noteRect } from './pianoRollGeometry'

const note: Note = { id: 'n', step: 2, lengthSteps: 3, pitch: 96, velocity: 0.8 }

test('cellAt maps pixels to step and pitch', () => {
  expect(cellAt(0, 0)).toEqual({ step: 0, pitch: 96 })
  expect(cellAt(33, 25)).toEqual({ step: 1, pitch: 95 })
  expect(cellAt(31.9, 23.9)).toEqual({ step: 0, pitch: 96 })
})

test('cellAt clamps to the playable range', () => {
  expect(cellAt(-5, -5)).toEqual({ step: 0, pitch: 96 })
  expect(cellAt(0, 100000)).toEqual({ step: 0, pitch: 24 })
})

test('noteRect places a note', () => {
  expect(noteRect(note)).toEqual({ x: 64, y: 0, w: 96, h: 24 })
  expect(noteRect({ ...note, pitch: 95 }).y).toBe(24)
})

test('hitNote finds the note and tells body from right edge', () => {
  expect(hitNote([note], 100, 10)).toEqual({ note, edge: false })
  expect(hitNote([note], 155, 10)).toEqual({ note, edge: true })
  expect(hitNote([note], 200, 10)).toBeNull()
  expect(hitNote([note], 100, 30)).toBeNull()
  expect(hitNote([note], 63, 10)).toBeNull()
})

test('a one-step note can still be moved: only its right third is the resize edge', () => {
  const short: Note = { ...note, step: 0, lengthSteps: 1 }
  expect(hitNote([short], 5, 10)).toEqual({ note: short, edge: false })
  expect(hitNote([short], 30, 10)).toEqual({ note: short, edge: true })
})

test('the topmost (last drawn) note wins when notes overlap', () => {
  const under: Note = { ...note, id: 'a', step: 0, lengthSteps: 8 }
  const over: Note = { ...note, id: 'b', step: 2, lengthSteps: 2 }
  expect(hitNote([under, over], 70, 10)?.note.id).toBe('b')
})

test('with a pattern length, a note is only as wide as the part inside the pattern', () => {
  const hanging: Note = { ...note, step: 14, lengthSteps: 8 }
  expect(hitNote([hanging], 508, 10, 16)).toEqual({ note: hanging, edge: true })
  expect(hitNote([hanging], 520, 10, 16)).toBeNull()
  expect(hitNote([hanging], 520, 10)).toEqual({ note: hanging, edge: false })
})
