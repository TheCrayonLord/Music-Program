import { useEffect, useRef, useState } from 'react'

interface ConfirmQuestion {
  kind: 'confirm'
  message: string
  /** The label of the button that goes ahead, such as "Delete". */
  action: string
  resolve(answer: boolean): void
}

interface TextQuestion {
  kind: 'text'
  title: string
  value: string
  resolve(answer: string | null): void
}

type Question = ConfirmQuestion | TextQuestion

/** Set while a DialogHost is on the page. */
let post: ((question: Question) => void) | null = null

/** Asks a yes/no question in the app's own dialog. Resolves false on Cancel or Escape. */
export function askConfirm(q: { message: string; action: string }): Promise<boolean> {
  // With no host on the page (it has not mounted, or it crashed) the browser's own box will do.
  if (!post) return Promise.resolve(window.confirm(q.message))
  return new Promise((resolve) => post!({ kind: 'confirm', ...q, resolve }))
}

/** Asks for a line of text. Resolves null on Cancel or Escape. */
export function askText(q: { title: string; value: string }): Promise<string | null> {
  if (!post) return Promise.resolve(window.prompt(q.title, q.value))
  return new Promise((resolve) => post!({ kind: 'text', ...q, resolve }))
}

/** Shows the questions asked with askConfirm and askText, one at a time. */
export function DialogHost() {
  const [queue, setQueue] = useState<Question[]>([])
  const current = queue[0]
  const field = useRef<HTMLInputElement>(null)
  const actionButton = useRef<HTMLButtonElement>(null)
  const cameFrom = useRef<Element | null>(null)

  useEffect(() => {
    post = (question) => setQueue((q) => [...q, question])
    return () => {
      post = null
    }
  }, [])

  useEffect(() => {
    if (!current) return
    cameFrom.current = document.activeElement
    if (current.kind === 'text') {
      field.current?.focus()
      field.current?.select()
    } else {
      actionButton.current?.focus()
    }
    return () => {
      const back = cameFrom.current
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    }
  }, [current])

  // The phone's Back button backs out of a question, as Cancel would.
  useEffect(() => {
    if (queue.length === 0) return
    const onBack = () => {
      for (const q of queue) {
        if (q.kind === 'confirm') q.resolve(false)
        else q.resolve(null)
      }
      setQueue([])
    }
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [queue])

  if (!current) return null

  const finish = (go: boolean) => {
    if (current.kind === 'confirm') current.resolve(go)
    else current.resolve(go ? (field.current?.value ?? current.value) : null)
    setQueue((q) => q.slice(1))
  }

  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) finish(false)
      }}
      // The app behind has its own keys (Space plays, Ctrl+Z undoes); none apply here.
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') finish(false)
        if (e.key === 'Tab') {
          // Keep focus inside the dialog.
          const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input, button')]
          const at = stops.indexOf(document.activeElement as HTMLElement)
          const next = stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]
          e.preventDefault()
          next?.focus()
        }
      }}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={current.kind === 'text' ? current.title : current.message}
        onSubmit={(e) => {
          e.preventDefault()
          finish(true)
        }}
      >
        {current.kind === 'text' ? (
          <label>
            <span>{current.title}</span>
            <input
              ref={field}
              type="text"
              defaultValue={current.value}
              maxLength={60}
              aria-label={current.title}
              enterKeyHint="done"
            />
          </label>
        ) : (
          <p>{current.message}</p>
        )}
        <div className="dialog-buttons">
          <button type="button" onClick={() => finish(false)}>
            Cancel
          </button>
          <button
            ref={actionButton}
            type="submit"
            className={current.kind === 'confirm' && current.action === 'Delete' ? 'danger' : 'primary'}
          >
            {current.kind === 'text' ? 'Save' : current.action}
          </button>
        </div>
      </form>
    </div>
  )
}
