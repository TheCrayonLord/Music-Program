import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { vi } from 'vitest'
import type { Engine, PlayMode, StepPosition } from '../audio/engine'
import { createProject } from '../model/project'
import type { Project } from '../model/types'
import { createStore } from '../state/store'
import { App } from './App'

export function fakeEngine() {
  const listeners = new Set<(pos: StepPosition | null) => void>()
  let playing = false
  const engine = {
    play: vi.fn(async (_mode: PlayMode, _patternId: string, _startIndex?: number, _countIn?: boolean) => {
      playing = true
    }),
    stop: vi.fn(() => {
      playing = false
    }),
    isPlaying: vi.fn(() => playing),
    setPattern: vi.fn(),
    preview: vi.fn(),
    setMetronome: vi.fn(),
    startTime: vi.fn((): number | null => null),
    nearestStep: vi.fn(
      (): { patternId: string; step: number; upcoming: boolean } | null => null,
    ),
    sync: vi.fn(),
    onStep: vi.fn((cb: (pos: StepPosition | null) => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }),
    dispose: vi.fn(),
  } satisfies Engine
  /** Pretend the engine reached a step. */
  const emitStep = (pos: StepPosition | null) => {
    for (const cb of [...listeners]) cb(pos)
  }
  return { engine, emitStep }
}

export function renderApp(
  project: Project = createProject(),
  save?: (p: Project) => Promise<void>,
) {
  const store = createStore(project, save)
  const { engine, emitStep } = fakeEngine()
  const user = userEvent.setup()
  const view = render(<App store={store} engine={engine} />)
  return { store, engine, emitStep, user, ...view }
}

/** Presses a button in the dialog that is asking something. */
export async function answerDialog(user: UserEvent, button: string) {
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: button }))
}

/** Replaces the text in the dialog's field and confirms with Enter. */
export async function typeInDialog(user: UserEvent, text: string) {
  const dialog = await screen.findByRole('dialog')
  const field = within(dialog).getByRole('textbox')
  await user.clear(field)
  await user.type(field, `${text}{Enter}`)
}
