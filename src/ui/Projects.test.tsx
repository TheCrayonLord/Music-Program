import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createProject, setBpm } from '../model/project'
import type { Project } from '../model/types'
import { deleteProject, listProjects, loadProject, saveProject } from '../storage/db'
import { answerDialog, renderApp, typeInDialog } from './test-utils'

const h = vi.hoisted(() => ({ renderSong: vi.fn() }))
vi.mock('../audio/render', () => ({ renderSong: h.renderSong, RENDER_SAMPLE_RATE: 44100 }))

const fakeBuffer = {
  numberOfChannels: 2,
  sampleRate: 44100,
  length: 4,
  getChannelData: () => new Float32Array(4),
}

let downloads: string[] = []

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  downloads = []
  h.renderSong.mockReset()
  h.renderSong.mockResolvedValue(fakeBuffer)
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download)
  })
})
afterEach(() => vi.restoreAllMocks())

async function openProjects(current: Project = createProject('Current'), others: Project[] = []) {
  for (const p of others) await saveProject(p)
  const ctx = renderApp(current, saveProject)
  await ctx.user.click(screen.getByRole('button', { name: /^Projects/ }))
  const list = await screen.findByRole('list', { name: 'Saved projects' })
  const rows = () => within(list).getAllByRole('listitem').map((li) => li.getAttribute('data-name'))
  return { ...ctx, list, rows }
}

test('lists saved projects newest first, including the one that is open', async () => {
  const { rows } = await openProjects({ ...createProject('Current'), updatedAt: 300 }, [
    { ...createProject('Old'), updatedAt: 100 },
    { ...createProject('Newer'), updatedAt: 200 },
  ])
  await waitFor(() => expect(rows()).toEqual(['Current', 'Newer', 'Old']))
})

test('New creates and opens a fresh project', async () => {
  const { user, store } = await openProjects()
  const before = store.getState().project.id
  await user.click(screen.getByRole('button', { name: 'New project' }))
  await waitFor(() => expect(store.getState().project.id).not.toBe(before))
  expect(store.getState().project.name).toBe('Untitled')
  // The list closes once the new project has been stored.
  await waitFor(() => expect(store.getState().ui.screen).toBe('main'))
  expect(await loadProject(before)).not.toBeNull()
})

test('opening another project saves the current one first', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store } = await openProjects(createProject('Current'), [other])
  const currentId = store.getState().project.id
  act(() => store.edit((p) => setBpm(p, 77))) // autosave has not fired yet
  await user.click(await screen.findByRole('button', { name: 'Open Other' }))
  await waitFor(() => expect(store.getState().project.id).toBe(other.id))
  expect((await loadProject(currentId))?.bpm).toBe(77)
  expect(store.getState().ui.screen).toBe('main')
  expect(store.getState().canUndo).toBe(false)
})

test('Delete removes the row after confirming', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, rows } = await openProjects(createProject('Current'), [other])
  await user.click(await screen.findByRole('button', { name: 'Delete Other' }))
  await answerDialog(user, 'Cancel')
  expect(await loadProject(other.id)).not.toBeNull()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete Other' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Delete Other' }))
  await answerDialog(user, 'Delete')
  await waitFor(() => expect(rows()).toEqual(['Current']))
  expect(await loadProject(other.id)).toBeNull()
})

test('deleting the open project opens the newest remaining one', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store } = await openProjects(createProject('Current'), [other])
  const currentId = store.getState().project.id
  await user.click(await screen.findByRole('button', { name: 'Delete Current' }))
  await answerDialog(user, 'Delete')
  await waitFor(() => expect(store.getState().project.id).toBe(other.id))
  expect(await loadProject(currentId)).toBeNull()
})

test('deleting the only project starts a fresh one, and it is not saved back', async () => {
  const { user, store } = await openProjects()
  const currentId = store.getState().project.id
  act(() => store.edit((p) => setBpm(p, 77)))
  await user.click(await screen.findByRole('button', { name: 'Delete Current' }))
  await answerDialog(user, 'Delete')
  await waitFor(() => expect(store.getState().project.id).not.toBe(currentId))
  await act(() => store.flush())
  expect(await loadProject(currentId)).toBeNull()
  expect(store.getState().project.name).toBe('Untitled')
})

test('Duplicate saves a copy under a new id', async () => {
  const { user, rows, store } = await openProjects()
  await user.click(await screen.findByRole('button', { name: 'Duplicate Current' }))
  await waitFor(() => expect(rows()).toEqual(['Current copy', 'Current']))
  const all = await listProjects()
  expect(new Set(all.map((p) => p.id)).size).toBe(2)
  expect(store.getState().project.name).toBe('Current')
})

test('Rename changes the open project through the store, and others in storage', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store, rows } = await openProjects(createProject('Current'), [other])
  await user.click(await screen.findByRole('button', { name: 'Rename Current' }))
  await typeInDialog(user, 'Renamed')
  await waitFor(() => expect(store.getState().project.name).toBe('Renamed'))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Rename Other' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Rename Other' }))
  await typeInDialog(user, 'Other 2')
  await waitFor(() => expect(rows()).toContain('Other 2'))
  expect((await loadProject(other.id))?.name).toBe('Other 2')
  expect((await loadProject(other.id))?.updatedAt).toBe(5)
})

