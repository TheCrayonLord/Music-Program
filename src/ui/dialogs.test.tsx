import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { DialogHost, askConfirm, askText } from './dialogs'

test('a confirmation resolves true on its action and false on Cancel or Escape', async () => {
  const user = userEvent.setup()
  render(<DialogHost />)
  let answer = askConfirm({ message: 'Delete "Beat"?', action: 'Delete' })
  expect(await screen.findByRole('dialog')).toHaveTextContent('Delete "Beat"?')
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await answer).toBe(true)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  answer = askConfirm({ message: 'Again?', action: 'Delete' })
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  expect(await answer).toBe(false)

  answer = askConfirm({ message: 'Once more?', action: 'Delete' })
  await screen.findByRole('dialog')
  await user.keyboard('{Escape}')
  expect(await answer).toBe(false)
})

test('a text question starts with the current value selected and returns what was typed', async () => {
  const user = userEvent.setup()
  render(<DialogHost />)
  let answer = askText({ title: 'Pattern name', value: 'Pattern 1' })
  const field = await screen.findByRole('textbox', { name: 'Pattern name' })
  expect(field).toHaveValue('Pattern 1')
  expect(field).toHaveFocus()
  // The whole name is selected, so typing replaces it.
  expect((field as HTMLInputElement).selectionStart).toBe(0)
  expect((field as HTMLInputElement).selectionEnd).toBe('Pattern 1'.length)
  await user.clear(field)
  await user.type(field, 'Verse{Enter}')
  expect(await answer).toBe('Verse')

  answer = askText({ title: 'Pattern name', value: 'Verse' })
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  expect(await answer).toBeNull()
})

test('focus goes back to where it was, and keys do not leak to the app behind', async () => {
  const user = userEvent.setup()
  const onKey = vi.fn()
  window.addEventListener('keydown', onKey)
  render(
    <>
      <button>Opener</button>
      <DialogHost />
    </>,
  )
  const opener = screen.getByRole('button', { name: 'Opener' })
  opener.focus()
  const answer = askConfirm({ message: 'Sure?', action: 'Yes' })
  await screen.findByRole('dialog')
  onKey.mockClear()
  await user.keyboard(' ')
  expect(onKey).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  await answer
  expect(opener).toHaveFocus()
  window.removeEventListener('keydown', onKey)
})

test('a second question waits for the first', async () => {
  const user = userEvent.setup()
  render(<DialogHost />)
  const first = askConfirm({ message: 'First?', action: 'OK' })
  const second = askConfirm({ message: 'Second?', action: 'OK' })
  expect(await screen.findByRole('dialog')).toHaveTextContent('First?')
  await user.click(screen.getByRole('button', { name: 'OK' }))
  expect(await first).toBe(true)
  expect(await screen.findByRole('dialog')).toHaveTextContent('Second?')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(await second).toBe(false)
})

test('the phone Back button cancels an open question', async () => {
  render(<DialogHost />)
  const answer = askConfirm({ message: 'Delete?', action: 'Delete' })
  await screen.findByRole('dialog')
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(await answer).toBe(false)
})
