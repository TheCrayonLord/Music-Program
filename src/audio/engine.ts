import * as Tone from 'tone'
import { songPosition, songStartStep, stepSeconds, stepTriggers } from '../model/timeline'
import type { DrumVoice, Project } from '../model/types'
import { buildRig } from './instruments'
import type { Rig } from './instruments'
import { ensureSamples } from './samples'

export type PlayMode = 'pattern' | 'song'

export interface StepPosition {
  /** Index into the arrangement (song mode); 0 in pattern mode. */
  index: number
  patternId: string
  step: number
}

export interface Engine {
  /**
   * Starts playback. Must be called from a tap/click handler the first time.
   * In song mode `startIndex` is the block of the song to start from.
   */
  play(mode: PlayMode, patternId: string, startIndex?: number): Promise<void>
  stop(): void
  isPlaying(): boolean
  /** Which pattern loops in pattern mode; takes effect on the next step. */
  setPattern(patternId: string): void
  /** Plays one sound right away, for taps on keys and drum cells. */
  preview(
    trackId: string,
    what: { voice: DrumVoice; velocity?: number } | { pitch: number; velocity?: number },
  ): void
  /** Re-applies volumes, sends, sounds and tracks from the project. */
  sync(p: Project): void
  /** Called as each step sounds, and with null when playback stops. */
  onStep(cb: (pos: StepPosition | null) => void): () => void
  dispose(): void
}

/** Where the nth sixteenth since Play falls. */
export function positionAt(
  p: Project,
  mode: PlayMode,
  patternId: string,
  tick: number,
): StepPosition {
  if (mode === 'song') return songPosition(p, tick)
  const pattern = p.patterns.find((pat) => pat.id === patternId) ?? p.patterns[0]
  return { index: 0, patternId: pattern.id, step: tick % pattern.lengthSteps }
}

/** Sounds one step. Shared by live playback and export so they cannot drift apart. */
export function fireStep(p: Project, rig: Rig, pos: StepPosition, time: number): number {
  const stepSec = stepSeconds(p.bpm)
  const at = time + (pos.step % 2 === 1 ? p.swing * stepSec : 0)
  for (const trigger of stepTriggers(p, pos.patternId, pos.step)) {
    rig.trigger(trigger, at, stepSec)
  }
  return at
}

export function createEngine(getProject: () => Project): Engine {
  let rig: Rig | null = null
  let playing = false
  let session = 0
  let repeatId: number | null = null
  let tick = 0
  let mode: PlayMode = 'pattern'
  let patternId = ''
  let disposed = false
  let lastBpm = NaN
  let synced: Project | null = null
  const listeners = new Set<(pos: StepPosition | null) => void>()

  const notify = (pos: StepPosition | null) => {
    for (const cb of listeners) cb(pos)
  }

  const ensureRig = (): Rig => {
    const p = getProject()
    if (!rig) rig = buildRig(p)
    else if (p !== synced) rig.sync(p)
    synced = p
    return rig
  }

  const onTick = (mine: number) => (time: number) => {
    if (!playing || mine !== session || !rig) return
    const p = getProject()
    if (p !== synced) {
      rig.sync(p)
      synced = p
    }
    if (p.bpm !== lastBpm) {
      Tone.getTransport().bpm.value = p.bpm
      lastBpm = p.bpm
    }
    const pos = positionAt(p, mode, patternId, tick)
    const at = fireStep(p, rig, pos, time)
    tick++
    Tone.getDraw().schedule(() => {
      if (playing && mine === session) notify(pos)
    }, at)
  }

  const stop = () => {
    const wasPlaying = playing
    playing = false
    session++
    if (repeatId !== null) {
      const transport = Tone.getTransport()
      transport.stop()
      transport.clear(repeatId)
      repeatId = null
    }
    rig?.releaseAll()
    if (wasPlaying) notify(null)
  }

  return {
    async play(nextMode, nextPatternId, startIndex = 0) {
      if (playing || disposed) return
      playing = true
      const mine = ++session
      mode = nextMode
      patternId = nextPatternId
      try {
        await Tone.start()
      } catch (err) {
        if (mine === session) playing = false
        throw err
      }
      // Imported sounds are normally in memory already; do not hold Play up for long if not.
      await Promise.race([
        ensureSamples(getProject()).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
      if (!playing || mine !== session) return
      ensureRig()
      const transport = Tone.getTransport()
      tick = nextMode === 'song' ? songStartStep(getProject(), startIndex) : 0
      lastBpm = getProject().bpm
      transport.bpm.value = lastBpm
      repeatId = transport.scheduleRepeat(onTick(mine), '16n', 0)
      transport.start()
    },
    stop,
    isPlaying: () => playing,
    setPattern(id) {
      patternId = id
    },
    preview(trackId, what) {
      if (disposed) return
      void Tone.start().then(() => {
        if (disposed) return
        const p = getProject()
        const r = ensureRig()
        const time = Tone.now()
        const stepSec = stepSeconds(p.bpm)
        if ('voice' in what) {
          r.trigger(
            { trackId, kind: 'drum', voice: what.voice, velocity: what.velocity ?? 0.8 },
            time,
            stepSec,
          )
        } else {
          r.trigger(
            { trackId, kind: 'note', pitch: what.pitch, velocity: what.velocity ?? 0.8, lengthSteps: 2 },
            time,
            stepSec,
          )
        }
      }, () => {
        // Audio could not start (no user gesture yet); a preview is not worth an error.
      })
    },
    sync(p) {
      if (!rig || p === synced) return
      rig.sync(p)
      synced = p
    },
    onStep(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    dispose() {
      stop()
      disposed = true
      rig?.dispose()
      rig = null
      listeners.clear()
    },
  }
}
