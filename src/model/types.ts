export const DRUM_VOICES = [
  'kick',
  'snare',
  'closedHat',
  'openHat',
  'clap',
  'tomLow',
  'tomHigh',
  'rim',
] as const
export type DrumVoice = (typeof DRUM_VOICES)[number]

export const DRUM_KITS_LIST = ['clean', '808', 'lofi', 'house', 'trap', 'rock'] as const
export type DrumKit = (typeof DRUM_KITS_LIST)[number]

export const SYNTH_PRESET_LIST = [
  'bass',
  'sub',
  'lead',
  'bigLead',
  'pad',
  'strings',
  'pluck',
  'keys',
  'organ',
  'bell',
] as const
export type SynthPreset = (typeof SYNTH_PRESET_LIST)[number]

export const PATTERN_LENGTHS = [16, 32, 64] as const
export type PatternLength = (typeof PATTERN_LENGTHS)[number]

export const MAX_STEPS = 64
export const MAX_TRACKS = 8
export const BPM_MIN = 40
export const BPM_MAX = 240
export const SWING_MAX = 0.6
export const PITCH_MIN = 24
export const PITCH_MAX = 96
export const DEFAULT_VELOCITY = 0.8

/** How hard a drum hit or note is played: 1 soft, 2 normal, 3 loud. */
export type Strength = 1 | 2 | 3
export const STRENGTHS = [1, 2, 3] as const
export const STRENGTH_VELOCITY: Record<Strength, number> = { 1: 0.45, 2: DEFAULT_VELOCITY, 3: 1 }

/** The strength a stored velocity counts as. */
export function strengthOf(velocity: number): Strength {
  if (velocity < 0.6) return 1
  return velocity > 0.9 ? 3 : 2
}
export const CUTOFF_MIN = 100
export const CUTOFF_MAX = 10000
export const ATTACK_MIN = 0.001
export const ATTACK_MAX = 1
export const RELEASE_MIN = 0.05
export const RELEASE_MAX = 3

export type Wave = 'sine' | 'triangle' | 'sawtooth' | 'square'

export interface SynthParams {
  wave: Wave
  /** Low-pass cutoff in Hz. */
  cutoff: number
  /** Seconds. */
  attack: number
  /** Seconds. */
  release: number
  /** Seconds the note takes to fall to its held level. Set by the sound; 0.2 when absent. */
  decay?: number
  /** Level a held note settles at, 0 to 1. Set by the sound; 0.6 when absent. */
  sustain?: number
  /** Several slightly detuned copies of the wave, for a wider sound. Set by the sound. */
  thick?: boolean
}

/** Points at an imported audio file kept in the device's sample store. */
export interface SampleRef {
  id: string
  /** Shown in the track settings; usually the file name. */
  name: string
  /** Where the kept part begins and ends, as fractions of the sound. Absent: 0 and 1. */
  start?: number
  end?: number
  /** Played backwards. */
  reverse?: boolean
}

/** An imported sound used as a pitched instrument. */
export interface InstrumentSample extends SampleRef {
  /** The note the recording itself sounds at (MIDI number); notes are tuned from it. */
  root: number
}

export const EQ_BANDS = ['low', 'mid', 'high'] as const
export type EqBand = (typeof EQ_BANDS)[number]
export type Eq = Record<EqBand, number>
export const EQ_MAX_DB = 12

/** What a drawn curve can move over the course of a pattern. */
export const CURVE_TARGETS = ['volume', 'tone', 'pan'] as const
export type CurveTarget = (typeof CURVE_TARGETS)[number]
/** Volume curves scale the track's own volume; tone and pan curves take the knob's place. */
export const CURVE_RANGE: Record<CurveTarget, { min: number; max: number }> = {
  volume: { min: 0, max: 1 },
  tone: { min: -1, max: 1 },
  pan: { min: -1, max: 1 },
}

export type TrackKind = 'drums' | 'synth' | 'audio'
export const MAX_CLIPS = 16
/** How far a clip can be shifted off its step, in seconds, to line a recording up by ear. */
export const NUDGE_MAX = 1

