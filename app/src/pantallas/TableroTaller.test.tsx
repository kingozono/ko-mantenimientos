// Tablero del taller (vista de Equipos). Datos ficticios 9001-xx-xx.
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { columnaDe, tarjetas } from './TableroTaller'
import { LOTE, cuandoRelativo, diaCorto, diaValido, leerFechasTablero, trabajoDeParada, type TrabajoTablero } from '../lib/fechasTrabajo'
import type { FilaEquipo } from '../lib/paneles'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
function montar(ruta: string, rol = 'oficina', extra: Record<string, unknown[]> = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, ...extra },
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
const columna = (n: string) => screen.getByRole('region', { name: n })

describe('columnaDe', () => {
  it('cada situación va a su columna; el terminado en el centro y lo entregado no salen', () => {
    expect(columnaDe({ situacion: 'EN_CLIENTE', donde_se_hace: 'TALLER' })).toBe('previsto')
    expect(columnaDe({ situacion: 'RECOGIDO', donde_se_hace: 'TALLER' })).toBe('camino')
    expect(columnaDe({ situacion: 'EN_TALLER', donde_se_hace: 'TALLER' })).toBe('taller')
    expect(columnaDe({ situacion: 'PARCIAL', donde_se_hace: 'TALLER' })).toBe('taller')
    expect(columnaDe({ situacion: 'TERMINADO', donde_se_hace: 'TALLER' })).toBe('entregar')
    expect(columnaDe({ situacion: 'TERMINADO', donde_se_hace: 'CENTRO' })).toBeNull()
    expect(columnaDe({ situacion: 'ENTREGADO', donde_se_hace: 'TALLER' })).toBeNull()
  })
  it('un trabajo con equipos en dos situaciones sale en las dos columnas, sumando cantidades', () => {
    const f = (situacion: string, cantidad: number, dias: number) => ({ situacion, cantidad, dias_en_situacion: dias, trabajo_id: 7, trabajo_visible: true,
      trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro: null, poblacion: null, zona_codigo: null }) as unknown as FilaEquipo
    const t = tarjetas([f('EN_TALLER', 2, 1), f('PARCIAL', 1, 4), f('TERMINADO', 3, 0)])
    expect(t.map((x) => [x.columna, x.equipos, x.dias])).toEqual([['taller', 3, 4], ['entregar', 3, 0]])
  })
  it('cada tarjeta guarda el día del último equipo terminado y desde cuándo están así (día de España)', () => {
    const f = (situacion: string, extra: Record<string, unknown>) => ({ situacion, cantidad: 1, dias_en_situacion: 0, trabajo_id: 7, trabajo_visible: true,
      trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', plan_id: '9001-01-01', cliente: 'Cliente ficticio', centro: null, poblacion: null, zona_codigo: null,
      terminado_en: null, situacion_desde: null, ...extra }) as unknown as FilaEquipo
    const t = tarjetas([
      f('TERMINADO', { terminado_en: '2026-11-25' }), f('TERMINADO', { terminado_en: '2026-11-27' }), f('TERMINADO', {}),
      // 23:30 UTC del 28 ya es día 29 en España.
      f('RECOGIDO', { situacion_desde: '2026-11-28T23:30:00Z' }),
    ])
    expect(t.find((x) => x.columna === 'entregar')).toMatchObject({ terminado: '2026-11-27', equipos: 3 })
    expect(t.find((x) => x.columna === 'camino')).toMatchObject({ desde: '2026-11-29', terminado: null })
  })
})

