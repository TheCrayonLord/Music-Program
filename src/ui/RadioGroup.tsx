import { useRef } from 'react'
import type { KeyboardEvent } from 'react'

interface RadioGroupProps<T extends string | number> {
  className?: string
  label?: string
  labelledBy?: string
  options: readonly T[]
  value: T
  onChange(value: T): void
  optionLabel?(option: T): string
  children(option: T): React.ReactNode
}

/**
 * A row of mutually exclusive buttons that behaves like native radio buttons: one tab stop,
 * arrow keys move the choice (wrapping round), Home and End jump to the ends.
 */
export function RadioGroup<T extends string | number>({
  className,
  label,
  labelledBy,
  options,
  value,
  onChange,
  optionLabel,
  children,
}: RadioGroupProps<T>) {
  const root = useRef<HTMLDivElement>(null)

  const onKeyDown = (e: KeyboardEvent) => {
    // With nothing chosen, the arrows start from the first option.
    const at = Math.max(0, options.indexOf(value))
    let to: number
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (at + 1) % options.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      to = (at - 1 + options.length) % options.length
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = options.length - 1
    else return
    e.preventDefault()
    onChange(options[to])
    root.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus()
  }

  return (
    <div
      ref={root}
      className={className}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
    >
      {options.map((option, i) => (
        <button
          key={option}
          role="radio"
          aria-checked={option === value}
          aria-label={optionLabel?.(option)}
          tabIndex={option === value || (i === 0 && !options.includes(value)) ? 0 : -1}
          className={option === value ? 'on' : ''}
          onClick={() => onChange(option)}
        >
          {children(option)}
        </button>
      ))}
    </div>
  )
}
