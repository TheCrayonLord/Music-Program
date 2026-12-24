import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  canRecord: vi.fn(() => true),
  startTake: vi.fn(),
  takeToWav: vi.fn(),
  importSample: vi.fn(),
}))
vi.mock('tone', () => ({ start: vi.fn(async () => {}) }))
vi.mock('../audio/recorder', () => ({
  canRecord: h.canRecord,
  startTake: h.startTake,
  startRecording: vi.fn(),
  takeToWav: h.takeToWav,
  outputLatency: () => 0.05,
  MAX_TAKE_SECONDS: 180,
}))
vi.mock('../audio/samples', () => ({
  importSample: h.importSample,
  ensureSamples: vi.fn(async () => {}),
  sampleUnavailable: () => false,
  samplePeaks: () => undefined,
  sampleBuffer: () => ({ duration: 12.5 }),
}))

import { addClip, addPattern, addTrack, createProject } from '../model/project'
import { renderApp } from './test-utils'

const audioProject = () => addTrack(addPattern(createProject()), 'audio', 'audio')

async function openAudio(project = audioProject()) {
  const ctx = renderApp(project)
  await ctx.user.click(screen.getByRole('button', { name: 'Edit Audio' }))
  const clips = () => ctx.store.getState().project.tracks[2].clips ?? []
  return { ...ctx, clips }
}

function fakeTake() {
  const audio = { channels: [new Float32Array(4)], sampleRate: 4 }
  let finish!: (a: typeof audio) => void
  let fail!: (e: Error) => void
  const finished = new Promise<typeof audio>((res, rej) => {
    finish = res
    fail = rej
  })
  finished.catch(() => {})
  return {
    audio,
    take: {
      startedAt: 10,
      finished,
      stop: vi.fn(() => {
        finish(audio)
        return finished
      }),
      cancel: vi.fn(() => fail(new Error('Recording cancelled'))),
    },
  }
}

beforeEach(() => {
  h.canRecord.mockReturnValue(true)
  h.startTake.mockReset()
  h.takeToWav.mockReset().mockReturnValue(new File(['x'], 'Take.wav'))
  h.importSample.mockReset().mockResolvedValue({ id: 'take1', name: 'Take' })
})

test('an audio track can be added from the track list, and opens on its own editor', async () => {
  const { user, store } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Add track' }))
  await user.click(screen.getByRole('button', { name: 'Audio track' }))
  expect(store.getState().project.tracks[2]).toMatchObject({ kind: 'audio', name: 'Audio' })
  await user.click(screen.getByRole('button', { name: 'Edit Audio' }))
  expect(screen.getByRole('button', { name: 'Record a take' })).toBeInTheDocument()
  expect(screen.getByText(/plays in Song mode/)).toBeInTheDocument()
  // Nothing of the drum grid, the piano roll or the curves applies here.
  expect(screen.queryByRole('combobox', { name: 'Curve' })).not.toBeInTheDocument()
})

test('the settings of an audio track have the mix but no kit or synth sound', async () => {
  const { user } = renderApp(audioProject())
  await user.click(screen.getByRole('button', { name: 'Audio settings' }))
  expect(screen.getByRole('slider', { name: 'Pan' })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'Pad' })).not.toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: '808 kit' })).not.toBeInTheDocument()
  expect(screen.queryByRole('slider', { name: 'Cutoff' })).not.toBeInTheDocument()
})

test('an audio file is placed at the start of the selected block of the song', async () => {
  const { user, store, clips } = await openAudio()
  act(() => store.setUi({ slot: 1, patternId: store.getState().project.patterns[1].id }))
  const file = new File(['abc'], 'Guitar.mp3', { type: 'audio/mpeg' })
  h.importSample.mockResolvedValue({ id: 'g', name: 'Guitar' })
  await user.upload(screen.getByLabelText('Add an audio file'), file)
  await screen.findByText('Guitar')
  expect(h.importSample).toHaveBeenCalledWith(file, { long: true })
  expect(clips()[0]).toMatchObject({ sample: { id: 'g', name: 'Guitar' }, startStep: 16 })
  expect(screen.getByText(/bar 2/)).toBeInTheDocument()
  expect(screen.getByText(/12\.5 s/)).toBeInTheDocument()
})

test('a file that cannot be used shows why', async () => {
  const { user, clips } = await openAudio()
  h.importSample.mockRejectedValue(new Error('"x.wav" could not be read as audio.'))
  await user.upload(screen.getByLabelText('Add an audio file'), new File(['x'], 'x.wav', { type: 'audio/wav' }))
  expect(await screen.findByText('"x.wav" could not be read as audio.')).toBeInTheDocument()
  expect(clips()).toEqual([])
})

test('recording a take: the song plays from the selected block after a count-in, and Stop places the take', async () => {
  const { take, audio } = fakeTake()
  h.startTake.mockResolvedValue(take)
  const { user, store, engine, emitStep, clips } = await openAudio()
  act(() => store.setUi({ slot: 1, patternId: store.getState().project.patterns[1].id }))
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  const stop = await screen.findByRole('button', { name: 'Stop recording' })
  expect(store.getState().ui.mode).toBe('song')
  expect(engine.play).toHaveBeenCalledWith('song', expect.any(String), 1, true)
  // The music itself began at 12 on the audio clock; recording had begun at 10.
  engine.startTime.mockReturnValue(12)
  act(() => emitStep({ index: 1, patternId: store.getState().project.patterns[1].id, step: 0 }))
  await user.click(stop)
  await waitFor(() => expect(clips()).toHaveLength(1))
  expect(engine.stop).toHaveBeenCalled()
  // Two seconds of count-in are dropped, and the delay of the speakers allowed for.
  expect(h.takeToWav.mock.calls[0][0]).toBe(audio)
  expect(h.takeToWav.mock.calls[0][1]).toBeCloseTo(2.05)
  expect(h.importSample).toHaveBeenCalledWith(expect.any(File), { long: true })
  expect(clips()[0]).toMatchObject({ sample: { id: 'take1' }, startStep: 16 })
})

