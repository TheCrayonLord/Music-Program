import { useState } from 'react'
import { addTrack, updateTrack } from '../model/project'
import { DRUM_KITS_LIST, DRUM_VOICES, MAX_TRACKS, SYNTH_PRESET_LIST } from '../model/types'
import type { Pattern, Track } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { PRESET_LABELS, TRACK_COLORS } from './labels'

/** A row of dots: which steps of the current pattern this track plays on. */
function MiniPattern({ track, pattern }: { track: Track; pattern: Pattern }) {
  const active = new Array<boolean>(pattern.lengthSteps).fill(false)
  if (track.kind === 'drums') {
    const hits = pattern.drumHits[track.id] ?? {}
    for (const voice of DRUM_VOICES) {
      hits[voice]?.forEach((on, i) => {
        if (on && i < active.length) active[i] = true
      })
    }
  } else if (track.kind === 'synth') {
    for (const n of pattern.notes[track.id] ?? []) {
      for (let i = n.step; i < Math.min(n.step + n.lengthSteps, active.length); i++) active[i] = true
    }
  }
  return (
    <span className="mini" aria-hidden="true" style={{ ['--steps' as string]: active.length }}>
      {active.map((on, i) => (
        <i key={i} className={on ? 'on' : i % 4 === 0 ? 'beat' : ''} />
      ))}
    </span>
  )
}

function AddTrack() {
  const store = useStoreApi()
  const full = useStore((s) => s.project.tracks.length >= MAX_TRACKS)
  const [open, setOpen] = useState(false)

  const add = (kind: Track['kind'], preset: Track['preset']) => {
    store.edit((p) => addTrack(p, kind, preset))
    const tracks = store.getState().project.tracks
    store.setUi({ trackId: tracks[tracks.length - 1].id })
    setOpen(false)
  }

  return (
    <div className="add-track">
      <button
        className="add-track-button"
        aria-expanded={open}
        disabled={full}
        aria-label="Add track"
        onClick={() => setOpen(!open)}
      >
        {full ? `${MAX_TRACKS} tracks is the limit` : '+ Add track'}
      </button>
      {open && !full && (
        <div className="picker">
          {DRUM_KITS_LIST.map((kit) => (
            <button key={kit} onClick={() => add('drums', kit)}>
              {PRESET_LABELS[kit]}
            </button>
          ))}
          {SYNTH_PRESET_LIST.map((preset) => (
            <button key={preset} onClick={() => add('synth', preset)}>
              {PRESET_LABELS[preset]}
            </button>
          ))}
          <button onClick={() => add('audio', 'audio')}>Audio track</button>
        </div>
      )}
    </div>
  )
}

export function TrackList() {
  const store = useStoreApi()
  const tracks = useStore((s) => s.project.tracks)
  const selected = useStore((s) => s.ui.trackId)
  const pattern = useStore(
    (s) => s.project.patterns.find((p) => p.id === s.ui.patternId) ?? s.project.patterns[0],
  )

  return (
    <div className="track-list">
      <ul>
        {tracks.map((track, i) => (
          <li
            key={track.id}
            className={track.id === selected ? 'track selected' : 'track'}
            style={{ ['--track' as string]: TRACK_COLORS[i % TRACK_COLORS.length] }}
          >
            <button
              className="track-open"
              aria-label={`Edit ${track.name}`}
              onClick={() => store.setUi({ trackId: track.id, screen: 'editor' })}
            >
              <span className="track-name">{track.name}</span>
              <MiniPattern track={track} pattern={pattern} />
            </button>
            <input
              className="track-volume"
              type="range"
              aria-label={`${track.name} volume`}
              min={0}
              max={1}
              step={0.01}
              value={track.volume}
              onChange={(e) =>
                store.edit(
                  (p) => updateTrack(p, track.id, { volume: Number(e.target.value) }),
                  `volume:${track.id}`,
                )
              }
            />
            <button
              className={track.mute ? 'flag mute on' : 'flag mute'}
              aria-label={`Mute ${track.name}`}
              aria-pressed={track.mute}
              onClick={() => store.edit((p) => updateTrack(p, track.id, { mute: !track.mute }))}
            >
              M
            </button>
            <button
              className={track.solo ? 'flag solo on' : 'flag solo'}
              aria-label={`Solo ${track.name}`}
              aria-pressed={track.solo}
              onClick={() => store.edit((p) => updateTrack(p, track.id, { solo: !track.solo }))}
            >
              S
            </button>
            <button
              className="flag gear"
              aria-label={`${track.name} settings`}
              onClick={() => store.setUi({ trackId: track.id, screen: 'settings' })}
            >
              ⚙
            </button>
          </li>
        ))}
      </ul>
      <AddTrack />
    </div>
  )
}
