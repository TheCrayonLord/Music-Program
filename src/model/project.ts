import {
  BPM_MAX,
  BPM_MIN,
  DRUM_KITS_LIST,
  MAX_STEPS,
  MAX_TRACKS,
  PITCH_MAX,
  PITCH_MIN,
  SWING_MAX,
  SYNTH_PRESET_LIST,
} from './types'
import type {
  DrumKit,
  DrumVoice,
  Note,
  Pattern,
  PatternLength,
  Project,
  SynthParams,
  SynthPreset,
  Track,
} from './types'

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

// ---------------------------------------------------------------------------
// Edits. Every edit is pure: it returns a new project, or the same object when
// there is nothing to change (unknown id, out-of-range input, no-op).
// ---------------------------------------------------------------------------

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function mapPattern(p: Project, patternId: string, fn: (pat: Pattern) => Pattern): Project {
  let changed = false
  const patterns = p.patterns.map((pat) => {
    if (pat.id !== patternId) return pat
    const next = fn(pat)
    if (next !== pat) changed = true
    return next
  })
  return changed ? { ...p, patterns } : p
}

function findTrack(p: Project, trackId: string): Track | undefined {
  return p.tracks.find((t) => t.id === trackId)
}

export function setBpm(p: Project, bpm: number): Project {
  if (!Number.isFinite(bpm)) return p
  const next = clamp(Math.round(bpm), BPM_MIN, BPM_MAX)
  return next === p.bpm ? p : { ...p, bpm: next }
}

export function setSwing(p: Project, swing: number): Project {
  if (!Number.isFinite(swing)) return p
  const next = clamp(swing, 0, SWING_MAX)
  return next === p.swing ? p : { ...p, swing: next }
}

export function renameProject(p: Project, name: string): Project {
  const next = name.trim() || 'Untitled'
  return next === p.name ? p : { ...p, name: next }
}

function presetFitsKind(kind: 'drums' | 'synth', preset: string): boolean {
  const list: readonly string[] = kind === 'drums' ? DRUM_KITS_LIST : SYNTH_PRESET_LIST
  return list.includes(preset)
}

export function addTrack(
  p: Project,
  kind: 'drums' | 'synth',
  preset: DrumKit | SynthPreset,
): Project {
  if (p.tracks.length >= MAX_TRACKS || !presetFitsKind(kind, preset)) return p
  return { ...p, tracks: [...p.tracks, createTrack(kind, preset)] }
}

export function removeTrack(p: Project, trackId: string): Project {
  if (p.tracks.length <= 1 || !findTrack(p, trackId)) return p
  return {
    ...p,
    tracks: p.tracks.filter((t) => t.id !== trackId),
    patterns: p.patterns.map((pat) => {
      const { [trackId]: _hits, ...drumHits } = pat.drumHits
      const { [trackId]: _notes, ...notes } = pat.notes
      return { ...pat, drumHits, notes }
    }),
  }
}

export function updateTrack(
  p: Project,
  trackId: string,
  patch: Partial<Omit<Track, 'id' | 'kind'>>,
): Project {
  const track = findTrack(p, trackId)
  if (!track) return p
  const next: Track = { ...track, ...patch, id: track.id, kind: track.kind }
  if (!presetFitsKind(next.kind, next.preset)) next.preset = track.preset
  if (next.kind === 'drums') next.params = null
  else if (!next.params) next.params = track.params
  for (const key of ['volume', 'reverbSend', 'delaySend'] as const) {
    next[key] = Number.isFinite(next[key]) ? clamp(next[key], 0, 1) : track[key]
  }
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? next : t)) }
}

export function toggleHit(
  p: Project,
  patternId: string,
  trackId: string,
  voice: DrumVoice,
  step: number,
): Project {
  if (findTrack(p, trackId)?.kind !== 'drums') return p
  if (!Number.isInteger(step) || step < 0 || step >= MAX_STEPS) return p
  return mapPattern(p, patternId, (pat) => {
    const trackHits = pat.drumHits[trackId] ?? {}
    const hits = Array.from({ length: MAX_STEPS }, (_, i) => trackHits[voice]?.[i] === true)
    hits[step] = !hits[step]
    return { ...pat, drumHits: { ...pat.drumHits, [trackId]: { ...trackHits, [voice]: hits } } }
  })
}

function cleanNote(n: Note): Note {
  const num = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback)
  return {
    id: n.id,
    step: clamp(Math.round(num(n.step, 0)), 0, MAX_STEPS - 1),
    lengthSteps: clamp(Math.round(num(n.lengthSteps, 1)), 1, MAX_STEPS),
    pitch: clamp(Math.round(num(n.pitch, 60)), PITCH_MIN, PITCH_MAX),
    velocity: clamp(num(n.velocity, 0.8), 0, 1),
  }
}

