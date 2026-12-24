import { createContext, useContext, useSyncExternalStore } from 'react'
import type { PlayMode } from '../audio/engine'
import type { Part, Project, Strength } from '../model/types'

export interface UiState {
  patternId: string
  trackId: string
  /** Which block of the song is selected (the same pattern can sit in several). */
  slot: number
  /** Strength given to new drum hits and notes. */
  strength: Strength
  /** Length in steps given to new notes in the piano roll. */
  noteLength: number
  /** Piano roll: a tap adds a three-note chord of the song's key. */
  chords: boolean
  /** Taps on drum names and piano keys are written into the pattern while it plays. */
  recording: boolean
  /** A click on every beat while playing. */
  metronome: boolean
  /** The part last copied with Copy, waiting to be pasted. */
  clipboard: Part | null
  mode: PlayMode
  screen: 'main' | 'editor' | 'settings' | 'projects'
}

export interface StoreState {
  project: Project
  ui: UiState
  canUndo: boolean
  canRedo: boolean
  saveError: string | null
}

export interface Store {
  getState(): StoreState
  subscribe(cb: () => void): () => void
  /**
   * Applies a model edit as one undo step. Does nothing if fn returns the same project.
   * Back-to-back edits with the same mergeKey (a slider being dragged) share one undo step.
   */
  edit(fn: (p: Project) => Project, mergeKey?: string): void
  undo(): void
  redo(): void
  setUi(patch: Partial<UiState>): void
  /** Switches to another project and clears history. Flush first to keep pending work. */
  open(p: Project): void
  /**
   * Saves now if anything is unsaved and waits for any save already running. Never rejects:
   * resolves false when the work could not be saved (the reason lands in saveError).
   */
  flush(): Promise<boolean>
  dismissSaveError(): void
  /**
   * Tells the store a finger or mouse button is down (or up again). Edits with the same merge
   * key made during one press are one undo step, however long the press pauses.
   */
  holdGesture(held: boolean): void
}

const HISTORY_LIMIT = 100
const AUTOSAVE_MS = 500
const RETRY_MS = 5000
/** Same-key edits further apart than this are separate gestures, so separate undo steps. */
const MERGE_WINDOW_MS = 1000

export function createStore(
  initial: Project,
  /** `expectedUpdatedAt` is the stored version this save means to replace. */
  save?: (p: Project, expectedUpdatedAt?: number) => Promise<void>,
): Store {
  let project = initial
  let ui: UiState = {
    slot: 0,
    strength: 2,
    noteLength: 1,
    chords: false,
    recording: false,
    metronome: false,
    clipboard: null,
    patternId: initial.patterns[0].id,
    trackId: initial.tracks[0].id,
    mode: 'pattern',
    screen: 'main',
  }
  let past: Project[] = []
  let future: Project[] = []
  let saveError: string | null = null
  let dirty = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastMergeKey: string | null = null
  /** updatedAt of the version of the open project that storage is believed to hold. */
  let storedStamp = initial.updatedAt
  let lastEditAt = 0
  let gesture = 0
  let held = false
  let lastEditGesture = -1
  /** The person closed the warning; do not show it again until a save has worked. */
  let errorDismissed = false
  let state: StoreState
  const listeners = new Set<() => void>()

  const snapshot = () => {
    state = { project, ui, canUndo: past.length > 0, canRedo: future.length > 0, saveError }
  }
  snapshot()

  const emit = () => {
    snapshot()
    for (const cb of [...listeners]) cb()
  }

  /** Keeps the selection pointing at things that still exist. */
  const repairSelection = () => {
    const trackOk = project.tracks.some((t) => t.id === ui.trackId)
    const patternOk = project.patterns.some((p) => p.id === ui.patternId)
    if (trackOk && patternOk) return
    ui = {
      ...ui,
      trackId: trackOk ? ui.trackId : project.tracks[0].id,
      patternId: patternOk ? ui.patternId : project.patterns[0].id,
    }
  }

  const cancelTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  let inFlight: Promise<void> | null = null

  const saveOnce = async (): Promise<void> => {
    dirty = false
    const saving = project
    try {
      await save!(saving, storedStamp)
      if (project.id === saving.id) storedStamp = saving.updatedAt
      errorDismissed = false
      if (saveError !== null) {
        saveError = null
        emit()
      }
    } catch (err) {
      // Still unsaved, unless another project was opened in the meantime.
      if (project.id === saving.id) {
        dirty = true
        if (timer === null) timer = setTimeout(() => void flush(), RETRY_MS)
      }
      if (!errorDismissed) {
        saveError = err instanceof Error && err.message ? err.message : 'Unknown error'
        emit()
      }
      throw err
    }
  }

  /** Saves until nothing is unsaved. Saves never overlap: each waits for the one before. */
  const flush = async (): Promise<boolean> => {
    if (!save) return true
    cancelTimer()
    for (;;) {
      if (inFlight) {
        try {
          await inFlight
        } catch {
          return false
        }
        continue
      }
      if (!dirty) return true
      cancelTimer()
      inFlight = saveOnce().finally(() => {
        inFlight = null
      })
    }
  }

  const changed = (next: Project) => {
    project = next
    repairSelection()
    dirty = true
    cancelTimer()
    if (save) timer = setTimeout(() => void flush(), AUTOSAVE_MS)
    emit()
  }

  return {
    getState: () => state,
    subscribe(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    edit(fn, mergeKey) {
      const next = fn(project)
      if (next === project) return
      const now = Date.now()
      const merging =
        mergeKey !== undefined &&
        mergeKey === lastMergeKey &&
        past.length > 0 &&
        (now - lastEditAt <= MERGE_WINDOW_MS || (held && lastEditGesture === gesture))
      lastEditAt = now
      lastEditGesture = gesture
      if (!merging) past = [...past, project].slice(-HISTORY_LIMIT)
      lastMergeKey = mergeKey ?? null
      future = []
      changed({ ...next, updatedAt: Date.now() })
    },
    undo() {
      const previous = past.at(-1)
      if (!previous) return
      lastMergeKey = null
      past = past.slice(0, -1)
      future = [project, ...future]
      changed({ ...previous, updatedAt: Date.now() })
    },
    redo() {
      const next = future[0]
      if (!next) return
      lastMergeKey = null
      future = future.slice(1)
      past = [...past, project].slice(-HISTORY_LIMIT)
      changed({ ...next, updatedAt: Date.now() })
    },
    setUi(patch) {
      const next = { ...ui, ...patch }
      if ((Object.keys(next) as (keyof UiState)[]).every((k) => next[k] === ui[k])) return
      ui = next
      repairSelection()
      emit()
    },
    open(p) {
      cancelTimer()
      dirty = false
      lastMergeKey = null
      storedStamp = p.updatedAt
      project = p
      past = []
      future = []
      ui = { ...ui, patternId: p.patterns[0].id, trackId: p.tracks[0].id, slot: 0 }
      emit()
    },
    flush,
    dismissSaveError() {
      if (saveError === null) return
      errorDismissed = true
      saveError = null
      emit()
    },
    holdGesture(next) {
      if (next && !held) gesture++
      held = next
    },
  }
}

export const StoreContext = createContext<Store | null>(null)

export function useStoreApi(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('StoreContext is missing')
  return store
}

/** Subscribes a component to one slice of the store. The selector must return a stable value. */
export function useStore<T>(selector: (s: StoreState) => T): T {
  const store = useStoreApi()
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()))
}
