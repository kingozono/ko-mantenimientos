// Rutas (petición de administración, 22/12): seguimiento más amplio con solo el nombre del centro y acción/estado
// alineados, y las zonas de cada salida en la lista de Salidas. Solo datos ficticios (cliente 9001).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { T1, tablasSalida } from '../pruebas/salidaFicticia'
import { hoyEnEspana, sumarDias } from '../lib/fechas'
import { zonasDeParadas } from '../lib/salidas'
import { nombreParadaSeg } from '../lib/seguimientoRuta'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TA = '00000000-0000-4000-8000-0000000000a1'

const par = (id: number, orden: number, plan: string, centro: string | null, cliente: string | null, extra: Record<string, unknown> = {}) => ({
  id, salida_id: 1, orden, plan_id: plan, trabajo_id: id * 10, accion: 'ENTREGA', confirmacion: 'CONFIRMADA', cita_hora: '09:40',
  parada_origen_id: null, planes: { centros: { nombre: centro, clientes: cliente === null ? null : { nombre: cliente } } }, ...extra,
})

describe('Seguimiento de hoy: solo el nombre del centro y acción/estado alineados', () => {
  const pc = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T11:30:00+01:00') }); pc() })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  function montar() {
    const tablas = {
      usuarios: [{ id: TA, nombre: 'Técnico A ficticio' }],
      salidas: [{ id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: TA }],
      paradas: [
        par(1, 1, '9001-01-01', 'Centro ficticio con un nombre bastante largo que ocupa varias líneas', 'Cliente ficticio 9001'),
        par(2, 2, '9001-02-01', null, 'Cliente ficticio respaldo 9001', { accion: 'RECOGIDA', cita_hora: null }),
        par(3, 3, '9001-03-01', 'Centro ficticio corto', 'Cliente ficticio 9001'),
      ],
      eventos: [], trabajo_equipos: [], v_trabajos_progreso: [],
    }
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    render(<MemoryRouter initialEntries={['/seguimiento-ruta']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  }

  it('cada parada enseña solo el nombre del centro; sin nombre de centro, el del cliente', async () => {
    montar()
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    const nombres = within(a).getAllByRole('listitem').map((li) => li.querySelector('.seg-paso-nombre')?.textContent)
    expect(nombres).toEqual([
      'Centro ficticio con un nombre bastante largo que ocupa varias líneas', 'Cliente ficticio respaldo 9001', 'Centro ficticio corto',
    ])
    expect(within(a).queryByText(/Cliente ficticio 9001/)).not.toBeInTheDocument()
    expect(within(a).queryByText(/ · Centro ficticio/)).not.toBeInTheDocument()
  })

  it('el nombre va recortado con el completo en title, y debajo la acción y el estado en el mismo orden en todas', async () => {
    montar()
    const a = await screen.findByRole('article', { name: 'Seguimiento de Técnico A ficticio' })
    const lista = within(a).getByRole('list', { name: 'Paradas de Técnico A ficticio' })
    expect(lista).toHaveClass('seg-recorrido')
    const pasos = within(lista).getAllByRole('listitem')
    for (const li of pasos) {
      const texto = li.querySelector('.seg-visita-texto')!
      const clases = [...texto.children].map((c) => c.className.split(' ').find((k) => k.startsWith('seg-paso-')))
      expect(clases.slice(0, 3)).toEqual(['seg-paso-nombre', 'seg-paso-accion', 'seg-paso-estado'])
      const nombre = texto.querySelector('.seg-paso-nombre')!
      expect(nombre).toHaveAttribute('title', nombre.textContent)
    }
    expect(pasos[0].querySelector('.seg-paso-accion')).toHaveTextContent('Entrega · cita 09:40')
    expect(pasos[1].querySelector('.seg-paso-accion')).toHaveTextContent(/^Recogida$/)
    expect(within(pasos[0].querySelector('.seg-paso-estado') as HTMLElement).getByText('Pendiente')).toBeInTheDocument()
  })

  it('nombreParadaSeg: centro; si no, cliente; si no, vacío', () => {
    expect(nombreParadaSeg('Centro ficticio', 'Cliente ficticio')).toBe('Centro ficticio')
    expect(nombreParadaSeg('  ', 'Cliente ficticio')).toBe('Cliente ficticio')
    expect(nombreParadaSeg(null, null)).toBe('')
  })
})

describe('Salidas: zonas que visita cada salida', () => {
  const hoy = hoyEnEspana()
  const pasada = sumarDias(hoy, -2)
  const p = (id: number, salida_id: number, orden: number, zona: string | null) => ({
    id, salida_id, orden, plan_id: `9001-0${id % 10}-01`, trabajo_id: null, accion: 'RECOGIDA', cita_hora: null, notas: null,
    confirmacion: 'CONFIRMADA', planes: { centros: { zona_codigo: zona } },
  })

  function montar(paradas: Record<string, unknown>[], extra: { maxFilas?: number } = {}) {
    const tablas = {
      ...tablasSalida({
        salidas: [
          { id: 1, fecha: pasada, tecnico_id: T1, estado: 'CERRADA', notas: null },
          { id: 2, fecha: hoy, tecnico_id: T1, estado: 'PREPARADA', notas: null },
        ],
        paradas,
      }),
      zonas: [{ codigo: '48.03', nombre: 'Zona ficticia tres' }, { codigo: '48.01', nombre: 'Zona ficticia uno' }],
    }
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true }, ...extra })
    render(<MemoryRouter initialEntries={['/salidas']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  }
  const celda = (fila: number) => screen.getAllByRole('row')[fila].querySelector('[data-etiqueta="Paradas y zonas"]') as HTMLElement

  it('después del número de paradas, las zonas distintas en el orden de las paradas, con su nombre en title', async () => {
    // Salida 1: paradas fuera de orden en la base; una sin zona (no se inventa) y una de nivel 3 (cuenta como 48.01).
    montar([p(11, 1, 3, '48.01'), p(12, 1, 1, '48.03'), p(13, 1, 2, null), p(14, 1, 4, '48.01.02'), p(21, 2, 1, null)])
    await screen.findAllByText(/paradas?$/)
    const filas = screen.getAllByRole('row')
    const fila1 = filas.findIndex((r) => r.textContent?.startsWith('1'))
    expect(celda(fila1)).toHaveTextContent('4 paradas · Zonas 48.03, 48.01')
    expect(within(celda(fila1)).getByText('48.03')).toHaveAttribute('title', 'Zona ficticia tres')
    expect(within(celda(fila1)).getByText('48.01')).toHaveAttribute('title', 'Zona ficticia uno')
    const fila2 = filas.findIndex((r) => r.textContent?.startsWith('2'))
    expect(celda(fila2)).toHaveTextContent(/^1 parada$/)                 // sin zona: no se inventa
  })

  it('lee las paradas por páginas: con más de 1000 no se pierden ni paradas ni zonas', async () => {
    const muchas = Array.from({ length: 1001 }, (_, i) => p(1000 + i, 1, i + 1, i === 1000 ? '48.03' : '48.01'))
    montar(muchas, { maxFilas: 1000 })
    await screen.findAllByText(/paradas?$/)
    const filas = screen.getAllByRole('row')
    const fila1 = filas.findIndex((r) => r.textContent?.startsWith('1'))
    expect(celda(fila1)).toHaveTextContent('1001 paradas · Zonas 48.01, 48.03')
  })

  it('zonasDeParadas: una sola zona dice «Zona», sin nombres si no se pudieron leer', () => {
    const z = zonasDeParadas([
      { salida_id: 1, orden: 2, planes: { centros: { zona_codigo: '20.02' } } },
      { salida_id: 1, orden: 1, planes: null },
    ])
    expect(z).toEqual([{ codigo: '20.02', nombre: '' }])
  })
})

