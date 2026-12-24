import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { addNote, createProject } from '../model/project'
import type { Note, Project } from '../model/types'
import { renderApp } from './test-utils'

type Ctx = ReturnType<typeof renderApp>

async function openBass(project?: Project): Promise<Ctx & { grid: HTMLElement; notes: () => Note[] }> {
  const ctx = renderApp(project)
  await ctx.user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  const grid = screen.getByRole('group', { name: 'Note grid' })
  const notes = () => {
    const { project: p } = ctx.store.getState()
    return p.patterns[0].notes[p.tracks[1].id] ?? []
  }
  return { ...ctx, grid, notes }
}

function withNote(note: Omit<Note, 'id'>): Project {
  const p = createProject()
  return addNote(p, p.patterns[0].id, p.tracks[1].id, note)
}

// jsdom lays nothing out, so the grid's box starts at 0,0 and client coordinates are grid coordinates.
const down = (el: HTMLElement, x: number, y: number) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: x, clientY: y })
const move = (el: HTMLElement, x: number, y: number) =>
  fireEvent.pointerMove(el, { pointerId: 1, clientX: x, clientY: y })
const up = (el: HTMLElement, x: number, y: number) =>
  fireEvent.pointerUp(el, { pointerId: 1, clientX: x, clientY: y })

test('tapping an empty cell adds a one-step note there and previews its pitch', async () => {
  const { grid, notes, engine, store } = await openBass()
  down(grid, 33, 25)
  up(grid, 33, 25)
  expect(notes()).toHaveLength(1)
  expect(notes()[0]).toMatchObject({ step: 1, pitch: 95, lengthSteps: 1 })
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[1].id, { pitch: 95, velocity: 0.8 })
})

test('tapping a note deletes it', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  up(grid, 41, 31)
  expect(notes()).toEqual([])
})

test('dragging a note body moves it, as one undo step', async () => {
  const { grid, notes, store } = await openBass(
    withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }),
  )
  down(grid, 40, 30)
  move(grid, 70, 30)
  move(grid, 104, 6)
  expect(notes()[0]).toMatchObject({ step: 1, pitch: 95 }) // nothing committed mid-drag
  up(grid, 104, 6)
  expect(notes()[0]).toMatchObject({ step: 3, pitch: 96, lengthSteps: 2 })
  act(() => store.undo())
  expect(notes()[0]).toMatchObject({ step: 1, pitch: 95 })
  expect(store.getState().canUndo).toBe(false)
})

test('dragging the right edge resizes, never below one step', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 94, 30)
  move(grid, 126, 30)
  up(grid, 126, 30)
  expect(notes()[0]).toMatchObject({ step: 1, lengthSteps: 3 })
  down(grid, 126, 30)
  move(grid, 0, 30)
  up(grid, 0, 30)
  expect(notes()[0]).toMatchObject({ step: 1, lengthSteps: 1 })
})

test('a note cannot be dragged or stretched past the end of the pattern', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  move(grid, 2000, 30)
  up(grid, 2000, 30)
  expect(notes()[0]).toMatchObject({ step: 14, lengthSteps: 2 })
  down(grid, 14 * 32 + 60, 30)
  move(grid, 3000, 30)
  up(grid, 3000, 30)
  expect(notes()[0]).toMatchObject({ step: 14, lengthSteps: 2 })
})

test('a drag that starts on empty grid adds nothing', async () => {
  const { grid, notes } = await openBass()
  down(grid, 33, 25)
  move(grid, 60, 25)
  up(grid, 60, 25)
  expect(notes()).toEqual([])
})

test('a cancelled gesture (the browser took over to scroll) changes nothing', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  move(grid, 104, 30)
  fireEvent.pointerCancel(grid, { pointerId: 1 })
  up(grid, 104, 30)
  expect(notes()[0]).toMatchObject({ step: 1, pitch: 95 })
  down(grid, 300, 300)
  fireEvent.pointerCancel(grid, { pointerId: 1 })
  expect(notes()).toHaveLength(1)
})

test('the dragged note is drawn at its new place before release', async () => {
  const { grid } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  const el = grid.querySelector<HTMLElement>('.note')!
  expect(el.style.left).toBe('32px')
  down(grid, 40, 30)
  move(grid, 104, 30)
  expect(grid.querySelector<HTMLElement>('.note')!.style.left).toBe('96px')
})

