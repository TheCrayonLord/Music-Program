import { isKey } from './scale'
import {
  BPM_MAX,
  MAX_CLIPS,
  NUDGE_MAX,
  BPM_MIN,
  CURVE_RANGE,
  CURVE_TARGETS,
  EQ_BANDS,
  EQ_MAX_DB,
  ATTACK_MAX,
  ATTACK_MIN,
  CUTOFF_MAX,
  CUTOFF_MIN,
  DRUM_VOICES,
  RELEASE_MAX,
  RELEASE_MIN,
  DRUM_KITS_LIST,
  MAX_STEPS,
  MAX_TRACKS,
  PITCH_MAX,
  PITCH_MIN,
  SWING_MAX,
  SYNTH_PRESET_LIST,
} from './types'
import type {
  AudioClip,
  TrackKind,
  CurveTarget,
  EqBand,
  DrumVoice,
  Note,
  Pattern,
  Part,
  InstrumentSample,
  MusicalKey,
  PatternLength,
  SampleRef,
  Strength,
  Project,
  SynthParams,
  SynthPreset,
  Track,
} from './types'

export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Plain-http pages (a dev server opened from a phone) have no randomUUID.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Starting sound for each synth preset. The audio layer plays whatever is in track.params. */
export const SYNTH_DEFAULTS: Record<SynthPreset, SynthParams> = {
  bass: { wave: 'sawtooth', cutoff: 700, attack: 0.005, release: 0.15 },
  lead: { wave: 'square', cutoff: 3500, attack: 0.01, release: 0.25 },
  pad: { wave: 'sawtooth', cutoff: 1800, attack: 0.4, release: 1.5 },
  pluck: { wave: 'triangle', cutoff: 5000, attack: 0.002, release: 0.35 },
  sub: { wave: 'sine', cutoff: 500, attack: 0.005, release: 0.2, sustain: 0.9 },
  bigLead: { wave: 'sawtooth', cutoff: 6000, attack: 0.01, release: 0.4, sustain: 0.7, thick: true },
  strings: { wave: 'sawtooth', cutoff: 2600, attack: 0.25, release: 1.2, sustain: 0.8, thick: true },
  keys: { wave: 'triangle', cutoff: 4000, attack: 0.003, release: 0.6, decay: 0.5, sustain: 0.25 },
  organ: { wave: 'square', cutoff: 2200, attack: 0.01, release: 0.08, sustain: 1 },
  bell: { wave: 'sine', cutoff: 9000, attack: 0.001, release: 1.8, decay: 1.2, sustain: 0 },
}

const TRACK_NAMES: Record<Track['preset'], string> = {
  audio: 'Audio',
  clean: 'Drums',
  '808': '808 Drums',
  lofi: 'Lo-fi Drums',
  bass: 'Bass',
  lead: 'Lead',
  pad: 'Pad',
  pluck: 'Pluck',
  house: 'House Drums',
  trap: 'Trap Drums',
  rock: 'Rock Drums',
  sub: 'Sub Bass',
  bigLead: 'Big Lead',
  strings: 'Strings',
  keys: 'Keys',
  organ: 'Organ',
  bell: 'Bell',
}

export function createTrack(kind: TrackKind, preset: Track['preset']): Track {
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

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isSynthParams(v: unknown): boolean {
  return (
    isRecord(v) &&
    ['sine', 'triangle', 'sawtooth', 'square'].includes(v.wave as string) &&
    isNum(v.cutoff) &&
    isNum(v.attack) &&
    isNum(v.release) &&
    (v.decay === undefined || isNum(v.decay)) &&
    (v.sustain === undefined || isNum(v.sustain)) &&
    (v.thick === undefined || typeof v.thick === 'boolean')
  )
}

/** A value stored under the record's own key, never one inherited from Object.prototype. */
const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined

function isSampleRef(v: unknown): v is SampleRef {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    v.id.length <= 100 &&
    !(v.id in Object.prototype) &&
    typeof v.name === 'string' &&
    v.name.length <= 200 &&
    (v.start === undefined || isNum(v.start)) &&
    (v.end === undefined || isNum(v.end)) &&
    (v.reverse === undefined || typeof v.reverse === 'boolean')
  )
}

/** Shortest part of a sound that may be kept, as a fraction of it. */
const MIN_KEPT = 0.01

/** The trim and reverse settings of a sample, tidied; defaults are left out. */
function trimOf(ref: { start?: number; end?: number; reverse?: boolean }): {
  start?: number
  end?: number
  reverse?: true
} {
  const start = Number.isFinite(ref.start) ? clamp(ref.start!, 0, 1 - MIN_KEPT) : 0
  const end = Number.isFinite(ref.end) ? clamp(ref.end!, start + MIN_KEPT, 1) : 1
  return {
    ...(start > 0 ? { start } : {}),
    ...(end < 1 ? { end } : {}),
    ...(ref.reverse === true ? { reverse: true as const } : {}),
  }
}

