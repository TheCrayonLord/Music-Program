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

test('undo is saved too, and edits stamp updatedAt', async () => {
  const save = vi.fn(async (_p: Project) => {})
  vi.setSystemTime(5000)
  const s = createStore({ ...createProject(), updatedAt: 1 }, save)
  s.edit((p) => setBpm(p, 90))
  expect(s.getState().project.updatedAt).toBe(5000)
  await vi.advanceTimersByTimeAsync(500)
  s.undo()
  await vi.advanceTimersByTimeAsync(500)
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

test('edits sharing a merge key collapse into one undo step', () => {
  const s = createStore(createProject())
  s.edit((p) => setBpm(p, 90), 'bpm')
  s.edit((p) => setBpm(p, 91), 'bpm')
  s.edit((p) => setBpm(p, 92), 'bpm')
  s.undo()
  expect(s.getState().project.bpm).toBe(120)
  expect(s.getState().canUndo).toBe(false)
})

test('a different key, an unkeyed edit or an undo ends the merge', () => {
  const s = createStore(createProject())
  s.edit((p) => setBpm(p, 90), 'a')
  s.edit((p) => setBpm(p, 91), 'b')
  s.edit((p) => setBpm(p, 92))
  s.edit((p) => setBpm(p, 93), 'b')
  s.undo()
  expect(s.getState().project.bpm).toBe(92)
  s.edit((p) => setBpm(p, 99), 'b')
  s.undo()
  expect(s.getState().project.bpm).toBe(92)
})

// --- review fixes ---

function deferred() {
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('flush waits for a save that is already running, and saves run one at a time', async () => {
  const gates = [deferred(), deferred()]
  let running = 0
  let maxRunning = 0
  const saved: number[] = []
  const save = vi.fn(async (p: Project) => {
    running++
    maxRunning = Math.max(maxRunning, running)
    await gates[saved.length].promise
    saved.push(p.bpm)
    running--
  })
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  vi.advanceTimersByTime(500) // autosave of 90 starts and hangs
  s.edit((p) => setBpm(p, 91))
  let done = false
  const flushing = s.flush().then((ok) => {
    done = true
    return ok
  })
  await Promise.resolve()
  expect(done).toBe(false)
  expect(save).toHaveBeenCalledTimes(1)
  gates[0].resolve()
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(done).toBe(false)
  gates[1].resolve()
  expect(await flushing).toBe(true)
  expect(saved).toEqual([90, 91])
  expect(maxRunning).toBe(1)
})

test('flush reports failure, and a failed save is retried on its own', async () => {
  let fail = true
  const save = vi.fn(async (_p: Project) => {
    if (fail) throw new Error('nope')
  })
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  expect(await s.flush()).toBe(false)
  expect(s.getState().saveError).toBe('nope')
  fail = false
  await vi.advanceTimersByTimeAsync(5000)
  expect(save).toHaveBeenCalledTimes(2)
  expect(s.getState().saveError).toBeNull()
  expect(await s.flush()).toBe(true)
})

test('edits with the same merge key more than a second apart are separate undo steps', () => {
  const s = createStore(createProject())
  s.edit((p) => setBpm(p, 90), 'bpm')
  vi.advanceTimersByTime(1001)
  s.edit((p) => setBpm(p, 91), 'bpm')
  s.undo()
  expect(s.getState().project.bpm).toBe(90)
})

test('each save says which stored version it expects to replace', async () => {
  const save = vi.fn(async (_p: Project, _expected?: number) => {})
  vi.setSystemTime(1000)
  const s = createStore({ ...createProject(), updatedAt: 5 }, save)
  s.edit((p) => setBpm(p, 90))
  await s.flush()
  expect(save.mock.calls[0][1]).toBe(5)
  vi.setSystemTime(2000)
  s.edit((p) => setBpm(p, 91))
  await s.flush()
  expect(save.mock.calls[1][1]).toBe(1000)
  const other = { ...createProject('Other'), updatedAt: 77 }
  s.open(other)
  s.edit((p) => setBpm(p, 92))
  await s.flush()
  expect(save.mock.calls[2][1]).toBe(77)
})

test('a failed save does not move the expected version', async () => {
  let fail = true
  const save = vi.fn(async (_p: Project, _expected?: number) => {
    if (fail) throw new Error('nope')
  })
  const s = createStore({ ...createProject(), updatedAt: 5 }, save)
  s.edit((p) => setBpm(p, 90))
  await s.flush()
  fail = false
  await s.flush()
  expect(save.mock.calls.map((c) => c[1])).toEqual([5, 5])
})

// --- known-bug fixes ---

test('edits made during one held gesture are a single undo step however long it pauses', () => {
  const s = createStore(createProject())
  s.holdGesture(true)
  s.edit((p) => setBpm(p, 90), 'bpm')
  vi.advanceTimersByTime(5000)
  s.edit((p) => setBpm(p, 95), 'bpm')
  s.holdGesture(false)
  s.undo()
  expect(s.getState().project.bpm).toBe(120)
})

test('a new gesture on the same control is a new undo step', () => {
  const s = createStore(createProject())
  s.holdGesture(true)
  s.edit((p) => setBpm(p, 90), 'bpm')
  s.holdGesture(false)
  vi.advanceTimersByTime(2000)
  s.holdGesture(true)
  s.edit((p) => setBpm(p, 95), 'bpm')
  s.holdGesture(false)
  s.undo()
  expect(s.getState().project.bpm).toBe(90)
})

test('a dismissed save warning stays dismissed while retries keep failing, and returns after a success then a new failure', async () => {
  let fail = true
  const save = vi.fn(async (_p: Project) => {
    if (fail) throw new Error('nope')
  })
  const s = createStore(createProject(), save)
  s.edit((p) => setBpm(p, 90))
  await s.flush()
  expect(s.getState().saveError).toBe('nope')
  s.dismissSaveError()
  await vi.advanceTimersByTimeAsync(6000) // automatic retry fails again
  expect(save.mock.calls.length).toBeGreaterThan(1)
  expect(s.getState().saveError).toBeNull()
  fail = false
  await s.flush()
  fail = true
  s.edit((p) => setBpm(p, 91))
  await s.flush()
  expect(s.getState().saveError).toBe('nope')
})
