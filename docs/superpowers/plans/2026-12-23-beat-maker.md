# Beat-and-Loop Maker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web app, installable on phone and computer, for building drum and synth patterns, chaining them into a song, and exporting it as a WAV.

**Architecture:** Three layers with one-way dependencies. `model/` is pure TypeScript (project data, edits, and "what sounds on step N"), with no browser APIs. `audio/` reads a project and makes sound through Tone.js; live playback and offline export call the same per-step trigger function. `ui/` is React over a small store that applies model edits, keeps undo history, and autosaves to IndexedDB.

**Tech Stack:** TypeScript, Vite, React, Tone.js, Vitest (+ `fake-indexeddb`, `@testing-library/react`, jsdom), Playwright (pre-installed; do not run `playwright install`), `vite-plugin-pwa`.

**Spec:** `docs/superpowers/specs/2026-12-23-beat-maker-design.md`

## Global Constraints

- A step is a sixteenth note. Pattern length is 16, 32 or 64 steps.
- BPM range 40–240, default 120. Swing 0–0.6, default 0.
- Pitch is a MIDI number, 24–96 in the piano roll. Velocity 0–1, default 0.8.
- Drum voices, in row order: `kick, snare, closedHat, openHat, clap, tomLow, tomHigh, rim`.
- Drum kits: `clean, 808, lofi`. Synth presets: `bass, lead, pad, pluck`.
- No audio sample files. All sound is synthesized.
- `model/` imports nothing from `audio/`, `ui/`, `state/`, `storage/`, Tone or the DOM.
- Audio starts only inside a user gesture handler.
- Mute wins over solo. Any solo silences non-solo tracks.
- Touch targets at least 40×40 CSS px. Layout breakpoint: 800px.
- Vite `base: './'` so the build works under a GitHub Pages sub-path.
- Commit after each task; messages end with the session's attribution lines.

## Review Focus

1. **A saved project that is corrupt or from an older shape** → the app still opens, skips that project, and shows the others (Task 5).
2. **Shrinking a pattern from 64 to 16 steps with notes beyond step 16, or a note that runs past the pattern end** → nothing past the end plays, no note is left ringing, and growing the pattern back restores the hidden notes (Task 3).
3. **Arrangement mixing 16- and 64-step patterns, or a pattern repeated** → song position and total length are correct at every boundary (Task 3).
4. **BPM field emptied, non-numeric, or out of range** → value clamps to 40–240; playback never gets NaN (Task 2).
5. **Play tapped repeatedly, or Play during export** → exactly one playback runs; no doubled or stuck sound (Tasks 4 and 10).

## File Structure

```
index.html, package.json, vite.config.ts, tsconfig.json
src/main.tsx                    mount, register service worker
src/model/types.ts              Project, Track, Pattern, Note, constants
src/model/project.ts            createProject + every pure edit
src/model/timeline.ts           step triggers, song position, step timing
src/audio/presets.ts            kit and synth preset parameter tables
src/audio/instruments.ts        build Tone nodes for a track; trigger a voice
src/audio/engine.ts             live transport
src/audio/render.ts             offline render to AudioBuffer
src/audio/wav.ts                Float32 channels → WAV bytes (pure)
src/storage/db.ts               IndexedDB project store
src/state/store.ts              store, undo/redo, autosave
src/ui/App.tsx                  layout, routing between screens
src/ui/Transport.tsx  TrackList.tsx  DrumEditor.tsx  PianoRoll.tsx
src/ui/TrackSettings.tsx  Arrangement.tsx  Projects.tsx  Knob.tsx
src/ui/styles.css
tests/e2e/smoke.spec.ts
.github/workflows/deploy.yml
```

Unit tests sit beside their source as `*.test.ts(x)`.

---

### Task 1: Scaffold and data model

**Files:** Create `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/model/types.ts`, `src/model/project.ts`, `src/model/project.test.ts`, `.gitignore`.

**Interfaces — Produces:**

