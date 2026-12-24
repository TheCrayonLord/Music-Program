import * as Tone from 'tone'
import { audibleTrackIds } from '../model/project'
import { stepSeconds } from '../model/timeline'
import type { Automation } from '../model/curves'
import type { Trigger } from '../model/timeline'
import { toneFilter } from '../model/types'
import type { AudioClip, CurveTarget, DrumKit, DrumVoice, Project, SynthParams, Track } from '../model/types'
import { DRUM_KITS } from './presets'
import { sampleRegion } from './samples'

export interface Rig {
  /** Start one sound at an audio-clock time. stepSec is the current length of a sixteenth. */
  trigger(t: Trigger, time: number, stepSec: number): void
  /** Called at the start of every beat, for effects that move in time with the song. */
  beat(time: number, stepSec: number): void
  /**
   * Called on every step with the curves of the pattern being played: each setting glides
   * from its value on this step to its value on the next.
   */
  automate(points: Automation[], time: number, stepSec: number): void
  /**
   * Starts a clip of an audio track. `time` is when the song is at the clip's step plus `into`
   * seconds; `into` is above zero when playback joins a clip that would already be running.
   */
  playClip(trackId: string, clip: AudioClip, time: number, into: number): void
  /** Ends every clip that is playing, at an audio-clock time. */
  stopClips(time: number): void
  /** Make the audio graph match the project: tracks, volumes, sends, sound settings. */
  sync(p: Project): void
  /** Silence every held note. */
  releaseAll(): void
  dispose(): void
}

interface TrackNodes {
  key: string
  out: Tone.Gain
  panner: Tone.Panner
  /** Ducked on each beat by the pump effect; 1 otherwise. */
  pumpGain: Tone.Gain
  pump: number
  /** Scaled by a volume curve; 1 otherwise. */
  curveGain: Tone.Gain
  /** The pan and tone knobs, which a curve hands back to when it ends. */
  base: { pan: number; tone: number }
  eq: [Tone.Filter, Tone.Filter, Tone.Filter]
  toneLow: Tone.Filter
  toneHigh: Tone.Filter
  reverbSend: Tone.Gain
  delaySend: Tone.Gain
  trigger(t: Trigger, time: number, stepSec: number): void
  setParams(params: SynthParams): void
  /** Drum tracks: which sounds are replaced by imported samples. */
  setSamples(samples: Track['samples']): void
  /** Synth tracks: the imported sound to play instead of the synth, if any. */
  setSample(sample: Track['sample']): void
  /** Audio tracks only. */
  playClip?(clip: AudioClip, time: number, into: number): void
  stopClips?(time?: number): void
  releaseAll(): void
  dispose(): void
}

type VoiceNodes = Pick<
  TrackNodes,
  | 'trigger'
  | 'setParams'
  | 'setSamples'
  | 'setSample'
  | 'releaseAll'
  | 'dispose'
  | 'playClip'
  | 'stopClips'
>

const midiToHz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)
const toDb = (gain: number) => 20 * Math.log10(Math.max(gain, 0.0001))

/** A noise burst that fades out: a small, dependency-free room sound for the convolver. */
function impulseResponse(seconds: number): AudioBuffer {
  const ctx = Tone.getContext()
  const rate = ctx.sampleRate
  const length = Math.floor(rate * seconds)
  const buffer = ctx.createBuffer(2, length, rate)
  // Fixed seed so an exported song has the same reverb as the one heard live.
  let seed = 0x2f6e2b1
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 0xffffffff
  }
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < length; i++) {
      data[i] = (random() * 2 - 1) * (1 - i / length) ** 3
    }
  }
  return buffer
}

