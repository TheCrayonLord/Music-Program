import { useLayoutEffect, useRef, useState } from 'react'
import { addNote, removeNote, setKey, updateNote } from '../model/project'
import { SCALE_NAMES, chordPitches, inScale, snapToScale } from '../model/scale'
import { STRENGTH_VELOCITY, strengthOf } from '../model/types'
import type { Note, ScaleName } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { PartTools } from './PartTools'
import { RadioGroup } from './RadioGroup'
import { StrengthPicker } from './StrengthPicker'
import { PatternLengthPicker } from './DrumEditor'
import {
  PITCH_MAX,
  PITCH_MIN,
  ROLL_HEIGHT,
  ROW_H,
  STEP_W,
  cellAt,
  hitNote,
  isBlackKey,
  noteRect,
  pitchName,
} from './pianoRollGeometry'
import { usePlayback, useStepPosition } from './playback'

/** Finger or mouse travel below this is a tap, not a drag. */
const TAP_SLOP = 6

interface Gesture {
  pointerId: number
  startX: number
  startY: number
  moved: boolean
  /** The note under the pointer when it went down, if any. */
  target: { note: Note; edge: boolean } | null
}

/** Owns the step subscription, so a tick re-renders this one element and not the whole roll. */
function Playhead({ patternId }: { patternId: string }) {
  const pos = useStepPosition()
  if (!pos || pos.patternId !== patternId) return null
  return <div className="roll-playhead" style={{ left: `${pos.step * STEP_W}px` }} />
}

const PITCHES = Array.from({ length: PITCH_MAX - PITCH_MIN + 1 }, (_, i) => PITCH_MAX - i)
const EMPTY: Note[] = []

const NOTE_LENGTHS: readonly number[] = [1, 2, 4, 8, 16]
const NOTE_LENGTH_NAMES: Record<number, string> = {
  1: 'Sixteenth note',
  2: 'Eighth note',
  4: 'Quarter note',
  8: 'Half note',
  16: 'Whole bar',
}
const NOTE_LENGTH_SIGNS: Record<number, string> = { 1: '1/16', 2: '1/8', 4: '1/4', 8: '1/2', 16: '1' }

const ROOT_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const SCALE_LABELS: Record<ScaleName, string> = {
  major: 'Major',
  minor: 'Minor',
  dorian: 'Dorian',
  pentatonicMajor: 'Major pentatonic',
  pentatonicMinor: 'Minor pentatonic',
  blues: 'Blues',
}

function noteLabel(note: Note): string {
  const strength = strengthOf(note.velocity)
  const suffix = strength === 1 ? ', soft' : strength === 3 ? ', loud' : ''
  return `${pitchName(note.pitch)} at step ${note.step + 1}${suffix}`
}

function noteClass(note: Note, dragging: boolean): string {
  const classes = ['note']
  if (dragging) classes.push('dragging')
  const strength = strengthOf(note.velocity)
  if (strength === 1) classes.push('soft')
  if (strength === 3) classes.push('loud')
  return classes.join(' ')
}

