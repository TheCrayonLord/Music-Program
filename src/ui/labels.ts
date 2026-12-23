import type { DrumKit, DrumVoice, SynthPreset } from '../model/types'

export const PRESET_LABELS: Record<DrumKit | SynthPreset, string> = {
  clean: 'Clean kit',
  '808': '808 kit',
  lofi: 'Lo-fi kit',
  bass: 'Bass',
  lead: 'Lead',
  pad: 'Pad',
  pluck: 'Pluck',
}

export const VOICE_LABELS: Record<DrumVoice, string> = {
  kick: 'Kick',
  snare: 'Snare',
  closedHat: 'Hat',
  openHat: 'Open hat',
  clap: 'Clap',
  tomLow: 'Low tom',
  tomHigh: 'High tom',
  rim: 'Rim',
}

/** One colour per track row, cycling. */
export const TRACK_COLORS = [
  '#ff8a3d',
  '#4cc9f0',
  '#b388ff',
  '#7bd88f',
  '#ffd166',
  '#ef6f9a',
  '#5eead4',
  '#a3b1ff',
]
