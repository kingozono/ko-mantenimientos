// #358 (P0-04): el aviso del conflicto explica a la oficina qué pasó cuando la lista de equipos cambió.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AvisoConflictos } from './AvisoConflictos'
import type { Conflicto } from '../lib/ficha'

afterEach(cleanup)
const base: Conflicto = {
  conflicto_id: 1, trabajo_id: 9001, plan_id: '9001-01-01', motivo: null, operacion_movil: 'trabajo_recoger',
  datos_movil: { trabajo_id: 9001 }, hecho_en_movil: '2026-12-13T08:00:00Z', recibido_en: '2026-12-13T09:00:00Z',
  motivo_rectificacion: null, rectificado_en: null, creado_en: '2026-12-13T09:00:00Z',
}
const pintar = (c: Conflicto) => render(<AvisoConflictos conflictos={[c]} cliente={{} as SupabaseClient} alResolver={() => {}} />)

describe('AvisoConflictos', () => {
  it('SELECCION_CAMBIADA: dice que «Aplicar» no pasa de lo que vio el técnico', () => {
    pintar({ ...base, motivo: 'SELECCION_CAMBIADA' })
    expect(screen.getByText(/cambiaron los equipos que había en el cliente/)).toBeInTheDocument()
    expect(screen.getByText(/recoge como mucho las unidades que vio el técnico, nunca las añadidas por otros/)).toBeInTheDocument()
  })
  it('CERRADO y RECTIFICADO siguen con su texto', () => {
    pintar({ ...base, motivo: 'CERRADO' })
    expect(screen.getByText(/la oficina cerró el trabajo/)).toBeInTheDocument()
    cleanup()
    pintar({ ...base, motivo: 'RECTIFICADO', motivo_rectificacion: 'corrección ficticia' })
    expect(screen.getByText(/la oficina lo rectificó/)).toBeInTheDocument()
  })
})
