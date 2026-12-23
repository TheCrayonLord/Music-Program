import { useEffect, useState } from 'react'
import { setBpm, setSwing } from '../model/project'
import { BPM_MAX, BPM_MIN, SWING_MAX } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { usePlayback } from './playback'

function TempoField() {
  const store = useStoreApi()
  const bpm = useStore((s) => s.project.bpm)
  const [text, setText] = useState(String(bpm))
  useEffect(() => setText(String(bpm)), [bpm])

  const commit = () => {
    const typed = text.trim() === '' ? NaN : Number(text)
    store.edit((p) => setBpm(p, typed))
    // Show what was actually kept: the clamped value, or the old one if the text was not a number.
    setText(String(store.getState().project.bpm))
  }
  const nudge = (by: number) => {
    // A value typed but not yet confirmed counts: − and + step from what the field shows.
    if (text.trim() !== String(bpm)) commit()
    store.edit((p) => setBpm(p, p.bpm + by), 'bpm')
  }

  return (
    <div className="tempo" role="group" aria-label="Tempo">
      <button aria-label="Tempo down" disabled={bpm <= BPM_MIN} onClick={() => nudge(-1)}>
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Tempo"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
      <span className="tempo-unit">BPM</span>
      <button aria-label="Tempo up" disabled={bpm >= BPM_MAX} onClick={() => nudge(1)}>
        +
      </button>
    </div>
  )
}

export function Transport() {
  const store = useStoreApi()
  const name = useStore((s) => s.project.name)
  const swing = useStore((s) => s.project.swing)
  const mode = useStore((s) => s.ui.mode)
  const canUndo = useStore((s) => s.canUndo)
  const canRedo = useStore((s) => s.canRedo)
  const { playing, busy, play, stop } = usePlayback()

  return (
    <header className="transport">
      <button
        className={playing ? 'play playing' : 'play'}
        aria-label={playing ? 'Stop' : 'Play'}
        disabled={busy}
        onClick={playing ? stop : play}
      >
        {playing ? '■' : '▶'}
      </button>
      <TempoField />
      <div className="mode" role="radiogroup" aria-label="What to play">
        {(['pattern', 'song'] as const).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={mode === m}
            className={mode === m ? 'on' : ''}
            onClick={() => store.setUi({ mode: m })}
          >
            {m === 'pattern' ? 'Pattern' : 'Song'}
          </button>
        ))}
      </div>
      <label className="swing">
        <span>Swing</span>
        <input
          type="range"
          aria-label="Swing"
          min={0}
          max={SWING_MAX}
          step={0.01}
          value={swing}
          onChange={(e) => store.edit((p) => setSwing(p, Number(e.target.value)), 'swing')}
        />
      </label>
      <div className="history">
        <button aria-label="Undo" disabled={!canUndo} onClick={() => store.undo()}>
          ↶
        </button>
        <button aria-label="Redo" disabled={!canRedo} onClick={() => store.redo()}>
          ↷
        </button>
      </div>
      <button
        className="project-name"
        aria-label={`Projects (current: ${name})`}
        onClick={() => store.setUi({ screen: 'projects' })}
      >
        <span className="project-name-text">{name}</span>
        <span aria-hidden="true">☰</span>
      </button>
    </header>
  )
}
