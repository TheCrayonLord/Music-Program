import { SYNTH_DEFAULTS } from '../model/project'
import type { DrumKit, DrumVoice, SynthParams, SynthPreset } from '../model/types'

export interface DrumVoiceParams {
  /** Hz. Body pitch for kick/toms/snare/rim; ignored by hats and clap. */
  freq: number
  /** Seconds. */
  decay: number
  /** Linear gain 0–1. */
  level: number
  /** Hz. Filter frequency for the noise part (snare, clap, hats). */
  filter: number
  /** How far the pitch drops, in octaves (kick/toms). */
  sweep: number
}

export interface DrumKitParams {
  /** Low-pass on the whole kit, Hz. */
  lowpass: number
  /** 0–1 distortion on the whole kit. */
  drive: number
  voices: Record<DrumVoice, DrumVoiceParams>
}

const v = (freq: number, decay: number, level: number, filter = 0, sweep = 0): DrumVoiceParams => ({
  freq,
  decay,
  level,
  filter,
  sweep,
})

export const DRUM_KITS: Record<DrumKit, DrumKitParams> = {
  clean: {
    lowpass: 18000,
    drive: 0,
    voices: {
      kick: v(52, 0.35, 1, 0, 5),
      snare: v(190, 0.18, 0.7, 1800),
      closedHat: v(0, 0.045, 0.35, 8000),
      openHat: v(0, 0.3, 0.3, 7500),
      clap: v(0, 0.2, 0.55, 1300),
      tomLow: v(95, 0.3, 0.8, 0, 2),
      tomHigh: v(150, 0.25, 0.75, 0, 2),
      rim: v(820, 0.04, 0.5),
    },
  },
  '808': {
    lowpass: 16000,
    drive: 0.08,
    voices: {
      kick: v(44, 0.9, 1, 0, 4),
      snare: v(170, 0.25, 0.65, 2500),
      closedHat: v(0, 0.035, 0.3, 9500),
      openHat: v(0, 0.45, 0.28, 9000),
      clap: v(0, 0.28, 0.55, 1100),
      tomLow: v(80, 0.5, 0.8, 0, 1.5),
      tomHigh: v(125, 0.4, 0.75, 0, 1.5),
      rim: v(1650, 0.03, 0.45),
    },
  },
  lofi: {
    lowpass: 4200,
    drive: 0.35,
    voices: {
      kick: v(60, 0.25, 1, 0, 3.5),
      snare: v(210, 0.14, 0.7, 1300),
      closedHat: v(0, 0.04, 0.4, 5500),
      openHat: v(0, 0.22, 0.35, 5000),
      clap: v(0, 0.16, 0.55, 1000),
      tomLow: v(105, 0.22, 0.8, 0, 2),
      tomHigh: v(165, 0.18, 0.75, 0, 2),
      rim: v(700, 0.05, 0.5),
    },
  },
  // Punchy and bright, for four-on-the-floor.
  house: {
    lowpass: 17000,
    drive: 0.12,
    voices: {
      kick: v(55, 0.28, 1, 0, 6),
      snare: v(200, 0.2, 0.7, 2800),
      closedHat: v(0, 0.03, 0.32, 10500),
      openHat: v(0, 0.22, 0.3, 9500),
      clap: v(0, 0.24, 0.6, 1500),
      tomLow: v(110, 0.25, 0.75, 0, 2.5),
      tomHigh: v(170, 0.2, 0.7, 0, 2.5),
      rim: v(1100, 0.03, 0.5),
    },
  },
  // A long, deep kick with short, sharp hats.
  trap: {
    lowpass: 18000,
    drive: 0.18,
    voices: {
      kick: v(38, 1.4, 1, 0, 3),
      snare: v(230, 0.16, 0.7, 3200),
      closedHat: v(0, 0.022, 0.3, 11000),
      openHat: v(0, 0.35, 0.26, 10000),
      clap: v(0, 0.22, 0.6, 1700),
      tomLow: v(70, 0.6, 0.8, 0, 1.2),
      tomHigh: v(105, 0.45, 0.75, 0, 1.2),
      rim: v(2000, 0.025, 0.45),
    },
  },
  // Rounder and roomier, closer to an acoustic kit.
  rock: {
    lowpass: 12000,
    drive: 0.04,
    voices: {
      kick: v(62, 0.3, 1, 0, 2.5),
      snare: v(180, 0.26, 0.75, 1200),
      closedHat: v(0, 0.06, 0.45, 6500),
      openHat: v(0, 0.5, 0.42, 6000),
      clap: v(0, 0.18, 0.7, 1200),
      tomLow: v(88, 0.45, 0.85, 0, 1),
      tomHigh: v(135, 0.38, 0.8, 0, 1),
      rim: v(600, 0.05, 0.55),
    },
  },
}

export const SYNTH_PRESETS: Record<SynthPreset, SynthParams> = SYNTH_DEFAULTS
