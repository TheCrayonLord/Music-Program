import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, test } from 'vitest'
import { createProject } from '../model/project'
import { listProjects, loadProject, saveProject, storedSampleIds } from './db'
import { loadSample, saveSample, sweepSamples } from './samples'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const bytes = (...n: number[]) => new Uint8Array(n).buffer

test('a stored sample comes back with its bytes', async () => {
  await saveSample({ id: 's1', name: 'Kick', type: 'audio/wav', bytes: bytes(1, 2, 3) })
  const back = await loadSample('s1')
  expect(back).toMatchObject({ id: 's1', name: 'Kick', type: 'audio/wav' })
  expect([...new Uint8Array(back!.bytes)]).toEqual([1, 2, 3])
})

test('a missing sample, or storage that does not work, gives null', async () => {
  expect(await loadSample('nope')).toBeNull()
  globalThis.indexedDB = undefined as unknown as IDBFactory
  expect(await loadSample('s1')).toBeNull()
  await expect(saveSample({ id: 's1', name: 'x', type: '', bytes: bytes(1) })).rejects.toThrow()
})

test('samples live in their own database, so the projects database keeps its version', async () => {
  // A tab still running the previous version of the app opens the projects database at
  // version 1; raising that version would lock it out.
  const p = createProject('Old')
  await saveProject(p)
  await saveSample({ id: 's1', name: 'Kick', type: 'audio/wav', bytes: bytes(9) })
  const version = await new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('beat-maker', 1)
    open.onsuccess = () => {
      resolve(open.result.version)
      open.result.close()
    }
    open.onerror = () => reject(open.error)
  })
  expect(version).toBe(1)
  expect((await loadProject(p.id))?.name).toBe('Old')
  expect((await listProjects()).length).toBe(1)
})

test('sweeping removes old samples no project uses and keeps used and recent ones', async () => {
  const day = 24 * 60 * 60 * 1000
  const old = Date.now() - 2 * day
  await saveSample({ id: 'used', name: 'a', type: '', bytes: bytes(1), addedAt: old })
  await saveSample({ id: 'orphan', name: 'b', type: '', bytes: bytes(2), addedAt: old })
  await saveSample({ id: 'fresh', name: 'c', type: '', bytes: bytes(3) })
  expect(await sweepSamples(new Set(['used']))).toBe(1)
  expect(await loadSample('used')).not.toBeNull()
  expect(await loadSample('orphan')).toBeNull()
  // Just imported, perhaps in another tab that has not saved its project yet.
  expect(await loadSample('fresh')).not.toBeNull()
})

test('the ids every stored project uses can be listed, for the sweep', async () => {
  const { setVoiceSample } = await import('../model/project')
  const a = createProject('A')
  await saveProject(setVoiceSample(a, a.tracks[0].id, 'kick', { id: 'x', name: 'X' }))
  await saveProject(createProject('B'))
  expect([...(await storedSampleIds())!]).toEqual(['x'])
  globalThis.indexedDB = undefined as unknown as IDBFactory
  // Unknown is not the same as "none": nothing may be swept.
  expect(await storedSampleIds()).toBeNull()
})