describe('Equipos · Tablero', () => {
  it('por defecto es la lista; «Tablero» enseña las columnas con sus trabajos', async () => {
    montar('/equipos')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    expect(screen.queryByRole('group', { name: 'Tablero del taller' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tablero' }))
    expect(await screen.findByRole('group', { name: 'Tablero del taller' })).toBeInTheDocument()
    expect(columna('Recogido, de camino')).toHaveTextContent('9001-01-01')            // el recogido (B, reparación 82)
    expect(columna('Recogido, de camino')).toHaveTextContent('Reparación')
    expect(columna('En el taller, listos para entregar')).toHaveTextContent('1 equipo')   // A terminado en el taller
    expect(within(columna('En el taller, sin terminar')).getAllByRole('listitem').length).toBeGreaterThan(0)
  })

  it('la vista viaja en la dirección y las cabeceras cuentan', async () => {
    montar('/equipos?vista=tablero')
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(within(g).getByRole('heading', { name: /En el cliente/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tablero' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('el filtro de zona ofrece las zonas de los trabajos en marcha', async () => {
    montar('/equipos?vista=tablero')
    await screen.findByRole('group', { name: 'Tablero del taller' })
    const zonas = within(screen.getByLabelText('Zona')).getAllByRole('option').map((o) => o.getAttribute('value')).filter(Boolean)
    expect(zonas.length).toBeGreaterThan(0)
  })
})

describe('Fechas de los trabajos (lib/fechasTrabajo)', () => {
  it('diaCorto y cuandoRelativo', () => {
    expect(diaCorto('2026-12-14', '2026-12-14')).toBe('14/12')
    expect(diaCorto('2027-01-02', '2026-12-14')).toBe('02/01/2027')
    expect(['2026-12-14', '2026-12-13', '2026-12-15', '2026-12-10', '2026-12-17'].map((d) => cuandoRelativo(d, '2026-12-14')))
      .toEqual(['hoy', 'ayer', 'mañana', 'hace 4 días', 'en 3 días'])
  })

  const T = (trabajo_id: number, plan_id: string | null, porRecoger = true, porEntregar = true): TrabajoTablero => ({ trabajo_id, plan_id, porRecoger, porEntregar })

  it('una parada es del trabajo que lleva anotado; sin anotar, solo del único trabajo en marcha de su plan que tenga algo que recoger o entregar', () => {
    const enMarcha = new Set([81, 82, 90, 92])
    const porPlan = new Map([['9001-01-01', [T(81, '9001-01-01'), T(82, '9001-01-01')]], ['9001-02-01', [T(90, '9001-02-01')]],
      ['9001-04-01', [T(92, '9001-04-01', false, true)]]])
    expect(trabajoDeParada({ trabajo_id: 82, plan_id: '9001-01-01' }, 'ENTREGA', porPlan, enMarcha)).toBe(82)
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-02-01' }, 'RECOGIDA', porPlan, enMarcha)).toBe(90)
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-01-01' }, 'ENTREGA', porPlan, enMarcha)).toBe('duda')     // dos trabajos del plan
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-04-01' }, 'ENTREGA', porPlan, enMarcha)).toBe(92)
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-04-01' }, 'RECOGIDA', porPlan, enMarcha)).toBe('duda')    // el único no tiene nada por recoger
    expect(trabajoDeParada({ trabajo_id: 5, plan_id: '9001-01-01' }, 'ENTREGA', porPlan, enMarcha)).toBeNull()          // de un trabajo que no está en el tablero
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-09-01' }, 'ENTREGA', porPlan, enMarcha)).toBeNull()       // plan sin trabajos en el tablero
    expect(trabajoDeParada({ trabajo_id: null, plan_id: null }, 'ENTREGA', porPlan, enMarcha)).toBeNull()
  })

  it('diaValido: día de España de fechas e instantes; lo que no es una fecha da null y nunca lanza', () => {
    expect(diaValido('2026-12-14')).toBe('2026-12-14')
    expect(diaValido('2026-12-10T23:30:00Z')).toBe('2026-12-11')
    for (const malo of [null, undefined, '', 'ayer', '2026-13-40', '2026-02-31', '2026-12-14Tmal', 20261214, {}]) expect(diaValido(malo)).toBeNull()
  })

  const TABLAS = {
    salidas: [
      { id: 1, fecha: '2026-12-16', estado: 'PREPARADA' }, { id: 2, fecha: '2026-12-18', estado: 'CONFIRMADA' },
      { id: 3, fecha: '2026-12-01', estado: 'CERRADA' }, { id: 4, fecha: '2026-12-15', estado: 'ANULADA' },
    ],
    paradas: [
      { id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: 81, accion: 'ENTREGA', confirmacion: 'PENDIENTE' },
      { id: 2, salida_id: 2, plan_id: '9001-01-01', trabajo_id: 81, accion: 'ENTREGA', confirmacion: 'CONFIRMADA' },   // más tarde: gana la del 16
      { id: 3, salida_id: 1, plan_id: '9001-02-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE' },  // por plan, un solo trabajo
      { id: 4, salida_id: 1, plan_id: '9001-03-01', trabajo_id: 91, accion: 'ENTREGA', confirmacion: 'APLAZADA' },     // aplazada: no cuenta
      { id: 5, salida_id: 2, plan_id: '9001-03-01', trabajo_id: 91, accion: 'ENTREGA', confirmacion: 'PENDIENTE', cancelada_en: '2026-12-14T09:00:00Z' },
      { id: 6, salida_id: 3, plan_id: '9001-03-01', trabajo_id: 91, accion: 'ENTREGA', confirmacion: 'CONFIRMADA' },   // salida cerrada
      { id: 7, salida_id: 4, plan_id: '9001-03-01', trabajo_id: 91, accion: 'ENTREGA', confirmacion: 'CONFIRMADA' },   // salida anulada
    ],
    eventos: [
      { id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-12-09T10:00:00Z' },
      { id: 2, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-12-10T23:30:00Z' },    // día 11 en España
      { id: 3, tipo: 'trabajo_entregar', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-12-12T10:00:00Z' },   // no es recogida
      { id: 4, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '500', ocurrido_en: '2026-12-12T10:00:00Z' },   // otro trabajo
    ],
  }
  const TRABAJOS = [T(81, '9001-01-01'), T(90, '9001-02-01'), T(91, '9001-03-01')]

  it('previstas de las salidas activas (la más próxima) y última recogida; aplazadas, canceladas, cerradas y anuladas no cuentan', async () => {
    const { cliente } = clienteFalso({ sesionInicial: true, tablas: TABLAS })
    const r = await leerFechasTablero(cliente, TRABAJOS)
    expect(r.previstas).toBe(true)
    expect(r.porTrabajo.get(81)).toEqual({ recogido: '2026-12-11', entregaPrevista: '2026-12-16' })
    expect(r.porTrabajo.get(90)).toEqual({ recogidaPrevista: '2026-12-16' })
    expect(r.porTrabajo.get(91)).toBeUndefined()
  })

  it('si las salidas no se pueden leer, no hay previstas (ni «sin salida»); solo lecturas', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: TABLAS, errorTabla: 'permiso denegado' })
    const r = await leerFechasTablero(f.cliente, TRABAJOS)
    const nada = { previstas: false, porTrabajo: new Map(), sinAsignar: { recogida: new Set(), entrega: new Set() } }
    expect(r).toEqual(nada)
    expect(f.rpc).not.toHaveBeenCalled()
    expect(await leerFechasTablero(f.cliente, [])).toEqual(nada)
  })

  it('parada sin trabajo anotado y dos trabajos del mismo plan: no se asigna y los dos quedan como «no se sabe» para esa acción', async () => {
    const tablas = { salidas: [{ id: 1, fecha: '2026-12-16', estado: 'PREPARADA' }],
      paradas: [{ id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'ENTREGA', confirmacion: 'PENDIENTE' }], eventos: [] }
    const r = await leerFechasTablero(clienteFalso({ sesionInicial: true, tablas }).cliente, [T(81, '9001-01-01'), T(82, '9001-01-01'), T(90, '9001-02-01')])
    expect(r.previstas).toBe(true)
    expect(r.porTrabajo.size).toBe(0)
    expect([...r.sinAsignar.entrega].sort()).toEqual([81, 82])
    expect(r.sinAsignar.recogida.size).toBe(0)
  })

  it('fechas no válidas en la base: se ignoran sin romper la lectura', async () => {
    const tablas = {
      salidas: [{ id: 1, fecha: 'mal', estado: 'PREPARADA' }, { id: 2, fecha: '2026-12-18', estado: 'CONFIRMADA' }],
      paradas: [{ id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: 81, accion: 'ENTREGA', confirmacion: 'PENDIENTE' },
        { id: 2, salida_id: 2, plan_id: '9001-02-01', trabajo_id: 90, accion: 'RECOGIDA', confirmacion: 'PENDIENTE' }],
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: 'no es una fecha' },
        { id: 2, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: null }],
    }
    const r = await leerFechasTablero(clienteFalso({ sesionInicial: true, tablas }).cliente, TRABAJOS)
    expect(r.previstas).toBe(true)
    expect(r.porTrabajo.get(81)).toBeUndefined()
    expect(r.porTrabajo.get(90)).toEqual({ recogidaPrevista: '2026-12-18' })
  })

  it('muchos trabajos y muchas salidas: las consultas van por lotes, ningún `in` pasa del límite', async () => {
    const n = LOTE * 2 + 5
    const tablas = {
      salidas: Array.from({ length: n }, (_, i) => ({ id: i + 1, fecha: '2026-12-16', estado: 'PREPARADA' })),
      paradas: [{ id: 1, salida_id: n, plan_id: '9001-01-01', trabajo_id: n, accion: 'ENTREGA', confirmacion: 'PENDIENTE' }],
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: String(n), ocurrido_en: '2026-12-09T10:00:00Z' }],
    }
    const f = clienteFalso({ sesionInicial: true, tablas })
    const tamanos: Record<string, number[]> = {}
    const original = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (tabla: string) => {
      const q = original(tabla) as unknown as { in: (c: string, v: unknown[]) => unknown }
      const en = q.in.bind(q)
      q.in = (c: string, v: unknown[]) => { (tamanos[`${tabla}.${c}`] ??= []).push(v.length); return en(c, v) }
      return q
    }
    const r = await leerFechasTablero(f.cliente, Array.from({ length: n }, (_, i) => T(i + 1, null)))
    expect(tamanos['eventos.registro_id']).toEqual([LOTE, LOTE, 5])
    expect(tamanos['paradas.salida_id']).toEqual([LOTE, LOTE, 5])
    expect(r.porTrabajo.get(n)).toEqual({ recogido: '2026-12-09', entregaPrevista: '2026-12-16' })    // lo del último lote también llega
  })
})

describe('Tablero · fechas en las tarjetas', () => {
  const equipos = () => {
    const t = tablasPaneles()
    const filas = t.v_equipos_situacion as Record<string, unknown>[]
    filas.find((x) => x.equipo_id === 902)!.terminado_en = '2026-11-25'
    return t.v_equipos_situacion
  }
  it('listos para entregar: «Terminado el» y la entrega prevista de su salida; en el taller, «Recogido el»', async () => {
    montar('/equipos?vista=tablero', 'oficina', {
      v_equipos_situacion: equipos(),
      salidas: [{ id: 1, fecha: '2026-12-16', estado: 'PREPARADA' }],
      paradas: [{ id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: 81, accion: 'ENTREGA', confirmacion: 'PENDIENTE' }],
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-11-20T10:00:00Z' }],
    })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    const listos = columna('En el taller, listos para entregar')
    expect(await within(listos).findByText(/Entrega prevista 16\/12/)).toBeInTheDocument()
    expect(listos).toHaveTextContent(/Terminado el 25\/11/)
    expect(listos).not.toHaveTextContent('Sin entrega prevista')
    expect(columna('En el taller, sin terminar')).toHaveTextContent(/Recogido el 20\/11/)
    expect(listos).not.toHaveTextContent('desde hace')
  })

  it('técnico: solo ve sus salidas, así que NO se le dice «Sin entrega prevista» ni «Sin salida prevista»; las fechas que sí ve, sí', async () => {
    const filas = [...equipos(), { ...(equipos()[0] as Record<string, unknown>), equipo_id: 990, numero_serie: 'FIC-990', situacion: 'EN_CLIENTE', trabajo_id: 81 }]
    montar('/equipos?vista=tablero', 'tecnico', { v_equipos_situacion: filas,
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-11-20T10:00:00Z' }] })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna('En el taller, sin terminar')).findByText(/Recogido el 20\/11/)).toBeInTheDocument()   // las fechas ya se han leído
    expect(columna('En el taller, listos para entregar')).toHaveTextContent(/Terminado el 25\/11/)
    expect(g).not.toHaveTextContent('Sin entrega prevista')
    expect(g).not.toHaveTextContent('Sin salida prevista')
  })

  it.each(['oficina', 'administracion'] as const)('%s ve todas las salidas: sin ninguna que lo lleve, «Sin entrega prevista» y «Sin salida prevista»', async (rol) => {
    const filas = [...equipos(), { ...(equipos()[0] as Record<string, unknown>), equipo_id: 990, numero_serie: 'FIC-990', situacion: 'EN_CLIENTE', trabajo_id: 81 }]
    montar('/equipos?vista=tablero', rol, { v_equipos_situacion: filas })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna('En el taller, listos para entregar')).findByText('Sin entrega prevista')).toBeInTheDocument()
    expect(within(columna('En el cliente')).getByText('Sin salida prevista')).toBeInTheDocument()
  })

  it('oficina: con una parada de entrega de ese plan sin trabajo anotado y dos trabajos del plan, no se dice «Sin entrega prevista» de ninguno', async () => {
    // El 81 (mantenimiento) y el 82 (reparación) son del mismo plan 9001-01-01; se termina también un equipo del 82.
    const filas = equipos() as Record<string, unknown>[]
    filas.push({ ...filas[0], equipo_id: 991, numero_serie: 'FIC-991', situacion: 'TERMINADO', terminado_en: '2026-11-26', trabajo_id: 82, trabajo_tipo: 'REPARACION' })
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: filas,
      salidas: [{ id: 1, fecha: '2026-12-16', estado: 'PREPARADA' }],
      paradas: [{ id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'ENTREGA', confirmacion: 'PENDIENTE' }],
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '81', ocurrido_en: '2026-11-20T10:00:00Z' }] })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    await within(columna('En el taller, sin terminar')).findByText(/Recogido el 20\/11/)                                  // las fechas ya se han leído
    const listos = columna('En el taller, listos para entregar')
    expect(within(listos).getAllByRole('listitem')).toHaveLength(2)
    expect(listos).not.toHaveTextContent('Sin entrega prevista')
    expect(listos).not.toHaveTextContent('Entrega prevista')                                                              // tampoco se le pone la fecha a ninguno
  })

  it('sin fecha de lo ya hecho, queda la leyenda de siempre «desde hace N días»; con fecha, no se repite', async () => {
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: equipos(),
      eventos: [{ id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '82', ocurrido_en: '2026-11-27T10:00:00Z' }] })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    await within(columna('Recogido, de camino')).findByText(/Recogido el 27\/11/)
    // El 81 está en el taller sin recogida registrada (lo trajo el cliente): no hay fecha, se dice desde cuándo.
    expect(columna('En el taller, sin terminar')).toHaveTextContent('desde hace 3 días')
    expect(columna('Recogido, de camino')).not.toHaveTextContent('desde hace')
    expect(columna('En el taller, listos para entregar')).not.toHaveTextContent('desde hace')                             // tiene «Terminado el»
  })

  it('fechas no válidas en las filas: el tablero se pinta igual, sin esa fecha', async () => {
    const filas = equipos() as Record<string, unknown>[]
    for (const f of filas) { f.situacion_desde = 'mal'; if (f.equipo_id === 902) f.terminado_en = 'tampoco' }
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: filas })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna('En el taller, listos para entregar')).findByText('Sin entrega prevista')).toBeInTheDocument()
    expect(g).not.toHaveTextContent(/Invalid|NaN|Terminado el/)
  })

  it('sin salida que lo lleve: «Sin entrega prevista»; el recogido de camino dice desde cuándo', async () => {
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: equipos() })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna('En el taller, listos para entregar')).findByText('Sin entrega prevista')).toBeInTheDocument()
    expect(columna('Recogido, de camino')).toHaveTextContent(/Recogido el 28\/11/)   // de la fila (situacion_desde): no hay registro de recogida
  })
})

