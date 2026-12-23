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

export const DRUM_KITS_LIST = ['clean', '808', 'lofi'] as const
export type DrumKit = (typeof DRUM_KITS_LIST)[number]

export const SYNTH_PRESET_LIST = ['bass', 'lead', 'pad', 'pluck'] as const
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
}

export interface Track {
  id: string
  name: string
  kind: 'drums' | 'synth'
  preset: DrumKit | SynthPreset
  /** null for drum tracks. */
  params: SynthParams | null
  volume: number
  mute: boolean
  solo: boolean
  reverbSend: number
  delaySend: number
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
  /** By track id. */
  notes: Record<string, Note[]>
}

export interface Project {
  version: 1
  id: string
  name: string
  bpm: number
  swing: number
  tracks: Track[]
  patterns: Pattern[]
  /** Pattern ids, played in order. */
  arrangement: string[]
  updatedAt: number
}