```ts
// types.ts
export const DRUM_VOICES = ['kick','snare','closedHat','openHat','clap','tomLow','tomHigh','rim'] as const
export type DrumVoice = typeof DRUM_VOICES[number]
export type DrumKit = 'clean' | '808' | 'lofi'
export type SynthPreset = 'bass' | 'lead' | 'pad' | 'pluck'
export type PatternLength = 16 | 32 | 64
export interface SynthParams { wave: 'sine'|'triangle'|'sawtooth'|'square'; cutoff: number; attack: number; release: number }
export interface Track {
  id: string; name: string; kind: 'drums' | 'synth'
  preset: DrumKit | SynthPreset
  params: SynthParams | null          // null for drums
  volume: number                      // 0–1, default 0.8
  mute: boolean; solo: boolean
  reverbSend: number; delaySend: number   // 0–1, default 0
}
export interface Note { id: string; step: number; lengthSteps: number; pitch: number; velocity: number }
export interface Pattern {
  id: string; name: string; lengthSteps: PatternLength
  drumHits: Record<string, Partial<Record<DrumVoice, boolean[]>>>  // by trackId; arrays always length 64
  notes: Record<string, Note[]>                                    // by trackId
}
export interface Project {
  version: 1; id: string; name: string; bpm: number; swing: number
  tracks: Track[]; patterns: Pattern[]; arrangement: string[]; updatedAt: number
}
// project.ts
export function createProject(name?: string): Project
export function isProject(value: unknown): value is Project
```

- [ ] **Step 1:** Scaffold Vite + React + TypeScript (strict), add Vitest with jsdom, scripts `dev`, `build`, `test`, `typecheck`. `vite.config.ts` sets `base: './'`. `main.tsx` renders a placeholder `<h1>`.
- [ ] **Step 2: Failing tests** in `project.test.ts`:

```ts
test('new project has a drum track, a bass track, one 16-step pattern in the arrangement', () => {
  const p = createProject()
  expect(p.version).toBe(1); expect(p.bpm).toBe(120); expect(p.swing).toBe(0)
  expect(p.tracks.map(t => [t.kind, t.preset])).toEqual([['drums','clean'],['synth','bass']])
  expect(p.patterns).toHaveLength(1); expect(p.patterns[0].lengthSteps).toBe(16)
  expect(p.arrangement).toEqual([p.patterns[0].id])
  expect(p.name).toBe('Untitled')
})
test('isProject accepts a new project and rejects junk', () => {
  expect(isProject(createProject())).toBe(true)
  for (const bad of [null, {}, { version: 2 }, { ...createProject(), tracks: 'x' }]) expect(isProject(bad)).toBe(false)
})
```

- [ ] **Step 3:** Run `npm test` → both fail (not defined).
- [ ] **Step 4:** Implement `types.ts` and `createProject`/`isProject`. Ids from `crypto.randomUUID()`. `isProject` checks version, scalar types, and that `tracks`, `patterns`, `arrangement` are arrays.
- [ ] **Step 5:** `npm test` and `npm run typecheck` pass; `npm run build` succeeds. Commit.

### Task 2: Project edits

**Files:** Modify `src/model/project.ts`, `src/model/project.test.ts`.

**Interfaces — Consumes:** Task 1 types. **Produces** (all pure, return a new `Project`, never mutate; an unknown id returns the input unchanged):