/** A sample with a trim change applied; the same object when nothing changes. */
function trimmed<T extends SampleRef>(current: T, patch: Trim): T {
  let start = current.start ?? 0
  let end = current.end ?? 1
  if (patch.end !== undefined) end = clamp(patch.end, MIN_KEPT, 1)
  if (patch.start !== undefined) start = clamp(patch.start, 0, end - MIN_KEPT)
  end = Math.max(end, start + MIN_KEPT)
  const reverse = patch.reverse ?? current.reverse ?? false
  const { start: _s, end: _e, reverse: _r, ...bare } = current
  const next = { ...bare, ...trimOf({ start, end, reverse }) } as T
  const same =
    (next.start ?? 0) === (current.start ?? 0) &&
    (next.end ?? 1) === (current.end ?? 1) &&
    (next.reverse ?? false) === (current.reverse ?? false)
  return same ? current : next
}

export interface Trim {
  start?: number
  end?: number
  reverse?: boolean
}

/**
 * Trims or reverses an imported sound: one drum of a kit, or the sound of an instrument
 * track. The start and end push against each other rather than cross.
 */
export function trimSample(
  p: Project,
  trackId: string,
  slot: DrumVoice | 'instrument',
  patch: Trim,
): Project {
  const track = findTrack(p, trackId)
  if (!track) return p
  const current =
    slot === 'instrument'
      ? track.kind === 'synth'
        ? track.sample
        : undefined
      : track.kind === 'drums'
        ? own(track.samples as Record<string, SampleRef> | undefined, slot)
        : undefined
  if (!current) return p
  if ([patch.start, patch.end].some((v) => v !== undefined && !Number.isFinite(v))) return p
  const next = trimmed(current, patch)
  if (next === current) return p
  const changed: Track =
    slot === 'instrument'
      ? { ...track, sample: next as InstrumentSample }
      : { ...track, samples: { ...track.samples, [slot]: next } }
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? changed : t)) }
}

function isClip(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    isSampleRef(v.sample) &&
    isNum(v.startStep) &&
    (v.nudge === undefined || isNum(v.nudge))
  )
}

/** Longest song an audio clip can be placed in, in steps (far beyond any real one). */
const MAX_SONG_STEPS = 100_000

function isTrack(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    (v.kind === 'drums' || v.kind === 'synth' || v.kind === 'audio') &&
    typeof v.preset === 'string' &&
    presetFitsKind(v.kind, v.preset) &&
    isNum(v.volume) &&
    isNum(v.reverbSend) &&
    isNum(v.delaySend) &&
    typeof v.mute === 'boolean' &&
    typeof v.solo === 'boolean' &&
    (v.kind !== 'synth' || isSynthParams(v.params)) &&
    (v.clips === undefined || (Array.isArray(v.clips) && v.clips.every(isClip))) &&
    (v.pan === undefined || isNum(v.pan)) &&
    (v.tone === undefined || isNum(v.tone)) &&
    (v.pump === undefined || isNum(v.pump)) &&
    (v.eq === undefined || (isRecord(v.eq) && EQ_BANDS.every((b) => isNum((v.eq as Record<string, unknown>)[b])))) &&
    (v.voiceLevels === undefined ||
      (isRecord(v.voiceLevels) && Object.values(v.voiceLevels).every(isNum))) &&
    (v.samples === undefined ||
      (isRecord(v.samples) && Object.values(v.samples).every(isSampleRef))) &&
    (v.sample === undefined || (isSampleRef(v.sample) && isNum((v.sample as { root?: unknown }).root)))
  )
}

function isNote(v: unknown): boolean {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    isNum(v.step) &&
    isNum(v.lengthSteps) &&
    isNum(v.pitch) &&
    isNum(v.velocity)
  )
}

function isPattern(v: unknown): boolean {
  if (!isRecord(v)) return false
  if (typeof v.id !== 'string' || typeof v.name !== 'string') return false
  if (v.lengthSteps !== 16 && v.lengthSteps !== 32 && v.lengthSteps !== 64) return false
  if (!isRecord(v.drumHits) || !isRecord(v.notes)) return false
  const hitsOk = Object.values(v.drumHits).every(
    (byVoice) =>
      isRecord(byVoice) &&
      Object.values(byVoice).every(
        (hits) =>
          Array.isArray(hits) &&
          hits.length === MAX_STEPS &&
          hits.every((h) => typeof h === 'boolean'),
      ),
  )
  const levelsOk =
    v.hitLevels === undefined ||
    (isRecord(v.hitLevels) &&
      Object.values(v.hitLevels).every(
        (byVoice) =>
          isRecord(byVoice) &&
          Object.values(byVoice).every(
            (levels) =>
              Array.isArray(levels) && levels.length === MAX_STEPS && levels.every(isNum),
          ),
      ))
  if (!levelsOk) return false
  const curvesOk =
    v.curves === undefined ||
    (isRecord(v.curves) &&
      Object.values(v.curves).every(
        (byTarget) =>
          isRecord(byTarget) &&
          Object.entries(byTarget).every(
            ([target, values]) =>
              (CURVE_TARGETS as readonly string[]).includes(target) &&
              Array.isArray(values) &&
              values.length === MAX_STEPS &&
              values.every(isNum),
          ),
      ))
  if (!curvesOk) return false
  const notesOk = Object.values(v.notes).every(
    (notes) => Array.isArray(notes) && notes.every(isNote),
  )
  return hitsOk && notesOk
}

