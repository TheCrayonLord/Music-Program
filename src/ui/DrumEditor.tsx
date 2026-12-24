import { memo, useCallback, useEffect, useRef } from 'react'
import { hitLevel, setHit, setPatternLength, voiceLevel } from '../model/project'
import { DEFAULT_VELOCITY, DRUM_VOICES, PATTERN_LENGTHS, STRENGTH_VELOCITY } from '../model/types'
import type { DrumVoice, Strength } from '../model/types'
import { RadioGroup } from './RadioGroup'
import { useStore, useStoreApi } from '../state/store'
import { PartTools } from './PartTools'
import { VOICE_LABELS } from './labels'
import { StrengthPicker } from './StrengthPicker'
import { usePlayback, useStepPosition } from './playback'

export function PatternLengthPicker({ patternId, length }: { patternId: string; length: number }) {
  const store = useStoreApi()
  return (
    <RadioGroup
      className="length"
      label="Pattern length"
      options={PATTERN_LENGTHS}
      value={length as (typeof PATTERN_LENGTHS)[number]}
      optionLabel={(n) => `${n} steps`}
      onChange={(n) => store.edit((p) => setPatternLength(p, patternId, n))}
    >
      {(n) => n}
    </RadioGroup>
  )
}

let paintCounter = 0

interface CellProps {
  voice: DrumVoice
  step: number
  level: 0 | Strength
  playhead: boolean
  onDown(voice: DrumVoice, step: number, e: React.PointerEvent): void
  onEnter(voice: DrumVoice, step: number, e: React.PointerEvent): void
  onTap(voice: DrumVoice, step: number, e: React.MouseEvent): void
}

/** Memoised so that a step tick re-renders only the cells entering or leaving the playhead. */
const Cell = memo(function Cell({
  voice,
  step,
  level,
  playhead,
  onDown,
  onEnter,
  onTap,
}: CellProps) {
  const on = level !== 0
  const classes = ['cell']
  if (on) classes.push('on')
  if (level === 1) classes.push('soft')
  if (level === 3) classes.push('loud')
  if (Math.floor(step / 4) % 2 === 1) classes.push('alt')
  if (playhead) classes.push('playhead')
  return (
    <button
      className={classes.join(' ')}
      aria-label={`${VOICE_LABELS[voice]} step ${step + 1}`}
      aria-pressed={on}
      title={level === 1 ? 'Soft hit' : level === 3 ? 'Loud hit' : undefined}
      onPointerDown={(e) => onDown(voice, step, e)}
      onPointerEnter={(e) => onEnter(voice, step, e)}
      onClick={(e) => onTap(voice, step, e)}
    />
  )
})