```ts
export function setBpm(p: Project, bpm: number): Project            // clamps 40–240, rounds; NaN → unchanged
export function setSwing(p: Project, swing: number): Project        // clamps 0–0.6
export function renameProject(p: Project, name: string): Project    // trimmed; empty → 'Untitled'
export function addTrack(p: Project, kind: 'drums'|'synth', preset: DrumKit|SynthPreset): Project  // max 8 tracks
export function removeTrack(p: Project, trackId: string): Project   // also drops its hits/notes; last track cannot be removed
export function updateTrack(p: Project, trackId: string, patch: Partial<Omit<Track,'id'|'kind'>>): Project // 0–1 fields clamped
export function toggleHit(p: Project, patternId: string, trackId: string, voice: DrumVoice, step: number): Project
export function addNote(p: Project, patternId: string, trackId: string, note: Omit<Note,'id'>): Project
export function updateNote(p: Project, patternId: string, trackId: string, noteId: string, patch: Partial<Omit<Note,'id'>>): Project
export function removeNote(p: Project, patternId: string, trackId: string, noteId: string): Project
export function addPattern(p: Project): Project                      // empty, 16 steps, named 'Pattern N', appended to arrangement
export function duplicatePattern(p: Project, patternId: string): Project
export function removePattern(p: Project, patternId: string): Project // removed from arrangement too; last pattern cannot be removed
export function setPatternLength(p: Project, patternId: string, length: PatternLength): Project // data beyond length is kept
export function setArrangement(p: Project, arrangement: string[]): Project // unknown ids dropped; empty → unchanged
export function audibleTrackIds(p: Project): Set<string>
```

Note rules: `step` clamped to 0–63, `lengthSteps` ≥ 1, `pitch` clamped 24–96, all rounded to integers. Adding a note at the same step and pitch as an existing one on that track replaces it.

- [ ] **Step 1: Failing tests**, one per function for its normal case, plus these pinned cases:

```ts
test('setBpm clamps and ignores NaN', () => {
  const p = createProject()
  expect(setBpm(p, 10).bpm).toBe(40); expect(setBpm(p, 999).bpm).toBe(240)
  expect(setBpm(p, 128.6).bpm).toBe(129); expect(setBpm(p, NaN)).toBe(p)
})
test('edits do not mutate the input', () => {
  const p = createProject(); const snap = structuredClone(p)
  toggleHit(p, p.patterns[0].id, p.tracks[0].id, 'kick', 0)
  expect(p).toEqual(snap)
})
test('toggleHit twice returns to off', () => { /* hits[0] true then false */ })
test('mute wins over solo; any solo silences the rest', () => {
  let p = addTrack(createProject(), 'synth', 'lead'); const [a, b, c] = p.tracks.map(t => t.id)
  expect(audibleTrackIds(p)).toEqual(new Set([a, b, c]))
  p = updateTrack(p, a, { solo: true }); expect(audibleTrackIds(p)).toEqual(new Set([a]))
  p = updateTrack(p, a, { mute: true }); expect(audibleTrackIds(p)).toEqual(new Set())
  p = updateTrack(p, b, { solo: true }); expect(audibleTrackIds(p)).toEqual(new Set([b]))  // a is solo but muted
})
test('removePattern drops it from the arrangement and refuses the last one', () => {
  let p = addPattern(createProject()); const [first, second] = p.patterns.map(x => x.id)
  p = setArrangement(p, [first, second, first]); p = removePattern(p, first)
  expect(p.arrangement).toEqual([second]); expect(removePattern(p, second)).toBe(p)
})
test('removeTrack drops its pattern data', () => { /* drumHits/notes no longer have the key */ })
test('addTrack stops at 8', () => { /* ninth call returns same project */ })
```

- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Tests and typecheck pass. **Step 5:** Commit.

### Task 3: Timeline (what sounds when)

**Files:** Create `src/model/timeline.ts`, `src/model/timeline.test.ts`.

**Interfaces — Consumes:** Task 1 types, `audibleTrackIds`. **Produces:**

```ts
export type Trigger =
  | { trackId: string; kind: 'drum'; voice: DrumVoice; velocity: number }
  | { trackId: string; kind: 'note'; pitch: number; velocity: number; lengthSteps: number }
export function stepTriggers(p: Project, patternId: string, step: number): Trigger[]
export function songLengthSteps(p: Project): number
export function songPosition(p: Project, globalStep: number): { index: number; patternId: string; step: number }
export function stepSeconds(bpm: number): number                         // 60 / bpm / 4
export function stepOffsetSeconds(step: number, bpm: number, swing: number): number
```