function buildDrums(kit: DrumKit, out: Tone.Gain): VoiceNodes {
  const k = DRUM_KITS[kit]
  const nodes: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(n: T): T => {
    nodes.push(n)
    return n
  }
  const bus = keep(new Tone.Gain(1))
  const tone = keep(new Tone.Filter(k.lowpass, 'lowpass'))
  if (k.drive > 0) {
    bus.chain(keep(new Tone.Distortion(k.drive)), tone, out)
  } else {
    bus.chain(tone, out)
  }

  const membrane = (voice: DrumVoice) => {
    const p = k.voices[voice]
    return keep(
      new Tone.MembraneSynth({
        pitchDecay: Math.min(0.08, p.decay / 4),
        octaves: p.sweep,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.001, decay: p.decay, sustain: 0, release: 0.05 },
        volume: toDb(p.level),
      }),
    ).connect(bus)
  }
  const noise = (voice: DrumVoice, type: BiquadFilterType) => {
    const p = k.voices[voice]
    const filter = keep(new Tone.Filter(p.filter, type)).connect(bus)
    return keep(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: p.decay, sustain: 0, release: 0.03 },
        volume: toDb(p.level),
      }),
    ).connect(filter)
  }

  const kick = membrane('kick')
  const tomLow = membrane('tomLow')
  const tomHigh = membrane('tomHigh')
  const snareBody = keep(
    new Tone.MembraneSynth({
      pitchDecay: 0.02,
      octaves: 1,
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.03 },
      volume: toDb(k.voices.snare.level * 0.6),
    }),
  ).connect(bus)
  const snareNoise = noise('snare', 'highpass')
  const clap = noise('clap', 'bandpass')
  const closedHat = noise('closedHat', 'highpass')
  const openHat = noise('openHat', 'highpass')
  const rim = keep(
    new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: k.voices.rim.decay, sustain: 0, release: 0.02 },
      volume: toDb(k.voices.rim.level),
    }),
  ).connect(bus)

  let samples: Track['samples']
  // The imported sound each drum is playing right now, if any.
  const playing: Partial<Record<DrumVoice, Tone.ToneBufferSource>> = {}
  const silence = (voice: DrumVoice, time?: number) => {
    const source = playing[voice]
    if (!source) return
    delete playing[voice]
    try {
      source.stop(time)
    } catch {
      // Already over.
    }
  }

  // Each voice is monophonic; two starts at the same instant would throw, so hits are
  // nudged to stay strictly after that voice's previous hit.
  const last: Partial<Record<DrumVoice, number>> = {}
  const after = (voice: DrumVoice, time: number) => {
    const t = Math.max(time, (last[voice] ?? -1) + 0.002)
    last[voice] = t
    return t
  }

  return {
    trigger(t, time) {
      if (t.kind !== 'drum') return
      const p = k.voices[t.voice]
      const at = after(t.voice, time)
      const ref = samples?.[t.voice]
      const region = ref && sampleRegion(ref)
      if (region) {
        // An imported sound: one short-lived player per hit, through the kit's own tone.
        // The context is named because, during an export, hits fire after Tone's "current"
        // context has gone back to the live one; the player must live where the kit does.
        const source = new Tone.ToneBufferSource({
          url: region.buffer,
          context: bus.context,
          // A sound cut short ends with a tiny fade, not a click.
          fadeOut: region.duration === undefined ? 0 : 0.005,
        }).connect(bus)
        // One sound at a time per drum, like the built-in ones: a new hit ends the last.
        silence(t.voice, at)
        if (t.voice === 'closedHat') silence('openHat', at)
        playing[t.voice] = source
        // Only forgotten here, never disposed: Tone disposes a finished source itself when
        // playing live, and during an export "ended" is reported before any audio has been
        // rendered, so disposing would silence the hit.
        source.onended = () => {
          if (playing[t.voice] === source) delete playing[t.voice]
        }
        source.start(at, region.offset, region.duration, t.velocity)
        return
      }
      if (t.voice === 'closedHat') silence('openHat', at)
      switch (t.voice) {
        case 'kick':
          kick.triggerAttackRelease(p.freq, p.decay, at, t.velocity)
          break
        case 'tomLow':
          tomLow.triggerAttackRelease(p.freq, p.decay, at, t.velocity)
          break
        case 'tomHigh':
          tomHigh.triggerAttackRelease(p.freq, p.decay, at, t.velocity)
          break
        case 'snare':
          snareBody.triggerAttackRelease(p.freq, 0.09, at, t.velocity)
          snareNoise.triggerAttackRelease(p.decay, at, t.velocity)
          break
        case 'clap':
          // Three quick bursts, then the tail.
          clap.triggerAttackRelease(0.008, at, t.velocity)
          clap.triggerAttackRelease(0.008, at + 0.012, t.velocity)
          clap.triggerAttackRelease(p.decay, at + 0.024, t.velocity)
          last.clap = at + 0.024
          break
        case 'closedHat':
          openHat.triggerRelease(at) // a closed hat chokes a ringing open hat
          closedHat.triggerAttackRelease(p.decay, at, t.velocity)
          break
        case 'openHat':
          openHat.triggerAttackRelease(p.decay, at, t.velocity)
          break
        case 'rim':
          rim.triggerAttackRelease(p.freq, p.decay, at, t.velocity)
          break
      }
    },
    setParams() {},
    setSamples(next) {
      samples = next
    },
    setSample() {},
    releaseAll() {
      for (const voice of Object.keys(playing) as DrumVoice[]) silence(voice)
    },
    dispose() {
      for (const voice of Object.keys(playing) as DrumVoice[]) silence(voice)
      for (const n of nodes) n.dispose()
    },
  }
}

