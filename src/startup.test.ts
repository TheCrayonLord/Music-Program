import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, test } from 'vitest'
import { createProject } from './model/project'
import { initialProject } from './startup'
import { deleteProject, saveProject, setLastProjectId } from './storage/db'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
})

test('the very first launch opens the demo beat', async () => {
  expect((await initialProject()).name).toBe('Demo beat')
})

test('the demo is still there after a reload, even if it was never edited', async () => {
  const first = await initialProject()
  const second = await initialProject()
  expect(second.id).toBe(first.id)
  expect(second.name).toBe('Demo beat')
})

test('the demo is offered once: after it is deleted, the next launch starts empty', async () => {
  const demo = await initialProject()
  await deleteProject(demo.id)
  const next = await initialProject()
  expect(next.name).toBe('Untitled')
  expect(Object.keys(next.patterns[0].drumHits)).toEqual([])
})

test('a launch where storage fails does not use up the demo', async () => {
  const real = globalThis.indexedDB
  globalThis.indexedDB = {
    open: () => {
      throw new Error('blocked')
    },
  } as unknown as IDBFactory
  await initialProject().catch(() => {})
  globalThis.indexedDB = real
  expect((await initialProject()).name).toBe('Demo beat')
})

test('the project open last time is reopened', async () => {
  const a = { ...createProject('A'), updatedAt: 1 }
  const b = { ...createProject('B'), updatedAt: 2 }
  await saveProject(a)
  await saveProject(b)
  setLastProjectId(a.id)
  expect((await initialProject()).id).toBe(a.id)
})

test('without a remembered project the newest saved one opens, not the demo', async () => {
  const a = { ...createProject('A'), updatedAt: 1 }
  const b = { ...createProject('B'), updatedAt: 2 }
  await saveProject(a)
  await saveProject(b)
  expect((await initialProject()).id).toBe(b.id)
})

test('starting up clears out old sound files that no project uses any more', async () => {
  const { saveSample, loadSample } = await import('./storage/samples')
  const { setVoiceSample } = await import('./model/project')
  const old = Date.now() - 3 * 24 * 60 * 60 * 1000
  const base = createProject('Mine')
  await saveProject(setVoiceSample(base, base.tracks[0].id, 'kick', { id: 'keep', name: 'k' }))
  await saveSample({ id: 'keep', name: 'k', type: '', bytes: new ArrayBuffer(2), addedAt: old })
  await saveSample({ id: 'junk', name: 'j', type: '', bytes: new ArrayBuffer(2), addedAt: old })
  const { tidySamples } = await import('./startup')
  await tidySamples()
  expect(await loadSample('keep')).not.toBeNull()
  expect(await loadSample('junk')).toBeNull()
})
