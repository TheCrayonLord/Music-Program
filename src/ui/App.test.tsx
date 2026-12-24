import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { renderApp } from './test-utils'

test('Play calls engine.play with the mode and selected pattern; Stop calls stop', async () => {
  const { user, engine, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play).toHaveBeenCalledWith('pattern', store.getState().project.patterns[0].id, 0)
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

// --- missing basics ---

test('Space plays and stops; it is left alone while typing', async () => {
  const { user, engine } = renderApp()
  await user.keyboard(' ')
  expect(engine.play).toHaveBeenCalledTimes(1)
  await user.keyboard(' ')
  expect(engine.stop).toHaveBeenCalled()
  engine.play.mockClear()
  await user.click(screen.getByRole('textbox', { name: 'Tempo' }))
  await user.keyboard(' ')
  expect(engine.play).not.toHaveBeenCalled()
})

test('Space on a focused button does not also press that button', async () => {
  const { user, engine, store } = renderApp()
  screen.getByRole('button', { name: 'Mute Drums' }).focus()
  await user.keyboard(' ')
  expect(engine.play).toHaveBeenCalledTimes(1)
  expect(store.getState().project.tracks[0].mute).toBe(false)
})

test('Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Mute Drums' }))
  await user.keyboard('{Control>}z{/Control}')
  expect(store.getState().project.tracks[0].mute).toBe(false)
  await user.keyboard('{Control>}{Shift>}Z{/Shift}{/Control}')
  expect(store.getState().project.tracks[0].mute).toBe(true)
  await user.keyboard('{Meta>}z{/Meta}')
  await user.keyboard('{Control>}y{/Control}')
  expect(store.getState().project.tracks[0].mute).toBe(true)
})

test('playback stops when the page is hidden, so the button never shows Stop over silence', async () => {
  const { user, engine } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Play' }))
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
})

test('the screen is kept awake while playing and released on stop', async () => {
  const release = vi.fn(async () => {})
  const request = vi.fn(async (_type: string) => ({ release }))
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  try {
    const { user } = renderApp()
    await user.click(screen.getByRole('button', { name: 'Play' }))
    expect(request).toHaveBeenCalledWith('screen')
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(release).toHaveBeenCalled()
  } finally {
    delete (navigator as { wakeLock?: unknown }).wakeLock
  }
})

test('the browser Back button returns from a sub-screen to the main screen', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  expect(store.getState().ui.screen).toBe('editor')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  expect(store.getState().ui.screen).toBe('main')
})

test('in Song mode Play starts from the selected block', async () => {
  const { addPattern } = await import('../model/project')
  const project = addPattern((await import('../model/project')).createProject())
  const { user, engine } = renderApp(project)
  await user.click(screen.getByRole('button', { name: 'Pattern 2, position 2' }))
  await user.click(screen.getByRole('radio', { name: 'Song' }))
  await user.click(screen.getByRole('button', { name: 'Play' }))
  expect(engine.play).toHaveBeenCalledWith('song', project.patterns[1].id, 1)
})

test('the master volume slider changes the project', () => {
  const { store } = renderApp()
  fireEvent.change(screen.getByRole('slider', { name: 'Master volume' }), { target: { value: '0.4' } })
  expect(store.getState().project.masterVolume).toBe(0.4)
})

test('while a question is open, Space and undo keys do not reach the app behind it', async () => {
  const { user, store, engine } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  await user.click(screen.getByRole('button', { name: 'Kick step 1' }))
  await user.click(screen.getByRole('button', { name: 'Bass settings' }))
  await user.click(screen.getByRole('button', { name: 'Delete track' }))
  const dialog = await screen.findByRole('dialog')
  const before = store.getState().project
  // On the Cancel button Space would press it, so the keys are sent from the dialog itself.
  dialog.tabIndex = -1
  dialog.focus()
  await user.keyboard(' ')
  await user.keyboard('{Control>}z{/Control}')
  expect(engine.play).not.toHaveBeenCalled()
  expect(store.getState().project).toBe(before)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})