const oscillatorOf = (p: SynthParams) =>
  p.thick
    ? ({ type: `fat${p.wave}`, count: 3, spread: 24 } as const)
    : ({ type: p.wave } as const)

const envelopeOf = (p: SynthParams) => ({
  attack: p.attack,
  // Bounded here too: a stored value outside these would make the synth throw.
  decay: Math.min(4, Math.max(0.01, p.decay ?? 0.2)),
  sustain: Math.min(1, Math.max(0, p.sustain ?? 0.6)),
  release: p.release,
})

function buildSynth(
  params: SynthParams,
  out: Tone.Gain,
): VoiceNodes {
  const filter = new Tone.Filter(params.cutoff, 'lowpass').connect(out)
  let current = params
  const make = () => {
    const poly = new Tone.PolySynth(Tone.Synth, {
      oscillator: oscillatorOf(current),
      envelope: envelopeOf(current),
      // Stacked waves are louder; keep sounds at a similar level.
      volume: current.thick ? -8.5 : -8,
    }).connect(filter)
    poly.maxPolyphony = 12
    return poly
  }
  let synth = make()
  let sample: Track['sample']
  /** Imported-sound notes that are still sounding. */
  const sounding = new Set<Tone.ToneBufferSource>()
  return {
    trigger(t, time, stepSec) {
      if (t.kind !== 'note') return
      const length = Math.max(0.03, t.lengthSteps * stepSec * 0.95)
      const region = sample && sampleRegion(sample)
      if (sample && region) {
        const rate = 2 ** ((t.pitch - sample.root) / 12)
        // The recording, sped up or slowed down to the note, through the same filter.
        const source = new Tone.ToneBufferSource({
          url: region.buffer,
          context: filter.context,
          playbackRate: rate,
          fadeIn: Math.max(0.003, current.attack),
          fadeOut: Math.max(0.01, current.release),
        }).connect(filter)
        sounding.add(source)
        // Forgotten, not disposed, for the same reason as the drum samples above.
        source.onended = () => sounding.delete(source)
        source.start(time, region.offset, undefined, t.velocity * 0.6)
        // The note's length, or the end of the kept part if that comes first.
        const kept = region.duration === undefined ? Infinity : region.duration / rate
        source.stop(time + Math.min(length, kept))
        return
      }
      synth.triggerAttackRelease(midiToHz(t.pitch), length, time, t.velocity)
    },
    setParams(next) {
      const keys = ['wave', 'cutoff', 'attack', 'release', 'decay', 'sustain', 'thick'] as const
      if (keys.every((key) => next[key] === current[key])) return
      if (next.cutoff !== current.cutoff) filter.frequency.rampTo(next.cutoff, 0.03)
      const thickChanged = (next.thick === true) !== (current.thick === true)
      current = next
      synth.set({ oscillator: oscillatorOf(next), envelope: envelopeOf(next) })
      if (thickChanged) synth.volume.value = next.thick ? -8.5 : -8
    },
    setSamples() {},
    setSample(next) {
      sample = next
    },
    releaseAll() {
      for (const source of sounding) {
        try {
          // Stop means silence now, whatever the sound's release is set to.
          source.fadeOut = 0.02
          source.stop()
        } catch {
          // Already over.
        }
      }
      sounding.clear()
      // PolySynth schedules each note's release (and any not-yet-due attack) on a timer that
      // releaseAll() does not cancel. A disposed synth ignores those timers, so replacing it is
      // the only way to guarantee nothing sounds after Stop or cuts into the next Play.
      const old = synth
      synth = make()
      old.releaseAll()
      old.volume.rampTo(-80, 0.03) // a short fade instead of a click
      setTimeout(() => old.dispose(), 60)
    },
    dispose() {
      for (const source of sounding) source.dispose()
      sounding.clear()
      synth.dispose()
      filter.dispose()
    },
  }
}

