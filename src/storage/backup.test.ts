import { expect, test } from 'vitest'
import { createDemoProject } from '../model/demo'
import { projectFromText, projectToFile } from './backup'

test('a project written to a file reads back the same, as a new project', async () => {
  const p = createDemoProject()
  const file = projectToFile(p)
  expect(file.name).toBe('Demo beat.beatmaker.json')
  const back = projectFromText(await file.text())!
  expect(back.id).not.toBe(p.id)
  expect({ ...back, id: p.id, updatedAt: p.updatedAt }).toEqual(p)
})

test('odd characters in the name are kept out of the file name', () => {
  expect(projectToFile({ ...createDemoProject(), name: 'a/b:c?' }).name).toBe('a_b_c_.beatmaker.json')
  expect(projectToFile({ ...createDemoProject(), name: '   ' }).name).toBe('Untitled.beatmaker.json')
})

test('files that are not a project are refused', () => {
  expect(projectFromText('not json')).toBeNull()
  expect(projectFromText('{"hello":1}')).toBeNull()
  expect(projectFromText('null')).toBeNull()
  const broken = JSON.parse(JSON.stringify(createDemoProject()))
  broken.tracks[0].volume = 'loud'
  expect(projectFromText(JSON.stringify({ format: 'beat-maker', project: broken }))).toBeNull()
})

test('a bare project without the wrapper is accepted too', () => {
  const p = createDemoProject()
  expect(projectFromText(JSON.stringify(p))?.name).toBe('Demo beat')
})
