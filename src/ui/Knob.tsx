interface KnobProps {
  label: string
  /** Text shown beside the slider when it should be shorter than the accessible label. */
  shown?: string
  value: number
  min: number
  max: number
  step?: number
  /** Maps the slider position to a value and back, e.g. for a logarithmic frequency control. */
  log?: boolean
  format?: (value: number) => string
  onChange(value: number): void
}

/** A labelled slider. Native range inputs work with mouse, touch and keyboard alike. */
export function Knob({ label, shown, value, min, max, step, log, format, onChange }: KnobProps) {
  const toPos = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : v)
  const fromPos = (pos: number) => (log ? min * (max / min) ** pos : pos)
  return (
    <label className="knob">
      <span className="knob-label">{shown ?? label}</span>
      <input
        type="range"
        aria-label={label}
        min={log ? 0 : min}
        max={log ? 1 : max}
        step={step ?? (log ? 0.001 : (max - min) / 100)}
        value={toPos(value)}
        onChange={(e) => onChange(fromPos(Number(e.target.value)))}
      />
      <output className="knob-value">{format ? format(value) : value.toFixed(2)}</output>
    </label>
  )
}
