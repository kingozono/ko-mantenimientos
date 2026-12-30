// Móvil V1.2 · 1C · Equipos del técnico en el móvil. Datos ficticios 9001 (pruebas/panelesFicticios). [C-MÓVIL]
import { describe, expect, it, vi } from 'vitest'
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
  accionEquipo, agruparPorModelo, agruparPorTrabajo, cabeceraGrupo, coincideBusqueda, contarCifras, filtrarMovil, trabajoBuscado,
} from '../lib/equiposMovil'
import { fechaCorta, textoPeriodicidad, textoVencimiento } from '../lib/resumenPlanMovil'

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
    expect(accionEquipo(de(901), null)).toEqual({ texto: 'Seguir en el taller', a: '/taller?trabajo=81' })
    expect(accionEquipo(de(902), null)).toEqual({ texto: 'Preparar entrega', a: '/trabajos/81/entrega' })
    expect(accionEquipo(de(905), null)).toBeNull()                         // trabajo no visible: nada que hacer
    expect(accionEquipo(de(906), null)).toBeNull()                         // sin trabajo
    const bloque = filas().find((f) => f.fila_id === 77)!
    expect(accionEquipo(bloque, 'sin_identificar')).toEqual({ texto: 'Identificar', a: '/trabajos/81/recogida' })
    expect(accionEquipo(bloque, null)).toEqual({ texto: 'Seguir en el taller', a: '/taller?trabajo=81' })
    const enCentro = { ...de(906), trabajo_id: 83, trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'CENTRO' as const }
    expect(accionEquipo(enCentro, null)).toEqual({ texto: 'Mantenimiento en el centro', a: '/trabajos/83/centro' })
  })
})

