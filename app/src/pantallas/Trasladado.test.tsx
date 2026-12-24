// Encargo 2A (21/12): la situación nueva TRASLADADO («pasó a otro trabajo») se ve en las pantallas y en los textos, y no
// desaparece ni se cuenta como un equipo del trabajo. Solo datos ficticios (cliente 9001).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { lineasDondeEstan, resumirEquipos } from '../lib/trabajoEquipos'
import { situacionFisica, type EquipoTrabajo, type Progreso } from '../lib/ficha'
import { lineasEquiposTrabajo } from '../lib/fichaTrabajo'
import { textoDonde, pesoSituacion } from '../lib/paneles'
import { TEXTO_SITUACION } from '../lib/recogida'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

describe('TRASLADADO en los textos', () => {
  it('resumen de un trabajo: cuenta aparte, fuera del total, y se dice', () => {
    const e = resumirEquipos([{ cantidad: 1, situacion: 'EN_TALLER' }, { cantidad: 1, situacion: 'TRASLADADO' }])
    expect(e.total).toBe(1)
    expect(e.trasladados).toBe(1)
    expect(lineasDondeEstan(e)).toEqual(['1 en el taller', '1 pasado a otro trabajo'])
  })
  it('sin ninguno trasladado, el resumen no cambia de forma', () => {
    expect(resumirEquipos([{ cantidad: 2, situacion: 'EN_TALLER' }])).not.toHaveProperty('trasladados')
  })
  it('ficha del trabajo (taller y centro)', () => {
    const e = resumirEquipos([{ cantidad: 2, situacion: 'TRASLADADO' }])
    expect(lineasEquiposTrabajo(e, 'TALLER')).toEqual(['2 pasados a otro trabajo'])
    expect(lineasEquiposTrabajo(e, 'CENTRO')).toEqual(['2 equipos pasados a otro trabajo'])
  })
  it('ficha del plan: situación física', () => {
    const t: Progreso = { trabajo_id: 1, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'ABIERTO', nivel_detalle: 'IDENTIFICADOS',
      alcance_vigente: 1, terminados: 0, pendientes: 0, pendientes_entrega: 0, entregados: 0, completo: false }
    const f: EquipoTrabajo = { id: 1, trabajo_id: 1, equipo_id: 5, cantidad: 1, situacion: 'TRASLADADO', anulado: false }
    expect(situacionFisica([t], [f])).toEqual(['1 equipo pasado a otro trabajo'])
  })
  it('Equipos, Taller y orden', () => {
    expect(textoDonde({ situacion: 'TRASLADADO', donde_se_hace: 'TALLER', trabajo_visible: true, custodia_taller: false })).toBe('Pasó a otro trabajo')
    expect(TEXTO_SITUACION.TRASLADADO).toBe('Pasó a otro trabajo')
    expect(pesoSituacion({ situacion: 'TRASLADADO', donde_se_hace: 'TALLER' })).toBeGreaterThan(pesoSituacion({ situacion: 'ENTREGADO', donde_se_hace: 'TALLER' }))
  })
})

describe('Trabajos: una reparación cuyo equipo pasó al mantenimiento', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('dice «1 pasado a otro trabajo» (no «Sin equipos contados») y la ofrece para cerrar', async () => {
    const t = tablasPaneles()
    t.v_trabajos_progreso = t.v_trabajos_progreso.map((v) => ({ ...v, se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' }))
    // La reparación 82 ya no tiene el equipo: pasó al mantenimiento; se puede cerrar como «Pasa a otro trabajo».
    t.v_trabajos_progreso[1] = { ...t.v_trabajos_progreso[1], se_puede_cerrar: true, motivo_no_cerrable: null }
    const tablas = { ...t, ajustes_empresa: [{ tecnico_predeterminado_id: null }],
      trabajo_equipos: [
        { id: 1, trabajo_id: 81, cantidad: 1, situacion: 'EN_TALLER', anulado: false, actualizado_en: '2026-12-01T09:00:00Z' },
        { id: 2, trabajo_id: 82, cantidad: 1, situacion: 'TRASLADADO', anulado: false, actualizado_en: '2026-12-02T09:00:00Z' },
      ] }
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const texto = await screen.findByText('1 pasado a otro trabajo')
    const fila = texto.closest('tr, li, article, .trab-fila') as HTMLElement | null
    expect(fila).not.toBeNull()
    expect(within(fila!).queryByText('Sin equipos contados')).toBeNull()
    expect(screen.getByText(/Listos para cerrar \(1\)/)).toBeInTheDocument()
  })
})
