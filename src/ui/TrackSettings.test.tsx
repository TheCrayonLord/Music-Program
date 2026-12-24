import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { SYNTH_PRESETS } from '../audio/presets'
import { answerDialog, renderApp } from './test-utils'

const h = vi.hoisted(() => ({
  canRecord: vi.fn(() => true),
  startRecording: vi.fn(),
  importSample: vi.fn(),
  ensureSamples: vi.fn(async () => {}),
  sampleUnavailable: vi.fn((_id: string) => false),
}))
vi.mock('../audio/recorder', () => ({
  canRecord: h.canRecord,
  startRecording: h.startRecording,
  MAX_RECORD_SECONDS: 10,
}))
vi.mock('../audio/samples', () => ({
  importSample: h.importSample,
  ensureSamples: h.ensureSamples,
  sampleUnavailable: h.sampleUnavailable,
  samplePeaks: () => [0.2, 0.9, 0.5, 0.1],
}))

afterEach(() => vi.restoreAllMocks())

async function openSettings(name: 'Drums' | 'Bass') {
  const ctx = renderApp()
  await ctx.user.click(screen.getByRole('button', { name: `${name} settings` }))
  const track = () => ctx.store.getState().project.tracks.find((t) => t.name === name || t.id === id)!
  const id = ctx.store.getState().project.tracks.find((t) => t.name === name)!.id
  return { ...ctx, track, id }
}

test('choosing preset pad sets the preset and its sound settings', async () => {
  const { user, track } = await openSettings('Bass')
  await user.click(screen.getByRole('radio', { name: 'Pad' }))
  expect(track().preset).toBe('pad')
  expect(track().params).toEqual(SYNTH_PRESETS.pad)
  expect(track().params).not.toBe(SYNTH_PRESETS.pad)
  expect(screen.getByRole('radio', { name: 'Pad' })).toBeChecked()
})

test('drum tracks offer kits and no synth controls', async () => {
  const { user, track } = await openSettings('Drums')
  expect(screen.queryByRole('radio', { name: 'Pad' })).not.toBeInTheDocument()
  expect(screen.queryByRole('slider', { name: 'Cutoff' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: '808 kit' }))
  expect(track().preset).toBe('808')
})

test('moving the reverb and delay knobs updates the sends', async () => {
  const { track } = await openSettings('Bass')
  fireEvent.change(screen.getByRole('slider', { name: 'Reverb' }), { target: { value: '0.4' } })
  fireEvent.change(screen.getByRole('slider', { name: 'Delay' }), { target: { value: '0.25' } })
  expect(track().reverbSend).toBeCloseTo(0.4)
  expect(track().delaySend).toBeCloseTo(0.25)
})

test('sound knobs and wave change the synth settings within range', async () => {
  const { user, track } = await openSettings('Bass')
  fireEvent.change(screen.getByRole('slider', { name: 'Cutoff' }), { target: { value: '1' } })
  expect(track().params!.cutoff).toBeCloseTo(10000)
  fireEvent.change(screen.getByRole('slider', { name: 'Cutoff' }), { target: { value: '0' } })
  expect(track().params!.cutoff).toBeCloseTo(100)
  fireEvent.change(screen.getByRole('slider', { name: 'Attack' }), { target: { value: '0.5' } })
  expect(track().params!.attack).toBeCloseTo(0.5)
  fireEvent.change(screen.getByRole('slider', { name: 'Release' }), { target: { value: '2' } })
  expect(track().params!.release).toBeCloseTo(2)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Wave' }), 'square')
  expect(track().params!.wave).toBe('square')
})

test('renaming commits on Enter and ignores an empty name', async () => {
  const { user, track } = await openSettings('Bass')
  const name = screen.getByRole('textbox', { name: 'Track name' })
  await user.clear(name)
  await user.type(name, 'Sub{Enter}')
  expect(track().name).toBe('Sub')
  await user.clear(name)
  await user.tab()
  expect(track().name).toBe('Sub')
  expect(name).toHaveValue('Sub')
})

test('delete asks first, removes the track and closes the panel', async () => {
  const { user, store, id } = await openSettings('Bass')
  await user.click(screen.getByRole('button', { name: 'Delete track' }))
  await answerDialog(user, 'Cancel')
  expect(store.getState().project.tracks).toHaveLength(2)
  await user.click(screen.getByRole('button', { name: 'Delete track' }))
  await answerDialog(user, 'Delete')
  expect(store.getState().project.tracks.map((t) => t.id)).not.toContain(id)
  expect(store.getState().ui.screen).toBe('main')
})

