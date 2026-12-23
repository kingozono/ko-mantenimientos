// Encargo 2 (PC): lista de Equipos (2.2), ficha del equipo con su historial (2.3) y tablero con entrada al taller (2.4).
// Solo datos ficticios 9001.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEquipoFicha } from '../pruebas/equipoFichaFicticia'
import { hoyEnEspana } from '../lib/fechas'
import { diasFueraDelCliente, todasLasPaginas } from '../lib/fichaEquipo'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { lineasPc } from './Equipos'
import type { FilaEquipo } from '../lib/paneles'
import { abrirHistorial, titulosPasos } from '../pruebas/fichaEquipoPruebas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

function montar(ruta: string, { rol = 'administracion', tablas = tablasEquipoFicha(), errorTabla, capacidad = true, pc = true, fallaEventos = false, fallaFotos = false }:
  { rol?: string; tablas?: Record<string, Record<string, unknown>[]>; errorTabla?: string; capacidad?: boolean; pc?: boolean; fallaEventos?: boolean
    fallaFotos?: boolean } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, tablas, errorTabla, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    // La capacidad de la recepción ampliada responde; el envío de la cola, sin red (la anotación se queda pendiente).
    rpc: async (fn) => (fn === 'fn_capacidad_trabajo_recibir' ? { data: capacidad, error: null, status: 200 } : sinRed) })
  if (fallaEventos || fallaFotos) {
    // Solo falla la tabla de eventos o la de fotos (permiso o red): el resto se lee.
    const falla = fallaEventos ? 'eventos' : 'fotos'
    const from = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => (t === falla ? consultaFalsa([], 'permiso denegado (prueba)') : from(t))
  }
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const contenido = () => document.querySelector('main.contenido') as HTMLElement
const ms = (d: string) => { const [a, m, x] = d.split('-').map(Number); return Date.UTC(a, m - 1, x) }

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Equipos en el PC (2.2)', () => {
  it('columnas nuevas, sin «Las tres preguntas», y los bloques sin identificar del mismo trabajo en una línea', async () => {
    montar('/equipos')
    await screen.findByText('Generador ficticio F')
    expect(contenido()).not.toHaveTextContent(/tres preguntas/i)
    const tabla = screen.getByRole('table')
    expect(within(tabla).getAllByRole('columnheader').map((c) => c.textContent))
      .toEqual(['Equipo', 'Dónde está', 'Desde cuándo', 'Cliente y centro', 'Último movimiento'])
    // Trabajo 12: tres bloques (2 + 3 en el taller y 1 recogido) → una sola línea de 6.
    const bloques = screen.getByText('6 equipos sin identificar').closest('tr') as HTMLElement
    expect(bloques).toHaveTextContent('3 bloques del mismo trabajo, sumados')
    expect(bloques).toHaveTextContent('1 recogido, de camino al taller · 5 en el taller')
    expect(screen.queryAllByText(/^\d+ equipos? sin identificar$/)).toHaveLength(1)
    // Cada equipo lleva a su ficha; el trabajo, a la suya, con su código y su tipo (del catálogo).
    const f = screen.getByRole('link', { name: 'Generador ficticio F' })
    expect(f).toHaveAttribute('href', '/equipos/907')
    const fila = f.closest('tr') as HTMLElement
    expect(within(fila).getByRole('link', { name: 'T-00013' })).toHaveAttribute('href', '/trabajos/13')
    expect(fila).toHaveTextContent('Mantenimiento')
    expect(fila).toHaveTextContent('Recogido en el cliente')
    // Lo del plan (vencimiento, prioridad) ya no va en la línea.
    expect(fila).not.toHaveTextContent('20/06/2027')
  })

  it('R6: el filtro de tipo sale del catálogo, no de una lista escrita en la pantalla', async () => {
    const tablas = tablasEquipoFicha()
    tablas.trabajo_tipos = [{ tipo_valor: 'MANTENIMIENTO', nombre: 'Mantenimiento' }, { tipo_valor: 'FAB', nombre: 'Fabricación (catálogo)' }]
    montar('/equipos', { tablas })
    await screen.findByText('Generador ficticio F')
    const tipo = screen.getByRole('combobox', { name: 'Trabajo' })
    await waitFor(() => expect(within(tipo).getByRole('option', { name: 'Fabricación (catálogo)' })).toBeInTheDocument())
  })

  it('si no se pueden leer los intercambios y sustituciones, se dice', async () => {
    montar('/equipos', { fallaEventos: true })
    expect(await screen.findByText(/No se han podido leer los intercambios y sustituciones/)).toBeInTheDocument()
  })

  it('el móvil sigue con su lista de siempre', async () => {
    montar('/equipos', { pc: false })
    expect(await screen.findByText(/Las tres preguntas/i)).toBeInTheDocument()
    expect((await screen.findAllByRole('columnheader')).map((c) => c.textContent)).toContain('Qué queda')
  })

  it('lineasPc suma solo los bloques del mismo trabajo visible y respeta el orden', () => {
    const f = (x: Partial<FilaEquipo>) => ({ equipo_id: null, fila_id: 1, cantidad: 1, trabajo_id: 1, trabajo_visible: true, ...x }) as FilaEquipo
    const l = lineasPc([f({ fila_id: 1, cantidad: 2 }), f({ equipo_id: 5, fila_id: null }), f({ fila_id: 2, cantidad: 3 }), f({ fila_id: 3, trabajo_id: 2 }),
      f({ fila_id: 4, trabajo_id: null, trabajo_visible: false })])
    expect(l.map((x) => [x.clave, x.cantidad])).toEqual([['b1', 5], ['e5', 1], ['b2', 1], ['f4', 1]])
  })
})

