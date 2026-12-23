import type { Project } from '../model/types'
import { renderSong } from './render'
import { encodeWav } from './wav'

export function wavFileName(projectName: string): string {
  const base = projectName.trim().replace(/[^A-Za-z0-9 _-]/g, '_')
  return `${base || 'Untitled'}.wav`
}

function download(file: File): void {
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

/** Renders the song and hands it to the user: the share sheet on phones, a download elsewhere. */
export async function exportWav(p: Project): Promise<void> {
  const buffer = await renderSong(p)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    buffer.getChannelData(c),
  )
  const bytes = encodeWav(channels, buffer.sampleRate)
  const file = new File([bytes.buffer as ArrayBuffer], wavFileName(p.name), { type: 'audio/wav' })

  const touchFirst =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  if (touchFirst && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: p.name })
      return
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (err instanceof DOMException && err.name === 'AbortError') return
      // Anything else (often: the tap that started the export is too long ago to count as
      // permission) falls back to a plain download.
    }
  }
  download(file)
}
