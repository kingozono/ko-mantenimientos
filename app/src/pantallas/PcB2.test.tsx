// #374 (PC B-2): primer bloque del PC de oficina y administración, con datos ficticios 9001.
// Tres recorridos: Trabajos abiertos desde el menú; localizar un equipo por serie o pegatina; Taller → Por entregar.
// Cada uno con oficina y con administración. Repositorio público: sin datos reales.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { pegatinaBuscada, serieCompacta } from '../lib/pegatina'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const ROLES = ['oficina', 'administracion'] as const

function tablas() {
  const t = tablasPaneles()
  // Un equipo con la pegatina del taller (KO-00007), en el cliente, del mismo plan.
  const base = t.v_equipos_situacion[0]
  t.v_equipos_situacion.push({ ...base, equipo_id: 907, modelo: 'Generador ficticio F', numero_serie: 'KO-00007', situacion: 'EN_CLIENTE' })
  return { ...t, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
}

function montar(ruta: string, rol: string) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const menu = () => screen.findByRole('navigation', { name: 'Principal' })

describe('#374 · PC B-2 (oficina y administración)', () => {
  // PC: ≥1024 px (lib/pantalla.ts), el menú lateral.
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  for (const rol of ROLES) {
    it(`${rol} · recorrido 1: «Trabajos» desde el menú (Seguir) abre el Tablero, y la lista de siempre está en «Abiertos»`, async () => {
      montar('/', rol)
      const nav = await menu()
      const titulos = [...nav.querySelectorAll('.menu-grupo')].map((e) => e.textContent)
      expect(titulos).toEqual(['Planificar', 'Seguir', 'Facturar', 'Configurar'])
      await userEvent.click(within(nav).getByRole('link', { name: 'Trabajos' }))
      await userEvent.click(await screen.findByRole('tab', { name: /^Abiertos/ }))          // el menú abre el Tablero; la lista, en su pestaña
      expect(await screen.findByRole('heading', { name: 'Trabajos', level: 1 })).toBeInTheDocument()
      expect(await screen.findByText(/3 trabajos abiertos/)).toBeInTheDocument()
      expect(within(nav).getByRole('link', { name: 'Trabajos' })).toHaveClass('active')
    })

    it(`${rol} · recorrido 2: localizar un equipo por pegatina y por nº de serie desde «Buscar equipo»`, async () => {
      montar('/', rol)
      // Encargo 2 (Panel del PC, maqueta del 20/12): se localiza desde el acceso «Buscar equipo» del menú lateral, que
      // abre Equipos con la búsqueda de serie o pegatina; el Panel ya no repite el buscador.
      await screen.findByRole('region', { name: 'Hoy' })
      expect(screen.queryByRole('search', { name: 'Localizar equipo' })).toBeNull()
      await userEvent.click(screen.getByRole('link', { name: 'Buscar equipo' }))
      expect(await screen.findByRole('heading', { name: 'Equipos' })).toBeInTheDocument()
      await userEvent.type(await screen.findByRole('searchbox', { name: 'Buscar' }), 'ko 7')
      // Solo el de la pegatina KO-00007, con dónde está.
      expect(await screen.findByText(/^1 de \d+ líneas$/)).toBeInTheDocument()
      const fila = screen.getByText(/KO-00007/).closest('tr') as HTMLElement
      expect(fila).toHaveTextContent('Generador ficticio F')
      expect(fila).toHaveTextContent('En el cliente')
      // Un número de fábrica también sin guion: «fic902» encuentra FIC-902.
      const campo = screen.getByRole('searchbox', { name: 'Buscar' })
      // En PC sí se anuncia la búsqueda por serie o pegatina.
      expect(campo).toHaveAttribute('placeholder', 'Nº de serie, pegatina KO, plan, cliente, centro o modelo')
      await userEvent.clear(campo)
      await userEvent.type(campo, 'fic902')
      await waitFor(() => expect(screen.getByText(/^1 de \d+ líneas$/)).toBeInTheDocument())
      expect(screen.getByText(/FIC-902/).closest('tr')).toHaveTextContent('Generador ficticio A')
    })
  }

  it('oficina · recorrido 3: Trabajos → Tablero → Por entregar → entrega del trabajo', async () => {
    montar('/', 'oficina')
    await userEvent.click(within(await menu()).getByRole('link', { name: 'Trabajos' }))
    // 01/01/2027 (administración): desde el menú, Trabajos se abre en su Tablero.
    expect(await screen.findByRole('tab', { name: 'Tablero' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('heading', { name: 'Trabajos en marcha', level: 1 })).toBeInTheDocument()
    expect(within(await menu()).getByRole('link', { name: 'Trabajos' })).toHaveClass('active')
    const tablero = await screen.findByRole('group', { name: 'Trabajos en marcha' })
    expect(within(tablero).getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.replace(/^\d+/, '').trim()))
      .toEqual(['En el cliente', 'De camino', 'En el taller', 'Por entregar', 'Falta cerrar'])
    await userEvent.click(screen.getByRole('button', { name: 'Por entregar (1)' }))
    const solo = screen.getByRole('group', { name: 'Trabajos en marcha' })
    expect(within(solo).getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(within(solo).getByRole('link', { name: 'Entregar trabajo 81' })).toHaveAttribute('href', '/trabajos/81/entrega')
    // La oficina no hace el trabajo del taller: no tiene esa pestaña.
    expect(screen.queryByRole('tab', { name: 'Taller' })).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: /^Abiertos/ }))
    expect(await screen.findByRole('heading', { name: 'Trabajos', level: 1 })).toBeInTheDocument()
  })

  it('administración · recorrido 3: Tablero y Taller son dos pestañas; en Taller sigue su trabajo de siempre', async () => {
    montar('/', 'administracion')
    await userEvent.click(within(await menu()).getByRole('link', { name: 'Trabajos' }))
    await userEvent.click(await screen.findByRole('tab', { name: 'Tablero' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Por entregar (1)' }))
    expect(within(screen.getByRole('group', { name: 'Trabajos en marcha' })).getByRole('link', { name: 'Entregar trabajo 81' }))
      .toHaveAttribute('href', '/trabajos/81/entrega')
    await userEvent.click(screen.getByRole('tab', { name: 'Taller' }))
    expect(await screen.findByRole('heading', { name: 'Taller' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Trabajos en marcha' })).toBeNull()
  })

  it.each([['administracion', '/trabajos?estado=taller&vista=tablero'], ['oficina', '/trabajos?estado=taller'], ['administracion', '/taller?vista=tablero'], ['oficina', '/taller']])(
    '%s: el enlace de antes %s sigue llevando al tablero', async (rol, ruta) => {
      montar(ruta, rol)
      expect(await screen.findByRole('group', { name: 'Trabajos en marcha' })).toBeInTheDocument()
    })
})

describe('#374 · cambio de anchura (matchMedia simulado)', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  for (const rol of ['oficina', 'administracion', 'tecnico'] as const) {
    it(`${rol} · PC → móvil → PC conserva su vista de Taller`, async () => {
      let pc = true
      const oyentes = new Set<() => void>()
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: pc && q.includes('1024'), media: q,
        addEventListener: (_evento: string, aviso: () => void) => { oyentes.add(aviso) },
        removeEventListener: (_evento: string, aviso: () => void) => { oyentes.delete(aviso) },
      }))
      const cambiar = (anchoPc: boolean) => act(() => {
        pc = anchoPc
        for (const aviso of [...oyentes]) aviso()
      })
      montar('/taller?vista=tablero&columna=entregar', rol)
      const nav = await menu()
      const tablero = () => screen.queryByRole('group', { name: 'Trabajos en marcha' })
      const enlace = () => within(nav).queryByRole('link', { name: 'Taller' })
      if (rol !== 'tecnico') {
        expect(await screen.findByRole('group', { name: 'Trabajos en marcha' })).toBeInTheDocument()
      } else {
        expect(await screen.findByRole('heading', { name: 'Taller' })).toBeInTheDocument()
        expect(tablero()).toBeNull()
      }
      // Encargo 1: en el PC de la oficina y de administración, Taller no está en el menú (es una pestaña de Trabajos);
      // el técnico lo conserva en su barra.
      if (rol === 'tecnico') expect(enlace()).toBeInTheDocument(); else expect(enlace()).toBeNull()
      cambiar(false)
      expect(tablero()).toBeNull()
      expect(screen.queryByRole('button', { name: /^Por entregar/ })).toBeNull()
      if (rol === 'oficina') {
        expect(enlace()).toBeNull()
        expect(screen.getByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
      } else if (rol === 'tecnico') {
        // 20/12: en el móvil, el técnico llega al Taller desde «Más» (Ruta · Trabajos · Más), que sale marcada.
        expect(enlace()).toBeNull()
        expect(within(nav).getByRole('link', { name: 'Más' })).toHaveClass('active')
        expect(screen.getByRole('heading', { name: 'Taller' })).toBeInTheDocument()
      } else {
        // 01/01/2027: el enlace guardado del tablero lleva a Trabajos; en el móvil se ve su lista.
        expect(enlace()).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: 'Taller' })).toBeNull()
      }
      cambiar(true)
      if (rol === 'tecnico') expect(enlace()).toBeInTheDocument(); else expect(enlace()).toBeNull()
      if (rol !== 'tecnico') {
        expect(await screen.findByRole('group', { name: 'Trabajos en marcha' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /^Por entregar/ })).toHaveAttribute('aria-pressed', 'true')
      } else {
        expect(tablero()).toBeNull()
        }
    })
  }
})

