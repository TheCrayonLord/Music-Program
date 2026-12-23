import { memo, useCallback, useEffect, useRef } from 'react'
import { clearPatternTrack, setPatternLength, toggleHit } from '../model/project'
import { DRUM_VOICES, PATTERN_LENGTHS } from '../model/types'
import type { DrumVoice } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { VOICE_LABELS } from './labels'
import { usePlayback, useStepPosition } from './playback'

export function PatternLengthPicker({ patternId, length }: { patternId: string; length: number }) {
  const store = useStoreApi()
  return (
    <div className="length" role="radiogroup" aria-label="Pattern length">
      {PATTERN_LENGTHS.map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={length === n}
          aria-label={`${n} steps`}
          className={length === n ? 'on' : ''}
          onClick={() => store.edit((p) => setPatternLength(p, patternId, n))}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

let paintCounter = 0

interface CellProps {
  voice: DrumVoice
  step: number
  on: boolean
  playhead: boolean
  onDown(voice: DrumVoice, step: number, e: React.PointerEvent): void
  onEnter(voice: DrumVoice, step: number, e: React.PointerEvent): void
  onTap(voice: DrumVoice, step: number, e: React.MouseEvent): void
}

/** Memoised so that a step tick re-renders only the cells entering or leaving the playhead. */
const Cell = memo(function Cell({ voice, step, on, playhead, onDown, onEnter, onTap }: CellProps) {
  const classes = ['cell']
  if (on) classes.push('on')
  if (Math.floor(step / 4) % 2 === 1) classes.push('alt')
  if (playhead) classes.push('playhead')
  return (
    <button
      className={classes.join(' ')}
      aria-label={`${VOICE_LABELS[voice]} step ${step + 1}`}
      aria-pressed={on}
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
  const hits = pattern.drumHits[trackId] ?? {}
  const patternId = pattern.id

  // A mouse drag paints every cell it crosses with the state the first cell was given.
  const paint = useRef<{ on: boolean; key: string } | null>(null)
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

  const isOn = useCallback(
    (voice: DrumVoice, step: number) => {
      const current = store.getState().project.patterns.find((p) => p.id === patternId)
      return current?.drumHits[trackId]?.[voice]?.[step] === true
    },
    [store, patternId, trackId],
  )

  const setCell = useCallback(
    (voice: DrumVoice, step: number, on: boolean, key?: string) => {
      if (isOn(voice, step) === on) return
      store.edit((p) => toggleHit(p, patternId, trackId, voice, step), key)
      if (on) engine.preview(trackId, { voice })
    },
    [store, engine, isOn, patternId, trackId],
  )

  const onDown = useCallback(
    (voice: DrumVoice, step: number, e: React.PointerEvent) => {
      skipClick.current = false
      // Touch drags scroll the grid; touch taps arrive as clicks.
      if (e.pointerType === 'touch' || e.button !== 0 || e.ctrlKey) return
      const on = !isOn(voice, step)
      paint.current = { on, key: `paint:${++paintCounter}` }
      skipClick.current = true
      setCell(voice, step, on, paint.current.key)
    },
    [isOn, setCell],
  )

  const onEnter = useCallback(
    (voice: DrumVoice, step: number, e: React.PointerEvent) => {
      if (!paint.current) return
      if ((e.buttons & 1) === 0) {
        // The release happened somewhere we could not see it.
        paint.current = null
        return
      }
      setCell(voice, step, paint.current.on, paint.current.key)
    },
    [setCell],
  )

  const onTap = useCallback(
    (voice: DrumVoice, step: number, e: React.MouseEvent) => {
      const handledByPress = skipClick.current && e.detail !== 0
      skipClick.current = false
      if (!handledByPress) setCell(voice, step, !isOn(voice, step))
    },
    [isOn, setCell],
  )

  return (
    <div className="drum-editor">
      <div className="editor-tools">
        <PatternLengthPicker patternId={pattern.id} length={pattern.lengthSteps} />
        <button onClick={() => store.edit((p) => clearPatternTrack(p, pattern.id, trackId))}>
          Clear
        </button>
      </div>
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
                onClick={() => engine.preview(trackId, { voice })}
              >
                {VOICE_LABELS[voice]}
              </button>
              {Array.from({ length: pattern.lengthSteps }, (_, step) => (
                <Cell
                  key={step}
                  voice={voice}
                  step={step}
                  on={hits[voice]?.[step] === true}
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
