import { createContext, useContext, useEffect, useState } from 'react'
import type { Engine, StepPosition } from '../audio/engine'

export interface Playback {
  engine: Engine
  playing: boolean
  /** True while a song is being exported; playback is unavailable. */
  busy: boolean
  /** A count-in is given when recording is armed, or when asked for. */
  play(options?: { countIn?: boolean }): void
  stop(): void
  setBusy(busy: boolean): void
}

export const PlaybackContext = createContext<Playback | null>(null)

export function usePlayback(): Playback {
  const playback = useContext(PlaybackContext)
  if (!playback) throw new Error('PlaybackContext is missing')
  return playback
}

/** The step that is sounding right now, or null when stopped. */
export function useStepPosition(): StepPosition | null {
  const { engine } = usePlayback()
  const [pos, setPos] = useState<StepPosition | null>(null)
  useEffect(() => engine.onStep(setPos), [engine])
  return pos
}