test('Export stops playback, blocks Play while rendering, then downloads the file', async () => {
  let finish!: (b: unknown) => void
  h.renderSong.mockReturnValue(new Promise((r) => (finish = r)))
  const { user, engine } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  await user.click(screen.getByRole('button', { name: 'Export WAV' }))
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /Rendering/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled()
  await act(async () => finish(fakeBuffer))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Export WAV' })).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled()
  expect(downloads).toEqual(['Current.wav'])
})

test('a failed export says so and frees the controls', async () => {
  h.renderSong.mockRejectedValue(new Error('This song is longer than 10 minutes'))
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Export WAV' }))
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Export failed: This song is longer than 10 minutes',
  )
  expect(screen.getByRole('button', { name: 'Export WAV' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled()
  expect(downloads).toEqual([])
})

test('Close returns to the main screen', async () => {
  const { user, store } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Close projects' }))
  expect(store.getState().ui.screen).toBe('main')
})

test('a project deleted elsewhere cannot be opened and disappears from the list', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store, rows } = await openProjects(createProject('Current'), [other])
  const open = await screen.findByRole('button', { name: 'Open Other' })
  await deleteProject(other.id)
  await user.click(open)
  await waitFor(() => expect(rows()).toEqual(['Current']))
  expect(store.getState().project.name).toBe('Current')
})

// --- review fixes ---

import { fireEvent } from '@testing-library/react'

test('a double tap on New creates one project, not two', async () => {
  await openProjects()
  // The open project is stored when the list first loads; the taps come after that.
  await waitFor(async () => expect(await listProjects()).toHaveLength(1))
  const button = screen.getByRole('button', { name: 'New project' })
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(async () => expect(await listProjects()).toHaveLength(2))
  await new Promise((r) => setTimeout(r, 50))
  expect(await listProjects()).toHaveLength(2)
})

test('Close is unavailable while a song is rendering', async () => {
  let finish!: (b: unknown) => void
  h.renderSong.mockReturnValue(new Promise((r) => (finish = r)))
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Export WAV' }))
  expect(screen.getByRole('button', { name: 'Close projects' })).toBeDisabled()
  await act(async () => finish(fakeBuffer))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close projects' })).toBeEnabled())
})

function onAPhone(share: (data: ShareData) => Promise<void>) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('coarse') }))
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
  Object.defineProperty(navigator, 'share', { value: share, configurable: true })
}
afterEach(() => {
  vi.unstubAllGlobals()
  delete (navigator as { canShare?: unknown }).canShare
  delete (navigator as { share?: unknown }).share
})

test('on a phone the rendered file waits for a fresh tap, then goes to the share sheet', async () => {
  const share = vi.fn(async (_data: ShareData) => {})
  onAPhone(share)
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Export WAV' }))
  const save = await screen.findByRole('button', { name: 'Share or save Current.wav' })
  expect(share).not.toHaveBeenCalled()
  expect(downloads).toEqual([])
  await user.click(save)
  expect(share).toHaveBeenCalledTimes(1)
  expect(share.mock.calls[0][0].files?.[0].name).toBe('Current.wav')
  expect(downloads).toEqual([])
})

test('closing the share sheet is not an error; a refused share falls back to a download', async () => {
  const share = vi.fn(async (_data: ShareData): Promise<void> => {
    throw new DOMException('cancelled', 'AbortError')
  })
  onAPhone(share)
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Export WAV' }))
  const save = await screen.findByRole('button', { name: 'Share or save Current.wav' })
  await user.click(save)
  expect(downloads).toEqual([])
  expect(screen.getByRole('status')).not.toHaveTextContent(/failed/i)
  share.mockRejectedValue(new DOMException('no', 'NotAllowedError'))
  await user.click(save)
  await waitFor(() => expect(downloads).toEqual(['Current.wav']))
})

test('the copy of a project with a very long name still has a capped name', async () => {
  const { user, rows } = await openProjects(createProject('x'.repeat(60)))
  await user.click(await screen.findByRole('button', { name: /^Duplicate/ }))
  await waitFor(() => expect(rows()).toHaveLength(2))
  expect(rows().every((name) => (name ?? '').length <= 60)).toBe(true)
})

test('a rename that cannot be saved says so', async () => {
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user } = await openProjects(createProject('Current'), [other])
  const real = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...a) {
    if ((a[0] as Project).id === other.id) throw new DOMException('full', 'QuotaExceededError')
    return real.apply(this, a as [unknown])
  })
  await user.click(await screen.findByRole('button', { name: 'Rename Other' }))
  await typeInDialog(user, 'Renamed')
  expect(await screen.findByText(/couldn't rename/i)).toBeInTheDocument()
})

// --- backup and restore ---

test('Back up downloads the open project as a file', async () => {
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  expect(downloads).toEqual(['Current.beatmaker.json'])
})