describe('Seguimiento de hoy: hasta 8 paradas por fila en PC', () => {
  it('la rejilla de paradas tiene como máximo 8 columnas, baja de línea en estrecho y la pantalla usa todo el ancho', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/estilos/seguimiento-ruta.css', 'utf8')
    const bloque = css.match(/\.seg-recorrido\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(bloque).toMatch(/--seg-max-columnas:\s*8;/)
    // auto-fill (baja de línea) con columna mínima de max(9rem, 1/8 del ancho): nunca más de 8 por fila.
    expect(bloque).toMatch(/repeat\(auto-fill, minmax\(max\(9rem, calc\(100% \/ var\(--seg-max-columnas\) - 0\.1px\)\), 1fr\)\)/)
    expect(bloque).toMatch(/column-gap:\s*0/)
    expect(bloque).not.toMatch(/12rem/)
    // Sin el tope general de 1280 px del contenido en PC, solo en esta pantalla.
    expect(css).toMatch(/\.marco > \.contenido:has\(\.seg-rejilla\)[^{]*\{\s*max-width:\s*none;/)
  })

  it('cuántas columnas salen: 8 a 1920 px, menos y bajando de línea en pantallas estrechas', () => {
    // Misma cuenta que hace el navegador con auto-fill: floor(ancho / mínimo de columna), sin hueco entre columnas.
    const rem = 16
    const columnas = (ancho: number) => Math.floor(ancho / Math.max(9 * rem, ancho / 8 - 0.1))
    const anchoTarjetaPc = (ventana: number) => ventana - 248 - 2 * 2.5 * rem - 2 * 1.25 * rem - 2   // menú, márgenes, tarjeta
    expect(columnas(anchoTarjetaPc(1920))).toBe(8)
    expect(columnas(anchoTarjetaPc(2560))).toBe(8)
    expect(columnas(anchoTarjetaPc(1280))).toBe(6)
    expect(columnas(anchoTarjetaPc(1024))).toBe(4)
  })
})