describe('Tablero · trabajos sin plan (#403)', () => {
  const fila = (extra: Record<string, unknown>) => ({ situacion: 'EN_TALLER', cantidad: 1, dias_en_situacion: 2, trabajo_id: 7, trabajo_visible: true,
    trabajo_tipo: 'REPARACION', donde_se_hace: 'TALLER', plan_id: '9001-01-01', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01',
    poblacion: 'Municipio ficticio', zona_codigo: '99.01', ...extra }) as unknown as FilaEquipo

  it('tarjetas: una fila sin plan no rompe el orden; con los mismos días, los que tienen plan van antes', () => {
    const t = tarjetas([
      fila({ trabajo_id: 95, plan_id: null }), fila({ trabajo_id: 7, plan_id: '9001-02-01' }), fila({ trabajo_id: 8, plan_id: '9001-01-01' }),
      fila({ trabajo_id: 94, plan_id: null }),
    ])
    expect(t.map((x) => [x.trabajo_id, x.plan_id])).toEqual([[8, '9001-01-01'], [7, '9001-02-01'], [94, null], [95, null]])
  })

  it('tarjetas: sin plan, la fila por cantidad viene sin cliente ni centro y la tarjeta toma los del equipo identificado; nada inventado', () => {
    const t = tarjetas([
      fila({ trabajo_id: 95, plan_id: null, cliente: null, centro: null, poblacion: null, zona_codigo: null, cantidad: 2 }),
      fila({ trabajo_id: 95, plan_id: null, cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02', zona_codigo: '99.02' }),
      fila({ trabajo_id: 96, plan_id: null, cliente: null, centro: null, poblacion: null, zona_codigo: null, cantidad: 4 }),
    ])
    expect(t.find((x) => x.trabajo_id === 95)).toMatchObject({ plan_id: null, cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02', zona: '99.02', equipos: 3 })
    expect(t.find((x) => x.trabajo_id === 96)).toMatchObject({ plan_id: null, cliente: null, centro: null, zona: null, equipos: 4 })
  })

  it('tarjetas: con plan, igual que antes (sin regresión)', () => {
    const t = tarjetas([fila({}), fila({ situacion: 'TERMINADO', cantidad: 3, dias_en_situacion: 0 })])
    expect(t.map((x) => [x.columna, x.plan_id, x.cliente, x.equipos])).toEqual([
      ['taller', '9001-01-01', 'Cliente ficticio 9001', 1], ['entregar', '9001-01-01', 'Cliente ficticio 9001', 3]])
  })

  const sinPlan = () => {
    const t = tablasPaneles()
    const base = (t.v_equipos_situacion as Record<string, unknown>[])[0]
    // Reparación 95 sin plan: un equipo identificado (con su centro, por custodia) y una fila por cantidad sin centro.
    const extra = { trabajo_id: 95, trabajo_tipo: 'REPARACION', plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null }
    return [...(t.v_equipos_situacion as Record<string, unknown>[]),
      { ...base, ...extra, equipo_id: 950, numero_serie: 'FIC-950', situacion: 'TERMINADO', cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02' },
      { ...base, ...extra, equipo_id: null, fila_id: 951, modelo: null, numero_serie: null, situacion: 'EN_TALLER', cantidad: 2,
        cliente: null, cliente_codigo: null, centro: null, centro_id: null, centro_numero: null, poblacion: null, zona_codigo: null }]
  }

  it.each(['oficina', 'tecnico'] as const)('%s: el tablero se pinta con «Sin plan de mantenimiento», sin enlace a ningún plan y sin «null»', async (rol) => {
    montar('/equipos?vista=tablero', rol, { v_equipos_situacion: sinPlan() })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    // Encargo 2, 2.4 a): la tarjeta se encabeza con el trabajo; el plan, debajo («Sin plan de mantenimiento» si no lo tiene).
    const tarjetasSinPlan = within(g).getAllByText('T-00095').map((x) => x.closest('li') as HTMLElement)
    expect(tarjetasSinPlan).toHaveLength(2)                                              // en el taller y por entregar
    for (const t of tarjetasSinPlan) expect(t).toHaveTextContent('Sin plan de mantenimiento')
    expect(g).not.toHaveTextContent(/null|undefined/)
    expect(within(g).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => /planes\/(null|undefined)?$/.test(h ?? ''))).toEqual([])
    const tarjeta = tarjetasSinPlan[0]
    expect(within(tarjeta).queryByRole('link', { name: /9001/ })).toBeNull()
    expect(tarjeta).toHaveTextContent('Reparación')
    // Los trabajos con plan siguen igual: su código, y enlace a la ficha solo para la oficina.
    const conPlan = within(g).queryAllByRole('link', { name: '9001-01-01' })
    if (rol === 'oficina') expect(conPlan[0]).toHaveAttribute('href', '/planes/9001-01-01')
    else { expect(conPlan).toEqual([]); expect(g).toHaveTextContent('9001-01-01') }
  })

  it('oficina: el trabajo sin plan terminado también ofrece su entrega', async () => {
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: sinPlan() })
    const g = await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(within(g).getByRole('link', { name: 'Entregar trabajo 95' })).toHaveAttribute('href', '/trabajos/95/entrega')
  })
})
