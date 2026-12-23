import { expect, test } from 'vitest'
import { createProject, isProject } from './project'

test('new project has a drum track, a bass track, one 16-step pattern in the arrangement', () => {
  const p = createProject()
  expect(p.version).toBe(1)
  expect(p.bpm).toBe(120)
  expect(p.swing).toBe(0)
  expect(p.tracks.map((t) => [t.kind, t.preset])).toEqual([
    ['drums', 'clean'],
    ['synth', 'bass'],
  ])
  expect(p.patterns).toHaveLength(1)
  expect(p.patterns[0].lengthSteps).toBe(16)
  expect(p.arrangement).toEqual([p.patterns[0].id])
  expect(p.name).toBe('Untitled')
})

test('isProject accepts a new project and rejects junk', () => {
  expect(isProject(createProject())).toBe(true)
  for (const bad of [null, {}, { version: 2 }, { ...createProject(), tracks: 'x' }]) {
    expect(isProject(bad)).toBe(false)
  }
})