/**
 * Ids are used as object keys, so each must be unique and must not be the name of something
 * every object already has ("constructor", "__proto__", ...).
 */
function idsAreSafe(ids: string[]): boolean {
  return new Set(ids).size === ids.length && ids.every((id) => !(id in Object.prototype))
}

/** True when a value loaded from storage is safe to hand to the rest of the app. */
export function isProject(value: unknown): value is Project {
  if (!isRecord(value)) return false
  if (value.version !== 1 || typeof value.id !== 'string' || typeof value.name !== 'string') {
    return false
  }
  if (!isNum(value.bpm) || value.bpm < BPM_MIN || value.bpm > BPM_MAX) return false
  if (!isNum(value.swing) || value.swing < 0 || value.swing > SWING_MAX) return false
  if (!isNum(value.updatedAt)) return false
  if (value.masterVolume !== undefined && !isNum(value.masterVolume)) return false
  if (value.key !== undefined && !isKey(value.key)) return false
  const { tracks, patterns, arrangement } = value
  if (!Array.isArray(tracks) || tracks.length < 1 || tracks.length > MAX_TRACKS) return false
  if (!tracks.every(isTrack)) return false
  if (!Array.isArray(patterns) || patterns.length < 1 || !patterns.every(isPattern)) return false
  if (!idsAreSafe(tracks.map((t: Track) => t.id))) return false
  const ids = new Set(patterns.map((pat: Pattern) => pat.id))
  if (!idsAreSafe([...patterns.map((pat: Pattern) => pat.id)])) return false
  return (
    Array.isArray(arrangement) &&
    arrangement.length > 0 &&
    arrangement.every((id) => typeof id === 'string' && ids.has(id))
  )
}

/** The most notes one track may bring into one pattern from a file. */
const MAX_IMPORTED_NOTES = 1024

/**
 * Rebuilds a project that came from outside the app (a backup file) under fresh ids, keeping
 * only what the app itself could have made: known tracks and voices, names of normal length,
 * in-range values and a sane number of notes. The result is a new project.
 */
