import * as Tone from 'tone'
import { songLengthSteps, stepSeconds } from '../model/timeline'
import type { Project } from '../model/types'
import { fireStep, positionAt } from './engine'
import { buildRig } from './instruments'

export const RENDER_SAMPLE_RATE = 44100
const TAIL_SECONDS = 2

/** Renders the whole arrangement once, plus a short tail for reverb and delay to ring out. */
export async function renderSong(p: Project): Promise<AudioBuffer> {
  const steps = songLengthSteps(p)
  const duration = steps * stepSeconds(p.bpm) + TAIL_SECONDS
  const rendered = await Tone.Offline(
    ({ transport }) => {
      const rig = buildRig(p)
      transport.bpm.value = p.bpm
      let tick = 0
      transport.scheduleRepeat(
        (time) => {
          if (tick >= steps) return
          fireStep(p, rig, positionAt(p, 'song', '', tick), time)
          tick++
        },
        '16n',
        0,
      )
      transport.start(0)
    },
    duration,
    2,
    RENDER_SAMPLE_RATE,
  )
  const buffer = rendered.get()
  if (!buffer) throw new Error('Rendering produced no audio')
  return buffer
}
