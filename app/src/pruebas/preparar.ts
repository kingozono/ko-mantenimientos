import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { cleanup, configure } from '@testing-library/react'

// Con toda la batería en marcha (o el servidor de GitHub cargado) una pantalla puede tardar más de 1 s en pintarse. Las esperas acaban en
// cuanto se cumple lo esperado: el margen no alarga las pruebas que van bien, solo evita fallos que dependen de la velocidad.
configure({ asyncUtilTimeout: 10_000 })

afterEach(() => { cleanup(); globalThis.localStorage?.clear(); globalThis.sessionStorage?.clear() })

// IndexedDB de mentira y vacía en cada prueba (en el navegador real es la del móvil).
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})
