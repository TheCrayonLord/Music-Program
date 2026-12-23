import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Engine } from '../audio/engine'
import { StoreContext, useStore } from '../state/store'
import { CONFLICT_MESSAGE } from '../storage/db'
import type { Store } from '../state/store'
import { Arrangement } from './Arrangement'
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
  const track = useStore(
    (s) => s.project.tracks.find((t) => t.id === s.ui.trackId) ?? s.project.tracks[0],
  )

  return (
    <div className="app" data-screen={screen}>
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
          {track.kind === 'drums' ? <DrumEditor /> : <PianoRoll />}
        </section>
        {screen === 'settings' && (
          <section className="pane settings" aria-label={`${track.name} settings`}>
            <TrackSettings />
          </section>
        )}
      </main>
      <Arrangement />
      {screen === 'projects' && <Projects />}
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

  const play = useCallback(() => {
    const { ui } = store.getState()
    setPlaying(true)
    engine.play(ui.mode, ui.patternId).catch(() => {
      engine.stop()
      setPlaying(false)
    })
  }, [engine, store])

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
    engine.setPattern(last.ui.patternId)
    return store.subscribe(() => {
      const next = store.getState()
      if (next.project !== last.project) engine.sync(next.project)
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
