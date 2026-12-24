import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, test } from 'vitest'
import { createProject } from '../model/project'
import { listProjects, loadProject, saveProject } from './db'
import { loadSample, saveSample } from './samples'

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

test('projects saved before samples existed are still there after the storage upgrade', async () => {
  // Create the database the way the first version did: version 1, projects only.
  const p = createProject('Old')
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('beat-maker', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'id' })
    open.onsuccess = () => {
      const tx = open.result.transaction('projects', 'readwrite')
      tx.objectStore('projects').put(p)
      tx.oncomplete = () => {
        open.result.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
    open.onerror = () => reject(open.error)
  })
  expect((await listProjects()).map((x) => x.name)).toEqual(['Old'])
  await saveSample({ id: 's1', name: 'Kick', type: 'audio/wav', bytes: bytes(9) })
  expect((await loadProject(p.id))?.name).toBe('Old')
  await saveProject({ ...p, name: 'Still here' })
  expect((await loadProject(p.id))?.name).toBe('Still here')
})
