import { Component } from 'react'
import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  reload(): void
}

/** If the screen cannot be drawn, say so and offer a reload rather than leaving a blank page. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>
          Your projects are saved on this device as you work, so reloading should bring you back
          to where you were.
        </p>
        <button className="primary" onClick={this.props.reload}>
          Reload
        </button>
      </div>
    )
  }
}
