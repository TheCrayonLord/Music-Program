import { useEffect, useRef, useState } from 'react'
import * as Tone from 'tone'
import { canRecord, outputLatency, startTake, takeToWav } from '../audio/recorder'
import type { LongTake } from '../audio/recorder'
import { importSample, sampleBuffer, sampleUnavailable } from '../audio/samples'
import { addClip, moveClip, removeClip, trimClip } from '../model/project'
import { songLengthSteps, songStartStep } from '../model/timeline'
import type { AudioClip } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { SampleEditor } from './SampleEditor'
import { usePlayback, useStepPosition } from './playback'

const NUDGE_STEP = 0.01

/** "bar 3" or "bar 3, beat 2" for a step of the song. */
function placeText(step: number): string {
  const bar = Math.floor(step / 16) + 1
  const beat = Math.floor((step % 16) / 4) + 1
  return beat === 1 ? `bar ${bar}` : `bar ${bar}, beat ${beat}`
}

function lengthText(clip: AudioClip): string {
  const buffer = sampleBuffer(clip.sample.id)
  if (!buffer) return ''
  const kept = ((clip.sample.end ?? 1) - (clip.sample.start ?? 0)) * buffer.duration
  return ` · ${kept.toFixed(1)} s`
}

const nudgeText = (nudge: number) =>
  `${nudge < 0 ? '−' : '+'}${Math.round(Math.abs(nudge) * 1000)} ms`

