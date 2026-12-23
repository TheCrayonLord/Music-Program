import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

afterEach(() => cleanup())

// IndexedDB-backed screens can take a while when the machine is busy; a 1 s default made
// their tests fail now and then under load.
configure({ asyncUtilTimeout: 3000 })
