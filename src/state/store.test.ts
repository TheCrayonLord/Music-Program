import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addPattern, addTrack, createProject, removePattern, removeTrack, setBpm } from '../model/project'
import type { Project } from '../model/types'
import { createStore } from './store'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('starts on the first pattern and track', () => {
  const p = createProject()
  const s = createStore(p)
  expect(s.getState().ui).toMatchObject({
    patternId: p.patterns[0].id,
    trackId: p.tracks[0].id,
    mode: 'pattern',
    screen: 'main',
  })
})

test('edit applies, undo and redo restore', () => {
  const s = createStore(createProject())
  s.edit((p) => setBpm(p, 90))
  expect(s.getState().project.bpm).toBe(90)
  expect(s.getState().canUndo).toBe(true)
  s.undo()
  expect(s.getState().project.bpm).toBe(120)
  expect(s.getState().canUndo).toBe(false)
  expect(s.getState().canRedo).toBe(true)
  s.redo()
  expect(s.getState().project.bpm).toBe(90)
  expect(s.getState().canRedo).toBe(false)
})

test('a new edit after undo clears redo', () => {
  const s = createStore(createProject())
  s.edit((p) => setBpm(p, 90))
  s.undo()
  s.edit((p) => setBpm(p, 100))
  expect(s.getState().canRedo).toBe(false)
})

test('an edit that returns the same project adds no history and notifies nobody', () => {
  const s = createStore(createProject())
  const seen = vi.fn()
  s.subscribe(seen)
  s.edit((p) => p)
  s.edit((p) => setBpm(p, 120))
  expect(s.getState().canUndo).toBe(false)
  expect(seen).not.toHaveBeenCalled()
})

test('history is capped at 100', () => {
  const s = createStore(createProject())
  for (let i = 0; i < 130; i++) s.edit((p) => setBpm(p, 40 + i))
  let undos = 0
  while (s.getState().canUndo) {
    s.undo()
    undos++
  }
  expect(undos).toBe(100)
})

test('subscribers hear edits and can unsubscribe; getState is stable between changes', () => {
  const s = createStore(createProject())
  const seen = vi.fn()
  const off = s.subscribe(seen)
  expect(s.getState()).toBe(s.getState())
  s.edit((p) => setBpm(p, 90))
  expect(seen).toHaveBeenCalledTimes(1)
  off()
  s.edit((p) => setBpm(p, 91))
  expect(seen).toHaveBeenCalledTimes(1)
})

test('autosave fires once, 500 ms after a burst of edits', () => {
  const save = vi.fn(async (_p: Project) => {})
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  s.edit((p) => setBpm(p, 91))
  s.edit((p) => setBpm(p, 92))
  vi.advanceTimersByTime(499)
  expect(save).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].bpm).toBe(92)
})

test('undo is saved too, and edits stamp updatedAt', () => {
  const save = vi.fn(async (_p: Project) => {})
  vi.setSystemTime(5000)
  const s = createStore({ ...createProject(), updatedAt: 1 }, save)
  s.edit((p) => setBpm(p, 90))
  expect(s.getState().project.updatedAt).toBe(5000)
  vi.advanceTimersByTime(500)
  s.undo()
  vi.advanceTimersByTime(500)
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][0].bpm).toBe(120)
})

test('flush saves pending work immediately and only once', async () => {
  const save = vi.fn(async (_p: Project) => {})
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  await s.flush()
  expect(save).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1000)
  expect(save).toHaveBeenCalledTimes(1)
  await s.flush()
  expect(save).toHaveBeenCalledTimes(1)
})

test('a rejected save sets saveError and later edits still work', async () => {
  const save = vi.fn(async (_p: Project): Promise<void> => {
    throw new Error('disk full')
  })
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  await s.flush()
  expect(s.getState().saveError).toBe('disk full')
  s.edit((p) => setBpm(p, 95))
  expect(s.getState().project.bpm).toBe(95)
  save.mockImplementation(async () => {})
  await s.flush()
  expect(s.getState().saveError).toBeNull()
})

test('removing the selected track or pattern moves selection to a remaining one', () => {
  const s = createStore(addPattern(addTrack(createProject(), 'synth', 'lead')))
  const { tracks, patterns } = s.getState().project
  s.setUi({ trackId: tracks[2].id, patternId: patterns[1].id })
  s.edit((p) => removeTrack(p, tracks[2].id))
  expect(s.getState().ui.trackId).toBe(tracks[0].id)
  s.edit((p) => removePattern(p, patterns[1].id))
  expect(s.getState().ui.patternId).toBe(patterns[0].id)
  s.undo()
  s.undo()
  expect(s.getState().project.tracks).toHaveLength(3)
})

test('open replaces the project, clears history and resets selection', () => {
  const save = vi.fn(async (_p: Project) => {})
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  const next = createProject('Other')
  s.open(next)
  expect(s.getState().project).toBe(next)
  expect(s.getState().canUndo).toBe(false)
  expect(s.getState().ui.patternId).toBe(next.patterns[0].id)
  expect(s.getState().ui.trackId).toBe(next.tracks[0].id)
  vi.advanceTimersByTime(1000)
  expect(save).not.toHaveBeenCalled() // the pending save of the old project was dropped: callers flush first
})
