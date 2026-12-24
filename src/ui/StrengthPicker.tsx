import { STRENGTHS } from '../model/types'
import type { Strength } from '../model/types'
import { useStore, useStoreApi } from '../state/store'
import { RadioGroup } from './RadioGroup'

const NAMES: Record<Strength, string> = { 1: 'Soft', 2: 'Normal', 3: 'Loud' }

/** Chooses how hard new hits and notes are played; shared by the drum grid and piano roll. */
export function StrengthPicker() {
  const store = useStoreApi()
  const strength = useStore((s) => s.ui.strength)
  return (
    <RadioGroup
      className="strength"
      label="Strength of new hits and notes"
      options={STRENGTHS}
      value={strength}
      optionLabel={(s) => NAMES[s]}
      onChange={(s) => store.setUi({ strength: s })}
    >
      {(s) => <span className={`strength-dot level-${s}`} aria-hidden="true" />}
    </RadioGroup>
  )
}
