import { useEffect, useRef, useState } from 'react'
import { SYNTH_PRESETS } from '../audio/presets'
import {
  duplicateTrack,
  moveTrack,
  removeTrack,
  setVoiceLevel,
  setTrackSample,
  setEq,
  trimSample,
  setVoiceSample,
  updateTrack,
  voiceLevel,
} from '../model/project'
import {
  ATTACK_MAX,
  ATTACK_MIN,
  CUTOFF_MAX,
  CUTOFF_MIN,
  DEFAULT_VELOCITY,
  DRUM_KITS_LIST,
  DRUM_VOICES,
  EQ_BANDS,
  EQ_MAX_DB,
  RELEASE_MAX,
  MAX_TRACKS,
  RELEASE_MIN,
  SYNTH_PRESET_LIST,
} from '../model/types'
import type { DrumKit, DrumVoice, SynthParams, SynthPreset, Track, Wave } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { SampleEditor } from './SampleEditor'
import { canRecord, startRecording } from '../audio/recorder'
import type { Take } from '../audio/recorder'
import type { Trim } from '../model/project'
import { ensureSamples, importSample, sampleUnavailable } from '../audio/samples'
import { askConfirm } from './dialogs'
import { PITCH_MAX, PITCH_MIN, pitchName } from './pianoRollGeometry'
import { Knob } from './Knob'
import { PRESET_LABELS, VOICE_LABELS } from './labels'
import { usePlayback } from './playback'
import { RadioGroup } from './RadioGroup'

const WAVES: { value: Wave; label: string }[] = [
  { value: 'sine', label: 'Sine (soft)' },
  { value: 'triangle', label: 'Triangle (mellow)' },
  { value: 'sawtooth', label: 'Saw (bright)' },
  { value: 'square', label: 'Square (hollow)' },
]

const seconds = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`)
const percent = (v: number) => `${Math.round(v * 100)}%`
const panText = (v: number) =>
  v === 0 ? 'Centre' : `${v < 0 ? 'Left' : 'Right'} ${Math.round(Math.abs(v) * 100)}`
const toneText = (v: number) =>
  v === 0 ? 'Off' : `${v < 0 ? 'Darker' : 'Thinner'} ${Math.round(Math.abs(v) * 100)}`
const hertz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`)

function NameField({ track }: { track: Track }) {
  const store = useStoreApi()
  const [text, setText] = useState(track.name)
  useEffect(() => setText(track.name), [track.id, track.name])
  const commit = () => {
    store.edit((p) => updateTrack(p, track.id, { name: text.trim() }))
    setText(store.getState().project.tracks.find((t) => t.id === track.id)?.name ?? '')
  }
  // Closing the settings removes the field without it ever losing focus, so keep what was
  // typed then too. (If the track itself was deleted, the edit is a no-op.)
  const latest = useRef({ id: track.id, text })
  latest.current = { id: track.id, text }
  useEffect(
    () => () => {
      const { id, text: typed } = latest.current
      store.edit((p) => updateTrack(p, id, { name: typed.trim() }))
    },
    [store],
  )
  return (
    <input
      className="name-field"
      type="text"
      aria-label="Track name"
      maxLength={40}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
      }}
    />
  )
}

type Slot = DrumVoice | 'instrument'

const EQ_NAMES = { low: 'Low', mid: 'Mid', high: 'High' } as const
const dbText = (v: number) => (v === 0 ? 'Flat' : `${v > 0 ? '+' : '−'}${Math.abs(v)} dB`)

