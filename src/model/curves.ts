import { CURVE_RANGE, MAX_STEPS } from './types'
import type { CurveTarget, Pattern, Project, Track } from './types'

export interface CurvePoint {
  step: number
  value: number
}

export type CurveShape = 'rise' | 'fall'

export function curveOf(pat: Pattern, trackId: string, target: CurveTarget): number[] | undefined {
  const byTarget = pat.curves && Object.hasOwn(pat.curves, trackId) ? pat.curves[trackId] : undefined
  return byTarget?.[target]
}

/** What a setting is without a curve, which is where a new curve starts. */
export function curveBase(track: Track, target: CurveTarget): number {
  if (target === 'volume') return 1
  return track[target] ?? 0
}

function withCurve(
  p: Project,
  patternId: string,
  trackId: string,
  target: CurveTarget,
  change: (values: number[], pat: Pattern) => void,
): Project {
  const pat = p.patterns.find((x) => x.id === patternId)
  const track = p.tracks.find((t) => t.id === trackId)
  if (!pat || !track) return p
  const before = curveOf(pat, trackId, target)
  const values = before
    ? [...before]
    : Array.from({ length: MAX_STEPS }, () => curveBase(track, target))
  change(values, pat)
  if (before && values.every((v, i) => v === before[i])) return p
  const curves = { ...pat.curves, [trackId]: { ...pat.curves?.[trackId], [target]: values } }
  return { ...p, patterns: p.patterns.map((x) => (x === pat ? { ...pat, curves } : x)) }
}

/**
 * Draws one stroke of a curve: every step from one point to the other, in a straight line.
 * The first stroke on a track creates the curve, level at the track's own setting.
 */
export function drawCurve(
  p: Project,
  patternId: string,
  trackId: string,
  target: CurveTarget,
  from: CurvePoint,
  to: CurvePoint,
): Project {
  if (![from.step, from.value, to.step, to.value].every(Number.isFinite)) return p
  const { min, max } = CURVE_RANGE[target]
  const clampValue = (v: number) => Math.min(max, Math.max(min, v))
  return withCurve(p, patternId, trackId, target, (values, pat) => {
    const last = pat.lengthSteps - 1
    const a = { step: Math.min(last, Math.max(0, Math.round(from.step))), value: clampValue(from.value) }
    const b = { step: Math.min(last, Math.max(0, Math.round(to.step))), value: clampValue(to.value) }
    const [lo, hi] = a.step <= b.step ? [a, b] : [b, a]
    for (let step = lo.step; step <= hi.step; step++) {
      const t = hi.step === lo.step ? 1 : (step - lo.step) / (hi.step - lo.step)
      values[step] = lo.value + (hi.value - lo.value) * t
    }
    // The point the stroke ended on is exactly where the finger is.
    values[b.step] = b.value
  })
}

/** A ready-made ramp across the whole pattern. Tone rises from dark to open, not on to thin. */
export function shapeCurve(
  p: Project,
  patternId: string,
  trackId: string,
  target: CurveTarget,
  shape: CurveShape,
): Project {
  const low = CURVE_RANGE[target].min
  const high = target === 'tone' ? 0 : CURVE_RANGE[target].max
  return withCurve(p, patternId, trackId, target, (values, pat) => {
    const last = pat.lengthSteps - 1
    for (let step = 0; step <= last; step++) {
      const t = shape === 'rise' ? step / last : 1 - step / last
      values[step] = low + (high - low) * t
    }
  })
}

export function clearCurve(
  p: Project,
  patternId: string,
  trackId: string,
  target: CurveTarget,
): Project {
  const pat = p.patterns.find((x) => x.id === patternId)
  if (!pat || !curveOf(pat, trackId, target)) return p
  const { [target]: _gone, ...rest } = pat.curves![trackId]
  const { [trackId]: _track, ...others } = pat.curves!
  const curves = Object.keys(rest).length ? { ...others, [trackId]: rest } : others
  const next: Pattern = { ...pat, curves }
  if (Object.keys(curves).length === 0) delete next.curves
  return { ...p, patterns: p.patterns.map((x) => (x === pat ? next : x)) }
}

export interface Automation {
  trackId: string
  target: CurveTarget
  /** The setting at the start of this step. */
  value: number
  /** Where it has glided to by the start of the next step. */
  next: number
}

/** Every curve's value on one step of a pattern. */
export function automationAt(p: Project, patternId: string, step: number): Automation[] {
  const pat = p.patterns.find((x) => x.id === patternId)
  if (!pat?.curves || step < 0 || step >= pat.lengthSteps) return []
  const out: Automation[] = []
  for (const track of p.tracks) {
    const byTarget = Object.hasOwn(pat.curves, track.id) ? pat.curves[track.id] : undefined
    if (!byTarget) continue
    for (const target of Object.keys(byTarget) as CurveTarget[]) {
      const values = byTarget[target]
      if (!values) continue
      // The last step holds its value; the jump back belongs to the next time round.
      const next = step + 1 < pat.lengthSteps ? values[step + 1] : values[step]
      out.push({ trackId: track.id, target, value: values[step], next })
    }
  }
  return out
}
