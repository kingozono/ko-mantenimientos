import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTERVALO_COMPROBACION_MS, programarComprobacion } from './actualizacion'

function entorno() {
  let f: (() => void) | null = null
  return {
    visibilityState: 'visible',
    addEventListener: (_t: 'visibilitychange', g: () => void) => { f = g },
    removeEventListener: () => { f = null },
    avisar: () => f?.(),
    hayOyente: () => f !== null,
  }
}

describe('Comprobar si hay versión nueva de la app', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('mira cada cierto tiempo y al volver a la pestaña; sin conexión no lo intenta', () => {
    const update = vi.fn(async () => undefined)
    const doc = entorno()
    let enLinea = true
    const parar = programarComprobacion({ update }, doc, () => enLinea)
    expect(update).not.toHaveBeenCalled()
    vi.advanceTimersByTime(INTERVALO_COMPROBACION_MS)
    expect(update).toHaveBeenCalledTimes(1)
    doc.avisar()                                      // vuelve a estar a la vista
    expect(update).toHaveBeenCalledTimes(2)
    doc.visibilityState = 'hidden'
    doc.avisar()                                      // se oculta: no hace nada
    expect(update).toHaveBeenCalledTimes(2)
    doc.visibilityState = 'visible'
    enLinea = false
    doc.avisar()
    vi.advanceTimersByTime(INTERVALO_COMPROBACION_MS)
    expect(update).toHaveBeenCalledTimes(2)           // sin conexión, nada
    parar()
    expect(doc.hayOyente()).toBe(false)
    enLinea = true
    vi.advanceTimersByTime(INTERVALO_COMPROBACION_MS * 3)
    expect(update).toHaveBeenCalledTimes(2)           // cancelado
  })

  it('un fallo al comprobar no rompe nada', async () => {
    const update = vi.fn(async () => { throw new Error('sin respuesta') })
    const doc = entorno()
    programarComprobacion({ update }, doc, () => true)
    doc.avisar()
    await vi.advanceTimersByTimeAsync(0)
    expect(update).toHaveBeenCalledTimes(1)
  })
})
