import { beforeEach, expect, test, vi } from 'vitest'
import { addPattern, createProject, setArrangement, setBpm, setPatternLength } from '../model/project'

const h = vi.hoisted(() => ({ offline: vi.fn() }))
vi.mock('tone', () => ({ Offline: h.offline }))
vi.mock('./instruments', () => ({ buildRig: vi.fn() }))
vi.mock('./samples', () => ({ ensureSamples: vi.fn(async () => {}) }))

import { renderSong } from './render'

beforeEach(() => {
  h.offline.mockReset()
  h.offline.mockResolvedValue({ get: () => ({ fake: 'buffer' }) })
})

test('renders the song length plus a 2 second tail', async () => {
  const p = createProject() // 16 steps at 120 BPM = 2 s
  await renderSong(p)
  expect(h.offline.mock.calls[0][1]).toBeCloseTo(4)
  expect(h.offline.mock.calls[0].slice(2)).toEqual([2, 44100])
})

test('slow songs get a longer tail so the echo is not cut off', async () => {
  const p = setBpm(createProject(), 40) // step 0.375 s, echo every 1.125 s
  await renderSong(p)
  expect(h.offline.mock.calls[0][1]).toBeCloseTo(16 * 0.375 + 1.125 * 4)
})

test('refuses songs longer than 10 minutes instead of exhausting memory', async () => {
  let p = setBpm(addPattern(createProject()), 40)
  const long = p.patterns[1].id
  p = setPatternLength(p, long, 64) // 24 s each
  p = setArrangement(p, Array.from({ length: 26 }, () => long)) // 624 s
  await expect(renderSong(p)).rejects.toThrow(/10 minutes/)
  expect(h.offline).not.toHaveBeenCalled()
})

test('imported samples are loaded before rendering starts', async () => {
  const { ensureSamples } = await import('./samples')
  const p = createProject()
  await renderSong(p)
  expect(ensureSamples).toHaveBeenCalledWith(p)
})