test('stopping during the count-in throws the take away', async () => {
  const { take } = fakeTake()
  h.startTake.mockResolvedValue(take)
  const { user, clips } = await openAudio()
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  await user.click(await screen.findByRole('button', { name: 'Stop recording' }))
  await waitFor(() => expect(take.cancel).toHaveBeenCalled())
  expect(clips()).toEqual([])
  expect(screen.getByRole('button', { name: 'Record a take' })).toBeEnabled()
})

test('a refused microphone shows why and nothing plays', async () => {
  h.startTake.mockRejectedValue(new Error('The microphone is blocked.'))
  const { user, engine } = await openAudio()
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  expect(await screen.findByText('The microphone is blocked.')).toBeInTheDocument()
  expect(engine.play).not.toHaveBeenCalled()
})

test('leaving the track while recording cancels the take', async () => {
  const { take } = fakeTake()
  h.startTake.mockResolvedValue(take)
  const { user, clips } = await openAudio()
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  await screen.findByRole('button', { name: 'Stop recording' })
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  expect(take.cancel).toHaveBeenCalled()
  expect(clips()).toEqual([])
})

test('a clip can be moved by beats, nudged by hundredths of a second, trimmed and removed', async () => {
  const base = audioProject()
  const { user, clips } = await openAudio(addClip(base, base.tracks[2].id, { id: 's', name: 'Vocal' }, 16))
  await user.click(screen.getByRole('button', { name: 'Move Vocal a beat later' }))
  expect(clips()[0].startStep).toBe(20)
  await user.click(screen.getByRole('button', { name: 'Move Vocal a beat earlier' }))
  await user.click(screen.getByRole('button', { name: 'Move Vocal a beat earlier' }))
  expect(clips()[0].startStep).toBe(12)
  await user.click(screen.getByRole('button', { name: 'Nudge Vocal earlier' }))
  await user.click(screen.getByRole('button', { name: 'Nudge Vocal earlier' }))
  expect(clips()[0].nudge).toBeCloseTo(-0.02)
  expect(screen.getByText('−20 ms')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Nudge Vocal later' }))
  expect(clips()[0].nudge).toBeCloseTo(-0.01)
  await user.click(screen.getByRole('button', { name: 'Edit the sound of Vocal' }))
  fireEvent.change(screen.getByRole('slider', { name: 'Start' }), { target: { value: '0.5' } })
  expect(clips()[0].sample.start).toBe(0.5)
  await user.click(screen.getByRole('button', { name: 'Remove Vocal' }))
  expect(clips()).toEqual([])
})

test('without a microphone there is still Add an audio file', async () => {
  h.canRecord.mockReturnValue(false)
  await openAudio()
  expect(screen.queryByRole('button', { name: 'Record a take' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Add an audio file')).toBeInTheDocument()
})

test('a take still being saved is kept when another track is opened meanwhile', async () => {
  const { take } = fakeTake()
  h.startTake.mockResolvedValue(take)
  let saved!: (ref: { id: string; name: string }) => void
  h.importSample.mockReturnValue(new Promise((r) => (saved = r)))
  const { user, store, engine, emitStep, clips } = await openAudio()
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  const stop = await screen.findByRole('button', { name: 'Stop recording' })
  engine.startTime.mockReturnValue(12)
  act(() => emitStep({ index: 0, patternId: store.getState().project.patterns[0].id, step: 0 }))
  await user.click(stop)
  await waitFor(() => expect(h.importSample).toHaveBeenCalled())
  await user.click(screen.getByRole('button', { name: 'Edit Drums' }))
  await act(async () => saved({ id: 'kept', name: 'Take' }))
  expect(clips()).toHaveLength(1)
})

test('Stop while the browser is still asking for the microphone cancels the take', async () => {
  const { take } = fakeTake()
  let allow!: (t: typeof take) => void
  h.startTake.mockReturnValue(new Promise((r) => (allow = r)))
  const { user, engine } = await openAudio()
  await user.click(screen.getByRole('button', { name: 'Record a take' }))
  const stop = await screen.findByRole('button', { name: 'Stop recording' })
  await user.click(stop)
  await act(async () => allow(take))
  expect(take.cancel).toHaveBeenCalled()
  expect(engine.play).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Record a take' })).toBeEnabled()
})

test('two quick taps on Record start one take', async () => {
  const { take } = fakeTake()
  h.startTake.mockResolvedValue(take)
  await openAudio()
  const button = screen.getByRole('button', { name: 'Record a take' })
  fireEvent.click(button, { detail: 1 })
  // The second tap of a double-tap, on whatever now sits under the finger.
  fireEvent.click(screen.getByRole('button', { name: /Record a take|Stop recording/ }), { detail: 2 })
  await screen.findByRole('button', { name: 'Stop recording' })
  expect(h.startTake).toHaveBeenCalledTimes(1)
})

test('a clip placed after the end of the song says so', async () => {
  const base = audioProject() // two 16-step blocks: the song is 32 steps long
  await openAudio(addClip(base, base.tracks[2].id, { id: 's', name: 'Vocal' }, 32))
  expect(screen.getByText(/after the end of the song/)).toBeInTheDocument()
})
