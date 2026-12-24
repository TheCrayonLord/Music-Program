import { fireEvent, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hitLevel } from '../model/project'
import { renderApp } from './test-utils'

const press = (el: HTMLElement) => fireEvent.pointerDown(el, { pointerId: 1, button: 0 })

test('the metronome button switches the click on and off', async () => {
  const { user, engine } = renderApp()
  const button = screen.getByRole('button', { name: 'Metronome' })
  expect(button).toHaveAttribute('aria-pressed', 'false')
  await user.click(button)
  expect(button).toHaveAttribute('aria-pressed', 'true')
  expect(engine.setMetronome).toHaveBeenLastCalledWith(true)
  await user.click(button)
  expect(engine.setMetronome).toHaveBeenLastCalledWith(false)
})

test('with Record on while playing, pressing a drum name records a hit on the nearest step', async () => {
  const { user, store, engine } = renderApp()
  const { project } = store.getState()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  engine.nearestStep.mockReturnValue({ patternId: project.patterns[0].id, step: 6, upcoming: false })
  engine.preview.mockClear()
  press(screen.getByRole('button', { name: 'Preview Snare' }))
  const pattern = () => store.getState().project.patterns[0]
  expect(hitLevel(pattern(), project.tracks[0].id, 'snare', 6)).toBe(2)
  // It already went by, so it is heard now.
  expect(engine.preview).toHaveBeenCalledTimes(1)

  // A press just ahead of a step is left to the loop to play, or it would sound twice.
  engine.nearestStep.mockReturnValue({ patternId: project.patterns[0].id, step: 8, upcoming: true })
  engine.preview.mockClear()
  press(screen.getByRole('button', { name: 'Preview Kick' }))
  expect(hitLevel(pattern(), project.tracks[0].id, 'kick', 8)).toBe(2)
  expect(engine.preview).not.toHaveBeenCalled()
})

test('without Record, a press alone does nothing (it may be the start of a scroll); a tap plays', async () => {
  const { user, store, engine } = renderApp()
  const before = store.getState().project
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  engine.preview.mockClear()
  press(screen.getByRole('button', { name: 'Preview Snare' }))
  expect(engine.preview).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Preview Snare' }))
  expect(engine.preview).toHaveBeenCalledTimes(1)
  // Armed but stopped: still only a preview.
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Preview Snare' }))
  expect(engine.preview).toHaveBeenCalledTimes(2)
  expect(store.getState().project).toBe(before)
})

test('a recorded press is not played a second time by the click that follows it', async () => {
  const { user, store, engine } = renderApp()
  const { project } = store.getState()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  engine.nearestStep.mockReturnValue({ patternId: project.patterns[0].id, step: 2, upcoming: false })
  engine.preview.mockClear()
  await user.click(screen.getByRole('button', { name: 'Preview Rim' })) // press, release, click
  expect(engine.preview).toHaveBeenCalledTimes(1)
})

test('in song mode, presses are only recorded into the pattern on screen', async () => {
  const { addPattern, createProject } = await import('../model/project')
  const { user, store, engine } = renderApp(addPattern(createProject()))
  const { project } = store.getState()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  // The song has moved on to the second pattern; the first is still the one shown.
  engine.nearestStep.mockReturnValue({ patternId: project.patterns[1].id, step: 3, upcoming: false })
  press(screen.getByRole('button', { name: 'Preview Kick' }))
  expect(store.getState().project).toBe(project)
})

test('with Record on while playing, pressing a piano key records a note of the chosen length', async () => {
  const { user, store, engine } = renderApp()
  const { project } = store.getState()
  await user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  await user.click(screen.getByRole('radio', { name: 'Quarter note' }))
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  engine.nearestStep.mockReturnValue({ patternId: project.patterns[0].id, step: 14, upcoming: false })
  press(screen.getByRole('button', { name: 'C3 key' }))
  const notes = store.getState().project.patterns[0].notes[project.tracks[1].id]
  // Shortened to fit: the pattern ends two steps later.
  expect(notes).toEqual([expect.objectContaining({ step: 14, pitch: 48, lengthSteps: 2 })])
})

test('Record switches itself off when playback stops', async () => {
  const { user } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(screen.getByRole('button', { name: 'Record' })).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Stop' }))
  expect(screen.getByRole('button', { name: 'Record' })).toHaveAttribute('aria-pressed', 'false')
})

test('a key or drum name reached with the keyboard still plays its sound', async () => {
  const { user, engine } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  engine.preview.mockClear()
  screen.getByRole('button', { name: 'Preview Clap' }).focus()
  await user.keyboard('{Enter}')
  expect(engine.preview).toHaveBeenCalledTimes(1)
})

test('Play with Record armed asks for a count-in; without it there is none', async () => {
  const { user, engine } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play.mock.calls[0][3]).toBeFalsy()
  await user.click(screen.getByRole('button', { name: 'Stop' }))
  await user.click(screen.getByRole('button', { name: 'Record' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play.mock.calls[1][3]).toBe(true)
})
