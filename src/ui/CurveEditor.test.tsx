import { fireEvent, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { curveOf } from '../model/curves'
import { renderApp } from './test-utils'

async function openCurve(target: 'Volume' | 'Tone' | 'Pan', trackName = 'Bass') {
  const ctx = renderApp()
  await ctx.user.click(screen.getByRole('button', { name: `Edit ${trackName}` }))
  await ctx.user.selectOptions(screen.getByRole('combobox', { name: 'Curve' }), target)
  const lane = screen.getByRole('img', { name: new RegExp(`${target} curve`) })
  vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 160, height: 100, right: 160, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  const bass = ctx.store.getState().project.tracks.find((t) => t.name === trackName)!.id
  const curve = (t: 'volume' | 'tone' | 'pan') =>
    curveOf(ctx.store.getState().project.patterns[0], bass, t)
  return { ...ctx, lane, curve }
}

test('the curve lane is hidden until a curve is chosen', async () => {
  const { user } = renderApp()
  await user.click(screen.getByRole('button', { name: 'Edit Bass' }))
  expect(screen.queryByRole('img', { name: /curve/ })).not.toBeInTheDocument()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Curve' }), 'Volume')
  expect(screen.getByRole('img', { name: 'Volume curve for Bass: none drawn' })).toBeInTheDocument()
})

test('dragging across the lane draws the curve, and the whole stroke is one undo step', async () => {
  const { lane, curve, store } = await openCurve('Volume')
  fireEvent.pointerDown(lane, { clientX: 5, clientY: 50, button: 0, pointerId: 1 })
  expect(curve('volume')![0]).toBeCloseTo(0.5)
  fireEvent.pointerMove(lane, { clientX: 155, clientY: 0, pointerId: 1 })
  fireEvent.pointerUp(lane, { clientX: 155, clientY: 0, pointerId: 1 })
  const drawn = curve('volume')!
  expect(drawn[15]).toBe(1)
  expect(drawn[8]).toBeGreaterThan(drawn[7])
  expect(screen.getByRole('img', { name: 'Volume curve for Bass' })).toBeInTheDocument()
  // Moving without pressing draws nothing.
  fireEvent.pointerMove(lane, { clientX: 20, clientY: 90, pointerId: 1 })
  expect(curve('volume')).toEqual(drawn)
  store.undo()
  expect(curve('volume')).toBeUndefined()
})

test('pan and tone are drawn around a middle line: the top is right / thin, the bottom left / dark', async () => {
  const { lane, curve } = await openCurve('Pan')
  fireEvent.pointerDown(lane, { clientX: 5, clientY: 100, button: 0, pointerId: 1 })
  fireEvent.pointerUp(lane, { clientX: 5, clientY: 100, pointerId: 1 })
  expect(curve('pan')![0]).toBe(-1)
})

test('Rise and Fall fill the pattern with a ramp; Clear removes the curve', async () => {
  const { user, curve } = await openCurve('Volume')
  expect(screen.getByRole('button', { name: 'Clear curve' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Rise' }))
  expect(curve('volume')![0]).toBe(0)
  expect(curve('volume')![15]).toBe(1)
  await user.click(screen.getByRole('button', { name: 'Fall' }))
  expect(curve('volume')![0]).toBe(1)
  await user.click(screen.getByRole('button', { name: 'Clear curve' }))
  expect(curve('volume')).toBeUndefined()
})

test('the list shows which curves exist, and drum tracks have curves too', async () => {
  const { user } = await openCurve('Tone', 'Drums')
  await user.click(screen.getByRole('button', { name: 'Rise' }))
  expect(screen.getByRole('option', { name: 'Tone ●' })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'Volume' })).toBeInTheDocument()
})

test('a hidden curve still shows that it is there', async () => {
  const { user } = await openCurve('Volume')
  expect(screen.queryByText(/in use/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Fall' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Curve' }), 'Hidden')
  expect(screen.getByText('Volume curve in use')).toBeInTheDocument()
})

test('a second finger on the lane does not join the stroke', async () => {
  const { lane, curve } = await openCurve('Volume')
  fireEvent.pointerDown(lane, { clientX: 5, clientY: 50, button: 0, pointerId: 1 })
  fireEvent.pointerMove(lane, { clientX: 155, clientY: 0, pointerId: 2 })
  expect(curve('volume')![15]).toBe(1) // untouched: still the starting level
  expect(curve('volume')![8]).toBe(1)
})

test('the line is drawn where it is heard: each value at the start of its step', async () => {
  const { user, lane } = await openCurve('Volume')
  await user.click(screen.getByRole('button', { name: 'Fall' }))
  const points = lane.querySelector('polyline')!.getAttribute('points')!
  expect(points.startsWith('0,0.00 ')).toBe(true)
})
