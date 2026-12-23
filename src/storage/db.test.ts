import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, test } from 'vitest'
import { createProject } from '../model/project'
import { deleteProject, listProjects, loadProject, saveProject } from './db'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

function putRaw(value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('beat-maker')
    open.onsuccess = () => {
      const tx = open.result.transaction('projects', 'readwrite')
      tx.objectStore('projects').put(value)
      tx.oncomplete = () => {
        open.result.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
    open.onerror = () => reject(open.error)
  })
}

test('save, list newest first, load, delete round-trip', async () => {
  const a = { ...createProject('A'), updatedAt: 100 }
  const b = { ...createProject('B'), updatedAt: 200 }
  await saveProject(a)
  await saveProject(b)
  expect(await listProjects()).toEqual([
    { id: b.id, name: 'B', updatedAt: 200 },
    { id: a.id, name: 'A', updatedAt: 100 },
  ])
  expect(await loadProject(a.id)).toEqual(a)
  await deleteProject(a.id)
  expect(await loadProject(a.id)).toBeNull()
  expect((await listProjects()).map((s) => s.id)).toEqual([b.id])
})

test('saving again overwrites the same project', async () => {
  const a = createProject('A')
  await saveProject(a)
  await saveProject({ ...a, name: 'A2' })
  expect((await listProjects()).map((s) => s.name)).toEqual(['A2'])
})

test('a corrupt record is skipped by list and null from load', async () => {
  const good = createProject('Good')
  await saveProject(good)
  await putRaw({ id: 'bad', version: 99 })
  expect((await listProjects()).map((s) => s.id)).toEqual([good.id])
  expect(await loadProject('bad')).toBeNull()
  expect(await loadProject('missing')).toBeNull()
})

test('when storage is unavailable, list is empty, load is null and save rejects', async () => {
  // Some private-browsing modes have no indexedDB at all.
  // @ts-expect-error simulating a browser without IndexedDB
  delete globalThis.indexedDB
  expect(await listProjects()).toEqual([])
  expect(await loadProject('x')).toBeNull()
  await expect(saveProject(createProject())).rejects.toThrow()
})

// --- final review: two tabs on one project ---

import { CONFLICT_MESSAGE } from './db'

test('a save that expects an older stored version is refused instead of overwriting newer work', async () => {
  const mine = { ...createProject('Song'), updatedAt: 100 }
  await saveProject(mine)
  // Another tab saves a newer version of the same project.
  await saveProject({ ...mine, bpm: 90, updatedAt: 200 }, 100)
  // This tab still believes version 100 is what is stored.
  await expect(saveProject({ ...mine, bpm: 70, updatedAt: 300 }, 100)).rejects.toThrow(
    CONFLICT_MESSAGE,
  )
  expect((await loadProject(mine.id))?.bpm).toBe(90)
})

test('a save whose expectation matches, or a first save, goes through', async () => {
  const p = { ...createProject('Song'), updatedAt: 100 }
  await saveProject(p, 100) // nothing stored yet
  await saveProject({ ...p, bpm: 90, updatedAt: 200 }, 100)
  expect((await loadProject(p.id))?.bpm).toBe(90)
})