test('tapping a piano key previews it', async () => {
  const { user, engine, store } = await openBass()
  await user.click(screen.getByRole('button', { name: 'C3 key' }))
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[1].id, { pitch: 48 })
})

test('notes beyond the pattern length are not drawn', async () => {
  const { grid } = await openBass(withNote({ step: 20, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  expect(grid.querySelectorAll('.note')).toHaveLength(0)
})

test('the playhead is shown on the playing step of this pattern', async () => {
  const { grid, emitStep, store } = await openBass()
  expect(grid.querySelector('.roll-playhead')).toBeNull()
  act(() => emitStep({ index: 0, patternId: store.getState().project.patterns[0].id, step: 3 }))
  expect(grid.querySelector<HTMLElement>('.roll-playhead')!.style.left).toBe('96px')
})

// --- review fixes ---

test('a press released outside the grid does not jam or misplace the next tap', async () => {
  const { grid, notes } = await openBass()
  down(grid, 33, 25) // the release happens over the toolbar and never reaches the grid
  down(grid, 65, 49)
  up(grid, 65, 49)
  expect(notes()).toHaveLength(1)
  expect(notes()[0]).toMatchObject({ step: 2, pitch: 94 })
})

test('a second finger does not take over a drag in progress', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  move(grid, 104, 30)
  fireEvent.pointerDown(grid, { pointerId: 2, pointerType: 'touch', button: 0, clientX: 300, clientY: 300 })
  fireEvent.pointerUp(grid, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 300 })
  up(grid, 104, 30)
  expect(notes()).toHaveLength(1)
  expect(notes()[0]).toMatchObject({ step: 3, pitch: 95 })
})

test('a right-click does nothing', async () => {
  const { grid, notes } = await openBass()
  fireEvent.pointerDown(grid, { pointerId: 1, button: 2, clientX: 33, clientY: 25 })
  up(grid, 33, 25)
  expect(notes()).toEqual([])
})

test('a note hanging past the end of a shortened pattern keeps its place and can be resized', async () => {
  const { grid, notes } = await openBass(withNote({ step: 14, lengthSteps: 8, pitch: 95, velocity: 0.8 }))
  // Drag straight up one row: it must not jump left.
  down(grid, 460, 30)
  move(grid, 460, 6)
  up(grid, 460, 6)
  expect(notes()[0]).toMatchObject({ step: 14, pitch: 96 })
  // Its visible right end (the pattern's end) is the resize handle.
  down(grid, 508, 6)
  move(grid, 476, 6)
  up(grid, 476, 6)
  expect(notes()[0]).toMatchObject({ step: 14, lengthSteps: 1 })
})

test('losing pointer capture on the note element itself does not cancel the drag', async () => {
  // Touch pointers are captured by the element they land on; when the grid takes capture
  // over, the note fires lostpointercapture, which bubbles up to the grid.
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  fireEvent.lostPointerCapture(grid.querySelector('.note')!, { pointerId: 1 })
  move(grid, 104, 30)
  up(grid, 104, 30)
  expect(notes()[0]).toMatchObject({ step: 3 })
})

test('losing capture on the grid itself cancels the gesture', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 40, 30)
  move(grid, 104, 30)
  fireEvent.lostPointerCapture(grid, { pointerId: 1 })
  up(grid, 104, 30)
  expect(notes()[0]).toMatchObject({ step: 1 })
})

// --- note length and strength ---

test('new notes take the chosen length, cut short at the end of the pattern', async () => {
  const { grid, notes, user } = await openBass()
  await user.click(screen.getByRole('radio', { name: 'Quarter note' }))
  down(grid, 33, 25)
  up(grid, 33, 25)
  expect(notes()[0]).toMatchObject({ step: 1, lengthSteps: 4 })
  down(grid, 14 * 32 + 5, 60)
  up(grid, 14 * 32 + 5, 60)
  expect(notes()[1]).toMatchObject({ step: 14, lengthSteps: 2 })
})

test('stretching a note makes its length the one used for the next note', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 94, 30) // right edge of the note
  move(grid, 94 + 64, 30)
  up(grid, 94 + 64, 30)
  expect(notes()[0].lengthSteps).toBe(4)
  expect(screen.getByRole('radio', { name: 'Quarter note' })).toBeChecked()
  down(grid, 8 * 32 + 5, 60)
  up(grid, 8 * 32 + 5, 60)
  expect(notes()[1].lengthSteps).toBe(4)
})

