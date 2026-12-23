import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createProject, setBpm } from '../model/project'
import type { Project } from '../model/types'
import { deleteProject, listProjects, loadProject, saveProject } from '../storage/db'
import { renderApp } from './test-utils'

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
  expect(store.getState().ui.screen).toBe('main')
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
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, rows } = await openProjects(createProject('Current'), [other])
  await user.click(await screen.findByRole('button', { name: 'Delete Other' }))
  expect(confirm).toHaveBeenCalled()
  expect(await loadProject(other.id)).not.toBeNull()
  confirm.mockReturnValue(true)
  await user.click(screen.getByRole('button', { name: 'Delete Other' }))
  await waitFor(() => expect(rows()).toEqual(['Current']))
  expect(await loadProject(other.id)).toBeNull()
})

test('deleting the open project opens the newest remaining one', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store } = await openProjects(createProject('Current'), [other])
  const currentId = store.getState().project.id
  await user.click(await screen.findByRole('button', { name: 'Delete Current' }))
  await waitFor(() => expect(store.getState().project.id).toBe(other.id))
  expect(await loadProject(currentId)).toBeNull()
})

test('deleting the only project starts a fresh one, and it is not saved back', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const { user, store } = await openProjects()
  const currentId = store.getState().project.id
  act(() => store.edit((p) => setBpm(p, 77)))
  await user.click(await screen.findByRole('button', { name: 'Delete Current' }))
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
  const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Renamed')
  const other = { ...createProject('Other'), updatedAt: 5 }
  const { user, store, rows } = await openProjects(createProject('Current'), [other])
  await user.click(await screen.findByRole('button', { name: 'Rename Current' }))
  await waitFor(() => expect(store.getState().project.name).toBe('Renamed'))
  prompt.mockReturnValue('Other 2')
  await user.click(screen.getByRole('button', { name: 'Rename Other' }))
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
