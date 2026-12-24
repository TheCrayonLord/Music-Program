import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

function Broken(): never {
  throw new Error('boom')
}

test('a crash shows a way out instead of a blank page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.fn()
  render(
    <ErrorBoundary reload={reload}>
      <Broken />
    </ErrorBoundary>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i)
  expect(screen.getByRole('alert')).toHaveTextContent(/saved/i)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }))
  expect(reload).toHaveBeenCalled()
})

test('with nothing wrong it shows the app', () => {
  render(
    <ErrorBoundary reload={() => {}}>
      <p>fine</p>
    </ErrorBoundary>,
  )
  expect(screen.getByText('fine')).toBeInTheDocument()
})
