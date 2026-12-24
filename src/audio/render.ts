import * as Tone from 'tone'
import { songLengthSteps, stepSeconds } from '../model/timeline'
import type { Project } from '../model/types'
import { fireStep, positionAt } from './engine'
import { buildRig } from './instruments'
import { ensureSamples } from './samples'

export const RENDER_SAMPLE_RATE = 44100
const MIN_TAIL_SECONDS = 2
export const MAX_EXPORT_SECONDS = 600

/** Renders the whole arrangement once, plus a tail for reverb and delay to ring out. */
export async function renderSong(p: Project): Promise<AudioBuffer> {
  const steps = songLengthSteps(p)
  const stepSec = stepSeconds(p.bpm)
  const songSeconds = steps * stepSec
  if (songSeconds > MAX_EXPORT_SECONDS) {
    // An uncompressed render of a very long song would not fit in a phone's memory.
    throw new Error('This song is longer than 10 minutes, which is too long to export.')
  }
  await ensureSamples(p)
  // The echo repeats every three steps; leave room for four repeats to fade.
  const duration = songSeconds + Math.max(MIN_TAIL_SECONDS, stepSec * 3 * 4)
  const rendered = await Tone.Offline(
    ({ transport }) => {
      const rig = buildRig(p)
      transport.bpm.value = p.bpm
      let tick = 0
      transport.scheduleRepeat(
        (time) => {
          if (tick >= steps) return
          fireStep(p, rig, positionAt(p, 'song', '', tick), time, { step: tick, joining: tick === 0 })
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
