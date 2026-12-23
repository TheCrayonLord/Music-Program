import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, expect, test } from 'vitest'
import { createProject } from './model/project'
import { initialProject } from './startup'
import { saveProject, setLastProjectId } from './storage/db'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
})

test('the very first launch opens the demo beat', async () => {
  expect((await initialProject()).name).toBe('Demo beat')
})

test('the demo is offered once: a later launch with nothing saved starts empty', async () => {
  await initialProject()
  const second = await initialProject()
  expect(second.name).toBe('Untitled')
  expect(Object.keys(second.patterns[0].drumHits)).toEqual([])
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