test('new notes take the chosen strength and look different', async () => {
  const { grid, notes, user, engine, store } = await openBass()
  await user.click(screen.getByRole('radio', { name: 'Loud' }))
  down(grid, 33, 25)
  up(grid, 33, 25)
  expect(notes()[0].velocity).toBe(1)
  expect(grid.querySelector('.note')).toHaveClass('loud')
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[1].id, {
    pitch: 95,
    velocity: 1,
  })
})

test('tapping a note always removes it, whatever strength is chosen', async () => {
  const { grid, notes, user } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  await user.click(screen.getByRole('radio', { name: 'Soft' }))
  down(grid, 40, 30)
  up(grid, 40, 30)
  expect(notes()).toEqual([])
})

test('a soft note says so in its label', async () => {
  const { grid } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.45 }))
  expect(within(grid).getByRole('img')).toHaveAccessibleName('B6 at step 2, soft')
})

test('stretching to a length that is not one of the choices leaves the chosen length alone', async () => {
  const { grid, notes } = await openBass(withNote({ step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 }))
  down(grid, 94, 30)
  move(grid, 94 + 32, 30)
  up(grid, 94 + 32, 30) // 3 steps
  expect(notes()[0].lengthSteps).toBe(3)
  expect(screen.getByRole('radio', { name: 'Sixteenth note' })).toBeChecked()
})

test('an empty piano roll shows a hint, which goes once there is a note', async () => {
  const { grid } = await openBass()
  expect(screen.getByText(/tap the grid to add a note/i)).toBeInTheDocument()
  down(grid, 33, 25)
  up(grid, 33, 25)
  expect(screen.queryByText(/tap the grid to add a note/i)).not.toBeInTheDocument()
})

// --- key and chords ---

import { setKey } from '../model/project'

const inCMajor = () => setKey(createProject(), { root: 0, scale: 'major' })
const pitches = (notes: Note[]) => notes.map((n) => n.pitch).sort((a, b) => a - b)

test('choosing a key stores it in the project and marks the rows outside it', async () => {
  const { user, store } = await openBass()
  expect(document.querySelectorAll('.roll-row-out')).toHaveLength(0)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Key' }), 'A')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Scale' }), 'Minor')
  expect(store.getState().project.key).toEqual({ root: 9, scale: 'minor' })
  // 72 pitches, 7 of every 12 in the key.
  expect(document.querySelectorAll('.roll-row-out')).toHaveLength(30)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Key' }), 'Any note')
  expect(store.getState().project.key).toBeUndefined()
})

test('in a key, a tap between its notes lands on the nearest one', async () => {
  const { grid, notes } = await openBass(inCMajor())
  down(grid, 33, 49) // the A sharp row
  up(grid, 33, 49)
  expect(pitches(notes())).toEqual([93]) // A
})

test('in a key, a dragged note lands on a note of the key', async () => {
  const p = inCMajor()
  const q = addNote(p, p.patterns[0].id, p.tracks[1].id, { step: 1, lengthSteps: 2, pitch: 95, velocity: 0.8 })
  const { grid, notes } = await openBass(q)
  down(grid, 40, 30)
  move(grid, 40, 54) // one row down: A sharp
  up(grid, 40, 54)
  expect(notes()[0].pitch).toBe(93)
})

test('with Chords on, one tap adds three notes of the key, as one undo step', async () => {
  const { user, grid, notes, store } = await openBass(inCMajor())
  await user.click(screen.getByRole('button', { name: 'Chords' }))
  expect(screen.getByRole('button', { name: 'Chords' })).toHaveAttribute('aria-pressed', 'true')
  down(grid, 33, 11 * 24 + 5) // C6
  up(grid, 33, 11 * 24 + 5)
  expect(pitches(notes())).toEqual([84, 88, 91])
  expect(new Set(notes().map((n) => n.step)).size).toBe(1)
  act(() => store.undo())
  expect(notes()).toEqual([])
})

test('Chords needs a key, and says so', async () => {
  await openBass()
  expect(screen.getByRole('button', { name: 'Chords' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Chords' })).toHaveAttribute('title', expect.stringMatching(/key/i))
})