export function DrumEditor() {
  const store = useStoreApi()
  const { engine } = usePlayback()
  const trackId = useStore((s) => s.ui.trackId)
  const pattern = useStore(
    (s) => s.project.patterns.find((p) => p.id === s.ui.patternId) ?? s.project.patterns[0],
  )
  const pos = useStepPosition()
  const playStep = pos && pos.patternId === pattern.id ? pos.step : -1
  const patternId = pattern.id
  const hasHits = Object.values(pattern.drumHits[trackId] ?? {}).some((hits) =>
    hits?.slice(0, pattern.lengthSteps).some(Boolean),
  )

  // A mouse drag paints every cell it crosses with what the first cell was given.
  const paint = useRef<{ level: 0 | Strength; key: string } | null>(null)
  // The click that follows a mouse press must not toggle the cell a second time.
  const skipClick = useRef(false)
  useEffect(() => {
    const end = () => {
      paint.current = null
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])

  const levelAt = useCallback(
    (voice: DrumVoice, step: number) => {
      const current = store.getState().project.patterns.find((p) => p.id === patternId)
      return current ? hitLevel(current, trackId, voice, step) : 0
    },
    [store, patternId, trackId],
  )

  /** What a press on a cell should leave there: a hit of the chosen strength, or nothing. */
  const pressResult = useCallback(
    (voice: DrumVoice, step: number): 0 | Strength =>
      levelAt(voice, step) === 0 ? store.getState().ui.strength : 0,
    [store, levelAt],
  )

  /** The level this drum sound is mixed at in the track's settings. */
  const mixOf = useCallback(
    (voice: DrumVoice) => {
      const track = store.getState().project.tracks.find((t) => t.id === trackId)
      return track ? voiceLevel(track, voice) : 1
    },
    [store, trackId],
  )

  const setCell = useCallback(
    (voice: DrumVoice, step: number, level: 0 | Strength, key?: string) => {
      if (levelAt(voice, step) === level) return
      store.edit((p) => setHit(p, patternId, trackId, voice, step, level), key)
      if (level !== 0) engine.preview(trackId, { voice, velocity: STRENGTH_VELOCITY[level] * mixOf(voice) })
    },
    [store, engine, levelAt, mixOf, patternId, trackId],
  )

  const onDown = useCallback(
    (voice: DrumVoice, step: number, e: React.PointerEvent) => {
      skipClick.current = false
      // Touch drags scroll the grid; touch taps arrive as clicks.
      if (e.pointerType === 'touch' || e.button !== 0 || e.ctrlKey) return
      const level = pressResult(voice, step)
      paint.current = { level, key: `paint:${++paintCounter}` }
      skipClick.current = true
      setCell(voice, step, level, paint.current.key)
    },
    [pressResult, setCell],
  )

  const onEnter = useCallback(
    (voice: DrumVoice, step: number, e: React.PointerEvent) => {
      if (!paint.current) return
      if ((e.buttons & 1) === 0) {
        // The release happened somewhere we could not see it.
        paint.current = null
        return
      }
      setCell(voice, step, paint.current.level, paint.current.key)
    },
    [setCell],
  )

  const onTap = useCallback(
    (voice: DrumVoice, step: number, e: React.MouseEvent) => {
      const handledByPress = skipClick.current && e.detail !== 0
      skipClick.current = false
      if (!handledByPress) setCell(voice, step, pressResult(voice, step))
    },
    [pressResult, setCell],
  )

  /**
   * While recording, a press on a drum's name is written into the pattern at once (on the
   * press, so it can be played in time). True when the press was taken that way.
   */
  const recordPad = (voice: DrumVoice): boolean => {
    const { recording, strength } = store.getState().ui
    const near = recording ? engine.nearestStep() : null
    // In a song, only the pattern on screen is written to: anything else would be invisible.
    if (!near || near.patternId !== patternId) return false
    store.edit((p) => setHit(p, near.patternId, trackId, voice, near.step, strength))
    // A step still to come will be played by the loop; sounding it now too would double it.
    if (!near.upcoming) {
      engine.preview(trackId, { voice, velocity: STRENGTH_VELOCITY[strength] * mixOf(voice) })
    }
    return true
  }
  const padTaken = useRef(false)

  return (
    <div className="drum-editor">
      <div className="editor-tools">
        <PatternLengthPicker patternId={pattern.id} length={pattern.lengthSteps} />
        <StrengthPicker />
        <PartTools patternId={pattern.id} trackId={trackId} />
      </div>
      {!hasHits && (
        <p className="hint">
          Tap a square to add a hit. Choose a dot size first for a soft or loud one.
        </p>
      )}
      <div className="drum-scroll">
        <div
          className="drum-grid"
          data-steps={pattern.lengthSteps}
          style={{ ['--steps' as string]: pattern.lengthSteps }}
        >
          {DRUM_VOICES.map((voice) => (
            <div className="drum-row" key={voice}>
              <button
                className="voice"
                aria-label={`Preview ${VOICE_LABELS[voice]}`}
                onPointerDown={(e) => {
                  padTaken.current = e.button === 0 && recordPad(voice)
                }}
                // Otherwise a tap plays the drum; a press alone may be the start of a scroll.
                onClick={() => {
                  const taken = padTaken.current
                  padTaken.current = false
                  if (taken) return
                  engine.preview(trackId, { voice, velocity: DEFAULT_VELOCITY * mixOf(voice) })
                }}
              >
                {VOICE_LABELS[voice]}
              </button>
              {Array.from({ length: pattern.lengthSteps }, (_, step) => (
                <Cell
                  key={step}
                  voice={voice}
                  step={step}
                  level={hitLevel(pattern, trackId, voice, step)}
                  playhead={step === playStep}
                  onDown={onDown}
                  onEnter={onEnter}
                  onTap={onTap}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