export function TrackSettings() {
  const store = useStoreApi()
  const track = useStore(
    (s) => s.project.tracks.find((t) => t.id === s.ui.trackId) ?? s.project.tracks[0],
  )
  const canDelete = useStore((s) => s.project.tracks.length > 1)
  const { engine, stop } = usePlayback()
  // Let the sound be heard at its new level while the slider moves, but not as a machine gun.
  const lastPreview = useRef(0)
  const previewVoice = (voice: DrumVoice, level: number) => {
    const now = Date.now()
    if (level <= 0 || now - lastPreview.current < 120) return
    lastPreview.current = now
    engine.preview(track.id, { voice, velocity: DEFAULT_VELOCITY * level })
  }
  const count = useStore((s) => s.project.tracks.length)
  const index = useStore((s) => s.project.tracks.findIndex((t) => t.id === track.id))

  const [importing, setImporting] = useState<Slot | null>(null)
  const recordable = canRecord()
  const [sampleError, setSampleError] = useState('')
  useEffect(() => setSampleError(''), [track.id])
  // Whether a sound's audio is here is only known once loading has been tried.
  const [, setChecked] = useState(0)
  useEffect(() => {
    let current = true
    void ensureSamples(store.getState().project).then(() => current && setChecked((n) => n + 1))
    return () => {
      current = false
    }
  }, [store, track.samples])

  /** Puts an audio file in a slot: one drum of a kit, or the instrument of a synth track. */
  const useFile = async (slot: Slot, file: File) => {
    const trackId = track.id
    setImporting(slot)
    setSampleError('')
    try {
      const sample = await importSample(file)
      if (slot === 'instrument') {
        store.edit((p) => setTrackSample(p, trackId, sample))
        engine.preview(trackId, { pitch: 60 })
      } else {
        store.edit((p) => setVoiceSample(p, trackId, slot, sample))
        engine.preview(trackId, { voice: slot, velocity: DEFAULT_VELOCITY * voiceLevel(track, slot) })
      }
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : "Couldn't use that file.")
    } finally {
      setImporting(null)
    }
  }
  const chooseSample = (voice: DrumVoice, file: File) => useFile(voice, file)
  const chooseInstrument = (file: File) => useFile('instrument', file)

  // Which imported sound has its Edit panel open.
  const [editing, setEditing] = useState<Slot | null>(null)
  useEffect(() => setEditing(null), [track.id])
  const hear = (slot: Slot) => {
    if (slot === 'instrument') engine.preview(track.id, { pitch: track.sample?.root ?? 60 })
    else engine.preview(track.id, { voice: slot, velocity: DEFAULT_VELOCITY * voiceLevel(track, slot) })
  }
  const trim = (slot: Slot, patch: Trim) =>
    store.edit((p) => trimSample(p, track.id, slot, patch), `trim:${track.id}:${slot}`)
  const editButton = (slot: Slot, what: string) => (
    <button
      aria-label={`Edit the sound of ${what}`}
      aria-expanded={editing === slot}
      title="Trim or reverse"
      onClick={() => setEditing((now) => (now === slot ? null : slot))}
    >
      ✂
    </button>
  )

  // Recording a sound with the microphone, for the slot it was started from.
  const [taking, setTaking] = useState<Slot | null>(null)
  const take = useRef<Take | null>(null)
  /** Goes up whenever the settings close or change track, which ends any take in progress. */
  const visit = useRef(0)
  useEffect(
    () => () => {
      // Leaving the settings, or switching track, throws an unfinished take away.
      visit.current++
      take.current?.cancel()
      take.current = null
      setTaking(null)
    },
    [track.id],
  )
  const record = async (slot: Slot) => {
    if (taking !== null || importing !== null) return
    stop() // the song must not be playing into the microphone
    setSampleError('')
    setTaking(slot)
    try {
      const mine = visit.current
      const started = await startRecording()
      if (visit.current !== mine) {
        // The settings were left while the browser was still asking for the microphone.
        started.cancel()
        return
      }
      take.current = started
      const file = await started.finished
      if (take.current !== started) return
      take.current = null
      setTaking(null)
      await useFile(slot, file)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't record."
      if (message !== 'Recording cancelled') setSampleError(message)
    } finally {
      setTaking((now) => (now === slot ? null : now))
    }
  }
  const recordButton = (slot: Slot, what: string) =>
    !recordable ? null : taking === slot ? (
      <button
        className="record-stop"
        aria-label="Stop recording"
        onClick={() => void take.current?.stop()}
      >
        ■ Stop
      </button>
    ) : (
      <button
        className="record-start"
        aria-label={`Record a sound for ${what}`}
        title="Record with the microphone (up to 10 seconds)"
        disabled={taking !== null || importing !== null}
        onClick={() => void record(slot)}
      >
        ● Rec
      </button>
    )

  const duplicate = () => {
    const before = store.getState().project.tracks.length
    store.edit((p) => duplicateTrack(p, track.id))
    const tracks = store.getState().project.tracks
    if (tracks.length === before) return
    store.setUi({ trackId: tracks[tracks.findIndex((t) => t.id === track.id) + 1].id })
  }
  const presets: readonly (DrumKit | SynthPreset)[] =
    track.kind === 'drums' ? DRUM_KITS_LIST : track.kind === 'synth' ? SYNTH_PRESET_LIST : []

  const patch = (change: Partial<Omit<Track, 'id' | 'kind'>>, mergeKey?: string) =>
    store.edit((p) => updateTrack(p, track.id, change), mergeKey && `${mergeKey}:${track.id}`)

  const setParam = (change: Partial<SynthParams>, key: string) => {
    if (track.params) patch({ params: { ...track.params, ...change } }, key)
  }

  const choosePreset = (preset: DrumKit | SynthPreset) => {
    if (track.kind === 'synth') {
      // A synth preset is a starting point: it resets the sound knobs below.
      patch({ preset, params: { ...SYNTH_PRESETS[preset as SynthPreset] } })
    } else {
      patch({ preset })
    }
  }

  const remove = async () => {
    const sure = await askConfirm({
      message: `Delete "${track.name}" and everything it plays in every pattern?`,
      action: 'Delete',
    })
    if (!sure) return
    store.edit((p) => removeTrack(p, track.id))
    store.setUi({ screen: 'main' })
  }

  return (
    <div className="track-settings">
      <div className="settings-head">
        <NameField track={track} />
        <button onClick={() => store.setUi({ screen: 'main' })}>Done</button>
      </div>

      {track.kind !== 'audio' && (
        <>
          <h3 id="sound-heading">{track.kind === 'drums' ? 'Kit' : 'Sound'}</h3>
          <RadioGroup
            className="preset-grid"
            labelledBy="sound-heading"
            options={presets}
            value={track.preset as DrumKit | SynthPreset}
            onChange={choosePreset}
          >
            {(preset) => PRESET_LABELS[preset]}
          </RadioGroup>
        </>
      )}

      {track.params && (
        <>
          <label className="knob">
            <span className="knob-label">Wave</span>
            <select
              aria-label="Wave"
              value={track.params.wave}
              onChange={(e) => setParam({ wave: e.target.value as Wave }, 'wave')}
            >
              {WAVES.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
          <Knob
            label="Cutoff"
            log
            step={0.01}
            min={CUTOFF_MIN}
            max={CUTOFF_MAX}
            value={track.params.cutoff}
            format={hertz}
            onChange={(cutoff) => setParam({ cutoff }, 'cutoff')}
          />
          <Knob
            label="Attack"
            min={ATTACK_MIN}
            max={ATTACK_MAX}
            step={0.001}
            value={track.params.attack}
            format={seconds}
            onChange={(attack) => setParam({ attack }, 'attack')}
          />
          <Knob
            label="Release"
            min={RELEASE_MIN}
            max={RELEASE_MAX}
            step={0.01}
            value={track.params.release}
            format={seconds}
            onChange={(release) => setParam({ release }, 'release')}
          />
        </>
      )}

      {track.kind === 'drums' && (
        <>
          <h3>Sound levels</h3>
          {DRUM_VOICES.map((voice) => (
            <Knob
              key={voice}
              label={`${VOICE_LABELS[voice]} level`}
              shown={VOICE_LABELS[voice]}
              min={0}
              max={1}
              step={0.01}
              value={voiceLevel(track, voice)}
              format={percent}
              onChange={(level) => {
                store.edit((p) => setVoiceLevel(p, track.id, voice, level), `voice:${voice}:${track.id}`)
                previewVoice(voice, level)
              }}
            />
          ))}
        </>
      )}

      {track.kind === 'drums' && (
        <>
          <h3>Your own sounds</h3>
          <p className="settings-note">
            Replace any drum with a short audio file from this device (WAV or MP3, up to 3 MB).
          </p>
          <ul className="sample-rows">
            {DRUM_VOICES.map((voice) => {
              const sample = track.samples?.[voice]
              return (
                <li key={voice}>
                  <span className="sample-voice">{VOICE_LABELS[voice]}</span>
                  {sample ? (
                    <>
                      <span className="sample-name" title={sample.name}>
                        {sample.name}
                        {sampleUnavailable(sample.id) && (
                          <em className="sample-missing"> — not on this device, built-in plays</em>
                        )}
                      </span>
                      <span className="sample-actions">
                        {editButton(voice, VOICE_LABELS[voice])}
                        <button
                          aria-label={`Use the built-in ${VOICE_LABELS[voice]}`}
                          title="Go back to the built-in sound"
                          onClick={() => store.edit((p) => setVoiceSample(p, track.id, voice, null))}
                        >
                          ✕
                        </button>
                      </span>
                      {editing === voice && (
                        <SampleEditor
                          sample={sample}
                          onTrim={(patch) => trim(voice, patch)}
                          onHear={() => hear(voice)}
                        />
                      )}
                    </>
                  ) : (
                    <label className={importing || taking ? 'file-button disabled' : 'file-button'}>
                      {importing === voice ? 'Loading…' : 'Choose file'}
                      <input
                        type="file"
                        accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.aif,.aiff"
                        aria-label={`Choose a sound file for ${VOICE_LABELS[voice]}`}
                        disabled={importing !== null || taking !== null}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ''
                          if (file) void chooseSample(voice, file)
                        }}
                      />
                    </label>
                  )}
                  {!sample && recordButton(voice, VOICE_LABELS[voice])}
                </li>
              )
            })}
          </ul>
          <p className="settings-status" role="status">
            {sampleError}
          </p>
        </>
      )}

      {track.kind === 'synth' && (
        <>
          <h3>Your own sound</h3>
          <p className="settings-note">
            Play a short audio file as this instrument: each note plays it higher or lower. The
            sound chosen above then only sets its filter and fade.
          </p>
          <div className="sample-rows">
            <div className="sample-row">
              {track.sample ? (
                <>
                  <span className="sample-name" title={track.sample.name}>
                    {track.sample.name}
                    {sampleUnavailable(track.sample.id) && (
                      <em className="sample-missing"> — not on this device, synth plays</em>
                    )}
                  </span>
                  <span className="sample-actions">
                    {editButton('instrument', 'this instrument')}
                    <button
                      aria-label="Use the built-in sound"
                      title="Go back to the built-in sound"
                      onClick={() => store.edit((p) => setTrackSample(p, track.id, null))}
                    >
                      ✕
                    </button>
                  </span>
                  {editing === 'instrument' && (
                    <SampleEditor
                      sample={track.sample}
                      onTrim={(patch) => trim('instrument', patch)}
                      onHear={() => hear('instrument')}
                    />
                  )}
                </>
              ) : (
                <label className={importing || taking ? 'file-button disabled' : 'file-button'}>
                  {importing === 'instrument' ? 'Loading…' : 'Choose file'}
                  <input
                    type="file"
                    accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.aif,.aiff"
                    aria-label="Choose a sound file for this instrument"
                    disabled={importing !== null || taking !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) void chooseInstrument(file)
                    }}
                  />
                </label>
              )}
              {!track.sample && recordButton('instrument', 'this instrument')}
            </div>
          </div>
          {track.sample && (
            <Knob
              label="Recorded note"
              shown="Note"
              min={PITCH_MIN}
              max={PITCH_MAX}
              step={1}
              value={track.sample.root}
              format={pitchName}
              onChange={(root) =>
                store.edit(
                  (p) => setTrackSample(p, track.id, { ...track.sample!, root }),
                  `sample-root:${track.id}`,
                )
              }
            />
          )}
          <p className="settings-status" role="status">
            {sampleError}
          </p>
        </>
      )}

      <h3>Mix</h3>
      <Knob
        label="Pan"
        min={-1}
        max={1}
        step={0.05}
        value={track.pan ?? 0}
        format={panText}
        onChange={(pan) => patch({ pan }, 'pan')}
      />
      <Knob
        label="Tone"
        min={-1}
        max={1}
        step={0.05}
        value={track.tone ?? 0}
        format={toneText}
        onChange={(tone) => patch({ tone }, 'tone')}
      />
      <Knob
        label="Pump"
        min={0}
        max={1}
        step={0.05}
        value={track.pump ?? 0}
        format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)}
        onChange={(pump) => patch({ pump }, 'pump')}
      />

      <h3>EQ</h3>
      {EQ_BANDS.map((band) => (
        <Knob
          key={band}
          label={`EQ ${band}`}
          shown={EQ_NAMES[band]}
          min={-EQ_MAX_DB}
          max={EQ_MAX_DB}
          step={1}
          value={track.eq?.[band] ?? 0}
          format={dbText}
          onChange={(db) => store.edit((p) => setEq(p, track.id, band, db), `eq:${band}:${track.id}`)}
        />
      ))}

      <h3>Effects</h3>
      <Knob
        label="Reverb"
        min={0}
        max={1}
        step={0.01}
        value={track.reverbSend}
        format={percent}
        onChange={(reverbSend) => patch({ reverbSend }, 'reverb')}
      />
      <Knob
        label="Delay"
        min={0}
        max={1}
        step={0.01}
        value={track.delaySend}
        format={percent}
        onChange={(delaySend) => patch({ delaySend }, 'delay')}
      />

      <h3>Track</h3>
      <div className="track-actions">
        <button
          aria-label="Move track up"
          disabled={index <= 0}
          onClick={() => store.edit((p) => moveTrack(p, track.id, -1))}
        >
          ▲ Up
        </button>
        <button
          aria-label="Move track down"
          disabled={index >= count - 1}
          onClick={() => store.edit((p) => moveTrack(p, track.id, 1))}
        >
          ▼ Down
        </button>
        <button
          aria-label="Duplicate track"
          disabled={count >= MAX_TRACKS}
          title={count >= MAX_TRACKS ? `A project can have ${MAX_TRACKS} tracks` : undefined}
          onClick={duplicate}
        >
          Duplicate
        </button>
      </div>

      {canDelete && (
        <button className="danger" onClick={remove}>
          Delete track
        </button>
      )}
    </div>
  )
}
