import { useEffect, useState } from 'react'
import {
  addPattern,
  duplicatePattern,
  removePattern,
  renamePattern,
  setArrangement,
} from '../model/project'
import { useStore, useStoreApi } from '../state/store'
import { TRACK_COLORS } from './labels'
import { useStepPosition } from './playback'

type Menu = 'add' | 'options' | null

export function Arrangement() {
  const store = useStoreApi()
  const arrangement = useStore((s) => s.project.arrangement)
  const patterns = useStore((s) => s.project.patterns)
  const patternId = useStore((s) => s.ui.patternId)
  const mode = useStore((s) => s.ui.mode)
  const pos = useStepPosition()
  const playingIndex = mode === 'song' && pos ? pos.index : -1
  const [menu, setMenu] = useState<Menu>(null)

  // The same pattern can sit in several slots, so remember which slot was tapped.
  const [slot, setSlot] = useState(() => arrangement.indexOf(patternId))
  const selected = arrangement[slot] === patternId ? slot : arrangement.indexOf(patternId)
  useEffect(() => {
    if (slot !== selected) setSlot(selected)
  }, [slot, selected])

  const current = patterns.find((p) => p.id === patternId) ?? patterns[0]
  const colorOf = (id: string) =>
    TRACK_COLORS[Math.max(0, patterns.findIndex((p) => p.id === id)) % TRACK_COLORS.length]

  const select = (index: number) => {
    setSlot(index)
    store.setUi({ patternId: arrangement[index] })
  }

  const move = (by: -1 | 1) => {
    const to = selected + by
    if (selected < 0 || to < 0 || to >= arrangement.length) return
    const next = [...arrangement]
    ;[next[selected], next[to]] = [next[to], next[selected]]
    store.edit((p) => setArrangement(p, next))
    setSlot(to)
  }

  const removeSlot = () => {
    if (selected < 0 || arrangement.length <= 1) return
    const next = arrangement.filter((_, i) => i !== selected)
    store.edit((p) => setArrangement(p, next))
    const to = Math.min(selected, next.length - 1)
    setSlot(to)
    store.setUi({ patternId: next[to] })
  }

  /** Runs an edit that appends a pattern, then selects the new last slot. */
  const append = (edit: Parameters<typeof store.edit>[0]) => {
    store.edit(edit)
    const next = store.getState().project.arrangement
    setSlot(next.length - 1)
    store.setUi({ patternId: next[next.length - 1] })
    setMenu(null)
  }

  const rename = () => {
    setMenu(null)
    const name = window.prompt('Pattern name', current.name)
    if (name !== null) store.edit((p) => renamePattern(p, current.id, name))
  }

  const deleteEverywhere = () => {
    setMenu(null)
    if (!window.confirm(`Delete "${current.name}" from the whole song? This removes its notes.`)) {
      return
    }
    store.edit((p) => removePattern(p, current.id))
  }

  return (
    <section className="arrangement" role="region" aria-label="Song arrangement">
      <div className="blocks">
        {arrangement.map((id, i) => {
          const pattern = patterns.find((p) => p.id === id)
          if (!pattern) return null
          const classes = ['block']
          if (i === selected) classes.push('selected')
          if (i === playingIndex) classes.push('playing')
          return (
            <button
              key={`${id}:${i}`}
              className={classes.join(' ')}
              style={{ ['--block' as string]: colorOf(id) }}
              aria-label={`${pattern.name}, position ${i + 1}`}
              aria-pressed={i === selected}
              onClick={() => select(i)}
            >
              {pattern.name}
            </button>
          )
        })}
      </div>
      <div className="block-tools">
        <button aria-label="Move earlier" disabled={selected <= 0} onClick={() => move(-1)}>
          ◀
        </button>
        <button
          aria-label="Move later"
          disabled={selected < 0 || selected >= arrangement.length - 1}
          onClick={() => move(1)}
        >
          ▶
        </button>
        {arrangement.length > 1 && selected >= 0 && (
          <button aria-label="Remove from song" onClick={removeSlot}>
            ✕
          </button>
        )}
        <button
          aria-label="Pattern options"
          aria-expanded={menu === 'options'}
          onClick={() => setMenu(menu === 'options' ? null : 'options')}
        >
          ⋯
        </button>
        <button
          className="add-block"
          aria-label="Add to song"
          aria-expanded={menu === 'add'}
          onClick={() => setMenu(menu === 'add' ? null : 'add')}
        >
          +
        </button>
      </div>
      {menu === 'add' && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={() => append((p) => addPattern(p))}>
            New pattern
          </button>
          <button role="menuitem" onClick={() => append((p) => duplicatePattern(p, current.id))}>
            Duplicate current
          </button>
          {patterns.map((pattern) => (
            <button
              key={pattern.id}
              role="menuitem"
              aria-label={`Add ${pattern.name}`}
              onClick={() =>
                append((p) => setArrangement(p, [...p.arrangement, pattern.id]))
              }
            >
              <i style={{ background: colorOf(pattern.id) }} /> {pattern.name}
            </button>
          ))}
        </div>
      )}
      {menu === 'options' && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={rename}>
            Rename pattern
          </button>
          {patterns.length > 1 && (
            <button role="menuitem" className="danger" onClick={deleteEverywhere}>
              Delete pattern
            </button>
          )}
        </div>
      )}
    </section>
  )
}