/** A recording or audio file placed on an audio track. */
export interface AudioClip {
  id: string
  sample: SampleRef
  /** The step of the song (counted from its start) the clip begins on. */
  startStep: number
  /** Seconds later (or, below zero, earlier) than that step. Absent means exactly on it. */
  nudge?: number
}

export interface Track {
  id: string
  name: string
  kind: TrackKind
  /** The kit or synth sound; 'audio' for an audio track. */
  preset: DrumKit | SynthPreset | 'audio'
  /** null for drum tracks. */
  params: SynthParams | null
  volume: number
  mute: boolean
  solo: boolean
  reverbSend: number
  delaySend: number
  /** Left (-1) to right (1); absent means centre. */
  pan?: number
  /**
   * One-knob filter: below 0 it removes highs (darker), above 0 it removes lows (thinner).
   * -1 to 1; absent or 0 means off.
   */
  tone?: number
  /**
   * Ducks the track on every beat and lets it swell back, the "pumping" of dance music.
   * 0 to 1; absent or 0 means off.
   */
  pump?: number
  /** Three-band EQ in decibels, each -12 to 12. Absent means flat. */
  eq?: Eq
  /** Drum tracks: level of each sound, 0 to 1. A sound that is not listed is at full level. */
  voiceLevels?: Partial<Record<DrumVoice, number>>
  /** Drum tracks: sounds replaced by an imported audio file. */
  samples?: Partial<Record<DrumVoice, SampleRef>>
  /** Audio tracks: what is on the track, in no particular order. */
  clips?: AudioClip[]
  /** Synth tracks: an imported sound played at the pitch of each note, instead of the synth. */
  sample?: InstrumentSample
}

export interface Note {
  id: string
  step: number
  lengthSteps: number
  pitch: number
  velocity: number
}

export interface Pattern {
  id: string
  name: string
  lengthSteps: PatternLength
  /** By track id. Hit arrays always have MAX_STEPS entries. */
  drumHits: Record<string, Partial<Record<DrumVoice, boolean[]>>>
  /**
   * By track id: the strength of each hit, where it is not normal. Absent (as in projects
   * saved before strengths existed), 0 or 2 all mean normal. Arrays have MAX_STEPS entries.
   */
  hitLevels?: Record<string, Partial<Record<DrumVoice, number[]>>>
  /** By track id. */
  notes: Record<string, Note[]>
  /**
   * By track id: curves drawn for this pattern, one value per step (MAX_STEPS entries). The
   * setting glides from each step's value to the next.
   */
  curves?: Record<string, Partial<Record<CurveTarget, number[]>>>
}

export interface Project {
  version: 1
  id: string
  name: string
  bpm: number
  swing: number
  /** Overall output level, 0 to 1. Absent (older projects) means full. */
  masterVolume?: number
  /** The key the song is in, if one has been chosen; the piano roll keeps notes to it. */
  key?: MusicalKey
  tracks: Track[]
  patterns: Pattern[]
  /** Pattern ids, played in order. */
  arrangement: string[]
  updatedAt: number
}

/** What one track plays in one pattern, lifted out so it can be pasted somewhere else. */
export type Part =
  | {
      kind: 'drums'
      hits: Partial<Record<DrumVoice, boolean[]>>
      levels: Partial<Record<DrumVoice, number[]>>
    }
  | { kind: 'synth'; notes: Omit<Note, 'id'>[] }

/** The filter settings a tone value stands for, in Hz. Wide open at 0. */
export function toneFilter(tone: number): { lowpass: number; highpass: number } {
  const t = Number.isFinite(tone) ? Math.min(1, Math.max(-1, tone)) : 0
  return {
    lowpass: t < 0 ? 20000 * (200 / 20000) ** -t : 20000,
    // Off sits well below anything audible so that it leaves deep kicks alone.
    highpass: t > 0 ? 20 * (4000 / 20) ** t : 10,
  }
}

export type ScaleName =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'pentatonicMajor'
  | 'pentatonicMinor'
  | 'blues'

export interface MusicalKey {
  /** 0 is C, 1 is C sharp, up to 11 for B. */
  root: number
  scale: ScaleName
}