export function sanitizeProject(
  p: Project,
  /** Old id → new id of the samples that came with the project; other references are dropped. */
  sampleIds: ReadonlyMap<string, string> = new Map(),
): Project {
  const trackIds = new Map(p.tracks.map((t) => [t.id, newId()]))
  const patternIds = new Map(p.patterns.map((pat) => [pat.id, newId()]))
  const keptSamples = (t: Track) => {
    const kept: Partial<Record<DrumVoice, SampleRef>> = {}
    for (const voice of DRUM_VOICES) {
      const ref = own(t.samples as Record<string, SampleRef> | undefined, voice)
      const id = ref && sampleIds.get(ref.id)
      if (ref && id) {
        kept[voice] = { id, name: ref.name.trim().slice(0, 60) || 'Sample', ...trimOf(ref) }
      }
    }
    return Object.keys(kept).length > 0 ? { samples: kept } : {}
  }

  const tracks: Track[] = p.tracks.map((t) => ({
    id: trackIds.get(t.id)!,
    name: t.name.trim().slice(0, 40) || 'Track',
    kind: t.kind,
    preset: t.preset,
    params: t.kind === 'synth' && t.params ? cleanParams(t.params, t.params) : null,
    volume: clamp(t.volume, 0, 1),
    mute: t.mute,
    solo: t.solo,
    reverbSend: clamp(t.reverbSend, 0, 1),
    delaySend: clamp(t.delaySend, 0, 1),
    ...(t.pan ? { pan: clamp(t.pan, -1, 1) } : {}),
    ...(t.tone ? { tone: clamp(t.tone, -1, 1) } : {}),
    ...(t.pump ? { pump: clamp(t.pump, 0, 1) } : {}),
    ...(t.eq && EQ_BANDS.some((b) => t.eq![b] !== 0)
      ? {
          eq: {
            low: clamp(t.eq.low, -EQ_MAX_DB, EQ_MAX_DB),
            mid: clamp(t.eq.mid, -EQ_MAX_DB, EQ_MAX_DB),
            high: clamp(t.eq.high, -EQ_MAX_DB, EQ_MAX_DB),
          },
        }
      : {}),
    ...(t.kind === 'drums' && t.voiceLevels
      ? {
          voiceLevels: Object.fromEntries(
            DRUM_VOICES.filter((v) => Object.hasOwn(t.voiceLevels!, v)).map((v) => [
              v,
              clamp(t.voiceLevels![v]!, 0, 1),
            ]),
          ),
        }
      : {}),
    ...(t.kind === 'drums' && t.samples ? keptSamples(t) : {}),
    ...(t.kind === 'audio'
      ? {
          clips: (t.clips ?? [])
            .filter((c) => sampleIds.has(c.sample.id))
            .slice(0, MAX_CLIPS)
            .map((c) => ({
              id: newId(),
              sample: {
                id: sampleIds.get(c.sample.id)!,
                name: c.sample.name.trim().slice(0, 60) || 'Take',
                ...trimOf(c.sample),
              },
              startStep: clamp(Math.round(c.startStep), 0, MAX_SONG_STEPS),
              ...(c.nudge ? { nudge: clamp(c.nudge, -NUDGE_MAX, NUDGE_MAX) } : {}),
            })),
        }
      : {}),
    ...(t.kind === 'synth' && t.sample && sampleIds.has(t.sample.id)
      ? {
          sample: {
            id: sampleIds.get(t.sample.id)!,
            name: t.sample.name.trim().slice(0, 60) || 'Sample',
            root: clamp(Math.round(t.sample.root), PITCH_MIN, PITCH_MAX),
            ...trimOf(t.sample),
          },
        }
      : {}),
  }))

  const patterns: Pattern[] = p.patterns.map((pat, i) => {
    const next: Pattern = {
      id: patternIds.get(pat.id)!,
      name: pat.name.trim().slice(0, 40) || `Pattern ${i + 1}`,
      lengthSteps: pat.lengthSteps,
      drumHits: {},
      hitLevels: {},
      notes: {},
    }
    for (const t of p.tracks) {
      const id = trackIds.get(t.id)!
      const curves = own(pat.curves, t.id)
      if (curves) {
        const kept: Partial<Record<CurveTarget, number[]>> = {}
        for (const target of CURVE_TARGETS) {
          const values = own(curves as Record<string, number[]>, target)
          if (!values) continue
          const { min, max } = CURVE_RANGE[target]
          kept[target] = Array.from({ length: MAX_STEPS }, (_, i) =>
            Number.isFinite(values[i]) ? clamp(values[i], min, max) : target === 'volume' ? 1 : 0,
          )
        }
        if (Object.keys(kept).length) (next.curves ??= {})[id] = kept
      }
      if (t.kind === 'drums') {
        const hits = own(pat.drumHits, t.id)
        const levels = own(pat.hitLevels, t.id)
        if (!hits) continue
        next.drumHits[id] = {}
        next.hitLevels![id] = {}
        for (const voice of DRUM_VOICES) {
          const voiceHits = own(hits as Record<string, boolean[]>, voice)
          if (!voiceHits) continue
          const voiceLevels = levels ? own(levels as Record<string, number[]>, voice) : undefined
          next.drumHits[id][voice] = Array.from({ length: MAX_STEPS }, (_, s) => voiceHits[s] === true)
          next.hitLevels![id][voice] = Array.from({ length: MAX_STEPS }, (_, s) => {
            const level = voiceLevels?.[s]
            return level === 1 || level === 3 ? level : 0
          })
        }
      } else {
        const notes = own(pat.notes, t.id)
        if (!notes) continue
        next.notes[id] = notes
          .filter(noteIsFinite)
          .slice(0, MAX_IMPORTED_NOTES)
          .map((n) => cleanNote({ ...n, id: newId() }))
      }
    }
    return next
  })

  return {
    version: 1,
    id: newId(),
    name: p.name.trim().slice(0, 60) || 'Untitled',
    bpm: clamp(Math.round(p.bpm), BPM_MIN, BPM_MAX),
    swing: clamp(p.swing, 0, SWING_MAX),
    ...(p.masterVolume === undefined ? {} : { masterVolume: clamp(p.masterVolume, 0, 1) }),
    ...(p.key ? { key: { root: p.key.root, scale: p.key.scale } } : {}),
    tracks,
    patterns,
    arrangement: p.arrangement.map((id) => patternIds.get(id)!).filter(Boolean),
    updatedAt: Date.now(),
  }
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

/** Overall output level, 0 to 1. */
export function setMasterVolume(p: Project, volume: number): Project {
  if (!Number.isFinite(volume)) return p
  const next = clamp(volume, 0, 1)
  return next === (p.masterVolume ?? 1) ? p : { ...p, masterVolume: next }
}

/** The level of one sound of a drum track, 0 to 1; full unless it has been turned down. */
export function voiceLevel(track: Track, voice: DrumVoice): number {
  const level = track.voiceLevels?.[voice]
  return typeof level === 'number' && Number.isFinite(level) ? clamp(level, 0, 1) : 1
}

export function setVoiceLevel(
  p: Project,
  trackId: string,
  voice: DrumVoice,
  level: number,
): Project {
  const track = findTrack(p, trackId)
  if (!track || track.kind !== 'drums') return p
  if (!DRUM_VOICES.includes(voice) || !Number.isFinite(level)) return p
  const next = clamp(level, 0, 1)
  if (next === voiceLevel(track, voice)) return p
  const changed: Track = { ...track, voiceLevels: { ...track.voiceLevels, [voice]: next } }
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? changed : t)) }
}

