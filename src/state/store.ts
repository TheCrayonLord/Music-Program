import { createContext, useContext, useSyncExternalStore } from 'react'
import type { PlayMode } from '../audio/engine'
import type { Project } from '../model/types'

export interface UiState {
  patternId: string
  trackId: string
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
  /** Applies a model edit as one undo step. Does nothing if fn returns the same project. */
  edit(fn: (p: Project) => Project): void
  undo(): void
  redo(): void
  setUi(patch: Partial<UiState>): void
  /** Switches to another project and clears history. Flush first to keep pending work. */
  open(p: Project): void
  /** Saves now if anything is unsaved. Never rejects; failures land in saveError. */
  flush(): Promise<void>
  dismissSaveError(): void
}

const HISTORY_LIMIT = 100
const AUTOSAVE_MS = 500

export function createStore(initial: Project, save?: (p: Project) => Promise<void>): Store {
  let project = initial
  let ui: UiState = {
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

  const flush = async (): Promise<void> => {
    cancelTimer()
    if (!dirty || !save) return
    dirty = false
    const saving = project
    try {
      await save(saving)
      if (saveError !== null) {
        saveError = null
        emit()
      }
    } catch (err) {
      // Still unsaved, unless another project was opened in the meantime.
      if (project.id === saving.id) dirty = true
      saveError = err instanceof Error && err.message ? err.message : 'Unknown error'
      emit()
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
    edit(fn) {
      const next = fn(project)
      if (next === project) return
      past = [...past, project].slice(-HISTORY_LIMIT)
      future = []
      changed({ ...next, updatedAt: Date.now() })
    },
    undo() {
      const previous = past.at(-1)
      if (!previous) return
      past = past.slice(0, -1)
      future = [project, ...future]
      changed({ ...previous, updatedAt: Date.now() })
    },
    redo() {
      const next = future[0]
      if (!next) return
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
      project = p
      past = []
      future = []
      ui = { ...ui, patternId: p.patterns[0].id, trackId: p.tracks[0].id }
      emit()
    },
    flush,
    dismissSaveError() {
      if (saveError === null) return
      saveError = null
      emit()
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
