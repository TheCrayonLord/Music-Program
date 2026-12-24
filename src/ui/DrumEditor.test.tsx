import { act, fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hitLevel, setHit } from '../model/project'
import { renderApp } from './test-utils'

const cell = (voice: string, step: number) =>
  screen.getByRole('button', { name: `${voice} step ${step + 1}` })

function hits(store: ReturnType<typeof renderApp>['store'], voice: 'kick' | 'snare') {
  const { project } = store.getState()
  return project.patterns[0].drumHits[project.tracks[0].id]?.[voice] ?? []
}

test('renders 8 rows × 16 cells; tapping row kick col 4 turns it on and calls preview', async () => {
  const { user, store, engine } = renderApp()
  expect(screen.getAllByRole('button', { name: /step \d+$/ })).toHaveLength(8 * 16)
  await user.click(cell('Kick', 4))
  expect(hits(store, 'kick')[4]).toBe(true)
  expect(cell('Kick', 4)).toHaveAttribute('aria-pressed', 'true')
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[0].id, { voice: 'kick', velocity: 0.8 })
})

test('tapping an on cell turns it off without preview', async () => {
  const { user, store, engine } = renderApp()
  await user.click(cell('Kick', 4))
  engine.preview.mockClear()
  await user.click(cell('Kick', 4))
  expect(hits(store, 'kick')[4]).toBe(false)
  expect(engine.preview).not.toHaveBeenCalled()
})

test('choosing 32 shows 32 columns', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('radio', { name: '32 steps' }))
  expect(store.getState().project.patterns[0].lengthSteps).toBe(32)
  expect(screen.getAllByRole('button', { name: /^Kick step/ })).toHaveLength(32)
})

test('the cell in the column reported by onStep has the playhead class', async () => {
  const { store, emitStep } = renderApp()
  const patternId = store.getState().project.patterns[0].id
  act(() => emitStep({ index: 0, patternId, step: 3 }))
  expect(cell('Kick', 3)).toHaveClass('playhead')
  expect(cell('Rim', 3)).toHaveClass('playhead')
  expect(cell('Kick', 2)).not.toHaveClass('playhead')
  act(() => emitStep({ index: 0, patternId: 'another-pattern', step: 5 }))
  expect(cell('Kick', 5)).not.toHaveClass('playhead')
  act(() => emitStep(null))
  expect(cell('Kick', 3)).not.toHaveClass('playhead')
})

test('tapping a voice label previews that voice', async () => {
  const { user, engine, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Preview Snare' }))
  expect(engine.preview).toHaveBeenCalledWith(store.getState().project.tracks[0].id, { voice: 'snare', velocity: 0.8 })
})

test('dragging across cells paints them all, as one undo step', async () => {
  const { store } = renderApp()
  fireEvent.pointerDown(cell('Snare', 0), { pointerId: 1, isPrimary: true, button: 0 })
  fireEvent.pointerEnter(cell('Snare', 1), { pointerId: 1, buttons: 1 })
  fireEvent.pointerEnter(cell('Snare', 2), { pointerId: 1, buttons: 1 })
  fireEvent.pointerUp(window, { pointerId: 1 })
  expect(hits(store, 'snare').slice(0, 4)).toEqual([true, true, true, false])
  act(() => store.undo())
  expect(hits(store, 'snare').some(Boolean)).toBe(false)
  expect(store.getState().canUndo).toBe(false)
  // After release, moving over cells paints nothing.
  fireEvent.pointerEnter(cell('Snare', 3), { pointerId: 1, buttons: 0 })
  expect(hits(store, 'snare')[3]).not.toBe(true)
})

test('Clear empties this track in this pattern', async () => {
  const { user, store } = renderApp()
  await user.click(cell('Kick', 0))
  await user.click(cell('Snare', 4))
  await user.click(screen.getByRole('button', { name: 'Clear' }))
  expect(hits(store, 'kick').some(Boolean)).toBe(false)
  expect(hits(store, 'snare').some(Boolean)).toBe(false)
})

// --- review fixes ---

test('a touch tap toggles once', () => {
  const { store } = renderApp()
  fireEvent.pointerDown(cell('Kick', 2), { pointerId: 2, pointerType: 'touch', button: 0 })
  fireEvent.pointerUp(cell('Kick', 2), { pointerId: 2, pointerType: 'touch' })
  fireEvent.click(cell('Kick', 2), { detail: 1 })
  expect(hits(store, 'kick')[2]).toBe(true)
})

test('a keyboard press toggles', () => {
  const { store } = renderApp()
  fireEvent.click(cell('Kick', 2), { detail: 0 })
  expect(hits(store, 'kick')[2]).toBe(true)
  fireEvent.click(cell('Kick', 2), { detail: 0 })
  expect(hits(store, 'kick')[2]).toBe(false)
})

test('a right-click toggles nothing', () => {
  const { store } = renderApp()
  fireEvent.pointerDown(cell('Kick', 2), { pointerId: 1, button: 2 })
  expect(hits(store, 'kick')[2]).not.toBe(true)
})

test('after a paint drag, the next keyboard press or touch tap still works', () => {
  const { store } = renderApp()
  fireEvent.pointerDown(cell('Snare', 0), { pointerId: 1, button: 0 })
  fireEvent.pointerEnter(cell('Snare', 1), { pointerId: 1, buttons: 1 })
  fireEvent.pointerUp(window, { pointerId: 1 }) // released on another cell: no click follows
  fireEvent.click(cell('Kick', 5), { detail: 0 })
  expect(hits(store, 'kick')[5]).toBe(true)
  fireEvent.pointerDown(cell('Snare', 8), { pointerId: 1, button: 0 })
  fireEvent.pointerUp(window, { pointerId: 1 })
  fireEvent.pointerDown(cell('Kick', 6), { pointerId: 2, pointerType: 'touch', button: 0 })
  fireEvent.click(cell('Kick', 6), { detail: 1 })
  expect(hits(store, 'kick')[6]).toBe(true)
})

test('hovering with no button held does not paint, even if the release was never seen', () => {
  const { store } = renderApp()
  fireEvent.pointerDown(cell('Snare', 0), { pointerId: 1, button: 0 })
  // The pointerup was lost (window switch); the mouse comes back with no button down.
  fireEvent.pointerEnter(cell('Snare', 1), { pointerId: 1, buttons: 0 })
  fireEvent.pointerEnter(cell('Snare', 2), { pointerId: 1, buttons: 1 })
  expect(hits(store, 'snare').slice(0, 3)).toEqual([true, false, false])
})

// --- hit strength ---

function level(store: ReturnType<typeof renderApp>['store'], step: number) {
  const { project } = store.getState()
  return hitLevel(project.patterns[0], project.tracks[0].id, 'kick', step)
}

test('with Loud chosen, a tap adds a loud hit and the cell shows it', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('radio', { name: 'Loud' }))
  await user.click(cell('Kick', 0))
  expect(level(store, 0)).toBe(3)
  expect(cell('Kick', 0)).toHaveClass('on', 'loud')
})

