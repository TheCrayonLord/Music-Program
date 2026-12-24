import type { Project } from '../model/types'
import { renderSong } from './render'
import { encodeWav } from './wav'

export type ExportFormat = 'wav' | 'mp3'

export function songFileName(projectName: string, format: ExportFormat): string {
  const base = projectName.trim().replace(/[^A-Za-z0-9 _-]/g, '_')
  return `${base || 'Untitled'}.${format}`
}

export const wavFileName = (projectName: string) => songFileName(projectName, 'wav')

export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Give the browser time to start reading the blob before it is released.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Renders the whole song to a WAV file in memory. */
export async function renderWavFile(p: Project): Promise<File> {
  const buffer = await renderSong(p)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    buffer.getChannelData(c),
  )
  const bytes = encodeWav(channels, buffer.sampleRate)
  return new File([bytes as Uint8Array<ArrayBuffer>], wavFileName(p.name), { type: 'audio/wav' })
}

/** True on phones and tablets whose browser can pass this file to the system share sheet. */
export function canShareFile(file: File): boolean {
  const touchFirst = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  return touchFirst && typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] })
}

/**
 * Opens the share sheet. Must be called from a tap: browsers refuse to share without a recent
 * one, which is why sharing is a separate step after the (slow) render. Falls back to a
 * download if the browser refuses. Resolves to how the file left the app.
 */
export async function shareFile(file: File): Promise<'shared' | 'cancelled' | 'downloaded'> {
  try {
    await navigator.share({ files: [file], title: file.name })
    return 'shared'
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
    downloadFile(file)
    return 'downloaded'
  }
}

/** Renders the whole song to an MP3 file in memory: about a seventh the size of the WAV. */
export async function renderMp3File(p: Project): Promise<File> {
  const buffer = await renderSong(p)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    buffer.getChannelData(c),
  )
  const { encodeMp3 } = await import('./mp3')
  const bytes = await encodeMp3(channels, buffer.sampleRate)
  return new File([bytes], songFileName(p.name, 'mp3'), { type: 'audio/mpeg' })
}