/** An audio track: recordings and audio files played as they are, in time with the song. */
function buildAudio(out: Tone.Gain): VoiceNodes {
  const sounding = new Set<Tone.ToneBufferSource>()
  const stopClips = (time?: number) => {
    for (const source of sounding) {
      try {
        source.stop(time)
      } catch {
        // Already over.
      }
    }
    sounding.clear()
  }
  return {
    trigger() {},
    setParams() {},
    setSamples() {},
    setSample() {},
    playClip(clip, time, into) {
      const region = sampleRegion(clip.sample)
      if (!region) return
      // When the clip's first sound belongs, on the audio clock.
      const begins = time - into + (clip.nudge ?? 0)
      const skipped = Math.max(0, time - begins)
      const kept = region.duration ?? region.buffer.duration - region.offset
      if (skipped >= kept) return
      const source = new Tone.ToneBufferSource({
        url: region.buffer,
        context: out.context,
        fadeIn: skipped > 0 ? 0.01 : 0,
        fadeOut: 0.02,
      }).connect(out)
      sounding.add(source)
      // Forgotten, not disposed, for the same reason as the drum samples.
      source.onended = () => sounding.delete(source)
      source.start(
        Math.max(time, begins),
        region.offset + skipped,
        region.duration === undefined ? undefined : region.duration - skipped,
        1,
      )
    },
    stopClips,
    releaseAll: () => stopClips(),
    dispose: () => stopClips(),
  }
}

/**
 * Builds the whole audio graph for a project in the current Tone context, so it must be
 * called inside the context it will play in (the live one, or inside Tone.Offline).
 */
/** Output gain at full master volume; the limiter after it catches the peaks. */
const MASTER_GAIN = 1.4