describe('#374 · buscar por serie o pegatina', () => {
  it('una pegatina solo con el prefijo KO (unas cifras sueltas pueden ser parte de un número de fábrica)', () => {
    expect(pegatinaBuscada('ko 7')).toBe('KO-00007')
    expect(pegatinaBuscada('KO-00007')).toBe('KO-00007')
    expect(pegatinaBuscada('ko00012')).toBe('KO-00012')
    expect(pegatinaBuscada('00007')).toBeNull()
    expect(pegatinaBuscada('KO-123456')).toBeNull()
  })
  it('un número de fábrica sin espacios, guiones, puntos ni barras', () => {
    expect(serieCompacta('AB-12 34.5/6')).toBe('ab123456')
    expect(serieCompacta(null)).toBe('')
  })
})

describe('#374 · en el móvil no cambia nada (dictamen R13 sobre 0e9d9a5)', () => {
  // Menos de 1024 px: matchMedia no coincide.
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  for (const rol of ROLES) {
    it(`${rol} · Inicio en el móvil sin «Localizar equipo»`, async () => {
      montar('/', rol)
      await screen.findByText('Las cifras clave de hoy. Pulsa una para ver el detalle.')
      await waitFor(() => expect(screen.queryByText('Cargando las cifras…')).toBeNull())
      expect(screen.queryByRole('search', { name: 'Localizar equipo' })).toBeNull()
    })

    it(`${rol} · Equipos en el móvil busca como siempre (sin pegatina exacta ni serie compacta)`, async () => {
      montar('/equipos', rol)
      const campo = await screen.findByRole('searchbox', { name: 'Buscar' })
      // Etiqueta y texto de siempre: no anuncia la pegatina KO.
      expect(campo).toHaveAttribute('placeholder', 'Plan, cliente, centro, población, modelo o nº de serie')
      expect(campo).not.toHaveAttribute('placeholder', expect.stringContaining('pegatina'))
      // Comportamiento de siempre: una pegatina suelta («ko 7») no se interpreta.
      await userEvent.type(campo, 'ko 7')
      await waitFor(() => expect(screen.queryByText(/KO-00007/)).toBeNull())
      await userEvent.clear(campo)
      await userEvent.type(campo, 'fic902')
      await waitFor(() => expect(screen.queryByText(/FIC-902/)).toBeNull())
      await userEvent.clear(campo)
      await userEvent.type(campo, 'FIC-902')
      expect(await screen.findByText(/FIC-902/)).toBeInTheDocument()
    })
  }
})
