import * as Tone from 'tone'
import { automationAt } from '../model/curves'
import { songLengthSteps, songPosition, songStartStep, stepSeconds, stepTriggers } from '../model/timeline'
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
   * In song mode `startIndex` is the block of the song to start from. With `countIn`, one
   * bar of clicks is heard first.
   */
  play(mode: PlayMode, patternId: string, startIndex?: number, countIn?: boolean): Promise<void>
  /**
   * The audio-clock time at which the music of the current Play began (after any count-in),
   * or null when stopped or still counting in.
   */
  startTime(): number | null
  stop(): void
  isPlaying(): boolean
  /** Which pattern loops in pattern mode; takes effect on the next step. */
  setPattern(patternId: string): void
  /** Plays one sound right away, for taps on keys and drum cells. */
  preview(
    trackId: string,
    what: { voice: DrumVoice; velocity?: number } | { pitch: number; velocity?: number },
  ): void
  /** Switches the click on every beat on or off. It is heard live only, never in an export. */
  setMetronome(on: boolean): void
  /**
   * While playing: the step a tap made right now belongs to. `upcoming` is true when that step
   * has not been played yet, so a hit added to it will be heard when the loop gets there.
   * Null when stopped.
   */
  nearestStep(): { patternId: string; step: number; upcoming: boolean } | null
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
export function fireStep(
  p: Project,
  rig: Rig,
  pos: StepPosition,
  time: number,
  /** In a song: the step counted from its start, and whether playback is only now joining. */
  song?: { step: number; joining: boolean },
): number {
  const stepSec = stepSeconds(p.bpm)
  const at = time + (pos.step % 2 === 1 ? p.swing * stepSec : 0)
  if (pos.step % 4 === 0) rig.beat(time, stepSec)
  // Curves run on the plain grid: swing moves notes, not the sweep of a filter.
  rig.automate(automationAt(p, pos.patternId, pos.step), time, stepSec)
  if (song) {
    if (song.step === 0 && !song.joining) rig.stopClips(time) // the song has come round again
    for (const track of p.tracks) {
      if (track.kind !== 'audio') continue
      for (const clip of track.clips ?? []) {
        if (clip.startStep === song.step) rig.playClip(track.id, clip, time, 0)
        else if (song.joining && clip.startStep < song.step) {
          rig.playClip(track.id, clip, time, (song.step - clip.startStep) * stepSec)
        }
      }
    }
  }
  for (const trigger of stepTriggers(p, pos.patternId, pos.step)) {
    rig.trigger(trigger, at, stepSec)
  }
  return at
}

/** One bar of sixteenths. */
const COUNT_IN_STEPS = 16

export function createEngine(getProject: () => Project): Engine {
  let rig: Rig | null = null
  let playing = false
  let session = 0
  let repeatId: number | null = null
  let tick = 0
  let firstTick = 0
  let mode: PlayMode = 'pattern'
  let patternId = ''
  let disposed = false
  let lastBpm = NaN
  let synced: Project | null = null
  let metronome = false
  let click: Tone.Synth | null = null
  /** Steps of count-in still to click through before the music starts. */
  let countdown = 0
  let lastTickTime = NaN
  let startedAt: number | null = null
  /** The last few steps handed to the audio clock, newest last, with the time each sounds. */
  let recent: { pos: StepPosition; time: number }[] = []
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

  const tock = (p: Project, accent: boolean, time: number) => {
    click ??= new Tone.Synth({
      oscillator: { type: 'square' },
      envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.01 },
      volume: -14,
    }).toDestination()
    // Follows the master volume, so it is never far louder than the song.
    click.triggerAttackRelease(
      accent ? 'C6' : 'C5',
      0.03,
      time,
      Math.max(0.05, (p.masterVolume ?? 1) ** 2),
    )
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
    lastTickTime = time
    if (countdown > 0) {
      if (countdown % 4 === 0) tock(p, countdown === COUNT_IN_STEPS, time)
      countdown--
      return
    }
    startedAt ??= time
    const pos = positionAt(p, mode, patternId, tick)
    let song: { step: number; joining: boolean } | undefined
    if (mode === 'song') {
      const total = songLengthSteps(p)
      if (total > 0) song = { step: tick % total, joining: tick === firstTick }
    }
    const at = fireStep(p, rig, pos, time, song)
    if (metronome && pos.step % 4 === 0) tock(p, pos.step % 16 === 0, time)
    recent = [...recent.slice(-3), { pos, time }]
    tick++
    Tone.getDraw().schedule(() => {
      if (playing && mine === session) notify(pos)
    }, at)
  }

  const stop = () => {
    const wasPlaying = playing
    playing = false
    recent = []
    countdown = 0
    startedAt = null
    lastTickTime = NaN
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
    async play(nextMode, nextPatternId, startIndex = 0, countIn = false) {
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
      firstTick = tick
      countdown = countIn ? COUNT_IN_STEPS : 0
      lastBpm = getProject().bpm
      transport.bpm.value = lastBpm
      repeatId = transport.scheduleRepeat(onTick(mine), '16n', 0)
      transport.start()
    },
    stop,
    isPlaying: () => playing,
    startTime: () => startedAt,
    setPattern(id) {
      patternId = id
    },
    setMetronome(on) {
      metronome = on
    },
    nearestStep() {
      if (!playing) return null
      const p = getProject()
      const now = Tone.immediate()
      const stepSec = stepSeconds(p.bpm)
      const last = recent[recent.length - 1]
      if (!last) {
        // Counting in: a tap within half a step of the first beat is meant for it.
        const first = lastTickTime + stepSec
        if (countdown !== 0 || !(Math.abs(first - now) <= stepSec / 2)) return null
        const pos = positionAt(p, mode, patternId, tick)
        return { patternId: pos.patternId, step: pos.step, upcoming: true }
      }
      // When a step is heard: off-beats are late by the swing.
      const heard = (s: { pos: StepPosition; time: number }) =>
        s.time + (s.pos.step % 2 === 1 ? p.swing * stepSec : 0)
      const next = { pos: positionAt(p, mode, patternId, tick), time: last.time + stepSec }
      let best = { ...next, upcoming: true }
      for (const step of recent) {
        if (Math.abs(heard(step) - now) < Math.abs(heard(best) - now)) {
          best = { ...step, upcoming: false }
        }
      }
      return { patternId: best.pos.patternId, step: best.pos.step, upcoming: best.upcoming }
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
      click?.dispose()
      click = null
      listeners.clear()
    },
  }
}
