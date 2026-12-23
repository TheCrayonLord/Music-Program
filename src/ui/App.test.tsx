import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { renderApp } from './test-utils'

test('Play calls engine.play with the mode and selected pattern; Stop calls stop', async () => {
  const { user, engine, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play).toHaveBeenCalledWith('pattern', store.getState().project.patterns[0].id)
  await user.click(screen.getByRole('button', { name: 'Stop' }))
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
})

test('choosing Song plays in song mode', async () => {
  const { user, engine } = renderApp()
  await user.click(screen.getByRole('radio', { name: 'Song' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play.mock.calls[0][0]).toBe('song')
})

test('switching mode while playing stops playback', async () => {
  const { user, engine } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  await user.click(screen.getByRole('radio', { name: 'Song' }))
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
})

test('BPM field: typing 300 then blur shows 240; clearing it and blurring restores the previous value', async () => {
  const { user, store } = renderApp()
  const bpm = screen.getByRole('textbox', { name: 'Tempo' })
  await user.clear(bpm)
  await user.type(bpm, '300')
  await user.tab()
  expect(bpm).toHaveValue('240')
  expect(store.getState().project.bpm).toBe(240)
  await user.clear(bpm)
  await user.tab()
  expect(bpm).toHaveValue('240')
  await user.clear(bpm)
  await user.type(bpm, 'fast{Enter}')
  expect(bpm).toHaveValue('240')
  expect(store.getState().project.bpm).toBe(240)
})

test('tempo − and + step by one', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Tempo down' }))
  expect(store.getState().project.bpm).toBe(119)
  await user.click(screen.getByRole('button', { name: 'Tempo up' }))
  await user.click(screen.getByRole('button', { name: 'Tempo up' }))
  expect(screen.getByRole('textbox', { name: 'Tempo' })).toHaveValue('121')
})

test('M and S toggle the track flags', async () => {
  const { user, store } = renderApp()
  const mute = screen.getByRole('button', { name: 'Mute Drums' })
  await user.click(mute)
  expect(store.getState().project.tracks[0].mute).toBe(true)
  expect(mute).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Solo Bass' }))
  expect(store.getState().project.tracks[1].solo).toBe(true)
  await user.click(mute)
  expect(store.getState().project.tracks[0].mute).toBe(false)
})

test('adding a track from the picker appends a row and selects it', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Add track' }))
  await user.click(screen.getByRole('button', { name: 'Lead' }))
  const tracks = store.getState().project.tracks
  expect(tracks).toHaveLength(3)
  expect(screen.getByRole('button', { name: 'Edit Lead' })).toBeInTheDocument()
  expect(store.getState().ui.trackId).toBe(tracks[2].id)
  expect(screen.queryByRole('button', { name: 'Pad' })).not.toBeInTheDocument()
})

test('Add track is unavailable at 8 tracks', async () => {
  const { user } = renderApp()
  for (let i = 0; i < 6; i++) {
    await user.click(screen.getByRole('button', { name: 'Add track' }))
    await user.click(screen.getByRole('button', { name: 'Pad' }))
  }
  expect(screen.getByRole('button', { name: 'Add track' })).toBeDisabled()
})

test('undo button is disabled with no history and enabled after an edit', async () => {
  const { user, store } = renderApp()
  const undo = screen.getByRole('button', { name: 'Undo' })
  expect(undo).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Mute Drums' }))
  expect(undo).toBeEnabled()
  await user.click(undo)
  expect(store.getState().project.tracks[0].mute).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Redo' }))
  expect(store.getState().project.tracks[0].mute).toBe(true)
})

test('tapping a track opens it in the editor', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  expect(store.getState().ui).toMatchObject({
    trackId: store.getState().project.tracks[1].id,
    screen: 'editor',
  })
  await user.click(screen.getByRole('button', { name: 'Back to tracks' }))
  expect(store.getState().ui.screen).toBe('main')
})

test('project changes are pushed to the engine', async () => {
  const { user, engine, store } = renderApp()
  engine.sync.mockClear()
  await user.click(screen.getByRole('button', { name: 'Mute Drums' }))
  expect(engine.sync).toHaveBeenLastCalledWith(store.getState().project)
})

test('a save problem shows a banner that can be dismissed', async () => {
  const { user, store } = renderApp(undefined, async () => {
    throw new Error('quota')
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Mute Drums' }))
  await act(() => store.flush())
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent("Couldn't save on this device")
  await user.click(within(alert).getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a tempo typed but not yet confirmed is kept when + is tapped', async () => {
  const { user, store } = renderApp()
  const bpm = screen.getByRole('textbox', { name: 'Tempo' })
  await user.clear(bpm)
  await user.type(bpm, '130')
  // Focus stays in the field, as it does on phones when a button is tapped.
  fireEvent.click(screen.getByRole('button', { name: 'Tempo up' }))
  expect(store.getState().project.bpm).toBe(131)
})

test('a play that fails to start returns the button to Play', async () => {
  const { user, engine } = renderApp()
  engine.play.mockRejectedValueOnce(new Error('blocked'))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument()
  expect(engine.stop).toHaveBeenCalled()
})

test('a project changed in another tab shows a reload banner instead of overwriting it', async () => {
  const { CONFLICT_MESSAGE } = await import('../storage/db')
  const { user, store } = renderApp(undefined, async () => {
    throw new Error(CONFLICT_MESSAGE)
  })
  await user.click(screen.getByRole('button', { name: 'Mute Drums' }))
  await act(() => store.flush())
  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent('changed in another tab or window')
  expect(within(alert).getByRole('button', { name: 'Reload' })).toBeInTheDocument()
})

test('arrow keys switch between Pattern and Song', async () => {
  const { user, store } = renderApp()
  screen.getByRole('radio', { name: 'Pattern' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(store.getState().ui.mode).toBe('song')
  expect(screen.getByRole('radio', { name: 'Song' })).toHaveFocus()
})

test('a slider held still for a while and then moved again is one undo step', async () => {
  const { store } = renderApp()
  const swing = screen.getByRole('slider', { name: 'Swing' })
  vi.useFakeTimers()
  try {
    fireEvent.pointerDown(swing)
    fireEvent.change(swing, { target: { value: '0.2' } })
    vi.advanceTimersByTime(3000)
    fireEvent.change(swing, { target: { value: '0.4' } })
    fireEvent.pointerUp(swing)
  } finally {
    vi.useRealTimers()
  }
  act(() => store.undo())
  expect(store.getState().project.swing).toBe(0)
})
