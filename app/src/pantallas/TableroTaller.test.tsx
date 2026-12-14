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
import { cuandoRelativo, diaCorto, leerFechasTablero, trabajoDeParada } from '../lib/fechasTrabajo'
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

  it('una parada es del trabajo que lleva anotado; sin anotar, del único trabajo en marcha de su plan; con dos, de ninguno', () => {
    const enMarcha = new Set([81, 82, 90])
    const porPlan = new Map([['9001-01-01', new Set([81, 82])], ['9001-02-01', new Set([90])]])
    expect(trabajoDeParada({ trabajo_id: 82, plan_id: '9001-01-01' }, porPlan, enMarcha)).toBe(82)
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-02-01' }, porPlan, enMarcha)).toBe(90)
    expect(trabajoDeParada({ trabajo_id: null, plan_id: '9001-01-01' }, porPlan, enMarcha)).toBeNull()
    expect(trabajoDeParada({ trabajo_id: 5, plan_id: '9001-01-01' }, porPlan, enMarcha)).toBeNull()   // de un trabajo que no está en el tablero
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
  const TRABAJOS = [{ trabajo_id: 81, plan_id: '9001-01-01' }, { trabajo_id: 90, plan_id: '9001-02-01' }, { trabajo_id: 91, plan_id: '9001-03-01' }]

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
    expect(r).toEqual({ previstas: false, porTrabajo: new Map() })
    expect(f.rpc).not.toHaveBeenCalled()
    expect(await leerFechasTablero(f.cliente, [])).toEqual({ previstas: false, porTrabajo: new Map() })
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
    expect(screen.queryByText(/desde hace/)).toBeNull()
  })

  it('sin salida que lo lleve: «Sin entrega prevista»; el recogido de camino dice desde cuándo', async () => {
    montar('/equipos?vista=tablero', 'oficina', { v_equipos_situacion: equipos() })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna('En el taller, listos para entregar')).findByText('Sin entrega prevista')).toBeInTheDocument()
    expect(columna('Recogido, de camino')).toHaveTextContent(/Recogido el 28\/11/)   // de la fila (situacion_desde): no hay registro de recogida
  })
})