/** The editor of an audio track: record takes over the song, add audio files, place them. */
export function AudioEditor() {
  const store = useStoreApi()
  const trackId = useStore((s) => s.ui.trackId)
  const track = useStore((s) => s.project.tracks.find((t) => t.id === s.ui.trackId))
  const { engine, playing, play, stop } = usePlayback()
  const pos = useStepPosition()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'file' | 'take' | 'saving' | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  /** The take in progress, where in the song it goes, and when the music began. */
  const session = useRef<{ take: LongTake; startStep: number; musicAt: number | null } | null>(null)
  /** Goes up when the track is left, which ends anything in progress. */
  const visit = useRef(0)
  /** True from the tap on Record until the microphone is granted. */
  const asking = useRef(false)
  const songSteps = useStore((s) => songLengthSteps(s.project))

  useEffect(
    () => () => {
      visit.current++
      asking.current = false
      session.current?.take.cancel()
      session.current = null
      setBusy(null)
    },
    [trackId],
  )

  // The first step to sound marks where the music began on the audio clock.
  useEffect(() => {
    if (pos && session.current && session.current.musicAt === null) {
      session.current.musicAt = engine.startTime()
    }
  }, [pos, engine])

  // Kept even if another track has been opened meanwhile: the work is done, and adding to a
  // track that no longer exists does nothing.
  const place = async (file: File, startStep: number) => {
    const sample = await importSample(file, { long: true })
    store.edit((p) => addClip(p, trackId, sample, startStep))
  }

  const finish = async () => {
    const current = session.current
    if (!current) return
    session.current = null
    const mine = visit.current
    if (current.musicAt === null) {
      // Stopped before the count-in was over: there is nothing to keep.
      current.take.cancel()
      setBusy(null)
      return
    }
    setBusy('saving')
    try {
      const audio = await current.take.stop()
      // What was played along to the song reaches the recording late by the speakers' delay.
      const lead = current.musicAt - current.take.startedAt + outputLatency()
      await place(takeToWav(audio, lead), current.startStep)
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't keep the take."
      if (message !== 'Recording cancelled' && visit.current === mine) setError(message)
    } finally {
      if (visit.current === mine) setBusy(null)
    }
  }

  // Stop, from here or from the top bar, ends the take.
  const wasPlaying = useRef(playing)
  useEffect(() => {
    if (wasPlaying.current && !playing && session.current) void finish()
    wasPlaying.current = playing
  })

  if (!track || track.kind !== 'audio') return null
  const clips = [...(track.clips ?? [])].sort((a, b) => a.startStep - b.startStep)

  const record = async () => {
    if (busy || asking.current) return
    asking.current = true
    setError('')
    stop()
    setBusy('take')
    const mine = visit.current
    try {
      // The audio clock must be running before the recording is timed against it.
      await Tone.start().catch(() => {})
      const take = await startTake()
      if (visit.current !== mine || !asking.current) {
        // Left, or stopped, while the browser was still asking for the microphone.
        take.cancel()
        if (visit.current === mine) setBusy(null)
        return
      }
      asking.current = false
      stop() // in case Play was pressed meanwhile: the take needs its own count-in
      const { project, ui } = store.getState()
      session.current = { take, startStep: songStartStep(project, ui.slot), musicAt: null }
      // The recorder may end the take itself, at its time limit.
      take.finished.then(
        () => session.current?.take === take && stop(),
        () => {},
      )
      store.setUi({ mode: 'song' })
      wasPlaying.current = true
      play({ countIn: true })
    } catch (err) {
      if (visit.current !== mine) return
      setError(err instanceof Error ? err.message : "Couldn't record.")
      setBusy(null)
    } finally {
      asking.current = false
    }
  }
  const stopTake = (e: React.MouseEvent) => {
    // The second tap of a double-tap on Record lands here; it is not a wish to stop.
    if (e.detail > 1) return
    if (asking.current) {
      asking.current = false
      setBusy(null)
    }
    stop()
  }

  const addFile = async (file: File) => {
    if (busy) return
    setError('')
    setBusy('file')
    const mine = visit.current
    const { project, ui } = store.getState()
    try {
      await place(file, songStartStep(project, ui.slot))
    } catch (err) {
      if (visit.current === mine) setError(err instanceof Error ? err.message : "Couldn't use that file.")
    } finally {
      if (visit.current === mine) setBusy(null)
    }
  }

  const full = clips.length >= 16
  return (
    <div className="audio-editor">
      <p className="hint">
        Audio plays in Song mode. A take starts at the selected block of the song, after a
        count-in. Wear headphones, or the song is recorded along with you.
      </p>
      <div className="audio-tools">
        {canRecord() &&
          (busy === 'take' ? (
            <button className="record-stop" aria-label="Stop recording" onClick={stopTake}>
              ■ Stop
            </button>
          ) : (
            <button
              className="record-start"
              aria-label="Record a take"
              disabled={busy !== null || full}
              onClick={() => void record()}
            >
              ● Record a take
            </button>
          ))}
        <label className={busy || full ? 'file-button disabled' : 'file-button'}>
          {busy === 'file' ? 'Loading…' : busy === 'saving' ? 'Saving the take…' : 'Add an audio file'}
          <input
            type="file"
            accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.aif,.aiff"
            aria-label="Add an audio file"
            disabled={busy !== null || full}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void addFile(file)
            }}
          />
        </label>
      </div>
      {error && (
        <p className="sample-error" role="alert">
          {error}
        </p>
      )}
      {clips.length === 0 ? (
        <p className="audio-empty">Nothing on this track yet.</p>
      ) : (
        <ul className="clips">
          {clips.map((clip) => {
            const name = clip.sample.name
            return (
              <li key={clip.id}>
                <div className="clip-head">
                  <span className="clip-name" title={name}>
                    {name}
                  </span>
                  <span className="clip-place">
                    Starts at {placeText(clip.startStep)}
                    {lengthText(clip)}
                    {clip.startStep >= songSteps && <em> — after the end of the song, so not heard</em>}
                    {sampleUnavailable(clip.sample.id) && <em> — not on this device</em>}
                  </span>
                </div>
                <div className="clip-tools">
                  <button
                    aria-label={`Move ${name} a beat earlier`}
                    title="A beat earlier"
                    disabled={clip.startStep === 0}
                    onClick={() =>
                      store.edit((p) => moveClip(p, trackId, clip.id, { startStep: clip.startStep - 4 }))
                    }
                  >
                    ◀ Beat
                  </button>
                  <button
                    aria-label={`Move ${name} a beat later`}
                    title="A beat later"
                    onClick={() =>
                      store.edit((p) => moveClip(p, trackId, clip.id, { startStep: clip.startStep + 4 }))
                    }
                  >
                    Beat ▶
                  </button>
                  <button
                    aria-label={`Nudge ${name} earlier`}
                    title="A hundredth of a second earlier"
                    onClick={() =>
                      store.edit((p) =>
                        moveClip(p, trackId, clip.id, { nudge: (clip.nudge ?? 0) - NUDGE_STEP }),
                      )
                    }
                  >
                    −
                  </button>
                  <output className="clip-nudge">{clip.nudge ? nudgeText(clip.nudge) : 'On the beat'}</output>
                  <button
                    aria-label={`Nudge ${name} later`}
                    title="A hundredth of a second later"
                    onClick={() =>
                      store.edit((p) =>
                        moveClip(p, trackId, clip.id, { nudge: (clip.nudge ?? 0) + NUDGE_STEP }),
                      )
                    }
                  >
                    +
                  </button>
                  <button
                    aria-label={`Edit the sound of ${name}`}
                    aria-expanded={editing === clip.id}
                    title="Trim or reverse"
                    onClick={() => setEditing((now) => (now === clip.id ? null : clip.id))}
                  >
                    ✂
                  </button>
                  <button
                    aria-label={`Remove ${name}`}
                    title="Remove from the track"
                    onClick={() => store.edit((p) => removeClip(p, trackId, clip.id))}
                  >
                    ✕
                  </button>
                </div>
                {editing === clip.id && (
                  <SampleEditor
                    sample={clip.sample}
                    onTrim={(patch) =>
                      store.edit((p) => trimClip(p, trackId, clip.id, patch), `trim:${clip.id}`)
                    }
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
