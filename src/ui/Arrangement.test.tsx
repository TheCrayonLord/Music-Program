import { act, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { addPattern, createProject } from '../model/project'
import { renderApp } from './test-utils'

afterEach(() => vi.restoreAllMocks())

const strip = () => screen.getByRole('region', { name: 'Song arrangement' })
const blocks = () => within(strip()).getAllByRole('button', { name: /, position \d+$/ })
const names = () => blocks().map((b) => b.textContent)

test('shows one block per arrangement entry', () => {
  renderApp(addPattern(createProject()))
  expect(names()).toEqual(['Pattern 1', 'Pattern 2'])
})

test('+ → New pattern adds a pattern and a block and selects it', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Add to song' }))
  await user.click(screen.getByRole('menuitem', { name: 'New pattern' }))
  const { project, ui } = store.getState()
  expect(project.patterns).toHaveLength(2)
  expect(names()).toEqual(['Pattern 1', 'Pattern 2'])
  expect(ui.patternId).toBe(project.patterns[1].id)
  expect(blocks()[1]).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('menuitem', { name: 'New pattern' })).not.toBeInTheDocument()
})

test('+ → an existing pattern appends it again', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Add to song' }))
  await user.click(screen.getByRole('menuitem', { name: 'Add Pattern 1' }))
  const { project } = store.getState()
  expect(project.patterns).toHaveLength(1)
  expect(project.arrangement).toEqual([project.patterns[0].id, project.patterns[0].id])
})

test('+ → Duplicate current copies the selected pattern', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Add to song' }))
  await user.click(screen.getByRole('menuitem', { name: 'Duplicate current' }))
  const { project, ui } = store.getState()
  expect(project.patterns).toHaveLength(2)
  expect(ui.patternId).toBe(project.patterns[1].id)
})

test('tapping a block selects that pattern for editing', async () => {
  const { user, store } = renderApp(addPattern(createProject()))
  await user.click(blocks()[1])
  expect(store.getState().ui.patternId).toBe(store.getState().project.patterns[1].id)
})

test('▶ on the first of two blocks swaps them, and the block stays selected', async () => {
  const { user, store } = renderApp(addPattern(createProject()))
  const [a, b] = store.getState().project.patterns.map((p) => p.id)
  await user.click(blocks()[0])
  expect(screen.getByRole('button', { name: 'Move earlier' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Move later' }))
  expect(store.getState().project.arrangement).toEqual([b, a])
  expect(blocks()[1]).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Move later' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Move earlier' }))
  expect(store.getState().project.arrangement).toEqual([a, b])
})

test('✕ removes the block from the song but keeps the pattern; absent with one block', async () => {
  const { user, store } = renderApp(addPattern(createProject()))
  await user.click(blocks()[1])
  await user.click(screen.getByRole('button', { name: 'Remove from song' }))
  expect(store.getState().project.arrangement).toHaveLength(1)
  expect(store.getState().project.patterns).toHaveLength(2)
  expect(screen.queryByRole('button', { name: 'Remove from song' })).not.toBeInTheDocument()
})

test('pattern options: rename, and delete everywhere after confirming', async () => {
  vi.spyOn(window, 'prompt').mockReturnValue('Verse')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const { user, store } = renderApp(addPattern(createProject()))
  await user.click(blocks()[0])
  await user.click(screen.getByRole('button', { name: 'Pattern options' }))
  await user.click(screen.getByRole('menuitem', { name: 'Rename pattern' }))
  expect(store.getState().project.patterns[0].name).toBe('Verse')
  expect(names()[0]).toBe('Verse')
  await user.click(screen.getByRole('button', { name: 'Pattern options' }))
  await user.click(screen.getByRole('menuitem', { name: 'Delete pattern' }))
  expect(confirm).toHaveBeenCalled()
  expect(store.getState().project.patterns.map((p) => p.name)).toEqual(['Pattern 2'])
  expect(names()).toEqual(['Pattern 2'])
  await user.click(screen.getByRole('button', { name: 'Pattern options' }))
  expect(screen.queryByRole('menuitem', { name: 'Delete pattern' })).not.toBeInTheDocument()
})

test('in song mode the playing block is highlighted', async () => {
  const { user, store, emitStep } = renderApp(addPattern(createProject()))
  const [, b] = store.getState().project.patterns.map((p) => p.id)
  act(() => emitStep({ index: 1, patternId: b, step: 0 }))
  expect(blocks()[1]).not.toHaveClass('playing') // pattern mode: the index means nothing
  await user.click(screen.getByRole('radio', { name: 'Song' }))
  act(() => emitStep({ index: 1, patternId: b, step: 0 }))
  expect(blocks()[1]).toHaveClass('playing')
  expect(blocks()[0]).not.toHaveClass('playing')
  act(() => emitStep(null))
  expect(blocks()[1]).not.toHaveClass('playing')
})