`stepTriggers` returns triggers only for audible tracks, only for `step < pattern.lengthSteps`; a note's `lengthSteps` is cut so it ends at the pattern end. `songPosition` wraps `globalStep` modulo `songLengthSteps`. `stepOffsetSeconds` = `step * stepSeconds` plus `swing * stepSeconds` when `step` is odd.

- [ ] **Step 1: Failing tests:**

```ts
test('drum hit and note appear on their step only', () => { /* kick at 4, note at 4 len 2 pitch 36 → 2 triggers at step 4, none at 5 */ })
test('muted and non-solo tracks produce nothing', () => {})
test('data past the pattern length is silent, and comes back when the pattern grows', () => {
  // 64-step pattern, kick at 40, note at step 20; setPatternLength 16 → stepTriggers(…,40) and (…,20) are []
  // setPatternLength 64 again → both return
})
test('a note running past the end is cut at the end', () => {
  // 16 steps, note at step 14 length 8 → trigger.lengthSteps === 2
})
test('song position across mixed lengths and repeats', () => {
  // arrangement [A(16), B(64), A(16)] → length 96
  // step 0 → {index 0, A, 0}; 15 → {0, A, 15}; 16 → {1, B, 0}; 79 → {1, B, 63}; 80 → {2, A, 0}; 96 → {0, A, 0}
})
test('timing', () => {
  expect(stepSeconds(120)).toBeCloseTo(0.125)
  expect(stepOffsetSeconds(2, 120, 0.5)).toBeCloseTo(0.25)
  expect(stepOffsetSeconds(3, 120, 0.5)).toBeCloseTo(0.4375)
})
```

- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** Commit.

### Task 4: Sound — instruments, live engine, offline render, WAV

**Files:** Create `src/audio/presets.ts`, `instruments.ts`, `engine.ts`, `render.ts`, `wav.ts`, `wav.test.ts`, `engine.test.ts`.

**Interfaces — Consumes:** `Trigger`, `stepTriggers`, `songPosition`, `songLengthSteps`, `stepSeconds`, `stepOffsetSeconds`. **Produces:**

```ts
// presets.ts
export const DRUM_KITS: Record<DrumKit, Record<DrumVoice, DrumVoiceParams>>
export const SYNTH_PRESETS: Record<SynthPreset, SynthParams>
// instruments.ts
export interface Rig { trigger(t: Trigger, time: number, stepSec: number): void; sync(p: Project): void; dispose(): void }
export function buildRig(p: Project): Rig     // must be called inside the Tone context it will play in
// engine.ts
export type PlayMode = 'pattern' | 'song'
export interface Engine {
  play(mode: PlayMode, patternId: string): Promise<void>   // awaits Tone.start(); no-op if already playing
  stop(): void
  isPlaying(): boolean
  preview(trackId: string, what: { voice: DrumVoice } | { pitch: number }): void
  onStep(cb: (pos: { patternId: string; step: number; index: number } | null) => void): () => void
  dispose(): void
}
export function createEngine(getProject: () => Project): Engine
// render.ts
export function renderSong(p: Project): Promise<AudioBuffer>   // 44100 Hz stereo, song length + 2 s tail
// wav.ts
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array  // 16-bit PCM
```

Design decisions:
- **Rig:** per track, a channel (volume, mute) feeding master, with sends to one shared reverb (decay 2.5 s) and one shared feedback delay (dotted eighth, feedback 0.35). Drum voices: kick and toms = pitched sine with pitch drop (`MembraneSynth`); snare, clap, hats, rim = filtered noise bursts, snare adds a short tone. Kits differ only by the numbers in `DRUM_KITS` (tuning, decay, filter, drive). Synth tracks = one `PolySynth` (8 voices) through a low-pass filter, driven by `SynthParams`. `sync(p)` updates volumes, mutes, sends, params and adds/removes track nodes to match the project; it is cheap and called on every project change.
- **Engine:** one repeating callback per sixteenth on Tone's transport. Each tick calls `getProject()`, resolves the position (`pattern` mode loops `patternId`; `song` mode uses `songPosition`), calls `stepTriggers`, and triggers each at the tick time plus the swing offset for odd steps. Reading the project per tick is what makes edits apply on the next step. `onStep` is notified through `Tone.getDraw()` so the playhead matches the sound; `null` on stop. `stop()` releases all held notes.
- **Render:** `Tone.Offline` builds a fresh rig and walks every step of the song once with the same `rig.trigger` calls at `stepOffsetSeconds`.
- A master limiter sits before the output in both paths.

