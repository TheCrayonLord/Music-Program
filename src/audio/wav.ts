/** Interleaved 16-bit PCM WAV file from one Float32Array per channel. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const channelCount = channels.length
  const frames = channels[0]?.length ?? 0
  const dataBytes = frames * channelCount * 2
  const out = new Uint8Array(44 + dataBytes)
  const v = new DataView(out.buffer)
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[offset + i] = s.charCodeAt(i)
  }
  text(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, channelCount, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * channelCount * 2, true)
  v.setUint16(32, channelCount * 2, true)
  v.setUint16(34, 16, true)
  text(36, 'data')
  v.setUint32(40, dataBytes, true)
  let offset = 44
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channelCount; c++) {
      const raw = channels[c][i]
      const s = Number.isNaN(raw) ? 0 : Math.max(-1, Math.min(1, raw))
      v.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true)
      offset += 2
    }
  }
  return out
}