describe('Ficha del equipo (2.3)', () => {
  it('cuentas, días fuera, plan, sustituciones e historial de trabajos del más nuevo al más viejo (diseño del 23/12)', async () => {
    montar('/equipos/907')
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(contenido()).toHaveTextContent('Nº de serie KO-00007')
    const resumen = screen.getByRole('group', { name: 'Resumen del equipo' })
    // T-00002 (reparación, 02/03 → 14/03: 12 días), T-00004 (mantenimiento, 05/06 → 14/06: 9) y T-00013 (recogido el 19/12, sigue fuera).
    const dias = 12 + 9 + Math.round((ms(hoyEnEspana()) - ms('2026-12-19')) / 86400000)
    expect(resumen).toHaveTextContent('2Mantenimientos')
    expect(resumen).toHaveTextContent('1Reparación')
    expect(resumen).toHaveTextContent(`${dias}Días fuera del cliente`)
    expect(resumen).toHaveTextContent('1Vez sustituido')
    // Sustituciones: solo lo que hay (no sale «Ha sustituido a» vacío).
    const sust = screen.getByRole('region', { name: 'Sustituciones' })
    expect(within(sust).getByRole('link', { name: 'Generador ficticio S · nº KO-00021' })).toHaveAttribute('href', '/equipos/921')
    expect(sust).not.toHaveTextContent('Ha sustituido a')
    // El plan va en el primer bloque (ya no hay «Próximo mantenimiento» suelto).
    const plan = screen.getByRole('group', { name: 'Plan' })
    expect(within(plan).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(plan).toHaveTextContent('Vence el 20/06/2027 · AL DÍA')
    expect(plan).toHaveTextContent('quedan 180 días')
    expect(screen.queryByRole('heading', { name: 'Próximo mantenimiento' })).toBeNull()
    // Acción principal según dónde está: recogido de un trabajo de taller → dar entrada (en la pantalla del trabajo).
    expect(screen.getByRole('link', { name: 'Dar entrada al taller' })).toHaveAttribute('href', '/trabajos/13/recogida')
    expect(screen.getByRole('link', { name: 'Ver último trabajo T-00013' })).toHaveAttribute('href', '/trabajos/13')
    const historial = await abrirHistorial()
    const titulos = titulosPasos(historial)
    expect(titulos[0]).toBe('Recogido en el cliente')
    expect(titulos.at(-1)).toBe('Alta del equipo')
    expect(titulos).toContain('Retirado por avería, a reparación')
    expect(titulos).toContain('Entregado al cliente')
    expect(historial).toHaveTextContent('anotado por Técnico A ficticio')
    expect(historial).toHaveTextContent('Importado del histórico')
    expect(contenido()).not.toHaveTextContent(/\b(null|undefined|NaN)\b/)
  })

  it('una recogida o entrega del trabajo que no incluye su fila no sale en su historial', async () => {
    const tablas = tablasEquipoFicha()
    tablas.eventos.push({ id: 50, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '13', datos: { fecha: '2026-12-20', seleccion: [{ fila: 999, cantidad: 1 }] },
      autor: null, ocurrido_en: '2026-12-20T09:00:00Z', registrado_en: '2026-12-20T09:00:00Z' })
    montar('/equipos/907', { tablas })
    const historial = await abrirHistorial()
    expect(within(historial).queryByText('20/12/2026')).toBeNull()
  })

  it('si una lectura del historial falla, la ficha sale con lo demás y lo dice', async () => {
    montar('/equipos/907', { fallaEventos: true })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha podido leer todo')
    expect(screen.getByRole('alert')).toHaveTextContent('permiso denegado (prueba)')
  })

  it('si el equipo no se puede leer, se dice (no una ficha vacía); si no existe, también', async () => {
    montar('/equipos/907', { errorTabla: 'equipos' })
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido leer el equipo')
    cleanup()
    montar('/equipos/12345')
    expect(await screen.findByRole('heading', { name: 'Equipo no encontrado' })).toBeInTheDocument()
  })

  it('ficha única (23/12): el técnico la consulta, sin editar, sin baja y sin enlaces a pantallas de la oficina', async () => {
    montar('/equipos/907', { rol: 'tecnico', pc: false })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Solo para la oficina' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Editar datos|Ver datos|Dar de baja/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Ver trabajo|Dar entrada al taller|Abrir en Planes SAT/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Datos y configuración' })).toBeNull()
    const historial = await abrirHistorial()
    expect(within(historial).queryAllByRole('link', { name: /T-000/ })).toHaveLength(0)
    expect(historial).toHaveTextContent('T-00013')
  })

  it('días fuera: intervalos físicos, cerrados con la entrega de cualquier trabajo y sin contar dos veces los solapados', () => {
    const rec = (trabajo: number, fecha: string) => ({ tipo: 'trabajo_recoger', registro_id: String(trabajo), datos: { fecha }, ocurrido_en: `${fecha}T09:00:00Z` })
    // Mantenimiento (1) y reparación (2) a la vez sobre el mismo equipo: la reparación lo entrega el 20/11; la fila del
    // mantenimiento se queda en TERMINADO. Luego otra estancia, del 01/12 al 04/12 (trabajo 3).
    const filas = [
      { id: 11, trabajo_id: 1, situacion: 'TERMINADO', entregado_en: null, donde_se_hace: 'TALLER' },
      { id: 12, trabajo_id: 2, situacion: 'ENTREGADO', entregado_en: '2026-11-20', donde_se_hace: 'TALLER' },
      { id: 13, trabajo_id: 3, situacion: 'ENTREGADO', entregado_en: '2026-12-04', donde_se_hace: 'TALLER' },
    ]
    const eventos = [rec(1, '2026-11-01'), rec(2, '2026-11-05'), rec(3, '2026-12-01')]
    // 01/11 → 20/11 (19 días, una vez aunque las dos filas se solapen) + 01/12 → 04/12 (3). La fila en TERMINADO no sigue sumando.
    expect(diasFueraDelCliente(filas, eventos, '2026-12-21')).toEqual({ dias: 22, sinFecha: 0 })
    // Sigue fuera (sin entrega posterior): hasta hoy, una sola vez aunque haya dos filas.
    expect(diasFueraDelCliente([
      { id: 21, trabajo_id: 4, situacion: 'EN_TALLER', entregado_en: null, donde_se_hace: 'TALLER' },
      { id: 22, trabajo_id: 5, situacion: 'RECOGIDO', entregado_en: null, donde_se_hace: 'TALLER' },
    ], [rec(4, '2026-12-10'), rec(5, '2026-12-15')], '2026-12-21')).toEqual({ dias: 11, sinFecha: 0 })
    // Sin fecha de salida: no se cuenta y se dice.
    expect(diasFueraDelCliente([{ id: 31, trabajo_id: 6, situacion: 'EN_TALLER', entregado_en: null, donde_se_hace: 'TALLER' }], [], '2026-12-21'))
      .toEqual({ dias: 0, sinFecha: 1 })
  })

  it('lee de 1000 en 1000 hasta el final', async () => {
    const filas = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1 }))
    const r = await todasLasPaginas<{ id: number }>(() => consultaFalsa(filas) as never)
    expect(r).toHaveLength(2345)
    await expect(todasLasPaginas(() => consultaFalsa([], 'fallo') as never)).rejects.toThrow('fallo')
  })
})

