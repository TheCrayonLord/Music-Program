import { samplePeaks } from '../audio/samples'
import type { Trim } from '../model/project'
import type { SampleRef } from '../model/types'

const BARS = 80

/** Trim and reverse controls for one imported sound, with a picture of it. */
export function SampleEditor({
  sample,
  onTrim,
  onHear,
}: {
  sample: SampleRef
  onTrim(patch: Trim): void
  /** Left out where the sound cannot be played by itself. */
  onHear?(): void
}) {
  const start = sample.start ?? 0
  const end = sample.end ?? 1
  const peaks = samplePeaks(sample.id, BARS)
  const loudest = peaks ? Math.max(0.05, ...peaks) : 1
  const percent = (v: number) => `${Math.round(v * 100)}%`
  return (
    <div className="sample-editor">
      {peaks && (
        <svg
          className="sample-wave"
          viewBox={`0 0 ${BARS} 40`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {peaks.map((peak, i) => {
            const height = Math.max(1, (peak / loudest) * 38)
            const kept = (i + 0.5) / BARS >= start && (i + 0.5) / BARS <= end
            return (
              <rect
                key={i}
                className={kept ? 'kept' : undefined}
                x={i + 0.15}
                width={0.7}
                y={20 - height / 2}
                height={height}
              />
            )
          })}
        </svg>
      )}
      <label className="trim">
        <span>Start</span>
        <input
          type="range"
          aria-label="Start"
          min={0}
          max={1}
          step={0.005}
          value={start}
          onChange={(e) => onTrim({ start: Number(e.target.value) })}
        />
        <output>{percent(start)}</output>
      </label>
      <label className="trim">
        <span>End</span>
        <input
          type="range"
          aria-label="End"
          min={0}
          max={1}
          step={0.005}
          value={end}
          onChange={(e) => onTrim({ end: Number(e.target.value) })}
        />
        <output>{percent(end)}</output>
      </label>
      <div className="sample-editor-row">
        <label className="check">
          <input
            type="checkbox"
            aria-label="Play backwards"
            checked={sample.reverse === true}
            onChange={(e) => onTrim({ reverse: e.target.checked })}
          />
          Play backwards
        </label>
        {onHear && (
          <button aria-label="Hear it" onClick={onHear}>
            ▶ Hear it
          </button>
        )}
      </div>
    </div>
  )
}