describe('Equipos móvil · dar entrada y lista completa (30/12/2026)', () => {
  const cinco = () => {
    const t = tablasPaneles() as unknown as Record<string, Record<string, unknown>[]>
    const f903 = t.v_equipos_situacion.find((f) => f.equipo_id === 903)!
    t.v_equipos_situacion.push({ ...f903, equipo_id: 913, numero_serie: 'FIC-913' }, { ...f903, equipo_id: 914, numero_serie: 'FIC-914', situacion: 'EN_TALLER' })
    t.trabajo_equipos = [903, 913].map((e, i) => ({ id: 500 + i, trabajo_id: 82, equipo_id: e, cantidad: 1, situacion: 'RECOGIDO', anulado: false }))
    return t
  }

  it('con una cifra se ve el trabajo entero: «2 de 3 equipos»', async () => {
    montar('/equipos', cinco())
    await screen.findByText('Nº FIC-903')
    await userEvent.click(cifra(/Por recibir/))
    for (const n of ['903', '913', '914']) expect(screen.getByText(`Nº FIC-${n}`)).toBeInTheDocument()
    expect(screen.getByText('2 de 3 equipos')).toBeInTheDocument()
    expect(screen.queryByText('Nº FIC-901')).toBeNull()
  })

  it('una pulsación da entrada a todos los recogidos del trabajo, sin preguntar quién los trae', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: cinco(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const almacen = new AlmacenMemoria()
    const anotadas = vi.spyOn(almacen, 'guardar')
    // Buscando uno solo, el botón sigue diciendo cuántos entran.
    render(<MemoryRouter initialEntries={['/equipos?buscar=FIC-903']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    const boton = await screen.findByRole('button', { name: 'Dar entrada en el taller trabajo 82' })
    expect(boton).toHaveTextContent('Dar entrada en el taller a los 2')
    expect(screen.getByRole('link', { name: 'Solo han llegado algunos trabajo 82' })).toHaveAttribute('href', '/trabajos/82/recogida')
    await userEvent.click(boton)
    await waitFor(() => {
      const args = anotadas.mock.calls.map(([a]) => a).filter((a) => a.operacion === 'trabajo_recibir')
      expect([...new Set(args.map((a) => a.args.trabajo_equipo_id))].sort()).toEqual([500, 501])
      expect(args.every((a) => a.args.origen_entrada === 'TECNICO')).toBe(true)
    })
  })

  it('una entrada en conflicto no bloquea la de los demás equipos del trabajo', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: cinco(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const almacen = new AlmacenMemoria()
    const guardar = vi.spyOn(almacen, 'guardar')
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
    await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller trabajo 82' }))
    await waitFor(() => expect(guardar.mock.calls.some(([a]) => a.args.trabajo_equipo_id === 501)).toBe(true))
    const una = guardar.mock.calls.map(([a]) => a).find((a) => a.args.trabajo_equipo_id === 500)!
    cleanup()
    const otro = new AlmacenMemoria()
    await otro.guardar({ ...una, estado: 'CONFLICTO' })
    const guardar2 = vi.spyOn(otro, 'guardar')
    const g = clienteFalso({ sesionInicial: true, tablas: cinco(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={g.cliente} almacen={otro} /></MemoryRouter>)
    expect(await screen.findByText(/Hay una entrada en conflicto/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Solo han llegado algunos trabajo 82' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada en el taller trabajo 82' }))
    await waitFor(() => expect(guardar2.mock.calls.map(([a]) => a.args.trabajo_equipo_id)).toContain(501))
    expect(guardar2.mock.calls.map(([a]) => a.args.trabajo_equipo_id)).not.toContain(500)
  })

  it('si ahora hay más recogidos de los que decía el botón, no entra nada y se avisa', async () => {
    const t = cinco()
    t.trabajo_equipos.push({ id: 502, trabajo_id: 82, equipo_id: 915, cantidad: 1, situacion: 'RECOGIDO', anulado: false })
    montar('/equipos', t)
    await userEvent.click(await screen.findByRole('button', { name: 'Dar entrada en el taller trabajo 82' }))
    expect(await screen.findByText(/Ahora constan 3 recogidos, no 2/)).toBeInTheDocument()
  })
})

describe('Equipos móvil · pantalla', () => {
  it('buscador, cuatro cifras que no se suman y lista por trabajo con el centro delante', async () => {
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
    expect(within(t81).getByRole('heading', { level: 2, name: 'Centro ficticio 01' })).toBeInTheDocument()
    expect(within(t81).getByText('Cliente ficticio 9001')).toBeInTheDocument()
    expect(within(t81).getByRole('button', { name: /Plan 9001-01-01/ })).toBeInTheDocument()
    expect(within(t81).getByText('Sin identificar (2)')).toBeInTheDocument()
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

// Petición de administración del 23/12/2026 (14:46): centro primero, plan y nº de equipos en una línea, agrupado por modelo,
// nº de serie y dónde está en la misma línea, y el plan desplegable con su resumen. Datos ficticios 9001.
const conPlanes = (extra: Record<string, unknown[]> = {}) => ({
  ...tablasPaneles(),
  planes: [{ id: '9001-01-01', modalidad_sat: 'RUTA_TALLER', periodicidad_meses: 12, nivel_detalle: 'IDENTIFICADOS', cantidad_prevista: null,
    centros: { id: 1, nombre: 'Centro ficticio 01', direccion: 'Calle Ficticia 1', codigo_postal: '00001', poblacion: 'Municipio ficticio',
      provincia: 'Provincia ficticia', telefono: '000000001', telefono_movil: null, contacto: 'Persona ficticia' } }],
  correcciones_centro: [{ centro_id: 1, campo: 'telefono', valor: '000000009', estado: 'VIGENTE' }],
  v_vencimientos: [{ plan_id: '9001-01-01', estado: 'PRÓXIMO', prioridad: 'P2', vencimiento: '2026-12-20', dias: 19,
    ultimo_servicio_vigente: '2025-12-20', periodicidad_aplicada: 12 }],
  plan_equipos: [901, 902, 903].map((equipo_id) => ({ plan_id: '9001-01-01', equipo_id, baja_en: null })),
  ...extra,
}) as Record<string, unknown[]>

describe('Equipos móvil · centro primero, por modelo y resumen del plan', () => {
  it('cabecera: el centro delante y el cliente debajo; varios centros o ninguno', () => {
    const g = agruparPorTrabajo(filtrarMovil(filas(), null, ''))
    const t81 = g.find((x) => x.trabajoId === 81)!
    expect(cabeceraGrupo(t81)).toEqual({ principal: 'Centro ficticio 01', secundario: 'Cliente ficticio 9001' })
    expect(t81.planes).toEqual(['9001-01-01'])
    const interno = agruparPorTrabajo([{ ...filas()[0], equipo_id: 970, trabajo_id: 97, trabajo_tipo: 'INT', plan_id: null, cliente: null, centro: null }])[0]
    expect(cabeceraGrupo(interno)).toEqual({ principal: 'Trabajo interno', secundario: null })
    expect(interno.planes).toEqual([])
    // Trabajo no visible: no se ofrece el plan.
    const oculto = agruparPorTrabajo(filas().filter((f) => f.equipo_id === 905))[0]
    expect(oculto.planes).toEqual([])
  })

  it('agrupa por modelo sin cambiar el orden; lo sin identificar va en su modelo o al final', () => {
    const extra = [
      { ...base, equipo_id: 911, numero_serie: 'FIC-911', modelo: 'Generador ficticio B' },
      { ...base, equipo_id: null, fila_id: 78, cantidad: 3, numero_serie: null, modelo: 'Generador ficticio A' },
    ]
    const m = agruparPorModelo(filtrarMovil(filas(extra), null, '').filter((f) => f.trabajo_id === 81))
    expect(m.map((x) => [x.modelo, x.unidades, x.identificados.map((f) => f.equipo_id), x.sinIdentificar.map((f) => f.cantidad)])).toEqual([
      ['Generador ficticio A', 5, [901, 902], [3]],
      ['Generador ficticio B', 1, [911], []],
      [null, 2, [], [2]],
    ])
  })

  it('pantalla: el modelo una vez con sus unidades y una fila por nº de serie con dónde está en la misma línea', async () => {
    const { container } = montar()
    await screen.findByText('Nº FIC-903')
    const t81 = screen.getByRole('region', { name: 'Cliente ficticio 9001 · T-00081 · Mantenimiento' })
    // Plan a la izquierda y «N equipos» a la derecha, en la misma fila.
    const fila = t81.querySelector('.mv-grupo-plan-fila')!
    expect(fila.children[0]).toHaveClass('mv-grupo-planes')
    expect(fila.children[0]).toHaveTextContent('9001-01-01')
    expect(fila.children[1]).toHaveClass('mv-grupo-unidades')
    expect(fila.children[1]).toHaveTextContent('4 equipos')
    // El centro en negrita (h2) va antes que el cliente.
    const cab = t81.querySelector('.mv-grupo-cabeza')!
    expect(cab.children[0]).toHaveClass('mv-grupo-centro')
    expect(cab.children[1]).toHaveClass('mv-grupo-cliente')
    // Modelo una vez (con «2 uds.») y debajo sus números de serie.
    const modelos = within(t81).getAllByRole('heading', { level: 3 })
    expect(modelos.map((h) => h.textContent)).toEqual(['Generador ficticio A · 2 uds.', 'Sin modelo indicado · 2 uds.'])
    const bloqueA = modelos[0].closest('.mv-modelo')!
    const filasA = within(bloqueA as HTMLElement).getAllByRole('listitem')
    expect(filasA).toHaveLength(2)
    for (const li of filasA) {
      const linea = li.querySelector('.mv-equipo-linea')!
      // Serie a la izquierda (enlace a la ficha) y píldora a la derecha en la misma línea.
      expect(linea.children[0]).toHaveClass('mv-equipo-serie')
      expect(linea.children[1]).toHaveClass('mv-equipo-pildoras')
      expect(linea.children[1].querySelector('.mv-pildora')).not.toBeNull()
    }
    expect(within(filasA[0]).getByRole('link', { name: /Ver ficha de Generador ficticio A nº FIC-901/ })).toHaveAttribute('href', '/equipos/901')
    // 30/12: las acciones son del trabajo, una vez cada una al final de la tarjeta; la primera, destacada.
    expect(within(filasA[0]).queryByRole('link', { name: 'Seguir en el taller' })).toBeNull()
    expect(within(t81).getByRole('link', { name: 'Preparar entrega' })).not.toHaveClass('secundario')
    expect(within(t81).getByRole('link', { name: 'Seguir en el taller' })).toHaveClass('secundario')
    expect(container).not.toHaveTextContent(/null|undefined|NaN/)
  })

  it('el plan se pulsa y despliega su resumen aquí mismo; se vuelve a plegar', async () => {
    montar('/equipos', conPlanes())
    await screen.findByText('Nº FIC-903')
    const t81 = screen.getByRole('region', { name: 'Cliente ficticio 9001 · T-00081 · Mantenimiento' })
    const plan = within(t81).getByRole('button', { name: /Plan 9001-01-01/ })
    expect(plan).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(plan)
    expect(plan).toHaveAttribute('aria-expanded', 'true')
    const r = await within(t81).findByRole('region', { name: 'Resumen del plan 9001-01-01' })
    await within(r).findByText('SAT Ruta Taller')
    const dato = (k: string) => within(r).getByText(k).nextElementSibling
    expect(dato('Tipo de SAT')).toHaveTextContent('SAT Ruta Taller')
    expect(dato('Periodicidad')).toHaveTextContent('Cada 12 meses')
    expect(dato('Vencimiento')).toHaveTextContent('20/12/2026 · quedan 19 días')
    expect(dato('Último mantenimiento')).toHaveTextContent('20/12/2025')
    expect(dato('Dirección')).toHaveTextContent('Calle Ficticia 1, 00001 Municipio ficticio, Provincia ficticia')
    // Teléfono corregido (vigente) manda, como en la Ruta del día, y se puede llamar.
    expect(within(r).getByRole('link', { name: '000000009' })).toHaveAttribute('href', 'tel:000000009')
    expect(dato('Equipos del plan')).toHaveTextContent('3 equipos en el plan')
    expect(dato('Trabajo abierto')).toHaveTextContent('T-00081 · Mantenimiento · T-00082 · Reparación')
    // No se navega a pantallas de oficina.
    expect(within(r).queryByRole('link', { name: /plan|ficha/i })).toBeNull()
    await userEvent.click(plan)
    expect(plan).toHaveAttribute('aria-expanded', 'false')
    expect(within(t81).queryByRole('region', { name: 'Resumen del plan 9001-01-01' })).toBeNull()
  })

  it('técnico sin permiso para leer el plan ni el vencimiento: no sale ese dato y no hay error', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: conPlanes(), perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const original = f.cliente.from.bind(f.cliente)
    // RLS: el plan no se devuelve (sin fila) y las vistas que no deja leer fallan.
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      (t === 'planes' ? consultaFalsa([]) : t === 'v_vencimientos' || t === 'correcciones_centro' ? consultaFalsa([], 'permiso denegado') : original(t))
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText('Nº FIC-903')
    const t81 = screen.getByRole('region', { name: 'Cliente ficticio 9001 · T-00081 · Mantenimiento' })
    await userEvent.click(within(t81).getByRole('button', { name: /Plan 9001-01-01/ }))
    const r = await within(t81).findByRole('region', { name: 'Resumen del plan 9001-01-01' })
    await within(r).findByText('Equipos del plan')
    expect(r).toHaveTextContent('3 equipos en el plan')
    for (const k of ['Tipo de SAT', 'Periodicidad', 'Vencimiento', 'Último mantenimiento', 'Dirección', 'Teléfono']) expect(within(r).queryByText(k)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(r).not.toHaveTextContent(/permiso|error|null|undefined/i)
    cleanup()
    // Nada legible: un texto tranquilo, sin error.
    const g = clienteFalso({ sesionInicial: true, tablas: tablasPaneles() as Record<string, unknown[]>, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } })
    const orig2 = g.cliente.from.bind(g.cliente)
    ;(g.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) =>
      (['planes', 'v_vencimientos', 'plan_equipos', 'correcciones_centro'].includes(t) ? consultaFalsa([], 'permiso denegado') : orig2(t))
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={g.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText('Nº FIC-903')
    const t81b = screen.getByRole('region', { name: 'Cliente ficticio 9001 · T-00081 · Mantenimiento' })
    await userEvent.click(within(t81b).getByRole('button', { name: /Plan 9001-01-01/ }))
    const r2 = await within(t81b).findByRole('region', { name: 'Resumen del plan 9001-01-01' })
    await within(r2).findByText('Trabajo abierto')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('textos del resumen: fechas, periodicidad y vencimiento con días o vencido', () => {
    expect(fechaCorta('2026-12-20')).toBe('20/12/2026')
    expect(fechaCorta(null)).toBeNull()
    expect(textoPeriodicidad(1)).toBe('Cada mes')
    expect(textoPeriodicidad(6)).toBe('Cada 6 meses')
    expect(textoPeriodicidad(null)).toBeNull()
    const v = { plan_id: '9001-01-01', estado: 'VENCIDO', prioridad: 'P1', vencimiento: '2026-12-20', dias: -3, ultimo_servicio_vigente: null, periodicidad_aplicada: 12 }
    expect(textoVencimiento(v)).toEqual({ texto: '20/12/2026 · vencido hace 3 días', vencido: true })
    expect(textoVencimiento({ ...v, dias: 0 })).toEqual({ texto: '20/12/2026 · vence hoy', vencido: false })
    expect(textoVencimiento({ ...v, dias: 1 })).toEqual({ texto: '20/12/2026 · queda 1 día', vencido: false })
    expect(textoVencimiento({ ...v, vencimiento: null, dias: null, estado: 'FALTA FECHA' })).toEqual({ texto: 'FALTA FECHA', vencido: false })
  })
})
