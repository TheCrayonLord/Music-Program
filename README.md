# Beat Maker

A music-making app that runs in the browser on a phone or a computer. Build drum and synth
patterns, chain them into a song, and export it as a WAV file. It works offline and can be
installed to the home screen.

## Using it

- **Tracks** are drum kits or synths. Tap a track to edit what it plays; use the slider for
  volume, **M** to mute, **S** to solo, and ⚙ for its sound and effects. For a drum track, ⚙
  also has a level slider for each drum sound. **Vol** at the top is the overall volume.
- **Sounds**: six drum kits (Clean, 808, Lo-fi, House, Trap, Rock) and ten synth sounds (Bass,
  Sub bass, Lead, Big lead, Pad, Strings, Pluck, Keys, Organ, Bell).
- **Your own sounds**: in a drum track's ⚙, replace any drum with a short audio file from your
  device (WAV, MP3 and whatever else your browser can play; up to 3 MB and 10 seconds). The
  file is kept on the device and is included in backup files.
- **Audio tracks**: **+ Add track → Audio track** gives a track for a voice, a guitar or a
  backing file. **● Record a take** plays the song from the selected block after a one-bar
  count-in and records the microphone until you stop (up to 3 minutes); **Add an audio file**
  places a file (up to 5 minutes, 40 MB) the same way. Each clip can be moved by beats, nudged
  by hundredths of a second, trimmed, reversed or removed. Audio plays in Song mode and in
  exports, at its recorded speed: changing the tempo afterwards moves the song under it. Wear
  headphones when recording, or the song is recorded along with you.
- **Trim and reverse**: ✂ beside any imported or recorded sound opens a picture of it with
  Start and End sliders and a Play backwards switch.
- **Count-in**: with ● armed, Play gives one bar of clicks before the music starts.
- **Record a sound**: next to each "Choose file" button, **● Rec** records up to 10 seconds
  with the microphone and uses the take; silence before and after is trimmed.
- **A sound file as an instrument**: in a synth track's ⚙, choose an audio file and every note
  plays it higher or lower. Set **Note** to the note the recording itself sounds at.
- **EQ** (in ⚙): boost or cut each track's lows, mids and highs by up to 12 dB.
- **Curves**: under the drum grid or piano roll, choose **Curve → Volume, Tone or Pan** and drag
  in the lane to draw how it moves over the pattern (↗ and ↘ fill in a ramp). A curve belongs
  to its pattern and track; tone and pan curves take over from the knob while they play.
- **Pan, Tone and Pump** (in ⚙): place a track left or right, darken or thin its sound, and
  make it duck on every beat and swell back.
- **Drum tracks** have a step grid: tap a cell to turn a hit on or off. The three dots choose
  whether new hits are soft, normal or loud.
- **Synth tracks** have a piano roll: tap to add a note, drag it to move it, drag its right end
  to change its length, tap it again to delete it. Choose the length and strength of new
  notes above the grid.
- **Copy / Paste** above each editor carry what a track plays to another pattern, or to
  another track of the same kind. Track settings (⚙) can duplicate a track or move it up and down.
- **Patterns** are 1, 2 or 4 bars long. The strip along the bottom is the song: add patterns
  with **+**, reorder them with ◀ ▶.
- **Pattern / Song** at the top chooses whether Play loops the current pattern or plays the
  song, starting from the selected block.
- **Key and chords** (piano roll): choose a key and scale and notes snap to it, with the notes
  outside it shaded. With **Chords** on, one tap adds a three-note chord of the key.
- **● (record) and metronome** at the top: with record on while playing, pressing a drum's name
  or a piano key writes it into the pattern on the nearest step. The metronome clicks on
  every beat and is never part of an export.
- On a computer: **Space** plays and stops, **Ctrl/Cmd+Z** undoes, **Ctrl/Cmd+Shift+Z** redoes.
- **☰** opens your projects. Everything saves automatically on the device. **Export MP3** and
  **Export WAV** render the song to an audio file (MP3 is far smaller; WAV is uncompressed). **Back up to file** saves the open project as a small file you
  can keep or move to another device; **Restore from file** opens one as a new project.

If you hear nothing on an older iPhone, check that the silent switch is off.

## Licences of what it uses

MP3 export uses [lamejs](https://github.com/gideonstele/lamejs) (LGPL-3.0), loaded as a
separate file only when an MP3 is exported.

## Running it locally

```
npm install
npm run dev        # development server
npm test           # unit tests
npm run build      # production build in dist/
npm run preview    # serve the production build
npx playwright test --trace off   # end-to-end tests (builds first)
```

To try it on a phone on the same network: `npm run dev -- --host`, then open the address it
prints. Installing to the home screen and offline use need https, so test those on the
published site.

## Publishing

Pushing to `main` builds the app and publishes it to GitHub Pages
(`.github/workflows/deploy.yml`). One-time setup: in the repository's **Settings → Pages**, set
**Source** to **GitHub Actions**.

## How it is put together

- `src/model` — the project data and every edit to it, as pure functions. No browser APIs.
- `src/audio` — instruments and effects (Tone.js), live playback, offline rendering, WAV encoding.
  Live playback and export share the same per-step code, so the exported file matches what you hear.
- `src/storage` — projects and imported sounds in IndexedDB; backup files.
- `src/state` — the store: undo/redo and autosave.
- `src/ui` — React components.

The built-in sounds are synthesized; the app ships no audio files. Imported sounds are stored
in their own IndexedDB database; ones that no project has used for a day are removed at startup.
