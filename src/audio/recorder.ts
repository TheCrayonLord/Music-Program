import * as Tone from 'tone'
import { encodeWav } from './wav'

/** Imported sounds may be at most this long, so a take stops by itself here. */
export const MAX_RECORD_SECONDS = 10

/** Quieter than this (about -34 dB) counts as silence around a take. */
const SILENCE = 0.02

export interface Take {
  /** Ends the take now and resolves to it as a WAV file. */
  stop(): Promise<File>
  /** Throws the take away. */
  cancel(): void
  /** Settles when the take ends, however that happens (Stop, the time limit, or cancel). */
  finished: Promise<File>
}

/** How long sound takes to leave the speakers after it is played, as far as the browser knows. */
export function outputLatency(): number {
  const raw = Tone.getContext().rawContext as { outputLatency?: number; baseLatency?: number }
  const seconds = (raw.outputLatency ?? 0) + (raw.baseLatency ?? 0)
  return Number.isFinite(seconds) ? Math.min(0.5, Math.max(0, seconds)) : 0
}

export function canRecord(): boolean {
  return (
    typeof MediaRecorder === 'function' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  )
}

/**
 * Cuts the silence before the first sound and after the last, so a recorded drum hit starts
 * on time. Keeps 5 ms before and 50 ms after. Audio that is quiet throughout is returned whole.
 */
export function trimSilence(channels: Float32Array[], sampleRate: number): Float32Array[] {
  const length = channels[0]?.length ?? 0
  let first = -1
  let last = -1
  for (const channel of channels) {
    for (let i = 0; i < length; i++) {
      if (Math.abs(channel[i]) >= SILENCE) {
        if (first < 0 || i < first) first = i
        break
      }
    }
    for (let i = length - 1; i >= 0; i--) {
      if (Math.abs(channel[i]) >= SILENCE) {
        if (i > last) last = i
        break
      }
    }
  }
  if (first < 0) return channels
  const from = Math.max(0, first - Math.round(sampleRate * 0.005))
  const to = Math.min(length, last + 1 + Math.round(sampleRate * 0.05))
  if (from === 0 && to === length) return channels
  return channels.map((channel) => channel.slice(from, to))
}

/** Longest take for an audio track. */
export const MAX_TAKE_SECONDS = 180

export interface RecordedAudio {
  channels: Float32Array[]
  sampleRate: number
}

export interface LongTake {
  /** Audio-clock time at which recording began, for lining the take up with the song. */
  startedAt: number
  stop(): Promise<RecordedAudio>
  cancel(): void
  finished: Promise<RecordedAudio>
}

async function decoded(blob: Blob, maxSeconds: number): Promise<RecordedAudio> {
  let buffer: AudioBuffer
  try {
    buffer = await Tone.getContext().decodeAudioData(await blob.arrayBuffer())
  } catch {
    throw new Error("Couldn't read the recording. Try again.")
  }
  // The timer that ends a take is not exact; a hair over the limit is cut back to it.
  const most = Math.floor(buffer.sampleRate * maxSeconds)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => {
    const data = buffer.getChannelData(c)
    return data.length > most ? data.subarray(0, most) : data
  })
  if (!channels.some((channel) => channel.some((v) => Math.abs(v) >= SILENCE))) {
    throw new Error("The microphone didn't pick up any sound. Check it is not muted.")
  }
  return { channels, sampleRate: buffer.sampleRate }
}

/**
 * A take for an audio track as a one-channel WAV file. `lead` is how many seconds were
 * recorded before the music began: that much is dropped from the front, or, below zero,
 * that much silence is put in front.
 */
export function takeToWav(audio: RecordedAudio, lead: number): File {
  const length = audio.channels[0]?.length ?? 0
  const mono = new Float32Array(length)
  for (const channel of audio.channels) {
    for (let i = 0; i < length; i++) mono[i] += channel[i] / audio.channels.length
  }
  const shift = Math.round((Number.isFinite(lead) ? lead : 0) * audio.sampleRate)
  let out: Float32Array
  if (shift >= 0) out = mono.subarray(Math.min(shift, length))
  else {
    out = new Float32Array(length - shift)
    out.set(mono, -shift)
  }
  const bytes = encodeWav([out], audio.sampleRate)
  return new File([bytes as Uint8Array<ArrayBuffer>], 'Take.wav', { type: 'audio/wav' })
}

function toWavFile(audio: RecordedAudio): File {
  // WAV plays in every browser, so the take still works after a backup moves it elsewhere.
  const bytes = encodeWav(trimSilence(audio.channels, audio.sampleRate), audio.sampleRate)
  return new File([bytes as Uint8Array<ArrayBuffer>], 'Recording.wav', { type: 'audio/wav' })
}

/** Records a short sound for a drum or an instrument. */
export async function startRecording(): Promise<Take> {
  const take = await startTake(MAX_RECORD_SECONDS)
  const finished = take.finished.then(toWavFile)
  finished.catch(() => {})
  return {
    finished,
    stop() {
      void take.stop().catch(() => {})
      return finished
    },
    cancel: take.cancel,
  }
}

/** Starts recording from the microphone. Rejects with a message meant to be shown as it is. */
export async function startTake(maxSeconds = MAX_TAKE_SECONDS): Promise<LongTake> {
  if (!canRecord()) throw new Error('This browser cannot record sound.')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // A plain signal: the phone-call clean-up filters mangle drum hits and notes.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (err) {
    const denied = err instanceof DOMException && err.name === 'NotAllowedError'
    throw new Error(
      denied
        ? 'The microphone is blocked. Allow it for this site in your browser settings.'
        : 'No microphone could be used on this device.',
    )
  }
  const release = () => {
    for (const track of stream.getTracks()) track.stop()
  }
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream)
  } catch {
    release()
    throw new Error('This browser cannot record sound from the microphone.')
  }

  const chunks: Blob[] = []
  let cancelled = false
  let limit: ReturnType<typeof setTimeout> | undefined
  const finished = new Promise<RecordedAudio>((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data)
    }
    recorder.onstop = () => {
      clearTimeout(limit)
      release()
      if (cancelled) reject(new Error('Recording cancelled'))
      else decoded(new Blob(chunks, { type: recorder.mimeType }), maxSeconds).then(resolve, reject)
    }
    recorder.onerror = () => {
      clearTimeout(limit)
      release()
      reject(new Error('The recording stopped unexpectedly.'))
    }
  })
  // Whoever awaits `finished` handles the outcome; this only stops an "unhandled" warning.
  finished.catch(() => {})

  const end = () => {
    if (recorder.state !== 'inactive') recorder.stop()
  }
  limit = setTimeout(end, maxSeconds * 1000)
  const take: LongTake = {
    startedAt: Tone.immediate(),
    finished,
    stop() {
      end()
      return finished
    },
    cancel() {
      cancelled = true
      if (recorder.state === 'inactive') release()
      else end()
    },
  }
  // The recorder says when it has really begun, which is a little after it was asked to.
  recorder.onstart = () => {
    take.startedAt = Tone.immediate()
  }
  recorder.start()
  return take
}
