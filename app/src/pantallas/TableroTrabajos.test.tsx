// Taller · Tablero de oficina y administración en el PC. Datos ficticios 9001-xx-xx.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import type { TrabajoAbierto } from '../lib/paneles'
import { coincideTarjeta, faltaCerrar, tarjetasDeTrabajos } from './TableroTrabajos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Fila = Record<string, unknown>
/** El 85 (taller) está entregado y sin cerrar; el 81 tiene un equipo listo para entregar. */
function tablas(extra: Record<string, unknown[]> = {}, cierre: Fila = { se_puede_cerrar: true, motivo_no_cerrable: null }) {
  const t = tablasPaneles()
  const base = (t.trabajos as Fila[])[0]
  return { ...t, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS,
    trabajos: [...(t.trabajos as Fila[]), { ...base, id: 85, plan_id: '9001-03-01', abierto_en: '2026-11-01T09:00:00Z' }],
    v_trabajos_progreso: [...(t.v_trabajos_progreso as Fila[]), { trabajo_id: 85, estado: 'ABIERTO', alcance_vigente: 2, pendientes: 0, pendientes_entrega: 0, completo: true, ...cierre }],
    trabajo_equipos: [
      { id: 1, trabajo_id: 85, cantidad: 1, situacion: 'ENTREGADO', anulado: false, actualizado_en: '2026-11-10T09:00:00Z' },
      { id: 2, trabajo_id: 85, cantidad: 1, situacion: 'ENTREGADO', anulado: false, actualizado_en: '2026-11-10T09:00:00Z' },
    ], salidas: [], paradas: [], eventos: [], pedido_lineas: [], ...extra }
}
function montar(ruta: string, rol = 'administracion', t = tablas()) {
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const columna = (n: string) => screen.getByRole('region', { name: n })
const CERRAR = 'Entregado o hecho, falta cerrar', LISTOS = 'En el taller, listos para entregar'

const equipos = (x: Partial<NonNullable<TrabajoAbierto['equipos']>>) => ({ enCliente: 0, recogidos: 0, enTaller: 0, aMedias: 0, terminados: 0, entregados: 0, total: 1, ...x })

describe('faltaCerrar', () => {
  it('solo si no queda ningún equipo por recoger, arreglar ni entregar; sin equipos leídos no se afirma', () => {
    expect(faltaCerrar({ donde_se_hace: 'TALLER', equipos: equipos({ entregados: 1 }) })).toBe(true)
    expect(faltaCerrar({ donde_se_hace: 'CENTRO', equipos: equipos({ terminados: 1 }) })).toBe(true)
    expect(faltaCerrar({ donde_se_hace: 'CENTRO', equipos: equipos({ terminados: 1, terminadosEnTaller: 1 }) })).toBe(false)   // sigue en el taller
    expect(faltaCerrar({ donde_se_hace: 'TALLER', equipos: equipos({ terminados: 1 }) })).toBe(false)
    expect(faltaCerrar({ donde_se_hace: 'TALLER', equipos: equipos({ entregados: 1, enCliente: 1, total: 2 }) })).toBe(false)
    expect(faltaCerrar({ donde_se_hace: 'TALLER', equipos: equipos({ entregados: 1, aMedias: 1, total: 2 }) })).toBe(false)
    expect(faltaCerrar({ donde_se_hace: 'TALLER' })).toBe(false)
    expect(faltaCerrar({ donde_se_hace: 'TALLER', equipos: equipos({ total: 0 }) })).toBe(false)
  })
  it('sin los trabajos abiertos, el tablero sigue con las columnas de los equipos', () => {
    expect(tarjetasDeTrabajos([], null)).toEqual([])
  })
  it('buscar: por código, sin tildes', () => {
    const t = { trabajo_id: 85, plan_id: null, cliente: 'Panadería ficticia', centro: null, poblacion: null, trabajo: null, equiposTarjeta: [{ fila_id: null, equipo_id: 1, cantidad: 1, nombre: 'Modelo · nº FIC-1' }] } as never
    for (const q of ['', 't-00085', 'panaderia', 'fic-1']) expect(coincideTarjeta(t, q)).toBe(true)
    expect(coincideTarjeta(t, 'otro')).toBe(false)
  })
})

describe('Tablero de Taller en el PC', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['oficina', 'administracion'])('%s: lo entregado y sin cerrar sale en su columna y se cierra desde la tarjeta', async (rol) => {
    const f = montar('/taller?vista=tablero', rol)
    await screen.findByRole('group', { name: 'Tablero del taller' })
    const c = columna(CERRAR)
    expect(within(c).getByRole('link', { name: 'T-00085' })).toHaveAttribute('href', '/trabajos/85')
    expect(c).toHaveTextContent('Todo entregado')
    await userEvent.click(within(c).getByRole('button', { name: 'Cerrar trabajo' }))
    expect(f.rpc).not.toHaveBeenCalledWith('fn_trabajo_cerrar', expect.anything())         // pide confirmación
    await userEvent.click(within(c).getByRole('button', { name: 'Confirmar cierre' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_cerrar', expect.objectContaining({ p_trabajo_id: 85 })))
  })

  it('sin resultado: administración lo registra ahí mismo; la oficina ve que falta', async () => {
    const sin = { se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' }
    montar('/taller?vista=tablero&columna=cerrar', 'administracion', tablas({}, sin))
    expect(await screen.findByRole('button', { name: 'Registrar resultado' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
  })
  it('oficina, sin resultado: no se le ofrece un botón que la base rechazaría', async () => {
    montar('/taller', 'oficina', tablas({}, { se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' }))
    expect(await screen.findByText(/Falta el resultado: lo registra/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar resultado' })).toBeNull()
  })

  it('listo y sin salida: manda «Preparar entrega»; con salida puesta, «Entregar»', async () => {
    montar('/taller?vista=tablero')
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna(LISTOS)).findByRole('link', { name: 'Preparar la entrega de T-00081' })).toHaveAttribute('href', '/salidas/nueva?entrega=81')
    expect(columna(LISTOS)).toHaveTextContent('Sin entrega prevista')
  })
  it('con la entrega en una salida, no se invita a preparar otra', async () => {
    montar('/taller?vista=tablero', 'administracion', tablas({ salidas: [{ id: 1, fecha: '2026-12-16', estado: 'PREPARADA' }],
      paradas: [{ id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: 81, accion: 'ENTREGA', confirmacion: 'PENDIENTE' }] }))
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(await within(columna(LISTOS)).findByText(/Entrega prevista 16\/12/)).toBeInTheDocument()
    expect(within(columna(LISTOS)).queryByRole('link', { name: /Preparar la entrega/ })).toBeNull()
    expect(within(columna(LISTOS)).getByRole('link', { name: 'Entregar trabajo 81' })).toHaveClass('boton')
  })

  it('listo y sin plan: no se ofrece una salida que no se podría guardar; se entrega directamente', async () => {
    const t = tablas(); const base = (t.v_equipos_situacion as Fila[]).find((x) => x.situacion === 'TERMINADO')!
    montar('/taller?vista=tablero', 'administracion', { ...t, v_equipos_situacion: [...(t.v_equipos_situacion as Fila[]), { ...base, equipo_id: 950, trabajo_id: 95, trabajo_tipo: 'REPARACION', plan_id: null }] })
    await screen.findByRole('group', { name: 'Tablero del taller' })
    await within(columna(LISTOS)).findByRole('link', { name: 'Preparar la entrega de T-00081' })        // las salidas ya se han leído
    expect(within(columna(LISTOS)).getByRole('link', { name: 'Entregar trabajo 95' })).toHaveClass('boton')
    expect(within(columna(LISTOS)).queryByRole('link', { name: 'Preparar la entrega de T-00095' })).toBeNull()
  })

  it('los botones de arriba filtran, y «Quitar filtros» lo deja todo', async () => {
    montar('/taller?vista=tablero')
    await screen.findByRole('group', { name: 'Tablero del taller' })
    await userEvent.click(screen.getByRole('button', { name: 'Falta cerrar (1)' }))
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    expect(screen.queryByRole('link', { name: 'T-00081' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(screen.getAllByRole('link', { name: 'T-00081' }).length).toBeGreaterThan(0)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'T-00085')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'T-00081' })).toBeNull())
    expect(screen.getByRole('link', { name: 'T-00085' })).toBeInTheDocument()
  })

  it('un trabajo sin técnico se dice y se puede filtrar', async () => {
    montar('/taller?vista=tablero&tecnico=-')
    await screen.findByRole('group', { name: 'Tablero del taller' })
    expect(screen.getAllByText('Sin técnico', { selector: '.insignia' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'T-00085' })).toBeNull()
  })
})