/** Replaces one sound of a drum track with an imported sample, or (null) puts the built-in back. */
export function setVoiceSample(
  p: Project,
  trackId: string,
  voice: DrumVoice,
  sample: SampleRef | null,
): Project {
  const track = findTrack(p, trackId)
  if (!track || track.kind !== 'drums' || !DRUM_VOICES.includes(voice)) return p
  const current = track.samples?.[voice]
  let samples: Partial<Record<DrumVoice, SampleRef>>
  if (sample === null) {
    if (!current) return p
    const { [voice]: _gone, ...rest } = track.samples!
    samples = rest
  } else {
    if (typeof sample.name !== 'string') return p
    const next = { id: sample.id, name: sample.name.trim().slice(0, 60) || 'Sample' }
    if (!isSampleRef(next)) return p
    if (current && current.id === next.id && current.name === next.name) return p
    samples = { ...track.samples, [voice]: next }
  }
  const changed: Track = { ...track, samples }
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? changed : t)) }
}

/**
 * Makes a synth track play an imported sound, tuned from the note the recording sounds at
 * (middle C unless given), or (null) goes back to the built-in synth.
 */
export function setTrackSample(
  p: Project,
  trackId: string,
  sample: (SampleRef & { root?: number }) | null,
): Project {
  const track = findTrack(p, trackId)
  if (!track || track.kind !== 'synth') return p
  let changed: Track
  if (sample === null) {
    if (!track.sample) return p
    const { sample: _gone, ...rest } = track
    changed = rest
  } else {
    if (typeof sample.name !== 'string') return p
    const root = Number.isFinite(sample.root) ? Math.round(sample.root!) : 60
    const next: InstrumentSample = {
      id: sample.id,
      name: sample.name.trim().slice(0, 60) || 'Sample',
      root: clamp(root, PITCH_MIN, PITCH_MAX),
      // The same sound keeps its trim when only its note changes.
      ...(track.sample?.id === sample.id ? trimOf(track.sample) : trimOf(sample)),
    }
    if (!isSampleRef(next)) return p
    const now = track.sample
    if (now && now.id === next.id && now.name === next.name && now.root === next.root) return p
    changed = { ...track, sample: next }
  }
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? changed : t)) }
}

function mapClips(
  p: Project,
  trackId: string,
  fn: (clips: AudioClip[]) => AudioClip[],
): Project {
  const track = findTrack(p, trackId)
  if (!track || track.kind !== 'audio') return p
  const before = track.clips ?? []
  const clips = fn(before)
  if (clips === before) return p
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...track, clips } : t)) }
}

/** Puts a recording or audio file on an audio track, starting on a step of the song. */
export function addClip(p: Project, trackId: string, sample: SampleRef, startStep: number): Project {
  if (!Number.isFinite(startStep) || !isSampleRef(sample)) return p
  return mapClips(p, trackId, (clips) =>
    clips.length >= MAX_CLIPS
      ? clips
      : [
          ...clips,
          {
            id: newId(),
            sample: { id: sample.id, name: sample.name.trim().slice(0, 60) || 'Take', ...trimOf(sample) },
            startStep: clamp(Math.round(startStep), 0, MAX_SONG_STEPS),
          },
        ],
  )
}

export function removeClip(p: Project, trackId: string, clipId: string): Project {
  return mapClips(p, trackId, (clips) =>
    clips.some((c) => c.id === clipId) ? clips.filter((c) => c.id !== clipId) : clips,
  )
}

/** Moves a clip to another step of the song, or shifts it by a fraction of a second. */
export function moveClip(
  p: Project,
  trackId: string,
  clipId: string,
  to: { startStep?: number; nudge?: number },
): Project {
  if ([to.startStep, to.nudge].some((v) => v !== undefined && !Number.isFinite(v))) return p
  return mapClips(p, trackId, (clips) => {
    const clip = clips.find((c) => c.id === clipId)
    if (!clip) return clips
    const startStep =
      to.startStep === undefined ? clip.startStep : clamp(Math.round(to.startStep), 0, MAX_SONG_STEPS)
    const nudge = to.nudge === undefined ? (clip.nudge ?? 0) : clamp(to.nudge, -NUDGE_MAX, NUDGE_MAX)
    if (startStep === clip.startStep && nudge === (clip.nudge ?? 0)) return clips
    const { nudge: _old, ...rest } = clip
    const next: AudioClip = { ...rest, startStep, ...(nudge !== 0 ? { nudge } : {}) }
    return clips.map((c) => (c === clip ? next : c))
  })
}

export function trimClip(p: Project, trackId: string, clipId: string, patch: Trim): Project {
  if ([patch.start, patch.end].some((v) => v !== undefined && !Number.isFinite(v))) return p
  return mapClips(p, trackId, (clips) => {
    const clip = clips.find((c) => c.id === clipId)
    if (!clip) return clips
    const sample = trimmed(clip.sample, patch)
    return sample === clip.sample ? clips : clips.map((c) => (c === clip ? { ...clip, sample } : c))
  })
}