- [ ] **Step 1: Failing test, `wav.test.ts`:**

```ts
test('encodes a valid 16-bit stereo WAV', () => {
  const bytes = encodeWav([new Float32Array([0, 1, -1]), new Float32Array([0, 0.5, 2])], 44100)
  const v = new DataView(bytes.buffer)
  expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
  expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')
  expect(bytes.length).toBe(44 + 3 * 2 * 2)
  expect(v.getUint16(22, true)).toBe(2); expect(v.getUint32(24, true)).toBe(44100); expect(v.getUint16(34, true)).toBe(16)
  expect(v.getInt16(44 + 4, true)).toBe(32767)     // L sample 1 = +1
  expect(v.getInt16(44 + 8, true)).toBe(-32768)    // L sample 2 = -1
  expect(v.getInt16(44 + 10, true)).toBe(32767)    // R sample 2 = 2, clipped
})
```

- [ ] **Step 2:** Run → fail. Implement `encodeWav`. Pass.
- [ ] **Step 3: Failing tests, `engine.test.ts`** with `vi.mock('tone')` supplying a fake transport whose repeat callback the test fires by hand, and `vi.mock('./instruments')` supplying a rig that records `trigger` calls:

```ts
test('play twice starts one transport and one repeat', async () => { /* start called once, scheduleRepeat once */ })
test('each tick triggers that step of the current pattern', async () => { /* kick at 0 and 4 → rig.trigger called on ticks 0 and 4 only */ })
test('an edit made between ticks is heard on the next tick', async () => { /* swap the project returned by getProject after tick 1 */ })
test('song mode follows the arrangement across patterns', async () => { /* A(16) then B(16): tick 16 plays B step 0 */ })
test('stop notifies onStep(null) and a later play restarts from step 0', async () => {})
```

- [ ] **Step 4:** Run → fail. Implement `presets.ts`, `instruments.ts`, `engine.ts`, `render.ts`. Tests pass.
- [ ] **Step 5: Hear it in a real browser.** Add a temporary dev page (or a Playwright script in the scratchpad) that loads the app, clicks a button calling `engine.play('pattern', …)` on a project with a four-on-the-floor kick, then calls `renderSong` and asserts the returned buffer's peak absolute sample is > 0.05 and its length ≈ `songLengthSteps * stepSeconds + 2` s. Run it headless with Chromium launched with `--autoplay-policy=no-user-gesture-required`. Expected: assertion passes for each of the 3 kits and 4 synth presets. Remove the temporary page.
- [ ] **Step 6:** Commit.

### Task 5: Storage and store

**Files:** Create `src/storage/db.ts`, `db.test.ts`, `src/state/store.ts`, `store.test.ts`.

**Interfaces — Consumes:** `Project`, `isProject`, `createProject`. **Produces:**

```ts
// db.ts — database 'beat-maker', object store 'projects' keyed by id
export interface ProjectSummary { id: string; name: string; updatedAt: number }
export function listProjects(): Promise<ProjectSummary[]>        // newest first; entries failing isProject are skipped
export function loadProject(id: string): Promise<Project | null> // null if missing or fails isProject
export function saveProject(p: Project): Promise<void>
export function deleteProject(id: string): Promise<void>
// store.ts
export interface UiState { patternId: string; trackId: string; mode: PlayMode; screen: 'main'|'editor'|'settings'|'projects' }
export interface Store {
  getState(): { project: Project; ui: UiState; canUndo: boolean; canRedo: boolean; saveError: string | null }
  subscribe(cb: () => void): () => void
  edit(fn: (p: Project) => Project): void     // pushes undo history (cap 100); no-op if fn returns same object
  undo(): void; redo(): void
  setUi(patch: Partial<UiState>): void
  open(p: Project): void                      // replaces project, clears history
  flush(): Promise<void>                      // save now
}
export function createStore(initial: Project, save?: (p: Project) => Promise<void>): Store
export function useStore<T>(selector: (s: ReturnType<Store['getState']>) => T): T   // via React context + useSyncExternalStore
```