test('tapping a hit always removes it, whatever strength is chosen', async () => {
  const { user, store } = renderApp()
  await user.click(cell('Kick', 0))
  expect(level(store, 0)).toBe(2)
  await user.click(screen.getByRole('radio', { name: 'Soft' }))
  await user.click(cell('Kick', 0))
  expect(level(store, 0)).toBe(0)
  await user.click(cell('Kick', 0))
  expect(level(store, 0)).toBe(1)
  expect(cell('Kick', 0)).toHaveClass('soft')
})

test('a mouse drag that starts on an empty cell paints the chosen strength over other strengths', () => {
  const { store } = renderApp()
  act(() => {
    const { project } = store.getState()
    store.edit((p) => setHit(p, project.patterns[0].id, project.tracks[0].id, 'kick', 1, 1))
    store.setUi({ strength: 3 })
  })
  fireEvent.pointerDown(cell('Kick', 0), { button: 0, buttons: 1, pointerType: 'mouse' })
  fireEvent.pointerEnter(cell('Kick', 1), { buttons: 1, pointerType: 'mouse' })
  fireEvent.pointerEnter(cell('Kick', 2), { buttons: 1, pointerType: 'mouse' })
  fireEvent.pointerUp(window)
  expect([0, 1, 2].map((s) => level(store, s))).toEqual([3, 3, 3])
})

test('the chosen strength is remembered when you switch tracks and come back', async () => {
  const { user } = renderApp()
  await user.click(screen.getByRole('radio', { name: 'Loud' }))
  await user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  expect(screen.getByRole('radio', { name: 'Loud' })).toBeChecked()
})

// --- copy and paste a part ---

test('Copy then Paste carries a drum part to another pattern', async () => {
  const { user, store } = renderApp()
  expect(screen.getByRole('button', { name: 'Paste' })).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: 'Loud' }))
  await user.click(cell('Kick', 0))
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  await user.click(screen.getByRole('button', { name: 'Add to song' }))
  await user.click(screen.getByRole('menuitem', { name: 'New pattern' }))
  expect(cell('Kick', 0)).toHaveAttribute('aria-pressed', 'false')
  await user.click(screen.getByRole('button', { name: 'Paste' }))
  expect(cell('Kick', 0)).toHaveClass('on', 'loud')
  expect(cell('Kick', 0)).toHaveAccessibleDescription('Loud hit')
  act(() => store.undo())
  expect(cell('Kick', 0)).toHaveAttribute('aria-pressed', 'false')
})

test('a copied drum part cannot be pasted into a synth track', async () => {
  const { user } = renderApp()
  await user.click(cell('Kick', 0))
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  await user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  expect(screen.getByRole('button', { name: 'Paste' })).toBeDisabled()
})

test('an empty drum part shows a hint, which goes once there is a hit', async () => {
  const { user } = renderApp()
  expect(screen.getByText(/tap a square to add a hit/i)).toBeInTheDocument()
  await user.click(cell('Kick', 0))
  expect(screen.queryByText(/tap a square to add a hit/i)).not.toBeInTheDocument()
})
