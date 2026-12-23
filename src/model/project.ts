import type { DrumKit, Pattern, Project, SynthParams, SynthPreset, Track } from './types'

export function newId(): string {
  return crypto.randomUUID()
}

/** Starting sound for each synth preset. The audio layer plays whatever is in track.params. */
export const SYNTH_DEFAULTS: Record<SynthPreset, SynthParams> = {
  bass: { wave: 'sawtooth', cutoff: 700, attack: 0.005, release: 0.15 },
  lead: { wave: 'square', cutoff: 3500, attack: 0.01, release: 0.25 },
  pad: { wave: 'sawtooth', cutoff: 1800, attack: 0.4, release: 1.5 },
  pluck: { wave: 'triangle', cutoff: 5000, attack: 0.002, release: 0.35 },
}

const TRACK_NAMES: Record<DrumKit | SynthPreset, string> = {
  clean: 'Drums',
  '808': '808 Drums',
  lofi: 'Lo-fi Drums',
  bass: 'Bass',
  lead: 'Lead',
  pad: 'Pad',
  pluck: 'Pluck',
}

export function createTrack(kind: 'drums' | 'synth', preset: DrumKit | SynthPreset): Track {
  return {
    id: newId(),
    name: TRACK_NAMES[preset],
    kind,
    preset,
    params: kind === 'synth' ? { ...SYNTH_DEFAULTS[preset as SynthPreset] } : null,
    volume: 0.8,
    mute: false,
    solo: false,
    reverbSend: 0,
    delaySend: 0,
  }
}

export function createPattern(name: string): Pattern {
  return { id: newId(), name, lengthSteps: 16, drumHits: {}, notes: {} }
}

export function createProject(name = 'Untitled'): Project {
  const pattern = createPattern('Pattern 1')
  return {
    version: 1,
    id: newId(),
    name,
    bpm: 120,
    swing: 0,
    tracks: [createTrack('drums', 'clean'), createTrack('synth', 'bass')],
    patterns: [pattern],
    arrangement: [pattern.id],
    updatedAt: Date.now(),
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isTrack(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    (v.kind === 'drums' || v.kind === 'synth') &&
    typeof v.preset === 'string' &&
    typeof v.volume === 'number' &&
    (v.kind === 'drums' || isRecord(v.params))
  )
}

function isPattern(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    (v.lengthSteps === 16 || v.lengthSteps === 32 || v.lengthSteps === 64) &&
    isRecord(v.drumHits) &&
    isRecord(v.notes)
  )
}

/** True when a value loaded from storage is safe to hand to the rest of the app. */
export function isProject(value: unknown): value is Project {
  if (!isRecord(value)) return false
  return (
    value.version === 1 &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.bpm === 'number' &&
    Number.isFinite(value.bpm) &&
    typeof value.swing === 'number' &&
    typeof value.updatedAt === 'number' &&
    Array.isArray(value.tracks) &&
    value.tracks.length > 0 &&
    value.tracks.every(isTrack) &&
    Array.isArray(value.patterns) &&
    value.patterns.length > 0 &&
    value.patterns.every(isPattern) &&
    Array.isArray(value.arrangement) &&
    value.arrangement.every((id) => typeof id === 'string')
  )
}
