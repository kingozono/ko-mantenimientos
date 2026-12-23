// Móvil V1.2 · 1C · Equipos del técnico en el móvil. Datos ficticios 9001 (pruebas/panelesFicticios). [C-MÓVIL]
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import type { FilaEquipo } from '../lib/paneles'
import {
  accionEquipo, agruparPorTrabajo, coincideBusqueda, contarCifras, filtrarMovil, trabajoBuscado,
} from '../lib/equiposMovil'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const filas = (extra: Record<string, unknown>[] = []) => [...tablasPaneles().v_equipos_situacion, ...extra] as unknown as FilaEquipo[]
const base = tablasPaneles().v_equipos_situacion[0]

function montar(ruta = '/equipos', tablas = tablasPaneles() as Record<string, unknown[]>, falloEquipos: string | null = null) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
  if (falloEquipos) {
    const original = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      (t === 'v_equipos_situacion' ? consultaFalsa([], falloEquipos, 0) : original(t))
  }
  return render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
const cifra = (n: RegExp) => screen.getByRole('button', { name: n })
const buscador = () => screen.getByRole('searchbox', { name: 'Buscar equipos' })

describe('Equipos móvil · reglas (sin base de datos)', () => {
  it('cifras por unidad con las reglas de siempre; lo mantenido en el centro no es «por entregar»; lo que no se ve no cuenta', () => {
    // 901 en el taller, 902 terminado en el taller, 903 recogido, 904 mantenido en el centro, 905 de un trabajo no visible,
    // 906 sin trabajo, y un bloque de 2 sin identificar en el taller.
    expect(contarCifras(filas())).toEqual({ por_recibir: 1, por_terminar: 3, por_entregar: 1, sin_identificar: 2 })
    // BD-16: terminado en un trabajo del centro pero recibido en el taller (custodia): sí está por entregar.
    const custodia = filas().map((f) => (f.equipo_id === 904 ? { ...f, custodia_taller: true } : f))
    expect(contarCifras(custodia).por_entregar).toBe(2)
    // Un bloque sin identificar ya entregado no está «sin identificar» pendiente.
    expect(contarCifras(filas([{ ...base, equipo_id: null, fila_id: 88, cantidad: 3, situacion: 'ENTREGADO' }])).sin_identificar).toBe(2)
  })

  it('sin buscar, solo lo pendiente; buscando, también el historial (entregado, mantenido, sin trabajo o no visible)', () => {
    const pendientes = filtrarMovil(filas(), null, '').map((f) => f.equipo_id ?? `b${f.fila_id}`)
    expect(pendientes.sort()).toEqual([901, 902, 903, 'b77'].sort())
    expect(filtrarMovil(filas(), null, 'FIC-904').map((f) => f.equipo_id)).toEqual([904])
    expect(filtrarMovil(filas(), null, 'FIC-906').map((f) => f.equipo_id)).toEqual([906])
    expect(filtrarMovil(filas(), null, 'FIC-905').map((f) => f.equipo_id)).toEqual([905])
    expect(filtrarMovil(filas(), 'por_recibir', '').map((f) => f.equipo_id)).toEqual([903])
  })

  it('busca por cliente, centro, modelo, serie, pegatina KO y T-nnnnn', () => {
    const f903 = filas().find((f) => f.equipo_id === 903)!
    expect(trabajoBuscado('T-00082')).toBe(82)
    expect(trabajoBuscado('t82')).toBe(82)
    expect(trabajoBuscado('82')).toBeNull()
    expect(coincideBusqueda(f903, 'T-00082')).toBe(true)
    expect(coincideBusqueda(f903, 'T-00081')).toBe(false)
    expect(coincideBusqueda(f903, 'generador ficticio b')).toBe(true)
    expect(coincideBusqueda(f903, 'cliente ficticio 9001')).toBe(true)
    expect(coincideBusqueda(f903, 'centro ficticio 01')).toBe(true)
    expect(coincideBusqueda(f903, 'fic 903')).toBe(true)            // serie sin espacios ni guiones
    const pegada = { ...f903, numero_serie: 'KO-00007' }
    expect(coincideBusqueda(pegada, 'KO 7')).toBe(true)
    expect(coincideBusqueda(f903, 'KO 7')).toBe(false)
  })

  it('agrupa por trabajo: cliente delante, T y tipo, plan o «Sin plan de mantenimiento»; trabajo interno sin inventar cliente', () => {
    const extra = [
      { ...base, equipo_id: 950, numero_serie: 'FIC-950', trabajo_id: 95, trabajo_tipo: 'REPARACION', plan_id: null },
      { ...base, equipo_id: 970, numero_serie: 'FIC-970', trabajo_id: 97, trabajo_tipo: 'INT', plan_id: null, cliente: null, centro: null },
    ]
    const g = agruparPorTrabajo(filtrarMovil(filas(extra), null, ''))
    const de = (t: number) => g.find((x) => x.trabajoId === t)!
    expect(de(81)).toMatchObject({ titulo: 'Cliente ficticio 9001', trabajo: 'T-00081 · Mantenimiento', plan: '9001-01-01', unidades: 4 })
    expect(de(95)).toMatchObject({ trabajo: 'T-00095 · Reparación', plan: 'Sin plan de mantenimiento' })
    expect(de(97)).toMatchObject({ titulo: 'Trabajo interno', trabajo: 'T-00097 · Trabajo interno', centros: [] })
  })

  it('una sola acción por equipo, a la pantalla que ya existe', () => {
    const de = (id: number) => filas().find((f) => f.equipo_id === id)!
    expect(accionEquipo(de(903), null)).toEqual({ texto: 'Dar entrada en el taller', a: '/trabajos/82/recogida' })
    expect(accionEquipo(de(901), null)).toEqual({ texto: 'Seguir en el taller', a: '/taller' })
    expect(accionEquipo(de(902), null)).toEqual({ texto: 'Preparar entrega', a: '/trabajos/81/entrega' })
    expect(accionEquipo(de(905), null)).toBeNull()                         // trabajo no visible: nada que hacer
    expect(accionEquipo(de(906), null)).toBeNull()                         // sin trabajo
    const bloque = filas().find((f) => f.fila_id === 77)!
    expect(accionEquipo(bloque, 'sin_identificar')).toEqual({ texto: 'Identificar', a: '/trabajos/81/recogida' })
    expect(accionEquipo(bloque, null)).toEqual({ texto: 'Seguir en el taller', a: '/taller' })
    const enCentro = { ...de(906), trabajo_id: 83, trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO' as const }
    expect(accionEquipo(enCentro, null)).toEqual({ texto: 'Mantenimiento en el centro', a: '/trabajos/83/centro' })
  })
})

describe('Equipos móvil · pantalla', () => {
  it('buscador, cuatro cifras que no se suman y lista por trabajo con el cliente delante', async () => {
    montar()
    expect(await screen.findByRole('heading', { level: 1, name: 'Equipos' })).toBeInTheDocument()
    expect(buscador()).toHaveAttribute('placeholder', expect.stringContaining('KO'))
    await screen.findByText('Nº FIC-903')
    expect(cifra(/Por recibir/)).toHaveTextContent('1')
    expect(cifra(/Por terminar/)).toHaveTextContent('3')
    expect(cifra(/Por entregar/)).toHaveTextContent('1')
    expect(cifra(/Sin identificar/)).toHaveTextContent('2')
    expect(screen.getByText(/no se suman/)).toBeInTheDocument()
    const t81 = screen.getByRole('region', { name: 'Cliente ficticio 9001 · T-00081 · Mantenimiento' })
    expect(within(t81).getByRole('heading', { level: 2, name: 'Cliente ficticio 9001' })).toBeInTheDocument()
    expect(within(t81).getByText('9001-01-01')).toBeInTheDocument()
    expect(within(t81).getByText('2 equipos sin identificar')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Buscar e historial/ })).toBeInTheDocument()
    // Hoy el técnico no tiene un alta de equipo suelta (solo dentro de la recogida de un trabajo): no se pone el botón.
    expect(screen.queryByRole('link', { name: /Registrar equipo/ })).toBeNull()
    expect(document.body).not.toHaveTextContent(/null|undefined|NaN/)
  })

  it('pulsar una cifra filtra; otra cambia el filtro; la elegida lo quita; buscar quita el filtro', async () => {
    montar()
    await screen.findByText('Nº FIC-903')
    await userEvent.click(cifra(/Por recibir/))
    expect(cifra(/Por recibir/)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { level: 2, name: 'Pendientes de dar entrada en el taller' })).toBeInTheDocument()
    expect(screen.queryByText('Nº FIC-901')).toBeNull()
    await userEvent.click(cifra(/Sin identificar/))
    expect(cifra(/Por recibir/)).toHaveAttribute('aria-pressed', 'false')
    expect(cifra(/Sin identificar/)).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('link', { name: 'Identificar' })).toHaveAttribute('href', '/trabajos/81/recogida')
    expect(screen.queryByText('Nº FIC-903')).toBeNull()
    await userEvent.click(cifra(/Sin identificar/))
    expect(cifra(/Sin identificar/)).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Nº FIC-903')).toBeInTheDocument()
    await userEvent.click(cifra(/Por entregar/))
    await userEvent.type(buscador(), 'T-00082')
    expect(cifra(/Por entregar/)).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('heading', { level: 2, name: 'Resultados de la búsqueda' })).toBeInTheDocument()
    expect(screen.getByText('Nº FIC-903')).toBeInTheDocument()
    expect(screen.queryByText('Nº FIC-902')).toBeNull()
  })

  it('el filtro se conserva al volver (dirección y sesión del navegador)', async () => {
    const r = montar()
    await screen.findByText('Nº FIC-903')
    await userEvent.click(cifra(/Por entregar/))
    r.unmount()
    // Se vuelve a la pestaña (sin nada en la dirección): sigue el mismo filtro.
    montar('/equipos')
    await screen.findByText('Nº FIC-902')
    await waitFor(() => expect(cifra(/Por entregar/)).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByText('Nº FIC-903')).toBeNull()
    cleanup()
    // Y desde la dirección (atrás desde otra pantalla).
    montar('/equipos?cifra=por_recibir')
    await screen.findByText('Nº FIC-903')
    expect(cifra(/Por recibir/)).toHaveAttribute('aria-pressed', 'true')
  })

  it('una lectura fallida se dice (no es una lista vacía); sin red, con su propio aviso', async () => {
    montar('/equipos', tablasPaneles() as Record<string, unknown[]>, 'permiso denegado')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido leer los equipos')
    expect(screen.queryByText('No hay equipos que puedas ver.')).toBeNull()
    cleanup()
    montar('/equipos', tablasPaneles() as Record<string, unknown[]>, 'TypeError: Failed to fetch')
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión no se pueden leer los equipos.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('el tablero sigue a mano y la oficina en el móvil conserva su lista', async () => {
    montar()
    expect(await screen.findByRole('link', { name: 'Ver como tablero' })).toHaveAttribute('href', '/equipos?vista=tablero')
    cleanup()
    const f = clienteFalso({ sesionInicial: true, tablas: tablasPaneles() as Record<string, unknown[]>, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByText('Generador ficticio B · nº FIC-903')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox', { name: 'Buscar equipos' })).toBeNull()
  })
})
