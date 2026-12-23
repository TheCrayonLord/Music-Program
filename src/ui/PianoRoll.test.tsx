import { act, fireEvent, screen } from '@testing-library/react'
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
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[1].id, { pitch: 95 })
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
  await user.click(screen.getByRole('button', { name: 'Play C3' }))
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
