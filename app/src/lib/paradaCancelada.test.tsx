// F1d (2): al cambiar de parada, lo que se supo de la anterior no vale para la nueva. Solo datos ficticios 9001.
import { afterEach, describe, expect, it } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { textoParadaCancelada, useParadaCancelada } from './paradaCancelada'

const TEC = '00000000-0000-4000-8000-000000000001'
afterEach(() => { localStorage.clear() })

/** La base contesta de la parada 1 (cancelada) y falla como sin cobertura para cualquier otra. */
const cliente = {
  from: () => ({ select: () => ({ eq: (_c: string, id: number) => ({ maybeSingle: async () => {
    if (id === 1) return { data: { id: 1, cancelada_en: '2026-12-15T08:00:00Z' }, error: null }
    throw new TypeError('Failed to fetch')
  } }) }) }),
} as unknown as SupabaseClient

describe('useParadaCancelada', () => {
  it('pasar de una parada cancelada a otra vigente sin cobertura: vuelve a «no cancelada»', async () => {
    const { result, rerender } = renderHook(({ id }) => useParadaCancelada(cliente, TEC, id), { initialProps: { id: 1 as number | null } })
    await waitFor(() => expect(result.current).toBe(true))
    rerender({ id: 2 })
    await waitFor(() => expect(result.current).toBe(false))
    rerender({ id: null })
    expect(result.current).toBe(false)
  })

  it('el aviso nombra lo que se bloquea', () => {
    expect(textoParadaCancelada('no se puede registrar la recogida')).toContain('Desde aquí no se puede registrar la recogida.')
  })
})