describe('Tablero de Equipos (2.4)', () => {
  it('tarjetas encabezadas por el trabajo, plan debajo, y enlace a la Agenda', async () => {
    montar('/equipos?vista=tablero')
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    const t14 = within(g).getByRole('link', { name: 'T-00014' }).closest('li') as HTMLElement
    expect(t14).toHaveTextContent('T-00014 · Reparación')
    expect(t14).toHaveTextContent('Sin plan de mantenimiento')
    const t13 = within(g).getByRole('link', { name: 'T-00013' }).closest('li') as HTMLElement
    expect(within(t13).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(screen.getByRole('link', { name: 'Ver qué vence en Planes SAT' })).toHaveAttribute('href', '/vencimientos')
  })

  it('«Dar entrada en el taller» anota trabajo_recibir por cada fila de camino del trabajo, por la cola, y no se repite', async () => {
    const { almacen } = montar('/equipos?vista=tablero')
    const u = userEvent.setup()
    const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
    const boton = await within(camino).findByRole('button', { name: 'Dar entrada en el taller T-00012' })
    // Solo en «Recogido, de camino».
    expect(screen.getAllByRole('button', { name: /^Dar entrada en el taller T-/ }).every((b) => camino.contains(b))).toBe(true)
    await u.click(boton)
    const form = within(camino).getByRole('form', { name: 'Dar entrada en el taller T-00012' })
    expect(within(form).getByRole('button', { name: 'Confirmar la entrada' })).toBeDisabled()
    await u.click(within(form).getByLabelText('Mensajería del cliente'))
    await u.click(within(form).getByRole('button', { name: 'Confirmar la entrada' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args])).toEqual([
      ['trabajo_recibir', { trabajo_id: 12, trabajo_equipo_id: 72, cantidad: null, origen_entrada: 'MENSAJERIA_CLIENTE', notas: null }],
    ]))
    expect(await within(camino).findByText(/Entrada en el taller anotada/)).toBeInTheDocument()
    expect(within(camino).queryByRole('button', { name: 'Dar entrada en el taller T-00012' })).toBeNull()
  })

  it('«Lo trae el técnico»: se ofrece entre las procedencias y la anotación lleva origen TECNICO, sin más datos', async () => {
    const { almacen } = montar('/equipos?vista=tablero')
    const u = userEvent.setup()
    const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
    await u.click(await within(camino).findByRole('button', { name: 'Dar entrada en el taller T-00012' }))
    const form = within(camino).getByRole('form', { name: 'Dar entrada en el taller T-00012' })
    // Las de siempre, en el mismo orden, y «Lo trae el técnico» antes de «Otro» (mismo texto que el historial «Recibidos»).
    expect(within(form).getAllByRole('radio').map((r) => r.closest('label')!.textContent!.trim())).toEqual([
      'Lo entrega el cliente en persona', 'Mensajería del cliente', 'Recogida pedida a nuestra agencia', 'Lo trae el técnico', 'Otro',
    ])
    await u.click(within(form).getByLabelText('Lo trae el técnico'))
    // No exige nota (solo «Otro» la exige).
    expect(within(form).getByText('Notas (opcional)')).toBeInTheDocument()
    await u.type(within(form).getByRole('textbox'), ' Vino en la furgoneta ')
    await u.click(within(form).getByRole('button', { name: 'Confirmar la entrada' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args])).toEqual([
      ['trabajo_recibir', { trabajo_id: 12, trabajo_equipo_id: 72, cantidad: null, origen_entrada: 'TECNICO', notas: 'Vino en la furgoneta' }],
    ]))
    expect(await within(camino).findByText(/Entrada en el taller anotada/)).toBeInTheDocument()
  })

  it('las demás procedencias no cambian: cada una anota su propio origen; «Otro» sigue pidiendo nota', async () => {
    const casos: [string, string][] = [['Lo entrega el cliente en persona', 'CLIENTE_EN_PERSONA'], ['Recogida pedida a nuestra agencia', 'RECOGIDA_AGENCIA'], ['Otro', 'OTRO']]
    for (const [texto, valor] of casos) {
      const { almacen } = montar('/equipos?vista=tablero')
      const u = userEvent.setup()
      const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
      await u.click(await within(camino).findByRole('button', { name: 'Dar entrada en el taller T-00012' }))
      const form = within(camino).getByRole('form', { name: 'Dar entrada en el taller T-00012' })
      await u.click(within(form).getByLabelText(texto))
      if (valor === 'OTRO') {
        expect(within(form).getByRole('button', { name: 'Confirmar la entrada' })).toBeDisabled()
        await u.type(within(form).getByRole('textbox'), 'Nota ficticia')
      }
      await u.click(within(form).getByRole('button', { name: 'Confirmar la entrada' }))
      await waitFor(async () => expect((await almacen.todas()).map((a) => a.args)).toEqual([
        { trabajo_id: 12, trabajo_equipo_id: 72, cantidad: null, origen_entrada: valor, notas: valor === 'OTRO' ? 'Nota ficticia' : null },
      ]))
      cleanup()
    }
  })

  it('con una búsqueda que deja 1 de 2 equipos del trabajo, solo se recibe el que se ve y se confirma', async () => {
    const tablas = tablasEquipoFicha()
    // Trabajo 13 con dos equipos de camino: 907 (KO-00007) y 908.
    tablas.v_equipos_situacion.push({ ...tablas.v_equipos_situacion[0], equipo_id: 908, modelo: 'Generador ficticio G', numero_serie: 'FIC-908' })
    tablas.trabajo_equipos.push({ id: 504, trabajo_id: 13, equipo_id: 908, cantidad: 1, situacion: 'RECOGIDO', terminado_en: null, entregado_en: null, anulado: false })
    const { almacen } = montar('/equipos?vista=tablero&buscar=KO-00007', { tablas })
    const u = userEvent.setup()
    const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
    await u.click(await within(camino).findByRole('button', { name: 'Dar entrada en el taller T-00013' }))
    const form = within(camino).getByRole('form', { name: 'Dar entrada en el taller T-00013' })
    expect(form).toHaveTextContent('Entra este equipo:')
    expect(form).toHaveTextContent('Generador ficticio F · nº KO-00007')
    expect(form).not.toHaveTextContent('FIC-908')
    await u.click(within(form).getByLabelText('Mensajería del cliente'))
    await u.click(within(form).getByRole('button', { name: 'Confirmar la entrada' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.args.trabajo_equipo_id)).toEqual([503]))
  })

  it('si la base no admite la recepción ampliada, lleva a la pantalla del trabajo', async () => {
    montar('/equipos?vista=tablero', { capacidad: false })
    const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
    expect(await within(camino).findByRole('link', { name: 'Dar entrada en el taller T-00012' })).toHaveAttribute('href', '/trabajos/12/recogida')
  })

  // 21/12: lo que llega al taller se recibe con el móvil en la mano: el tablero del móvil también ofrece la entrada.
  it('en el móvil, el tablero también ofrece «Dar entrada en el taller» y anota lo mismo, por la cola', async () => {
    const { almacen } = montar('/equipos?vista=tablero', { pc: false })
    const u = userEvent.setup()
    const camino = await screen.findByRole('region', { name: 'Recogido, de camino' })
    await u.click(await within(camino).findByRole('button', { name: 'Dar entrada en el taller T-00012' }))
    const form = within(camino).getByRole('form', { name: 'Dar entrada en el taller T-00012' })
    await u.click(within(form).getByLabelText('Mensajería del cliente'))
    await u.click(within(form).getByRole('button', { name: 'Confirmar la entrada' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args])).toEqual([
      ['trabajo_recibir', { trabajo_id: 12, trabajo_equipo_id: 72, cantidad: null, origen_entrada: 'MENSAJERIA_CLIENTE', notas: null }],
    ]))
  })

  // 21/12: los 2 equipos sin identificar de un trabajo de taller llegan por mensajería sin que nadie los recogiera: siguen «En el
  // cliente». Su tarjeta lleva a la pantalla del trabajo, que pide cuántos llegan del bloque.
  it.each([true, false])('pc=%s · «En el cliente» de un trabajo de taller: «¿Ha llegado al taller? Dar entrada» lleva a la Recogida', async (pc) => {
    const tablas = tablasEquipoFicha()
    tablas.v_equipos_situacion.push({ ...tablas.v_equipos_situacion[0], equipo_id: null, modelo: null, numero_serie: null, fila_id: 80, cantidad: 2,
      situacion: 'EN_CLIENTE', trabajo_id: 9016, trabajo_tipo: 'REPARACION', plan_id: '9001-02-01' })
    tablas.v_equipos_situacion.push({ ...tablas.v_equipos_situacion[0], equipo_id: null, modelo: null, numero_serie: null, fila_id: 81, cantidad: 1,
      situacion: 'EN_CLIENTE', trabajo_id: 17, donde_se_hace: 'CENTRO', plan_id: '9001-02-02' })
    montar('/equipos?vista=tablero', { tablas, pc })
    const cliente = await screen.findByRole('region', { name: 'En el cliente' })
    expect(within(cliente).getByRole('link', { name: 'Ha llegado al taller: dar entrada T-09016' })).toHaveAttribute('href', '/trabajos/9016/recogida')
    // Un trabajo del centro del cliente no se recibe en el taller.
    expect(within(cliente).queryByRole('link', { name: /dar entrada T-00017/ })).toBeNull()
  })
})

