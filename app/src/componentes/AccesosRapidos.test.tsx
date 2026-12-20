// P2-1 de #435: los accesos rápidos del menú del PC son acciones, no secciones: nunca salen «activos». Datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { tablasAvisos } from '../pruebas/avisosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(ruta: string, tablas: Record<string, unknown[]>) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}

describe('Accesos rápidos del PC (P2-1 de #435)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    ['/avisos', tablasAvisos(), 'Avisos'],
    ['/equipos', tablasPaneles(), 'Equipos'],
    // Encargo 1 de la estructura: en el PC, Salidas es una pestaña de «Rutas», que es la que se marca.
    ['/salidas/nueva', tablasPaneles(), 'Rutas'],
  ])('en %s ningún acceso rápido sale activo y en el menú solo se marca la sección', async (ruta, tablas, seccion) => {
    montar(ruta, tablas as Record<string, unknown[]>)
    const rapidas = await screen.findByRole('group', { name: 'Accesos rápidos' })
    const enlaces = within(rapidas).getAllByRole('link')
    expect(enlaces.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Preparar salida', '/salidas/nueva'], ['Nuevo aviso', '/avisos?nuevo=1'], ['Buscar equipo', '/equipos']])
    for (const a of enlaces) {
      expect(a).not.toHaveClass('active')
      expect(a).not.toHaveAttribute('aria-current')
    }
    const activos = [...screen.getByRole('navigation', { name: 'Principal' }).querySelectorAll('a.active')].map((a) => a.textContent)
    expect(activos).toEqual(seccion ? [seccion] : [])
  })
})