test('Restore opens the project in the file as a new project and keeps the existing ones', async () => {
  const { projectToFile } = await import('../storage/backup')
  const { createDemoProject } = await import('../model/demo')
  const { user, store, rows } = await openProjects()
  const original = store.getState().project.id
  await user.upload(screen.getByLabelText('Restore from file'), projectToFile(createDemoProject()))
  await waitFor(() => expect(store.getState().project.name).toBe('Demo beat'))
  await waitFor(() => expect(rows()).toEqual(['Demo beat', 'Current']))
  expect(await loadProject(original)).not.toBeNull()
  expect(await loadProject(store.getState().project.id)).not.toBeNull()
})

test('restoring a file that is not a project says so and changes nothing', async () => {
  const { user, store } = await openProjects()
  const file = new File(['hello'], 'notes.json', { type: 'application/json' })
  await user.upload(screen.getByLabelText('Restore from file'), file)
  expect(await screen.findByText(/isn't a Beat Maker project/i)).toBeInTheDocument()
  expect(store.getState().project.name).toBe('Current')
})

test('a file far too big to be a project is refused with a reason, without being read', async () => {
  const { user } = await openProjects()
  const file = new File(['x'], 'huge.json', { type: 'application/json' })
  Object.defineProperty(file, 'size', { value: 500_000_000 })
  const text = vi.spyOn(file, 'text')
  await user.upload(screen.getByLabelText('Restore from file'), file)
  expect(await screen.findByText(/too large/i)).toBeInTheDocument()
  expect(text).not.toHaveBeenCalled()
})

test('backup and restore carry imported samples with the project', async () => {
  const { setVoiceSample } = await import('../model/project')
  const { loadSample, saveSample } = await import('../storage/samples')
  const base = createProject('Sampled')
  const project = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'k1', name: 'My kick' })
  await saveSample({ id: 'k1', name: 'My kick', type: 'audio/wav', bytes: new Uint8Array([1, 2, 3]).buffer })
  let saved: Blob | null = null
  URL.createObjectURL = vi.fn((b: Blob) => {
    saved = b
    return 'blob:fake'
  })
  const { user, store } = await openProjects(project)
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  await waitFor(() => expect(saved).not.toBeNull())
  const file = new File([await saved!.text()], 'Sampled.beatmaker.json', { type: 'application/json' })
  await user.upload(screen.getByLabelText('Restore from file'), file)
  await waitFor(() => expect(store.getState().project.id).not.toBe(project.id))
  const ref = store.getState().project.tracks[0].samples!.kick!
  expect(ref.id).not.toBe('k1')
  expect([...new Uint8Array((await loadSample(ref.id))!.bytes)]).toEqual([1, 2, 3])
})

test('a project with more sound files than a backup can hold says so instead of writing a file that cannot be restored', async () => {
  const { setVoiceSample } = await import('../model/project')
  const { saveSample } = await import('../storage/samples')
  const { DRUM_VOICES } = await import('../model/types')
  const { MAX_BACKUP_SAMPLE_BYTES } = await import('../storage/backup')
  let project = createProject('Heavy')
  const each = Math.ceil(MAX_BACKUP_SAMPLE_BYTES / 4) + 1
  for (const voice of DRUM_VOICES.slice(0, 4)) {
    project = setVoiceSample(project, project.tracks[0].id, voice, { id: `s-${voice}`, name: voice })
    await saveSample({ id: `s-${voice}`, name: voice, type: 'audio/wav', bytes: new ArrayBuffer(each) })
  }
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  const { user } = await openProjects(project)
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  expect(await screen.findByText(/too many imported sounds/i)).toBeInTheDocument()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
})

test('a backup says when an imported sound could not be included', async () => {
  const { setVoiceSample } = await import('../model/project')
  const base = createProject('Sampled')
  const project = setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'nowhere', name: 'Lost' })
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  const { user } = await openProjects(project)
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  expect(await screen.findByText(/1 imported sound is not on this device/i)).toBeInTheDocument()
})

test('on a phone a backup waits for a fresh tap before the share sheet, like an export', async () => {
  const share = vi.fn(async (_data: ShareData) => {})
  onAPhone(share)
  const { user } = await openProjects(createProject('Mine'))
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  expect(share).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Share or save Mine.beatmaker.json' }))
  expect(share).toHaveBeenCalled()
  expect((share.mock.calls[0][0].files as File[])[0].name).toBe('Mine.beatmaker.json')
})

test('Export MP3 saves the song as an MP3 file', async () => {
  const { user } = await openProjects()
  await user.click(screen.getByRole('button', { name: 'Export MP3' }))
  await waitFor(() => expect(downloads).toEqual(['Current.mp3']))
  expect(await screen.findByText('Exported.')).toBeInTheDocument()
})

test('a file waiting to be shared is withdrawn when the projects change', async () => {
  const share = vi.fn(async (_data: ShareData) => {})
  onAPhone(share)
  const { user } = await openProjects(createProject('Mine'))
  await user.click(screen.getByRole('button', { name: 'Back up to file' }))
  await screen.findByRole('button', { name: 'Share or save Mine.beatmaker.json' })
  await user.click(screen.getByRole('button', { name: 'Duplicate Mine' }))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /Share or save/ })).not.toBeInTheDocument(),
  )
})