`edit` sets `updatedAt` and schedules a save 500 ms after the last edit. A failed save sets `saveError` and never throws. If an edit removes the selected track or pattern, `ui` moves to the first remaining one. The last-opened project id is kept in `localStorage['beat-maker:last']`.

- [ ] **Step 1: Failing tests** (`fake-indexeddb/auto`, fake timers):

```ts
// db.test.ts
test('save, list newest first, load, delete round-trip', async () => {})
test('a corrupt record is skipped by list and null from load', async () => {
  // put { id: 'bad', version: 99 } straight into the object store next to one good project
  // listProjects() → only the good one; loadProject('bad') → null
})
// store.test.ts
test('edit applies, undo and redo restore', () => {})
test('an edit that returns the same project adds no history', () => {})
test('autosave fires once, 500 ms after a burst of edits', () => { /* 3 edits, advance 499 → 0 saves; +1 → 1 save */ })
test('a rejected save sets saveError and later edits still work', async () => {})
test('removing the selected track moves selection to a remaining track', () => {})
```

- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** Commit.

### Task 6: App shell — transport, track list, layout

**Files:** Create `src/ui/App.tsx`, `Transport.tsx`, `TrackList.tsx`, `Knob.tsx`, `styles.css`, `App.test.tsx`; modify `src/main.tsx`.

**Interfaces — Consumes:** `Store`, `useStore`, `Engine`, model edits. **Produces:** `<App store engine />`; `<Knob label value min max onChange />` (a labelled range slider, vertical drag on touch); the editor slot renders `<DrumEditor />` or `<PianoRoll />` by selected track kind (placeholders until Tasks 7–8).

Layout: transport bar fixed at top (Play/Stop, BPM number field with −/+ buttons, Pattern|Song toggle, undo/redo, project name → opens Projects). Below it the track list: per row name, mini preview of the current pattern, volume slider, M and S buttons, gear → settings. "+ Add track" opens a picker of the 3 kits and 4 synth presets. At ≥ 800px the editor shows to the right of the track list; below 800px tapping a row sets `ui.screen = 'editor'` and the editor fills the screen with a back button. Arrangement strip slot fixed at the bottom. Dark theme. `main.tsx` loads the last-opened project (or creates one), builds store and engine, calls `rig.sync` on every store change, and flushes on `visibilitychange` → hidden. A `saveError` shows a dismissible banner: "Couldn't save on this device — your work will be lost when you close this page."

- [ ] **Step 1: Failing tests** (Testing Library, a fake engine object):

```ts
test('Play calls engine.play with the mode and selected pattern; Stop calls stop', async () => {})
test('BPM field: typing 300 then blur shows 240; clearing it and blurring restores the previous value', async () => {})
test('M and S toggle the track flags', async () => {})
test('adding a track from the picker appends a row', async () => {})
test('undo button is disabled with no history and enabled after an edit', async () => {})
```

- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** `npm run dev`, screenshot at 390×844 and 1280×800 with Playwright, look at both, fix anything cramped or overlapping. **Step 6:** Commit.

### Task 7: Drum editor

**Files:** Create `src/ui/DrumEditor.tsx`, `DrumEditor.test.tsx`.

**Interfaces — Consumes:** `toggleHit`, `setPatternLength`, `engine.preview`, `engine.onStep`.

Grid: 8 rows (voice labels on the left; tapping a label previews it), `lengthSteps` columns, beats grouped in fours with alternating shading. 16 steps fit the width on a phone; 32/64 scroll horizontally with the label column pinned. Tap toggles a cell and previews the voice when turning on. Dragging across cells paints the state set by the first cell. Playhead column highlights from `onStep` when the playing pattern is this one. Header: pattern length selector (16/32/64), Clear.

