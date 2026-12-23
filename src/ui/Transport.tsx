import { useEffect, useState } from 'react'
import { setBpm, setMasterVolume, setSwing } from '../model/project'
import { BPM_MAX, BPM_MIN, SWING_MAX } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { usePlayback } from './playback'
import { RadioGroup } from './RadioGroup'

const MODES = ['pattern', 'song'] as const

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
  const masterVolume = useStore((s) => s.project.masterVolume ?? 1)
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
      <RadioGroup
        className="mode"
        label="What to play"
        options={MODES}
        value={mode}
        onChange={(m) => store.setUi({ mode: m })}
      >
        {(m) => (m === 'pattern' ? 'Pattern' : 'Song')}
      </RadioGroup>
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
      <label className="swing master">
        <span>Vol</span>
        <input
          type="range"
          aria-label="Master volume"
          min={0}
          max={1}
          step={0.01}
          value={masterVolume}
          onChange={(e) =>
            store.edit((p) => setMasterVolume(p, Number(e.target.value)), 'master-volume')
          }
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
