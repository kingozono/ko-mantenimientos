import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { cleanup } from '@testing-library/react'

afterEach(() => { cleanup(); globalThis.localStorage?.clear(); globalThis.sessionStorage?.clear() })

// IndexedDB de mentira y vacía en cada prueba (en el navegador real es la del móvil).
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})
