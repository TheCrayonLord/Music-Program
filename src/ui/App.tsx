import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Engine } from '../audio/engine'
import { ensureSamples } from '../audio/samples'
import { StoreContext, useStore } from '../state/store'
import { CONFLICT_MESSAGE } from '../storage/db'
import type { Store } from '../state/store'
import { Arrangement } from './Arrangement'
import { DialogHost } from './dialogs'
import { AudioEditor } from './AudioEditor'
import { CurveEditor } from './CurveEditor'
import { DrumEditor } from './DrumEditor'
import { PianoRoll } from './PianoRoll'
import { PlaybackContext } from './playback'
import type { Playback } from './playback'
import { Projects } from './Projects'
import { TrackList } from './TrackList'
import { TrackSettings } from './TrackSettings'
import { Transport } from './Transport'

function Shell({ store }: { store: Store }) {
  const screen = useStore((s) => s.ui.screen)
  const saveError = useStore((s) => s.saveError)
  const recording = useStore((s) => s.ui.recording)
  const track = useStore(
    (s) => s.project.tracks.find((t) => t.id === s.ui.trackId) ?? s.project.tracks[0],
  )

  return (
    <div className="app" data-screen={screen} data-recording={recording || undefined}>
      <Transport />
      {saveError === CONFLICT_MESSAGE ? (
        <div className="banner" role="alert">
          <span>
            This project was changed in another tab or window. Reload to get the latest version —
            changes made here since then are not being saved.
          </span>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      ) : (
        saveError !== null && (
          <div className="banner" role="alert">
            <span>
              Couldn't save on this device — your work will be lost when you close this page.
            </span>
            <button aria-label="Dismiss" onClick={() => store.dismissSaveError()}>
              ✕
            </button>
          </div>
        )
      )}
      <main className="workspace">
        <section className="pane tracks" aria-label="Tracks">
          <TrackList />
        </section>
        <section className="pane editor" aria-label={`${track.name} editor`}>
          <div className="editor-bar">
            <button
              className="back"
              aria-label="Back to tracks"
              onClick={() => store.setUi({ screen: 'main' })}
            >
              ‹ Tracks
            </button>
            <h2>{track.name}</h2>
          </div>
          {track.kind === 'drums' ? (
            <DrumEditor />
          ) : track.kind === 'audio' ? (
            <AudioEditor />
          ) : (
            <PianoRoll />
          )}
          {track.kind !== 'audio' && <CurveEditor />}
        </section>
        {screen === 'settings' && (
          <section className="pane settings" aria-label={`${track.name} settings`}>
            <TrackSettings />
          </section>
        )}
      </main>
      <Arrangement />
      {screen === 'projects' && <Projects />}
      <DialogHost />
    </div>
  )
}

export function App({ store, engine }: { store: Store; engine: Engine }) {
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)

  const stop = useCallback(() => {
    engine.stop()
    setPlaying(false)
  }, [engine])

  const play = useCallback((options?: { countIn?: boolean }) => {
    const { ui } = store.getState()
    setPlaying(true)
    // Recording gets a bar of clicks first, so the first beat can be played in time.
    const started = (options?.countIn ?? ui.recording)
      ? engine.play(ui.mode, ui.patternId, Math.max(0, ui.slot), true)
      : engine.play(ui.mode, ui.patternId, Math.max(0, ui.slot))
    started.catch(() => {
      engine.stop()
      setPlaying(false)
    })
  }, [engine, store])

  // Keyboard: Space plays and stops, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redoes.
  const playingRef = useRef(playing)
  playingRef.current = playing
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const typing = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true
      if (target instanceof HTMLSelectElement) return true
      return target instanceof HTMLInputElement && target.type !== 'range'
    }
    // A question on screen owns the keyboard; none of the app's keys apply behind it.
    const inDialog = (target: EventTarget | null) =>
      target instanceof Element && target.closest('[role="dialog"]') !== null
    const onKeyDown = (e: KeyboardEvent) => {
      if (typing(e.target) || inDialog(e.target)) return
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Space is the transport everywhere, even with a button focused.
        e.preventDefault()
        if (e.repeat || busyRef.current) return
        if (playingRef.current) stop()
        else play()
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) store.redo()
        else store.undo()
      } else if (key === 'y') {
        e.preventDefault()
        store.redo()
      }
    }
    // A focused button "clicks" when Space is released; that press was ours.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && !typing(e.target) && !inDialog(e.target)) e.preventDefault()
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('keyup', onKeyUp, true)
    }
  }, [store, play, stop])

  // A locked phone or a hidden tab suspends the sound; stop cleanly rather than show Stop
  // over silence when the person comes back.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && engine.isPlaying()) stop()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [engine, stop])

  // Keep the screen awake while the music plays.
  useEffect(() => {
    if (!playing) return
    let lock: { release(): Promise<void> } | null = null
    let ended = false
    const wakeLock = (navigator as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
    wakeLock?.request('screen').then(
      (l) => {
        if (ended) void l.release().catch(() => {})
        else lock = l
      },
      () => {
        // Not allowed right now (low battery, for instance); playing still works.
      },
    )
    return () => {
      ended = true
      void lock?.release().catch(() => {})
    }
  }, [playing])

  // Recording belongs to one take: it ends when playback does.
  useEffect(() => {
    if (!playing) store.setUi({ recording: false })
  }, [playing, store])

  // The phone's Back button (or gesture) leaves a sub-screen instead of leaving the app.
  useEffect(() => {
    let pushed = false
    let last = store.getState().ui.screen
    const onPop = () => {
      pushed = false
      store.setUi({ screen: 'main' })
    }
    const unsubscribe = store.subscribe(() => {
      const next = store.getState().ui.screen
      if (next === last) return
      if (last === 'main' && !pushed) {
        window.history.pushState({ beatMaker: next }, '')
        pushed = true
      } else if (next === 'main' && pushed) {
        pushed = false
        window.history.back()
      }
      last = next
    })
    window.addEventListener('popstate', onPop)
    return () => {
      unsubscribe()
      window.removeEventListener('popstate', onPop)
    }
  }, [store])

  // Keep the sound in step with the project and the selection.
  // One press of a finger or mouse button is one undo step for sliders and drags.
  useEffect(() => {
    const down = () => store.holdGesture(true)
    const up = () => store.holdGesture(false)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
    }
  }, [store])

  useEffect(() => {
    let last = store.getState()
    engine.sync(last.project)
    void ensureSamples(last.project)
    engine.setPattern(last.ui.patternId)
    engine.setMetronome(last.ui.metronome)
    return store.subscribe(() => {
      const next = store.getState()
      if (next.ui.metronome !== last.ui.metronome) engine.setMetronome(next.ui.metronome)
      if (next.project !== last.project) {
        engine.sync(next.project)
        // Imported sounds of a newly opened project (cheap when they are already loaded).
        void ensureSamples(next.project)
      }
      if (next.ui.patternId !== last.ui.patternId) engine.setPattern(next.ui.patternId)
      // Pattern and song playback count steps differently, so a mode switch stops playback.
      if (next.ui.mode !== last.ui.mode && engine.isPlaying()) stop()
      // A different project is a different song.
      if (next.project.id !== last.project.id && engine.isPlaying()) stop()
      last = next
    })
  }, [engine, store, stop])

  const playback = useMemo<Playback>(
    () => ({ engine, playing, busy, play, stop, setBusy }),
    [engine, playing, busy, play, stop],
  )

  return (
    <StoreContext.Provider value={store}>
      <PlaybackContext.Provider value={playback}>
        <Shell store={store} />
      </PlaybackContext.Provider>
    </StoreContext.Provider>
  )
}
