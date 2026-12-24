/** Frames handed to the encoder at a time; a multiple of the 1152 samples in one MP3 frame. */
const BLOCK = 1152 * 40

function toInt16(samples: Float32Array, from: number, to: number): Int16Array {
  const out = new Int16Array(to - from)
  for (let i = from; i < to; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    out[i - from] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

/**
 * Encodes one or two channels of audio as an MP3. The encoder is only downloaded when it is
 * first needed, and the work is done in slices so the page stays responsive.
 */
export async function encodeMp3(
  channels: Float32Array[],
  sampleRate: number,
  kbps = 192,
): Promise<Uint8Array<ArrayBuffer>> {
  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const stereo = channels.length > 1
  const encoder = new Mp3Encoder(stereo ? 2 : 1, sampleRate, kbps)
  const parts: Uint8Array[] = []
  const length = channels[0].length
  for (let from = 0; from < length; from += BLOCK) {
    const to = Math.min(length, from + BLOCK)
    const left = toInt16(channels[0], from, to)
    const chunk = stereo
      ? encoder.encodeBuffer(left, toInt16(channels[1], from, to))
      : encoder.encodeBuffer(left)
    if (chunk.length > 0) parts.push(new Uint8Array(chunk))
    // Let the screen update between slices of a long song.
    if ((from / BLOCK) % 8 === 7) await new Promise((resolve) => setTimeout(resolve))
  }
  const tail = encoder.flush()
  if (tail.length > 0) parts.push(new Uint8Array(tail))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
