# Beat-and-loop maker: design

Date: 2026-12-23. Status: approved in conversation.

## Intent

A music creation program in the spirit of FL Studio / GarageBand that opens
on a phone or a computer. The first version is a beat-and-loop maker: build
patterns from drums and synths, chain them into a song, export it.

## Goals

- One app that works in a phone browser and a desktop browser, installable
  to the home screen, usable offline.
- **Tracks**: each track is a drum kit or a synth, with volume, mute, solo.
- **Patterns**: a tap grid (step sequencer) for drum tracks; a piano roll
  for synth tracks. On a phone, one track is edited at a time, full-screen.
- **Song**: patterns chained into an arrangement shown along the bottom.
- **Sounds**: a handful of built-in drum kits and synths, a few knobs each,
  plus reverb and delay.
- **Saving**: projects autosave on the device; finished songs export as an
  audio file.
- Transport: play/stop, tempo (BPM), play the current pattern or the song.

## Non-goals (first version)

- Microphone/audio recording.
- Importing the user's own samples.
- Syncing projects between devices (expected to be the first follow-up).
- Plugins, MIDI hardware, automation lanes, audio clips on a timeline.

## Anti-goals

- Audible timing drift or stutter while the UI is busy.
- A desktop layout squeezed onto a phone: touch targets must be usable.
- Losing work: a closed tab or a reload must not lose the project.

## Approaches

1. **Web app (PWA)** — chosen. One codebase, one link, runs on any phone or
   computer, installable, offline-capable, no app store. Trade-off: audio
   latency and background behaviour are at the browser's mercy; fine for
   sequenced music, weaker for live playing and recording (both non-goals).
2. **Native apps (iOS/Android/desktop)**. Best audio latency and plugin
   access, but several codebases or a heavy cross-platform toolkit, plus
   store distribution. Too much cost for a sequencer-first tool.
3. **Desktop app in a wrapper (Electron/Tauri)**. Good on computers, does
   not reach the phone, which is half the request.

The first slice is the beat maker rather than a multitrack recorder or a
live-instrument app: it is the most forgiving of browser audio limits and
gives a complete make-a-song loop soonest.

## How it gets made (builder's calls, not user decisions)

- TypeScript, Vite, React. Vitest for unit tests, Playwright for a smoke test.
- Audio: Web Audio via Tone.js (transport, look-ahead scheduling, synths,
  effects, offline rendering).
- Drum kits are synthesized, not sampled: no asset licensing, tiny download,
  works offline trivially. Three kits (e.g. clean/808-style/lo-fi) are
  parameter presets over the same voices: kick, snare, closed hat, open hat,
  clap, tom, plus two more.
- Synths: three or four presets (bass, lead, pad, pluck) over one
  subtractive voice: oscillator shape, filter cutoff, attack, release.
- Effects: one shared reverb and one shared delay, with a send amount per
  track.
- Storage: IndexedDB, debounced autosave, multiple named projects.
- Export: offline render to WAV, downloaded/shared as a file.
- PWA: manifest + service worker so it installs and loads offline.
- Hosting: static files; GitHub Pages from this repo.

## Data model

```
Project   { id, name, bpm, swing, tracks[], patterns[], arrangement[] }
Track     { id, name, kind: 'drums'|'synth', preset, params,
            volume, mute, solo, reverbSend, delaySend }
Pattern   { id, name, lengthSteps (16|32|64), 
            drumHits:  { [trackId]: { [voice]: boolean[] } },
            notes:     { [trackId]: Note[] } }
Note      { step, lengthSteps, pitch (MIDI number), velocity }
arrangement: patternId[]   // played in order
```

Steps are sixteenth notes. A pattern holds data for every track, so a
pattern is "what the whole band plays for N bars".

The project state and its edits are pure functions separate from the audio
engine and the UI, so they can be tested without a browser. The engine reads
a project and schedules it; the same scheduling code drives live playback
and offline export so the exported file matches what was heard.

## Screens

- **Main**: transport bar on top; track list with a mini preview of the
  current pattern per track, plus volume/mute/solo; arrangement strip at
  the bottom. Wide screens show the editor beside the track list; narrow
  screens open the editor full-screen with a back button.
- **Drum editor**: rows = voices, columns = steps; tap toggles; playhead.
- **Piano roll**: tap to add a note, drag to move, drag the end to resize,
  tap again to delete; scrolls vertically over pitches; tapping a key
  previews the sound.
- **Track settings**: preset picker, the few sound knobs, effect sends.
- **Projects**: list, new, rename, duplicate, delete; export WAV.

## Rules that matter

- Audio starts only after a user tap (browser requirement); the first Play
  tap unlocks it.
- Editing while playing takes effect on the next scheduled step.
- Solo on any track silences all non-solo tracks; mute wins over solo.
- Deleting a pattern removes it from the arrangement; the last pattern
  cannot be deleted.
- A new project starts with one drum track, one bass track, and one empty
  16-step pattern, so there is something to tap immediately.

## Left to the builder

Visual styling, exact knob ranges and preset values, component breakdown,
gesture details in the piano roll, undo/redo (include if cheap).
