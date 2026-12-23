import { expect, test } from 'vitest'
import { createDemoProject } from './demo'
import { isProject } from './project'
import { stepTriggers } from './timeline'

test('the demo project is valid and makes sound on both tracks', () => {
  const p = createDemoProject()
  expect(isProject(JSON.parse(JSON.stringify(p)))).toBe(true)
  expect(p.name).toBe('Demo beat')
  const pat = p.patterns[0].id
  const all = Array.from({ length: 16 }, (_, s) => stepTriggers(p, pat, s)).flat()
  expect(all.some((t) => t.kind === 'drum' && t.voice === 'kick')).toBe(true)
  expect(all.some((t) => t.kind === 'drum' && t.voice === 'snare')).toBe(true)
  expect(all.some((t) => t.kind === 'note')).toBe(true)
  // It shows off soft and loud hits.
  expect(new Set(all.filter((t) => t.kind === 'drum').map((t) => t.velocity)).size).toBeGreaterThan(1)
})

test('each demo project is its own project', () => {
  expect(createDemoProject().id).not.toBe(createDemoProject().id)
})