/** The id of every imported sample the project uses, each once. */
export function projectSampleIds(p: Project): string[] {
  const ids = new Set<string>()
  for (const track of p.tracks) {
    if (track.kind === 'synth' && track.sample) ids.add(track.sample.id)
    if (track.kind === 'audio') for (const clip of track.clips ?? []) ids.add(clip.sample.id)
    if (track.kind !== 'drums' || !track.samples) continue
    for (const voice of DRUM_VOICES) {
      const ref = own(track.samples as Record<string, SampleRef>, voice)
      if (ref) ids.add(ref.id)
    }
  }
  return [...ids]
}

/** Sets the key the song is in, or (null) goes back to any note. */
export function setKey(p: Project, key: MusicalKey | null): Project {
  if (key === null) {
    if (!p.key) return p
    const { key: _gone, ...rest } = p
    return rest
  }
  if (!isKey(key)) return p
  if (p.key && p.key.root === key.root && p.key.scale === key.scale) return p
  return { ...p, key: { root: key.root, scale: key.scale } }
}

export function renameProject(p: Project, name: string): Project {
  const next = name.trim().slice(0, 60) || 'Untitled'
  return next === p.name ? p : { ...p, name: next }
}

function presetFitsKind(kind: TrackKind, preset: string): boolean {
  if (kind === 'audio') return preset === 'audio'
  const list: readonly string[] = kind === 'drums' ? DRUM_KITS_LIST : SYNTH_PRESET_LIST
  return list.includes(preset)
}

export function addTrack(
  p: Project,
  kind: TrackKind,
  preset: Track['preset'],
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
      return withoutCurves(withoutLevels({ ...pat, drumHits, notes }, trackId), trackId)
    }),
  }
}

const WAVES: readonly string[] = ['sine', 'triangle', 'sawtooth', 'square']

/** Sound settings with every field in range; bad values fall back to the current ones. */
function cleanParams(next: SynthParams, current: SynthParams): SynthParams {
  const num = (v: number, fallback: number, min: number, max: number) =>
    Number.isFinite(v) ? clamp(v, min, max) : fallback
  return {
    wave: WAVES.includes(next.wave) ? next.wave : current.wave,
    cutoff: num(next.cutoff, current.cutoff, CUTOFF_MIN, CUTOFF_MAX),
    attack: num(next.attack, current.attack, ATTACK_MIN, ATTACK_MAX),
    release: num(next.release, current.release, RELEASE_MIN, RELEASE_MAX),
    // The shaping a sound comes with has no knob; it is carried along as it is.
    ...(next.decay === undefined ? {} : { decay: num(next.decay, 0.2, 0.01, 4) }),
    ...(next.sustain === undefined ? {} : { sustain: num(next.sustain, 0.6, 0, 1) }),
    ...(next.thick === true ? { thick: true } : {}),
  }
}

function sameShallow(a: object, b: object): boolean {
  const ka = Object.keys(a) as (keyof typeof a)[]
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

export function updateTrack(
  p: Project,
  trackId: string,
  patch: Partial<Omit<Track, 'id' | 'kind'>>,
): Project {
  const track = findTrack(p, trackId)
  if (!track) return p
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  const next: Track = { ...track, ...defined, id: track.id, kind: track.kind }
  if (!presetFitsKind(next.kind, next.preset)) next.preset = track.preset
  if (typeof next.name !== 'string' || !next.name.trim()) next.name = track.name
  next.mute = next.mute === true
  next.solo = next.solo === true
  if (track.params === null) next.params = null
  else if (!next.params || next.params === track.params) next.params = track.params
  else {
    const cleaned = cleanParams(next.params, track.params)
    next.params = sameShallow(cleaned, track.params) ? track.params : cleaned
  }
  for (const key of ['volume', 'reverbSend', 'delaySend'] as const) {
    next[key] = Number.isFinite(next[key]) ? clamp(next[key], 0, 1) : track[key]
  }
  for (const key of ['pan', 'tone', 'pump'] as const) {
    const value = next[key]
    if (value === undefined) continue
    const cleaned = Number.isFinite(value) ? clamp(value, key === 'pump' ? 0 : -1, 1) : (track[key] ?? 0)
    // Centre/off is stored as "not set", so a project that never used it stays unchanged.
    if (cleaned === 0 && track[key] === undefined) delete next[key]
    else next[key] = cleaned
  }
  if (sameShallow(next, track)) return p
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? next : t)) }
}

function withoutCurves(pat: Pattern, trackId: string): Pattern {
  if (!pat.curves || !(trackId in pat.curves)) return pat
  const { [trackId]: _gone, ...curves } = pat.curves
  const next: Pattern = { ...pat, curves }
  if (Object.keys(curves).length === 0) delete next.curves
  return next
}