- [ ] **Step 1: Failing tests:**

```ts
test('renders 8 rows × 16 cells; tapping row kick col 4 turns it on and calls preview', async () => {})
test('tapping an on cell turns it off without preview', async () => {})
test('choosing 32 shows 32 columns', async () => {})
test('the cell in the column reported by onStep has the playhead class', async () => {})
```

- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** Screenshot at 390×844; cells are at least 40 px tall. **Step 6:** Commit.

### Task 8: Piano roll

**Files:** Create `src/ui/PianoRoll.tsx`, `pianoRollGeometry.ts`, `pianoRollGeometry.test.ts`, `PianoRoll.test.tsx`.

**Interfaces — Consumes:** `addNote`, `updateNote`, `removeNote`, `engine.preview`, `engine.onStep`. **Produces:**

```ts
// pianoRollGeometry.ts — pure
export const ROW_H = 24, STEP_W = 32, PITCH_MAX = 96, PITCH_MIN = 24
export function cellAt(x: number, y: number): { step: number; pitch: number }
export function noteRect(n: Note): { x: number; y: number; w: number; h: number }
export function hitNote(notes: Note[], x: number, y: number): { note: Note; edge: boolean } | null  // edge = within 10 px of the right end
```

Behaviour (pointer events, so mouse and touch share one path): tap empty cell → add a 1-step note there and preview its pitch; tap a note without moving → delete it; drag a note body → move it (step and pitch, snapped); drag its right edge → resize, minimum 1 step. A drag is one undo step: update local state while dragging, call `store.edit` once on release. Movement under 6 px counts as a tap. Piano keys column pinned on the left, black keys shaded, C notes labelled; tapping a key previews. Opens scrolled so C3 (pitch 48) is centred — bass preset tracks centre on C2 (36). Vertical and horizontal scroll are native; a pointer that starts on empty grid and moves more than 6 px is a scroll, not an add.

- [ ] **Step 1: Failing geometry tests:** `cellAt(0,0)` → `{step 0, pitch 96}`; `cellAt(33, 25)` → `{step 1, pitch 95}`; `noteRect({step 2, lengthSteps 3, pitch 96})` → `{x 64, y 0, w 96, h 24}`; `hitNote` returns `edge: true` at x = 155 and `false` at x = 100 for that note, `null` at x = 200.
- [ ] **Step 2: Failing component tests:** tap empty → one note added and preview called; tap that note → removed; pointer down on note, move +64 px x, up → `step` +2 and one history entry; drag right edge +32 px → `lengthSteps` +1.
- [ ] **Step 3:** Fail. **Step 4:** Implement. **Step 5:** Pass. **Step 6:** Drive it in Chromium with touch emulation (Playwright `hasTouch`, 390×844): add, move, resize, delete, and scroll without adding a note. **Step 7:** Commit.

### Task 9: Track settings, patterns and arrangement

**Files:** Create `src/ui/TrackSettings.tsx`, `Arrangement.tsx`, `TrackSettings.test.tsx`, `Arrangement.test.tsx`; modify `App.tsx`.

**Interfaces — Consumes:** `updateTrack`, `removeTrack`, `addPattern`, `duplicatePattern`, `removePattern`, `setArrangement`, `SYNTH_PRESETS`.

Track settings (panel at ≥ 800px, full screen below): rename; preset picker (kits for drum tracks, synth presets for synth tracks — choosing a synth preset copies its `SynthParams` into the track); for synths, wave selector and Cutoff (100–10000 Hz, log), Attack (0.001–1 s), Release (0.05–3 s) knobs; Reverb and Delay send knobs; Delete track (confirm; hidden when it is the last track).

Arrangement strip: a horizontally scrolling row of blocks, one per arrangement entry, labelled with the pattern name and coloured by pattern. Tap a block → select that pattern for editing. The selected block shows ◀ ▶ (move), ✕ (remove from arrangement; hidden when one entry remains). "+" opens a menu: each existing pattern (append it), New pattern, Duplicate current. Long-press or ⋯ on a block: rename pattern, delete pattern everywhere (confirm). In song mode the playing block is highlighted from `onStep`.

