import { useEffect, useRef, useState } from 'react'
import { clearCurve, curveBase, curveOf, drawCurve, shapeCurve } from '../model/curves'
import type { CurvePoint } from '../model/curves'
import { CURVE_RANGE, CURVE_TARGETS } from '../model/types'
import type { CurveTarget } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { useStepPosition } from './playback'

const NAMES: Record<CurveTarget, string> = { volume: 'Volume', tone: 'Tone', pan: 'Pan' }
/** What the top and bottom of the lane mean. */
const ENDS: Record<CurveTarget, [string, string]> = {
  volume: ['Full', 'Silent'],
  tone: ['Thin', 'Dark'],
  pan: ['Right', 'Left'],
}

let strokes = 0

/**
 * A lane under the pattern editor for drawing how a track's volume, tone or pan moves over
 * the pattern. Hidden until a curve is chosen.
 */
export function CurveEditor() {
  const store = useStoreApi()
  const patternId = useStore((s) => s.ui.patternId)
  const trackId = useStore((s) => s.ui.trackId)
  const pattern = useStore((s) => s.project.patterns.find((p) => p.id === s.ui.patternId))
  const track = useStore((s) => s.project.tracks.find((t) => t.id === s.ui.trackId))
  const pos = useStepPosition()
  const [target, setTarget] = useState<CurveTarget | ''>('')
  /** The stroke being drawn: where the finger last was, and the undo step it belongs to. */
  const stroke = useRef<{ last: CurvePoint; key: string; pointer: number } | null>(null)

  // A finger lifted outside the lane still ends the stroke.
  useEffect(() => {
    const end = () => {
      stroke.current = null
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])

  if (!pattern || !track) return null
  const steps = pattern.lengthSteps
  const values = target ? curveOf(pattern, trackId, target) : undefined
  // Said even when the lane is hidden, so a fade nobody can see is never a mystery.
  const inUse = CURVE_TARGETS.filter((t) => curveOf(pattern, trackId, t))

  const pointAt = (e: React.PointerEvent<HTMLElement>, t: CurveTarget): CurvePoint => {
    const box = e.currentTarget.getBoundingClientRect()
    const { min, max } = CURVE_RANGE[t]
    const across = box.width > 0 ? (e.clientX - box.left) / box.width : 0
    const down = box.height > 0 ? (e.clientY - box.top) / box.height : 0
    return {
      step: Math.min(steps - 1, Math.max(0, Math.floor(across * steps))),
      value: max - Math.min(1, Math.max(0, down)) * (max - min),
    }
  }
  const draw = (t: CurveTarget, from: CurvePoint, to: CurvePoint, key: string) =>
    store.edit((p) => drawCurve(p, patternId, trackId, t, from, to), key)

  let lane = null
  if (target) {
    const { min, max } = CURVE_RANGE[target]
    // Heights in the drawing run 0 (top) to 100 (bottom).
    const y = (v: number) => ((max - v) / (max - min)) * 100
    const base = y(curveBase(track, target))
    // Each value sits at the start of its step, which is when it is heard; the last one holds.
    const line = values
      ? [
          ...values.slice(0, steps).map((v, i) => `${i},${y(v).toFixed(2)}`),
          `${steps},${y(values[steps - 1]).toFixed(2)}`,
        ].join(' ')
      : ''
    const playing = pos && pos.patternId === patternId ? pos.step : null
    lane = (
      <div className="curve-body">
        <div className="curve-ends" aria-hidden="true">
          <span>{ENDS[target][0]}</span>
          <span>{ENDS[target][1]}</span>
        </div>
        <div
          className="curve-lane"
          role="img"
          aria-label={`${NAMES[target]} curve for ${track.name}${values ? '' : ': none drawn'}`}
          onPointerDown={(e) => {
            if (e.button !== 0 || stroke.current) return
            e.currentTarget.setPointerCapture?.(e.pointerId)
            const point = pointAt(e, target)
            stroke.current = { last: point, key: `curve:${++strokes}`, pointer: e.pointerId }
            draw(target, point, point, stroke.current.key)
          }}
          onPointerMove={(e) => {
            // Only the finger that started the stroke draws.
            if (!stroke.current || stroke.current.pointer !== e.pointerId) return
            const point = pointAt(e, target)
            draw(target, stroke.current.last, point, stroke.current.key)
            stroke.current.last = point
          }}
        >
          <svg viewBox={`0 0 ${steps} 100`} preserveAspectRatio="none" aria-hidden="true">
            {Array.from({ length: steps / 4 }, (_, beat) => (
              <line
                key={beat}
                className={beat % 4 === 0 ? 'curve-bar' : 'curve-beat'}
                x1={beat * 4}
                x2={beat * 4}
                y1={0}
                y2={100}
              />
            ))}
            {playing !== null && <rect className="curve-playhead" x={playing} y={0} width={1} height={100} />}
            {values ? (
              <>
                <polygon
                  className="curve-fill"
                  points={`0,${y(target === 'volume' ? min : 0)} ${line} ${steps},${y(target === 'volume' ? min : 0)}`}
                />
                <polyline className="curve-line" points={line} />
              </>
            ) : (
              <line className="curve-base" x1={0} x2={steps} y1={base} y2={base} />
            )}
          </svg>
        </div>
      </div>
    )
  }

  return (
    <div className="curve-editor">
      <div className="curve-tools">
        <label>
          <span>Curve</span>
          <select
            aria-label="Curve"
            value={target}
            onChange={(e) => setTarget(e.target.value as CurveTarget | '')}
          >
            <option value="">Hidden</option>
            {CURVE_TARGETS.map((t) => (
              <option key={t} value={t}>
                {NAMES[t]}
                {curveOf(pattern, trackId, t) ? ' ●' : ''}
              </option>
            ))}
          </select>
        </label>
        {target && (
          <>
            <button
              aria-label="Rise"
              title="A ramp up across the pattern"
              onClick={() => store.edit((p) => shapeCurve(p, patternId, trackId, target, 'rise'))}
            >
              ↗
            </button>
            <button
              aria-label="Fall"
              title="A ramp down across the pattern"
              onClick={() => store.edit((p) => shapeCurve(p, patternId, trackId, target, 'fall'))}
            >
              ↘
            </button>
            <button
              aria-label="Clear curve"
              disabled={!values}
              onClick={() => store.edit((p) => clearCurve(p, patternId, trackId, target))}
            >
              Clear
            </button>
            <span className="curve-hint">Drag in the lane to draw</span>
          </>
        )}
        {!target && inUse.length > 0 && (
          <span className="curve-in-use">
            {inUse.map((t) => NAMES[t]).join(', ')} curve{inUse.length > 1 ? 's' : ''} in use
          </span>
        )}
      </div>
      {lane}
    </div>
  )
}