/** Sets one band of a track's EQ, in decibels. A flat EQ is stored as none at all. */
export function setEq(p: Project, trackId: string, band: EqBand, db: number): Project {
  const track = findTrack(p, trackId)
  if (!track || !Number.isFinite(db) || !EQ_BANDS.includes(band)) return p
  const eq = { low: 0, mid: 0, high: 0, ...track.eq, [band]: clamp(db, -EQ_MAX_DB, EQ_MAX_DB) }
  if (track.eq && EQ_BANDS.every((b) => eq[b] === track.eq![b])) return p
  const flat = EQ_BANDS.every((b) => eq[b] === 0)
  if (flat && !track.eq) return p
  const next: Track = { ...track, eq }
  if (flat) delete next.eq
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? next : t)) }
}

function withoutLevels(pat: Pattern, trackId: string): Pattern {
  if (!pat.hitLevels || !(trackId in pat.hitLevels)) return pat
  const { [trackId]: _levels, ...hitLevels } = pat.hitLevels
  return { ...pat, hitLevels }
}

/** 0 when there is no hit on that step, otherwise its strength. */
export function hitLevel(pat: Pattern, trackId: string, voice: DrumVoice, step: number): 0 | Strength {
  if (pat.drumHits[trackId]?.[voice]?.[step] !== true) return 0
  const level = pat.hitLevels?.[trackId]?.[voice]?.[step]
  return level === 1 || level === 3 ? level : 2
}

/** Puts a hit of the given strength on a step, or removes the hit with level 0. */
export function setHit(
  p: Project,
  patternId: string,
  trackId: string,
  voice: DrumVoice,
  step: number,
  level: 0 | Strength,
): Project {
  if (findTrack(p, trackId)?.kind !== 'drums') return p
  if (!Number.isInteger(step) || step < 0 || step >= MAX_STEPS) return p
  if (!DRUM_VOICES.includes(voice)) return p
  if (level !== 0 && level !== 1 && level !== 2 && level !== 3) return p
  return mapPattern(p, patternId, (pat) => {
    if (hitLevel(pat, trackId, voice, step) === level) return pat
    const trackHits = pat.drumHits[trackId] ?? {}
    const hits = Array.from({ length: MAX_STEPS }, (_, i) => trackHits[voice]?.[i] === true)
    hits[step] = level !== 0
    const trackLevels = pat.hitLevels?.[trackId] ?? {}
    const levels = Array.from({ length: MAX_STEPS }, (_, i) => trackLevels[voice]?.[i] ?? 0)
    levels[step] = level
    return {
      ...pat,
      drumHits: { ...pat.drumHits, [trackId]: { ...trackHits, [voice]: hits } },
      hitLevels: { ...pat.hitLevels, [trackId]: { ...trackLevels, [voice]: levels } },
    }
  })
}

/** Turns a hit on (at normal strength) or off. */
export function toggleHit(
  p: Project,
  patternId: string,
  trackId: string,
  voice: DrumVoice,
  step: number,
): Project {
  const pat = p.patterns.find((x) => x.id === patternId)
  if (!pat) return p
  const on = pat.drumHits[trackId]?.[voice]?.[step] === true
  return setHit(p, patternId, trackId, voice, step, on ? 0 : 2)
}

function noteIsFinite(n: Omit<Note, 'id'>): boolean {
  return [n.step, n.lengthSteps, n.pitch, n.velocity].every((v) => Number.isFinite(v))
}

function cleanNote(n: Note): Note {
  return {
    id: n.id,
    step: clamp(Math.round(n.step), 0, MAX_STEPS - 1),
    lengthSteps: clamp(Math.round(n.lengthSteps), 1, MAX_STEPS),
    pitch: clamp(Math.round(n.pitch), PITCH_MIN, PITCH_MAX),
    velocity: clamp(n.velocity, 0, 1),
  }
}

export function addNote(
  p: Project,
  patternId: string,
  trackId: string,
  note: Omit<Note, 'id'>,
): Project {
  if (findTrack(p, trackId)?.kind !== 'synth' || !noteIsFinite(note)) return p
  const added = cleanNote({ ...note, id: newId() })
  return mapPattern(p, patternId, (pat) => {
    const others = (pat.notes[trackId] ?? []).filter(
      (n) => !(n.step === added.step && n.pitch === added.pitch),
    )
    return { ...pat, notes: { ...pat.notes, [trackId]: [...others, added] } }
  })
}

/**
 * Patches one note. Landing on another note's step and pitch replaces that note, so callers
 * should commit a drag once on release rather than on every pointer move.
 */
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
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    const merged = { ...current, ...defined, id: noteId }
    if (!noteIsFinite(merged)) return pat
    const next = cleanNote(merged)
    if (sameShallow(next, current)) return pat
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
  const next = name.trim().slice(0, 40)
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
  return mapPattern(p, patternId, (pat) => {
    if (pat.lengthSteps === length) return pat
    const next: Pattern = { ...pat, lengthSteps: length }
    if (pat.curves && length > pat.lengthSteps) {
      // A longer pattern carries each curve on at the level it ended on.
      const from = pat.lengthSteps
      next.curves = Object.fromEntries(
        Object.entries(pat.curves).map(([trackId, byTarget]) => [
          trackId,
          Object.fromEntries(
            Object.entries(byTarget).map(([target, values]) => [
              target,
              values.map((v, i) => (i >= from ? values[from - 1] : v)),
            ]),
          ),
        ]),
      )
    }
    return next
  })
}