- [ ] **Step 1: Failing tests:** choosing preset `pad` sets `track.preset` and `track.params` equal to `SYNTH_PRESETS.pad`; moving the reverb knob updates `reverbSend`; delete is absent with one track; "+ → New pattern" adds a pattern and a block and selects it; ▶ on the first of two blocks swaps them; ✕ is absent with one block; the block at the `onStep` index has the playing class.
- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** Commit.

### Task 10: Projects and export

**Files:** Create `src/ui/Projects.tsx`, `Projects.test.tsx`, `src/audio/exportFile.ts`; modify `App.tsx`.

**Interfaces — Consumes:** `listProjects`, `loadProject`, `saveProject`, `deleteProject`, `createProject`, `store.open`, `store.flush`, `renderSong`, `encodeWav`. **Produces:** `exportWav(p: Project): Promise<void>` — renders, encodes, and saves `<project name>.wav` (characters outside `[A-Za-z0-9 _-]` replaced with `_`) via `navigator.share` with a file when `navigator.canShare({ files })` is true, otherwise an `<a download>` click.

Projects screen: list (name, last edited), tap to open (flush current first), New, and per row Rename, Duplicate, Delete (confirm; deleting the open project opens the newest remaining or a fresh one). "Export WAV" button shows progress text "Rendering…" and is disabled while running; it stops playback first and Play is disabled until it finishes. Failure shows "Export failed" with the error message.

- [ ] **Step 1: Failing tests** (fake-indexeddb, mocked `renderSong`): list shows saved projects newest first; New creates and opens one; opening another project flushes the current one first; Delete removes the row after confirm; Export calls `engine.stop`, disables the button until the mocked render resolves, and Play is disabled meanwhile; a rejected render shows "Export failed".
- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** Pass. **Step 5:** Commit.

### Task 11: Installable, offline, deployed, smoke-tested

**Files:** Modify `vite.config.ts`, `index.html`, `src/main.tsx`, `README.md`; create `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`, `tests/e2e/smoke.spec.ts`, `playwright.config.ts`, `.github/workflows/deploy.yml`.

- `vite-plugin-pwa` with `registerType: 'autoUpdate'`, precaching the whole build; manifest name "Beat Maker", `display: 'standalone'`, dark theme colour, relative `start_url: './'`. `index.html` gets the viewport meta (`width=device-width, initial-scale=1, viewport-fit=cover`) and `apple-touch-icon`. Icons generated from `icon.svg` with a Playwright screenshot script.
- Workflow: on push to `main`, `npm ci`, `npm test`, `npm run build`, deploy `dist/` with the official Pages actions. README says how to run locally and that Pages must be set to "GitHub Actions" in the repository settings once.

- [ ] **Step 1: Failing smoke test** (`playwright.config.ts` runs `npm run build && npm run preview` as the web server, Chromium with `--autoplay-policy=no-user-gesture-required`, trace off), at 390×844 with touch and again at 1280×800:

```ts
test('make a beat, reload, it is still there, export it', async ({ page }) => {
  // open app → tap drum track → tap kick steps 0, 4, 8, 12 → Play → playhead class appears on some cell within 2 s → Stop
  // wait 700 ms (autosave) → reload → the four kick cells are still on
  // Projects → Export WAV → a download named 'Untitled.wav' arrives and is larger than 100 kB
})
test('loads offline after first visit', async ({ page, context }) => {
  // visit, wait for service worker ready, context.setOffline(true), reload → transport Play button is visible
})
```

- [ ] **Step 2:** Run `npx playwright test --trace off` → fail. **Step 3:** Implement the PWA config, icons, workflow, README. **Step 4:** Smoke tests pass at both sizes; `npm test`, `npm run typecheck`, `npm run build` pass. **Step 5:** Commit and push the branch.