export function addNote(
  p: Project,
  patternId: string,
  trackId: string,
  note: Omit<Note, 'id'>,
): Project {
  if (findTrack(p, trackId)?.kind !== 'synth') return p
  const added = cleanNote({ ...note, id: newId() })
  return mapPattern(p, patternId, (pat) => {
    const others = (pat.notes[trackId] ?? []).filter(
      (n) => !(n.step === added.step && n.pitch === added.pitch),
    )
    return { ...pat, notes: { ...pat.notes, [trackId]: [...others, added] } }
  })
}

export function updateNote(
  p: Project,
  patternId: string,
  trackId: string,
  noteId: string,
  patch: Partial<Omit<Note, 'id'>>,
): Project {
  return mapPattern(p, patternId, (pat) => {
    const notes = pat.notes[trackId] ?? []
    const current = notes.find((n) => n.id === noteId)
    if (!current) return pat
    const next = cleanNote({ ...current, ...patch, id: noteId })
    // Landing on another note's step and pitch replaces that note.
    const kept = notes.filter(
      (n) => n.id === noteId || !(n.step === next.step && n.pitch === next.pitch),
    )
    return {
      ...pat,
      notes: { ...pat.notes, [trackId]: kept.map((n) => (n.id === noteId ? next : n)) },
    }
  })
}

export function removeNote(
  p: Project,
  patternId: string,
  trackId: string,
  noteId: string,
): Project {
  return mapPattern(p, patternId, (pat) => {
    const notes = pat.notes[trackId] ?? []
    if (!notes.some((n) => n.id === noteId)) return pat
    return { ...pat, notes: { ...pat.notes, [trackId]: notes.filter((n) => n.id !== noteId) } }
  })
}

function nextPatternName(p: Project): string {
  const names = new Set(p.patterns.map((pat) => pat.name))
  let n = p.patterns.length + 1
  while (names.has(`Pattern ${n}`)) n++
  return `Pattern ${n}`
}

export function addPattern(p: Project): Project {
  const pattern = createPattern(nextPatternName(p))
  return { ...p, patterns: [...p.patterns, pattern], arrangement: [...p.arrangement, pattern.id] }
}

export function duplicatePattern(p: Project, patternId: string): Project {
  const source = p.patterns.find((pat) => pat.id === patternId)
  if (!source) return p
  const copy: Pattern = { ...structuredClone(source), id: newId(), name: nextPatternName(p) }
  for (const notes of Object.values(copy.notes)) for (const n of notes) n.id = newId()
  return { ...p, patterns: [...p.patterns, copy], arrangement: [...p.arrangement, copy.id] }
}

export function renamePattern(p: Project, patternId: string, name: string): Project {
  const next = name.trim()
  if (!next) return p
  return mapPattern(p, patternId, (pat) => (pat.name === next ? pat : { ...pat, name: next }))
}

export function removePattern(p: Project, patternId: string): Project {
  if (p.patterns.length <= 1 || !p.patterns.some((pat) => pat.id === patternId)) return p
  const patterns = p.patterns.filter((pat) => pat.id !== patternId)
  const arrangement = p.arrangement.filter((id) => id !== patternId)
  return { ...p, patterns, arrangement: arrangement.length ? arrangement : [patterns[0].id] }
}

export function setPatternLength(p: Project, patternId: string, length: PatternLength): Project {
  if (length !== 16 && length !== 32 && length !== 64) return p
  return mapPattern(p, patternId, (pat) =>
    pat.lengthSteps === length ? pat : { ...pat, lengthSteps: length },
  )
}

export function clearPatternTrack(p: Project, patternId: string, trackId: string): Project {
  return mapPattern(p, patternId, (pat) => {
    if (!(trackId in pat.drumHits) && !(trackId in pat.notes)) return pat
    const { [trackId]: _hits, ...drumHits } = pat.drumHits
    const { [trackId]: _notes, ...notes } = pat.notes
    return { ...pat, drumHits, notes }
  })
}

export function setArrangement(p: Project, arrangement: string[]): Project {
  const known = new Set(p.patterns.map((pat) => pat.id))
  const next = arrangement.filter((id) => known.has(id))
  return next.length ? { ...p, arrangement: next } : p
}

/** Tracks that should make sound: mute wins over solo, any solo silences the rest. */
export function audibleTrackIds(p: Project): Set<string> {
  const anySolo = p.tracks.some((t) => t.solo)
  return new Set(p.tracks.filter((t) => !t.mute && (!anySolo || t.solo)).map((t) => t.id))
}