export function clearPatternTrack(p: Project, patternId: string, trackId: string): Project {
  return mapPattern(p, patternId, (pat) => {
    if (!(trackId in pat.drumHits) && !(trackId in pat.notes)) return pat
    const { [trackId]: _hits, ...drumHits } = pat.drumHits
    const { [trackId]: _notes, ...notes } = pat.notes
    return withoutLevels({ ...pat, drumHits, notes }, trackId)
  })
}

/** A copy of what a track plays in a pattern, or null if either does not exist. */
export function getPart(p: Project, patternId: string, trackId: string): Part | null {
  const pat = p.patterns.find((x) => x.id === patternId)
  const track = findTrack(p, trackId)
  if (!pat || !track) return null
  if (track.kind === 'drums') {
    return structuredClone({
      kind: 'drums',
      hits: pat.drumHits[trackId] ?? {},
      levels: pat.hitLevels?.[trackId] ?? {},
    })
  }
  return {
    kind: 'synth',
    notes: (pat.notes[trackId] ?? []).map(({ id: _id, ...note }) => note),
  }
}

/** Replaces what a track plays in a pattern with a copied part of the same kind. */
export function pastePart(p: Project, patternId: string, trackId: string, part: Part): Project {
  const track = findTrack(p, trackId)
  if (!track || track.kind !== part.kind) return p
  return mapPattern(p, patternId, (pat) => {
    if (part.kind === 'drums') {
      const copy = structuredClone(part)
      return {
        ...pat,
        drumHits: { ...pat.drumHits, [trackId]: copy.hits },
        hitLevels: { ...pat.hitLevels, [trackId]: copy.levels },
      }
    }
    const notes = part.notes.filter(noteIsFinite).map((n) => cleanNote({ ...n, id: newId() }))
    return { ...pat, notes: { ...pat.notes, [trackId]: notes } }
  })
}

/** Adds a copy of a track, with its sound and everything it plays, right after it. */
export function duplicateTrack(p: Project, trackId: string): Project {
  const at = p.tracks.findIndex((t) => t.id === trackId)
  if (at < 0 || p.tracks.length >= MAX_TRACKS) return p
  const source = p.tracks[at]
  const copy: Track = {
    ...structuredClone(source),
    ...(source.clips ? { clips: source.clips.map((c) => ({ ...structuredClone(c), id: newId() })) } : {}),
    id: newId(),
    name: `${source.name.slice(0, 35)} copy`,
  }
  let next: Project = {
    ...p,
    tracks: [...p.tracks.slice(0, at + 1), copy, ...p.tracks.slice(at + 1)],
  }
  for (const pat of p.patterns) {
    const part = getPart(p, pat.id, trackId)
    const empty =
      !part ||
      (part.kind === 'synth'
        ? part.notes.length === 0
        : !Object.values(part.hits).some((hits) => hits?.some(Boolean)))
    if (!empty) next = pastePart(next, pat.id, copy.id, part)
  }
  if (p.patterns.some((pat) => pat.curves?.[trackId])) {
    next = {
      ...next,
      patterns: next.patterns.map((pat) =>
        pat.curves?.[trackId]
          ? { ...pat, curves: { ...pat.curves, [copy.id]: structuredClone(pat.curves[trackId]) } }
          : pat,
      ),
    }
  }
  return next
}

/** Moves a track one place up (-1) or down (1) the list. */
export function moveTrack(p: Project, trackId: string, by: -1 | 1): Project {
  const at = p.tracks.findIndex((t) => t.id === trackId)
  const to = at + by
  if (at < 0 || to < 0 || to >= p.tracks.length) return p
  const tracks = [...p.tracks]
  ;[tracks[at], tracks[to]] = [tracks[to], tracks[at]]
  return { ...p, tracks }
}

export function setArrangement(p: Project, arrangement: string[]): Project {
  const known = new Set(p.patterns.map((pat) => pat.id))
  const next = arrangement.filter((id) => known.has(id))
  if (!next.length) return p
  const same = next.length === p.arrangement.length && next.every((id, i) => id === p.arrangement[i])
  return same ? p : { ...p, arrangement: next }
}

/** Tracks that should make sound: mute wins over solo, any solo silences the rest. */
export function audibleTrackIds(p: Project): Set<string> {
  const anySolo = p.tracks.some((t) => t.solo)
  return new Set(p.tracks.filter((t) => !t.mute && (!anySolo || t.solo)).map((t) => t.id))
}
