// E-12: la pantalla de trabajos enseña también los cerrados. Repositorio público: sin datos reales.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function tablas() {
  const t = tablasPaneles()
  t.trabajos.push({ id: 70, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', donde_se_hace: 'TALLER',
    tecnico_id: null, abierto_en: '2026-10-01T09:00:00Z', cerrado_en: '2026-12-15T10:00:00Z',
    planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } })
  // Con el dato del cierre aparece el filtro «Listos para cerrar», que es el del fallo.
  t.v_trabajos_progreso = t.v_trabajos_progreso.map((v) => ({ ...v, se_puede_cerrar: false, motivo_no_cerrable: 'Falta terminar' }))
  t.v_trabajos_progreso.push({ trabajo_id: 70, estado: 'CERRADO', alcance_vigente: 1, pendientes: 0, pendientes_entrega: 0,
    se_puede_cerrar: false, motivo_no_cerrable: 'El trabajo ya está cerrado' })
  t.v_trabajos_progreso[0] = { ...t.v_trabajos_progreso[0], se_puede_cerrar: true, motivo_no_cerrable: null }
  return t
}

const montar = () => {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
  render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}

describe('Trabajos: abiertos y cerrados (E-12)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('la pestaña «Cerrados» enseña los cerrados, con su fecha de cierre y sin ofrecer cerrarlos', async () => {
    montar()
    expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    expect(await screen.findByRole('heading', { name: 'Trabajos cerrados' })).toBeInTheDocument()
    expect(await screen.findByText(/trabajos cerrados/)).toBeInTheDocument()
    const tabla = screen.getByRole('table')
    expect(within(tabla).getByRole('columnheader', { name: 'Cerrado' })).toBeInTheDocument()
    expect(within(tabla).queryByRole('columnheader', { name: 'Cerrar' })).toBeNull()
  })

  // Dictamen de #526 (P1): con «Listos para cerrar» marcado, la pestaña de cerrados salía vacía.
  // Un trabajo cerrado nunca está «listo para cerrar», así que el filtro arrastrado lo escondía todo.
  it('al pasar a «Cerrados» se suelta el filtro «Listos para cerrar» y la lista no sale vacía', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Listos para cerrar/ }))
    expect(await screen.findByText(/1 de 3 trabajos abiertos/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    expect(await screen.findByRole('heading', { name: 'Trabajos cerrados' })).toBeInTheDocument()
    expect(screen.queryByText('Todavía no hay ningún trabajo cerrado.')).toBeNull()
    expect(screen.queryByText('Ningún trabajo cumple los filtros.')).toBeNull()
    expect(screen.getByRole('table')).toBeInTheDocument()
  })

  it('al volver a «Abiertos» tampoco queda el filtro puesto de antes', async () => {
    montar()
    await screen.findByText(/3 trabajos abiertos/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Listos para cerrar/ }))
    await userEvent.click(screen.getByRole('tab', { name: 'Cerrados' }))
    await screen.findByRole('heading', { name: 'Trabajos cerrados' })
    await userEvent.click(screen.getByRole('tab', { name: 'Abiertos' }))
    expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Listos para cerrar/ })).not.toBeChecked()
  })
})