export function buildRig(p: Project): Rig {
  const limiter = new Tone.Limiter(-1).toDestination()
  const master = new Tone.Gain(MASTER_GAIN).connect(limiter)
  const reverb = new Tone.Convolver({ url: impulseResponse(2.5), normalize: true }).connect(master)
  const reverbLevel = new Tone.Gain(0.6).connect(reverb)
  const delay = new Tone.FeedbackDelay({
    delayTime: stepSeconds(p.bpm) * 3,
    maxDelay: 2,
    feedback: 0.35,
    wet: 1,
  }).connect(master)
  const tracks = new Map<string, TrackNodes>()
  /** "trackId:target" of every setting a curve moved on the last step. */
  let automated = new Set<string>()
  let first = true

  type Ramped = {
    cancelScheduledValues(time: number): unknown
    cancelAndHoldAtTime(time: number): unknown
    setValueAtTime(value: number, time: number): unknown
    linearRampToValueAtTime(value: number, time: number): unknown
    exponentialRampToValueAtTime?(value: number, time: number): unknown
    rampTo(value: number, time: number): unknown
  }
  /** The audio settings one curve moves, with the value each should have for a curve value. */
  const curveParams = (
    nodes: TrackNodes,
    target: CurveTarget,
  ): { param: Ramped; of: (v: number) => number; exp?: boolean }[] => {
    if (target === 'volume') return [{ param: nodes.curveGain.gain, of: (v) => v ** 2 }]
    if (target === 'pan') return [{ param: nodes.panner.pan, of: (v) => v }]
    return [
      { param: nodes.toneLow.frequency, of: (v) => toneFilter(v).lowpass, exp: true },
      { param: nodes.toneHigh.frequency, of: (v) => toneFilter(v).highpass, exp: true },
    ]
  }
  const baseOf = (nodes: TrackNodes, target: CurveTarget) =>
    target === 'volume' ? 1 : nodes.base[target]

  // Loosely typed so it serves gains, pans and filter frequencies alike.
  const set = (param: { value: unknown; rampTo(value: number, time: number): unknown }, value: number) => {
    if (first) param.value = value
    else param.rampTo(value, 0.02)
  }

  const buildTrack = (track: Track, key: string): TrackNodes => {
    const out = new Tone.Gain(0).connect(master)
    const reverbSend = new Tone.Gain(0).connect(reverbLevel)
    const delaySend = new Tone.Gain(0).connect(delay)
    out.fan(reverbSend, delaySend)
    // instrument → tone (low-pass, high-pass) → pan → volume
    const input = new Tone.Gain(1)
    // Q of 0.707 keeps each filter flat up to its corner, so "off" changes nothing audible.
    const toneLow = new Tone.Filter({ frequency: 20000, type: 'lowpass', Q: 0.707 })
    const toneHigh = new Tone.Filter({ frequency: 10, type: 'highpass', Q: 0.707 })
    const panner = new Tone.Panner(0)
    const pumpGain = new Tone.Gain(1)
    const curveGain = new Tone.Gain(1)
    const eq: TrackNodes['eq'] = [
      new Tone.Filter({ type: 'lowshelf', frequency: 200 }),
      new Tone.Filter({ type: 'peaking', frequency: 1000, Q: 0.7 }),
      new Tone.Filter({ type: 'highshelf', frequency: 4000 }),
    ]
    input.chain(...eq, toneLow, toneHigh, pumpGain, curveGain, panner, out)
    const voice =
      track.kind === 'drums'
        ? buildDrums(track.preset as DrumKit, input)
        : track.kind === 'audio'
          ? buildAudio(input)
          : buildSynth(track.params!, input)
    return {
      key,
      out,
      panner,
      pumpGain,
      pump: 0,
      curveGain,
      base: { pan: 0, tone: 0 },
      eq,
      toneLow,
      toneHigh,
      reverbSend,
      delaySend,
      ...voice,
      dispose() {
        voice.dispose()
        for (const n of [input, ...eq, toneLow, toneHigh, pumpGain, curveGain, panner]) n.dispose()
        out.dispose()
        reverbSend.dispose()
        delaySend.dispose()
      },
    }
  }

  const rig: Rig = {
    trigger(t, time, stepSec) {
      try {
        tracks.get(t.trackId)?.trigger(t, time, stepSec)
      } catch (err) {
        // One bad trigger must never stop the transport.
        console.warn('trigger failed', err)
      }
    },
    beat(time, stepSec) {
      for (const nodes of tracks.values()) {
        if (nodes.pump === 0) continue
        const gain = nodes.pumpGain.gain
        // Down at once, then back up over most of the beat.
        gain.cancelScheduledValues(time)
        gain.setValueAtTime(1 - nodes.pump * 0.9, time)
        gain.linearRampToValueAtTime(1, time + stepSec * 3.2)
      }
    },
    playClip(trackId, clip, time, into) {
      try {
        tracks.get(trackId)?.playClip?.(clip, time, into)
      } catch (err) {
        console.warn('clip failed', err)
      }
    },
    stopClips(time) {
      for (const nodes of tracks.values()) nodes.stopClips?.(time)
    },
    automate(points, time, stepSec) {
      const now = new Set<string>()
      for (const point of points) {
        const nodes = tracks.get(point.trackId)
        if (!nodes) continue
        const key = `${point.trackId}:${point.target}`
        now.add(key)
        for (const { param, of, exp } of curveParams(nodes, point.target)) {
          // Drop anything left over from a change of tempo, but keep the glide that ends here.
          param.cancelScheduledValues(time + 0.0001)
          if (automated.has(key)) param.linearRampToValueAtTime(of(point.value), time + 0.008)
          else param.setValueAtTime(of(point.value), time)
          if (exp && param.exponentialRampToValueAtTime) {
            param.exponentialRampToValueAtTime(of(point.next), time + stepSec)
          } else {
            param.linearRampToValueAtTime(of(point.next), time + stepSec)
          }
        }
      }
      // A curve that has ended (the song moved to a pattern without it) hands back to the knob.
      for (const key of automated) {
        if (now.has(key)) continue
        const at = key.lastIndexOf(':')
        const nodes = tracks.get(key.slice(0, at))
        const target = key.slice(at + 1) as CurveTarget
        if (!nodes) continue
        for (const { param, of } of curveParams(nodes, target)) {
          param.cancelScheduledValues(time + 0.0001)
          param.linearRampToValueAtTime(of(baseOf(nodes, target)), time + 0.02)
        }
      }
      automated = now
    },
    sync(project) {
      // Squared, like track volume, so the slider feels even from quiet to loud.
      set(master.gain, MASTER_GAIN * (project.masterVolume ?? 1) ** 2)
      const audible = audibleTrackIds(project)
      const seen = new Set<string>()
      for (const track of project.tracks) {
        seen.add(track.id)
        // Drum kits are rebuilt when the kit changes; synth settings are applied in place.
        const key = track.kind === 'drums' ? `drums:${track.preset}` : track.kind
        let nodes = tracks.get(track.id)
        if (nodes && nodes.key !== key) {
          nodes.dispose()
          nodes = undefined
          // Its curves start afresh on the new nodes.
          for (const target of ['volume', 'tone', 'pan']) automated.delete(`${track.id}:${target}`)
        }
        if (!nodes) {
          nodes = buildTrack(track, key)
          tracks.set(track.id, nodes)
        }
        if (track.params) nodes.setParams(track.params)
        nodes.setSamples(track.samples)
        nodes.setSample(track.sample)
        set(nodes.out.gain, audible.has(track.id) ? track.volume ** 2 : 0)
        const pump = Math.min(1, Math.max(0, track.pump ?? 0))
        if (pump === 0 && nodes.pump !== 0) {
          // Switched off mid-swell: go straight back to full level.
          nodes.pumpGain.gain.cancelScheduledValues(0)
          nodes.pumpGain.gain.rampTo(1, 0.02)
        }
        nodes.pump = pump
        nodes.base = {
          pan: Math.min(1, Math.max(-1, track.pan ?? 0)),
          tone: track.tone ?? 0,
        }
        // A setting that a curve is moving right now is left to the curve.
        if (!automated.has(`${track.id}:pan`)) set(nodes.panner.pan, nodes.base.pan)
        if (!automated.has(`${track.id}:tone`)) {
          const tone = toneFilter(nodes.base.tone)
          set(nodes.toneLow.frequency, tone.lowpass)
          set(nodes.toneHigh.frequency, tone.highpass)
        }
        const eq = track.eq ?? { low: 0, mid: 0, high: 0 }
        // Decibels pass through zero, which only a straight-line ramp does without a jump.
        const bands = [eq.low, eq.mid, eq.high]
        nodes.eq.forEach((band, i) => {
          if (first) band.gain.value = bands[i]
          else band.gain.linearRampTo(bands[i], 0.02)
        })
        set(nodes.reverbSend.gain, track.reverbSend)
        set(nodes.delaySend.gain, track.delaySend)
      }
      for (const [id, nodes] of tracks) {
        if (!seen.has(id)) {
          nodes.dispose()
          tracks.delete(id)
        }
      }
      // Delay repeats on the dotted eighth.
      const delayTime = Math.min(2, stepSeconds(project.bpm) * 3)
      if (first) delay.delayTime.value = delayTime
      else delay.delayTime.rampTo(delayTime, 0.1)
      first = false
    },
    releaseAll() {
      for (const nodes of tracks.values()) nodes.releaseAll()
      // Stopped: every setting a curve was moving goes back to its knob.
      for (const key of automated) {
        const colon = key.lastIndexOf(':')
        const nodes = tracks.get(key.slice(0, colon))
        const target = key.slice(colon + 1) as CurveTarget
        if (!nodes) continue
        const at = Tone.now()
        for (const { param, of } of curveParams(nodes, target)) {
          // From wherever the curve had it, so there is no jump.
          param.cancelAndHoldAtTime(at)
          param.linearRampToValueAtTime(of(baseOf(nodes, target)), at + 0.05)
        }
      }
      automated = new Set()
    },
    dispose() {
      for (const nodes of tracks.values()) nodes.dispose()
      tracks.clear()
      for (const n of [delay, reverbLevel, reverb, master, limiter]) n.dispose()
    },
  }
  rig.sync(p)
  return rig
}
