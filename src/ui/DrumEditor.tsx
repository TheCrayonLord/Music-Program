import { useEffect, useRef } from 'react'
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

  // A mouse drag paints every cell it crosses with the state the first cell was given.
  const paint = useRef<{ on: boolean; key: string } | null>(null)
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

  const isOn = (voice: DrumVoice, step: number) => {
    const { project } = store.getState()
    const current = project.patterns.find((p) => p.id === pattern.id)
    return current?.drumHits[trackId]?.[voice]?.[step] === true
  }

  const setCell = (voice: DrumVoice, step: number, on: boolean, key?: string) => {
    if (isOn(voice, step) === on) return
    store.edit((p) => toggleHit(p, pattern.id, trackId, voice, step), key)
    if (on) engine.preview(trackId, { voice })
  }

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
              {Array.from({ length: pattern.lengthSteps }, (_, step) => {
                const on = hits[voice]?.[step] === true
                const classes = ['cell']
                if (on) classes.push('on')
                if (Math.floor(step / 4) % 2 === 1) classes.push('alt')
                if (step === playStep) classes.push('playhead')
                return (
                  <button
                    key={step}
                    className={classes.join(' ')}
                    aria-label={`${VOICE_LABELS[voice]} step ${step + 1}`}
                    aria-pressed={on}
                    onPointerDown={(e) => {
                      // Touch drags scroll the grid; touch taps arrive as clicks below.
                      if (e.pointerType === 'touch' || e.button !== 0) return
                      paint.current = { on: !on, key: `paint:${++paintCounter}` }
                      skipClick.current = true
                      setCell(voice, step, !on, paint.current.key)
                    }}
                    onPointerEnter={() => {
                      if (paint.current) setCell(voice, step, paint.current.on, paint.current.key)
                    }}
                    onClick={() => {
                      if (skipClick.current) {
                        skipClick.current = false
                        return
                      }
                      setCell(voice, step, !isOn(voice, step))
                    }}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