// 21/12: la ficha del equipo enseña sus fotos (etiqueta, entorno y estado) con el lector que ya usa Datos → Equipos.
describe('Ficha del equipo · Fotos', () => {
  const U = '00000000-0000-4000-8000-0000000000'
  const foto = (id: number, tabla: string, registro: number, creado: string, estado = 'ENVIADA') => ({
    id, tabla, registro_id: registro, creado_en: creado, estado_envio: estado, ruta_storage: `${tabla}/${registro}/${U}${String(id).padStart(2, '0')}.jpg`,
  })

  it('sección «Fotos» con las del equipo y sus intervenciones, la más reciente primero; se ven en la ficha', async () => {
    const tablas = tablasEquipoFicha()
    tablas.fotos = [
      foto(1, 'trabajo_equipos', 503, '2026-12-19T16:00:00Z'),   // al dar entrada en el trabajo 13
      foto(2, 'equipos', 907, '2026-12-10T09:00:00Z'),           // desde la ficha
      foto(3, 'trabajo_equipos', 72, '2026-12-20T09:00:00Z'),    // otra fila (bloque sin identificar de otro trabajo): fuera
      foto(4, 'trabajo_equipos', 503, '2026-12-20T10:00:00Z', 'PENDIENTE'),   // aún no enviada: fuera
    ]
    montar('/equipos/907', { tablas })
    // Ficha única (23/12): «Fotos del equipo», una sola vez, con las de la ficha y las de sus trabajos.
    const seccion = await screen.findByRole('region', { name: 'Fotos del equipo' })
    expect(within(seccion).getByRole('heading', { name: 'Fotos del equipo' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { name: /^Fotos/ })).toHaveLength(1)
    const lista = await within(seccion).findByRole('list', { name: 'Fotos del equipo' })
    const filas = within(lista).getAllByRole('listitem')
    expect(filas).toHaveLength(2)
    expect(filas[0]).toHaveTextContent('trabajo 13')
    expect(filas[0]).toHaveTextContent('Última foto')
    expect(filas[1]).toHaveTextContent('desde la ficha')
    await userEvent.click(within(filas[0]).getByRole('button', { name: 'Ver foto' }))
    expect(await within(lista).findByRole('img', { name: /^Foto del equipo del/ }))
      .toHaveAttribute('src', `https://firmado.invalid/fotos/trabajo_equipos/503/${U}01.jpg`)
  })

  it('sin fotos lo dice; si no se pueden leer, también (no se pinta como vacío)', async () => {
    montar('/equipos/907')
    const seccion = await screen.findByRole('region', { name: 'Fotos del equipo' })
    expect(await within(seccion).findByText('Sin fotos enviadas de este equipo.')).toBeInTheDocument()
    cleanup()
    montar('/equipos/907', { fallaFotos: true })
    const otra = await screen.findByRole('region', { name: 'Fotos del equipo' })
    expect(await within(otra).findByRole('alert')).toBeInTheDocument()
    expect(within(otra).queryByText('Sin fotos enviadas de este equipo.')).toBeNull()
  })
})