test('delete is absent with one track, and Done closes the panel', async () => {
  const { user, store } = await openSettings('Bass')
  await user.click(screen.getByRole('button', { name: 'Delete track' }))
  await answerDialog(user, 'Delete')
  await user.click(screen.getByRole('button', { name: 'Drums settings' }))
  expect(screen.queryByRole('button', { name: 'Delete track' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(store.getState().ui.screen).toBe('main')
})

// --- known-bug fixes ---

test('a typed name is kept when the settings close without the field losing focus first', async () => {
  const { user, store, id } = await openSettings('Bass')
  const field = screen.getByRole('textbox', { name: 'Track name' })
  await user.clear(field)
  await user.type(field, 'Sub')
  act(() => store.setUi({ screen: 'main' }))
  expect(store.getState().project.tracks.find((t) => t.id === id)!.name).toBe('Sub')
})

test('arrow keys move through the sound choices', async () => {
  const { user, track } = await openSettings('Bass')
  screen.getByRole('radio', { name: 'Bass' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(track().preset).toBe('sub')
  expect(screen.getByRole('radio', { name: 'Sub bass' })).toHaveFocus()
  await user.keyboard('{ArrowLeft}{ArrowLeft}')
  expect(track().preset).toBe('bell')
  // Only the chosen one is a tab stop.
  expect(screen.getByRole('radio', { name: 'Bell' })).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('radio', { name: 'Bass' })).toHaveAttribute('tabindex', '-1')
})

// --- duplicate and reorder ---

test('Duplicate track adds a copy and opens its settings', async () => {
  const { user, store } = await openSettings('Bass')
  await user.click(screen.getByRole('button', { name: 'Duplicate track' }))
  const { project, ui } = store.getState()
  expect(project.tracks.map((t) => t.name)).toEqual(['Drums', 'Bass', 'Bass copy'])
  expect(ui.trackId).toBe(project.tracks[2].id)
  expect(screen.getByRole('textbox', { name: 'Track name' })).toHaveValue('Bass copy')
})

test('Move up and Move down reorder the track list', async () => {
  const { user, store } = await openSettings('Bass')
  expect(screen.getByRole('button', { name: 'Move track down' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Move track up' }))
  expect(store.getState().project.tracks.map((t) => t.name)).toEqual(['Bass', 'Drums'])
  expect(screen.getByRole('button', { name: 'Move track up' })).toBeDisabled()
})

test('Duplicate at the track limit is unavailable and leaves the selection alone', async () => {
  const { addTrack, createProject } = await import('../model/project')
  let p = createProject()
  while (p.tracks.length < 8) p = addTrack(p, 'synth', 'lead')
  const { user, store } = renderApp(p)
  await user.click(screen.getByRole('button', { name: 'Bass settings' }))
  expect(screen.getByRole('button', { name: 'Duplicate track' })).toBeDisabled()
  expect(store.getState().ui.trackId).toBe(p.tracks[1].id)
})

// --- drum sound levels ---

test('a drum track has a level slider for each of its sounds', async () => {
  const { store, engine, id } = await openSettings('Drums')
  expect(screen.getAllByRole('slider', { name: /level$/ })).toHaveLength(8)
  fireEvent.change(screen.getByRole('slider', { name: 'Hat level' }), { target: { value: '0.3' } })
  expect(store.getState().project.tracks[0].voiceLevels?.closedHat).toBe(0.3)
  // You hear the sound at its new level as you move the slider.
  expect(engine.preview).toHaveBeenLastCalledWith(id, { voice: 'closedHat', velocity: expect.closeTo(0.24) })
})

test('synth tracks have no drum sound levels', async () => {
  await openSettings('Bass')
  expect(screen.queryByRole('slider', { name: /level$/ })).not.toBeInTheDocument()
})

// --- pan and tone ---

test('Pan and Tone sliders change the track and say where they are', async () => {
  const { track } = await openSettings('Bass')
  const pan = screen.getByRole('slider', { name: 'Pan' })
  expect(screen.getByText('Centre')).toBeInTheDocument()
  fireEvent.change(pan, { target: { value: '-0.5' } })
  expect(track().pan).toBe(-0.5)
  expect(screen.getByText('Left 50')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('slider', { name: 'Tone' }), { target: { value: '0.4' } })
  expect(track().tone).toBe(0.4)
  expect(screen.getByText('Thinner 40')).toBeInTheDocument()
})

// --- your own sounds ---

test('choosing an audio file replaces that drum sound, and it can be put back', async () => {
  h.importSample.mockResolvedValue({ id: 's1', name: 'Fat kick' })
  const { user, store, engine, id } = await openSettings('Drums')
  const file = new File(['x'], 'Fat kick.wav', { type: 'audio/wav' })
  await user.upload(screen.getByLabelText('Choose a sound file for Kick'), file)
  expect(h.importSample).toHaveBeenCalledWith(file)
  expect(await screen.findByText('Fat kick')).toBeInTheDocument()
  expect(store.getState().project.tracks[0].samples).toEqual({ kick: { id: 's1', name: 'Fat kick' } })
  expect(engine.preview).toHaveBeenLastCalledWith(id, expect.objectContaining({ voice: 'kick' }))
  await user.click(screen.getByRole('button', { name: 'Use the built-in Kick' }))
  expect(store.getState().project.tracks[0].samples?.kick).toBeUndefined()
  expect(screen.getByLabelText('Choose a sound file for Kick')).toBeInTheDocument()
})

test('a file that cannot be used shows the reason and changes nothing', async () => {
  h.importSample.mockRejectedValue(new Error('"notes.txt" is not audio.'))
  const { user, store } = await openSettings('Drums')
  await user.upload(
    screen.getByLabelText('Choose a sound file for Snare'),
    new File(['x'], 'notes.txt', { type: 'audio/wav' }),
  )
  expect(await screen.findByText('"notes.txt" is not audio.')).toBeInTheDocument()
  expect(store.getState().project.tracks[0].samples).toBeUndefined()
})

test('a synth track can be given one sound file to play as its instrument, and tuned', async () => {
  h.importSample.mockResolvedValue({ id: 's9', name: 'Hum' })
  const { user, store } = await openSettings('Bass')
  expect(screen.queryByLabelText(/Choose a sound file for Kick/)).not.toBeInTheDocument()
  await user.upload(
    screen.getByLabelText('Choose a sound file for this instrument'),
    new File(['x'], 'Hum.wav', { type: 'audio/wav' }),
  )
  expect(await screen.findByText('Hum')).toBeInTheDocument()
  expect(store.getState().project.tracks[1].sample).toEqual({ id: 's9', name: 'Hum', root: 60 })
  fireEvent.change(screen.getByRole('slider', { name: 'Recorded note' }), { target: { value: '57' } })
  expect(store.getState().project.tracks[1].sample?.root).toBe(57)
  expect(screen.getByText('A3')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Use the built-in sound' }))
  expect(store.getState().project.tracks[1].sample).toBeUndefined()
})

test('a sound whose audio is not on this device is marked, so the built-in drum is no surprise', async () => {
  h.importSample.mockResolvedValue({ id: 'lost', name: 'Lost kick' })
  h.sampleUnavailable.mockImplementation((id) => id === 'lost')
  const { user } = await openSettings('Drums')
  await user.upload(
    screen.getByLabelText('Choose a sound file for Kick'),
    new File(['x'], 'Lost kick.wav', { type: 'audio/wav' }),
  )
  expect(await screen.findByText(/not on this device/i)).toBeInTheDocument()
  h.sampleUnavailable.mockImplementation(() => false)
})

// --- recording with the microphone ---

function fakeTake(file = new File(['x'], 'Recording.wav', { type: 'audio/wav' })) {
  let finish!: (f: File) => void
  let fail!: (e: Error) => void
  const finished = new Promise<File>((res, rej) => {
    finish = res
    fail = rej
  })
  finished.catch(() => {})
  const take = {
    finished,
    stop: vi.fn(() => {
      finish(file)
      return finished
    }),
    cancel: vi.fn(() => fail(new Error('Recording cancelled'))),
  }
  return { take, file }
}

test('a drum can be recorded with the microphone: Record, then Stop, and the take replaces it', async () => {
  const { take, file } = fakeTake()
  h.startRecording.mockResolvedValue(take)
  h.importSample.mockResolvedValue({ id: 'rec1', name: 'Recording' })
  const { user, store } = await openSettings('Drums')
  await user.click(screen.getByRole('button', { name: 'Record a sound for Clap' }))
  const stop = await screen.findByRole('button', { name: 'Stop recording' })
  // Nothing else can be started meanwhile.
  expect(screen.getByRole('button', { name: 'Record a sound for Kick' })).toBeDisabled()
  await user.click(stop)
  await screen.findByText('Recording')
  expect(h.importSample).toHaveBeenCalledWith(file)
  expect(store.getState().project.tracks[0].samples).toEqual({ clap: { id: 'rec1', name: 'Recording' } })
})

test('a synth track can record its instrument sound', async () => {
  const { take } = fakeTake()
  h.startRecording.mockResolvedValue(take)
  h.importSample.mockResolvedValue({ id: 'rec2', name: 'Recording' })
  const { user, store } = await openSettings('Bass')
  await user.click(screen.getByRole('button', { name: 'Record a sound for this instrument' }))
  await user.click(await screen.findByRole('button', { name: 'Stop recording' }))
  await screen.findByText('Recording')
  expect(store.getState().project.tracks[1].sample).toMatchObject({ id: 'rec2' })
})

test('a refused microphone shows why, and leaving the settings cancels a take', async () => {
  h.startRecording.mockRejectedValueOnce(new Error('The microphone is not available.'))
  const { user, store } = await openSettings('Drums')
  await user.click(screen.getByRole('button', { name: 'Record a sound for Kick' }))
  expect(await screen.findByText('The microphone is not available.')).toBeInTheDocument()

  const { take } = fakeTake()
  h.startRecording.mockResolvedValue(take)
  await user.click(screen.getByRole('button', { name: 'Record a sound for Kick' }))
  await screen.findByRole('button', { name: 'Stop recording' })
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(take.cancel).toHaveBeenCalled()
  expect(store.getState().project.tracks[0].samples).toBeUndefined()
})

test('without a microphone the record buttons are not shown', async () => {
  h.canRecord.mockReturnValue(false)
  await openSettings('Drums')
  expect(screen.queryByRole('button', { name: /Record a sound/ })).not.toBeInTheDocument()
  h.canRecord.mockReturnValue(true)
})

test('the Pump knob sets how much the track ducks on each beat', async () => {
  const { track } = await openSettings('Bass')
  // Tone and Pump both start switched off.
  expect(screen.getAllByText('Off', { selector: 'output' })).toHaveLength(2)
  fireEvent.change(screen.getByRole('slider', { name: 'Pump' }), { target: { value: '0.4' } })
  expect(track().pump).toBe(0.4)
  expect(screen.getByText('40%', { selector: 'output' })).toBeInTheDocument()
})

test('leaving while the browser is still asking for the microphone cancels the take when it arrives', async () => {
  const { take } = fakeTake()
  let allow!: (t: typeof take) => void
  h.startRecording.mockReturnValue(new Promise((r) => (allow = r)))
  const { user, store } = await openSettings('Drums')
  await user.click(screen.getByRole('button', { name: 'Record a sound for Kick' }))
  await user.click(screen.getByRole('button', { name: 'Done' }))
  await act(async () => allow(take))
  expect(take.cancel).toHaveBeenCalled()
  expect(store.getState().project.tracks[0].samples).toBeUndefined()
})

test('the EQ knobs boost or cut the lows, mids and highs in decibels', async () => {
  const { track } = await openSettings('Bass')
  fireEvent.change(screen.getByRole('slider', { name: 'EQ low' }), { target: { value: '6' } })
  fireEvent.change(screen.getByRole('slider', { name: 'EQ high' }), { target: { value: '-3' } })
  expect(track().eq).toEqual({ low: 6, mid: 0, high: -3 })
  expect(screen.getByText('+6 dB', { selector: 'output' })).toBeInTheDocument()
  expect(screen.getByText('−3 dB', { selector: 'output' })).toBeInTheDocument()
})

// --- trimming and reversing an imported sound ---

test('an imported drum sound can be trimmed and reversed from its Edit panel', async () => {
  const { setVoiceSample } = await import('../model/project')
  const { user, store, engine, id } = await openSettings('Drums')
  store.edit((p) => setVoiceSample(p, id, 'kick', { id: 'k', name: 'Thud' }))
  await user.click(await screen.findByRole('button', { name: 'Edit the sound of Kick' }))
  fireEvent.change(screen.getByRole('slider', { name: 'Start' }), { target: { value: '0.25' } })
  fireEvent.change(screen.getByRole('slider', { name: 'End' }), { target: { value: '0.8' } })
  await user.click(screen.getByRole('checkbox', { name: 'Play backwards' }))
  expect(store.getState().project.tracks[0].samples!.kick).toEqual({
    id: 'k',
    name: 'Thud',
    start: 0.25,
    end: 0.8,
    reverse: true,
  })
  engine.preview.mockClear()
  await user.click(screen.getByRole('button', { name: 'Hear it' }))
  expect(engine.preview).toHaveBeenCalledWith(id, expect.objectContaining({ voice: 'kick' }))
  // The same button closes the panel again.
  await user.click(screen.getByRole('button', { name: 'Edit the sound of Kick' }))
  expect(screen.queryByRole('slider', { name: 'Start' })).not.toBeInTheDocument()
})

test('the sound of an instrument track has the same Edit panel', async () => {
  const { setTrackSample } = await import('../model/project')
  const { user, store, id } = await openSettings('Bass')
  store.edit((p) => setTrackSample(p, id, { id: 'v', name: 'Voice' }))
  await user.click(await screen.findByRole('button', { name: 'Edit the sound of this instrument' }))
  fireEvent.change(screen.getByRole('slider', { name: 'Start' }), { target: { value: '0.5' } })
  expect(store.getState().project.tracks[1].sample).toMatchObject({ id: 'v', start: 0.5 })
})