export function PianoRoll() {
  const store = useStoreApi()
  const { engine } = usePlayback()
  const trackId = useStore((s) => s.ui.trackId)
  const isBass = useStore(
    (s) => s.project.tracks.find((t) => t.id === s.ui.trackId)?.preset === 'bass',
  )
  const pattern = useStore(
    (s) => s.project.patterns.find((p) => p.id === s.ui.patternId) ?? s.project.patterns[0],
  )
  const steps = pattern.lengthSteps
  const noteLength = useStore((s) => s.ui.noteLength)
  const key = useStore((s) => s.project.key) ?? null
  const chords = useStore((s) => s.ui.chords) && key !== null
  const notes = (pattern.notes[trackId] ?? EMPTY).filter((n) => n.step < steps)

  const scroller = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  /** The note being dragged, as it would land if released now. */
  const [ghost, setGhost] = useState<Note | null>(null)

  // Open on the register this sound is usually played in. On a phone the roll may be hidden
  // when the track is chosen (it has no height then), so centre once it is actually on screen.
  const shown = useStore((s) => s.ui.screen)
  const centred = useRef('')
  useLayoutEffect(() => {
    const el = scroller.current
    const key = `${trackId}:${isBass}`
    if (!el || centred.current === key || el.clientHeight === 0) return
    centred.current = key
    const centre = isBass ? 36 : 48
    el.scrollTop = (PITCH_MAX - centre) * ROW_H + ROW_H / 2 - el.clientHeight / 2
  }, [trackId, isBass, shown])

  const local = (e: React.PointerEvent) => {
    const box = grid.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  /** Where the grabbed note would be after the pointer has travelled dx, dy. */
  const dragged = (g: Gesture, x: number, y: number): Note => {
    const { note, edge } = g.target!
    const dSteps = Math.round((x - g.startX) / STEP_W)
    if (edge) {
      // Resize from what is visible: a note may hang past the end of a shortened pattern.
      const visible = Math.min(note.lengthSteps, steps - note.step)
      return { ...note, lengthSteps: Math.min(steps - note.step, Math.max(1, visible + dSteps)) }
    }
    const dPitch = -Math.round((y - g.startY) / ROW_H)
    // A note that fits stays inside the pattern; one that already hangs over cannot go further.
    const lastStep = Math.max(note.step, steps - note.lengthSteps)
    return {
      ...note,
      step: Math.min(lastStep, Math.max(0, note.step + dSteps)),
      // A note that has not changed row keeps its pitch, even one from outside the key.
      pitch:
        dPitch === 0
          ? note.pitch
          : snapToScale(Math.min(PITCH_MAX, Math.max(PITCH_MIN, note.pitch + dPitch)), key),
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const active = gesture.current
    // A second finger must not hijack a drag. Anything else replaces a gesture whose release
    // we never saw (a mouse let go outside the grid).
    if (active && active.pointerId !== e.pointerId && e.pointerType === 'touch') return
    const { x, y } = local(e)
    const target = hitNote(notes, x, y, steps)
    gesture.current = { pointerId: e.pointerId, startX: x, startY: y, moved: false, target }
    setGhost(null)
    // Keep receiving this pointer's events when it leaves the grid. Touches on empty grid are
    // left uncaptured so the browser can turn them into a scroll.
    if (target || e.pointerType !== 'touch') grid.current?.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (!g || g.pointerId !== e.pointerId) return
    const { x, y } = local(e)
    if (!g.moved && Math.hypot(x - g.startX, y - g.startY) > TAP_SLOP) g.moved = true
    if (g.moved && g.target) setGhost(dragged(g, x, y))
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current
    if (!g || g.pointerId !== e.pointerId) return
    gesture.current = null
    setGhost(null)
    const { x, y } = local(e)
    if (g.target) {
      const { note } = g.target
      if (!g.moved) {
        store.edit((p) => removeNote(p, pattern.id, trackId, note.id))
        return
      }
      const next = dragged(g, x, y)
      store.edit((p) =>
        updateNote(p, pattern.id, trackId, note.id, {
          step: next.step,
          pitch: next.pitch,
          lengthSteps: next.lengthSteps,
        }),
      )
      if (next.pitch !== note.pitch) {
        engine.preview(trackId, { pitch: next.pitch, velocity: note.velocity })
      }
      // The length you just set by hand is the one you most likely want next.
      if (g.target.edge && NOTE_LENGTHS.includes(next.lengthSteps)) {
        store.setUi({ noteLength: next.lengthSteps })
      }
      return
    }
    if (g.moved) return // a drag across empty grid is a scroll, not an add
    const cell = cellAt(g.startX, g.startY)
    if (cell.step >= steps) return
    const { strength, noteLength } = store.getState().ui
    const velocity = STRENGTH_VELOCITY[strength]
    const lengthSteps = Math.max(1, Math.min(noteLength, steps - cell.step))
    const root = snapToScale(cell.pitch, key)
    const taken = new Set(notes.filter((n) => n.step === cell.step).map((n) => n.pitch))
    // One tap, one undo step, whether it adds a single note or a chord.
    const adding = (chords && key ? chordPitches(root, key) : [root]).filter(
      (pitch, i) => i === 0 || !taken.has(pitch),
    )
    store.edit((p) =>
      adding.reduce(
        (q, pitch) => addNote(q, pattern.id, trackId, { step: cell.step, pitch, lengthSteps, velocity }),
        p,
      ),
    )
    for (const pitch of adding) engine.preview(trackId, { pitch, velocity })
  }

  const onPointerCancel = (e: React.PointerEvent) => {
    if (gesture.current?.pointerId !== e.pointerId) return
    gesture.current = null
    setGhost(null)
  }

  /**
   * While recording, a press on a piano key is written into the pattern at once (on the
   * press, so it can be played in time). True when the press was taken that way.
   */
  const recordKey = (pitch: number): boolean => {
    const { recording, strength, noteLength } = store.getState().ui
    const near = recording ? engine.nearestStep() : null
    // In a song, only the pattern on screen is written to: anything else would be invisible.
    if (!near || near.patternId !== pattern.id) return false
    const velocity = STRENGTH_VELOCITY[strength]
    store.edit((p) => {
      const target = p.patterns.find((pat) => pat.id === near.patternId)
      if (!target) return p
      const there = (target.notes[trackId] ?? []).some(
        (n) => n.step === near.step && n.pitch === pitch,
      )
      if (there) return p
      const lengthSteps = Math.max(1, Math.min(noteLength, target.lengthSteps - near.step))
      return addNote(p, near.patternId, trackId, { step: near.step, pitch, lengthSteps, velocity })
    })
    if (!near.upcoming) engine.preview(trackId, { pitch, velocity })
    return true
  }
  const keyTaken = useRef(false)

  return (
    <div className="piano-roll">
      <div className="editor-tools">
        <PatternLengthPicker patternId={pattern.id} length={steps} />
        <StrengthPicker />
        <RadioGroup
          className="note-length"
          label="Length of new notes"
          options={NOTE_LENGTHS}
          value={noteLength}
          optionLabel={(n) => NOTE_LENGTH_NAMES[n] ?? `${n} steps`}
          onChange={(n) => store.setUi({ noteLength: n })}
        >
          {(n) => NOTE_LENGTH_SIGNS[n]}
        </RadioGroup>
        <PartTools patternId={pattern.id} trackId={trackId} />
      </div>
      <div className="key-tools">
        <label>
          <span>Key</span>
          <select
            aria-label="Key"
            value={key ? String(key.root) : ''}
            onChange={(e) => {
              const root = e.target.value
              store.edit((p) =>
                setKey(p, root === '' ? null : { root: Number(root), scale: key?.scale ?? 'major' }),
              )
            }}
          >
            <option value="">Any note</option>
            {ROOT_NAMES.map((name, root) => (
              <option key={root} value={root}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <select
          aria-label="Scale"
          disabled={!key}
          value={key?.scale ?? 'major'}
          onChange={(e) => {
            if (key) store.edit((p) => setKey(p, { root: key.root, scale: e.target.value as ScaleName }))
          }}
        >
          {SCALE_NAMES.map((scale) => (
            <option key={scale} value={scale}>
              {SCALE_LABELS[scale]}
            </option>
          ))}
        </select>
        <button
          className={chords ? 'on' : ''}
          aria-pressed={chords}
          disabled={!key}
          title={key ? 'A tap adds a three-note chord' : 'Choose a key first to add chords'}
          onClick={() => store.setUi({ chords: !store.getState().ui.chords })}
        >
          Chords
        </button>
      </div>
      {notes.length === 0 && (
        <p className="hint">
          Tap the grid to add a note. Drag a note to move it, drag its right end to stretch it,
          tap it to remove it.
        </p>
      )}
      <div className="roll-scroll" ref={scroller}>
        <div className="roll-inner" style={{ height: ROLL_HEIGHT }}>
          <div className="keys">
            {PITCHES.map((pitch) => (
              <button
                key={pitch}
                className={isBlackKey(pitch) ? 'key black' : 'key'}
                style={{ height: ROW_H }}
                aria-label={`${pitchName(pitch)} key`}
                tabIndex={-1}
                onPointerDown={(e) => {
                  keyTaken.current = e.button === 0 && recordKey(pitch)
                }}
                // Otherwise a tap plays the key; a press alone may be the start of a scroll.
                onClick={() => {
                  const taken = keyTaken.current
                  keyTaken.current = false
                  if (!taken) engine.preview(trackId, { pitch })
                }}
              >
                {pitch % 12 === 0 ? pitchName(pitch) : ''}
              </button>
            ))}
          </div>
          <div
            ref={grid}
            className="roll-grid"
            role="group"
            aria-label="Note grid"
            style={{ width: steps * STEP_W, height: ROLL_HEIGHT }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={(e) => {
              // This event bubbles: a note that hands its implicit touch capture over to the
              // grid fires it too, and that must not cancel the drag that is just starting.
              if (e.target === e.currentTarget) onPointerCancel(e)
            }}
          >
            {/* With a key chosen the shading shows the key; otherwise the black keys. */}
            {PITCHES.filter((pitch) => (key ? !inScale(pitch, key) : isBlackKey(pitch))).map(
              (pitch) => (
                <div
                  key={pitch}
                  className={key ? 'roll-row-dark roll-row-out' : 'roll-row-dark'}
                  style={{ top: (PITCH_MAX - pitch) * ROW_H, height: ROW_H }}
                />
              ),
            )}
            {notes.map((note) => {
              const shown = ghost?.id === note.id ? ghost : note
              const r = noteRect(shown)
              return (
                <div
                  key={note.id}
                  className={noteClass(shown, ghost?.id === note.id)}
                  role="img"
                  aria-label={noteLabel(shown)}
                  style={{
                    left: `${r.x}px`,
                    top: `${r.y}px`,
                    width: `${Math.min(r.w, steps * STEP_W - r.x)}px`,
                    height: `${r.h}px`,
                  }}
                />
              )
            })}
            <Playhead patternId={pattern.id} />
          </div>
        </div>
      </div>
    </div>
  )
}
