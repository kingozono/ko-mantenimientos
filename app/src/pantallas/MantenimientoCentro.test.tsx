// Mantenimiento en el centro (#245) con datos ficticios.
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { guardarRutaConCancelada, retrasarParadas } from '../pruebas/paradaTardia'
import { hoyEnEspana } from '../lib/ruta'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const FECHA = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)

function montar(trabajo: number, ruta = `/trabajos/${trabajo}/centro`, rol = 'tecnico', sinFilas = false, sinMigracion = false, almacen = new AlmacenMemoria(),
  lugar: 'CENTRO' | 'TALLER' = 'CENTRO', tipo: 'MANTENIMIENTO' | 'REPARACION' = 'MANTENIMIENTO', paradas?: Record<string, unknown>[], antes?: (cliente: unknown) => void, extra?: React.ReactElement) {
  const tablas = tablasEntrega() as ReturnType<typeof tablasEntrega> & { trabajos?: Record<string, unknown>[] }
  // Mantenimientos en el centro, salvo que la prueba diga otra cosa (#245: solo ese flujo).
  tablas.trabajos = [71, 72, 73, 74].map((id) => ({ id, donde_se_hace: lugar }))
  if (paradas) (tablas as Record<string, unknown>).paradas = paradas
  for (const p of tablas.v_trabajos_progreso) p.tipo = tipo
  // 71: dos equipos sin hacer (el 3 y el 2, que se pone en el cliente).
  ;(tablas.trabajo_equipos.find((f) => f.id === 2) as Record<string, unknown>).situacion = 'EN_CLIENTE'
  if (sinFilas) tablas.trabajo_equipos = tablas.trabajo_equipos.filter((f) => f.trabajo_id !== trabajo)
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, rpc: async (nombre) => {
    if (nombre !== 'fn_mantenimiento_centro_disponible') return sinRed
    return sinMigracion
      ? { data: null, error: { code: 'PGRST202', message: 'No se encontró la función' }, status: 404 }
      : { data: true, error: null, status: 200 }
  } })
  antes?.(f.cliente)
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={almacen} />{extra}</MemoryRouter>)
  return almacen
}
const anotadas = async (a: AlmacenMemoria) => (await a.todas()).map((x) => [x.operacion, x.args])

describe('Mantenimiento en el centro (#245)', () => {
  it('por URL, una reparación o un mantenimiento de taller no ofrecen nada (el servidor también lo rechaza)', async () => {
    montar(72, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'REPARACION')
    expect(await screen.findByRole('alert')).toHaveTextContent('no es un mantenimiento en el centro')
    expect(screen.queryByRole('button', { name: /Hecho|No realizado|Dar el servicio/ })).toBeNull()
    document.body.innerHTML = ''
    montar(72, undefined, 'tecnico', false, false, new AlmacenMemoria(), 'TALLER')
    expect(await screen.findByRole('alert')).toHaveTextContent('no es un mantenimiento en el centro')
    expect(screen.getByRole('link', { name: 'Volver a la ruta' })).toHaveAttribute('href', '/ruta')
    expect(screen.queryByRole('button', { name: /Hecho|No realizado|Dar el servicio/ })).toBeNull()
  })

  it('uno a uno: «Hecho» anota terminar ese equipo en la cola', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Equipo hecho: Generador ficticio A · nº FIC-0003' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_equipo_terminar', { trabajo_id: 71, trabajo_equipo_id: 3, fecha: FECHA }]]))
    expect(screen.queryByRole('button', { name: 'Equipo hecho: Generador ficticio A · nº FIC-0003' })).toBeNull()
  })

  it('«Todo hecho» anota todos los que faltan y el resultado pasa a «realizado»', async () => {
    const almacen = montar(71)
    await userEvent.click(await screen.findByRole('button', { name: 'Todo hecho (2)' }))
    await waitFor(async () => expect((await anotadas(almacen)).map(([op, a]) => [op, (a as { trabajo_equipo_id: number }).trabajo_equipo_id]))
      .toEqual([['trabajo_equipo_terminar', 2], ['trabajo_equipo_terminar', 3]]))
    await userEvent.click(screen.getByRole('button', { name: 'Mantenimiento hecho' }))
    await waitFor(async () => expect((await anotadas(almacen))[2]).toEqual(['trabajo_registrar_resultado', { trabajo_id: 71, fecha: FECHA, notas: null }]))
  })

  it('con equipos sin hacer, el resultado es parcial', async () => {
    montar(71)
    expect(await screen.findByRole('button', { name: 'Anotar servicio parcial' })).toBeInTheDocument()
    expect(screen.getByText('Quedan 2 por hacer: el servicio quedará como parcial.')).toBeInTheDocument()
  })

  it('«No realizado» con motivo: anota el servicio no realizado y pospone la parada de la ruta', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53')
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    const form = screen.getByRole('form', { name: 'No realizado' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await userEvent.type(within(form).getByLabelText(/Notas/), 'Vacaciones ficticias')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar «No realizado»' }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_no_realizado', { trabajo_id: 71, fecha: FECHA, notas: 'Centro cerrado · Vacaciones ficticias' }],
      ['parada_posponer', { parada_id: 53, motivo: 'CENTRO_CERRADO', notas: 'Vacaciones ficticias' }]]))
  })

  it.each([
    { paso: 'parada_posponer', boton: 'Reintentar solo el aplazamiento' },
    { paso: 'trabajo_no_realizado', boton: 'Reintentar solo «No realizado»' },
  ] as const)('si se rechaza $paso, reintenta solo ese paso', async ({ paso, boton }) => {
    const almacen = new AlmacenMemoria()
    const originales = [
      { operacion: 'trabajo_no_realizado', args: { trabajo_id: 71, fecha: '2026-12-07', notas: 'Centro cerrado · ficticio' } },
      { operacion: 'parada_posponer', args: { parada_id: 53, motivo: 'CENTRO_CERRADO', notas: 'Ficticio' } },
    ] as const
    for (const [i, a] of originales.entries()) {
      const estado = a.operacion === paso ? 'RECHAZADA' : 'REGISTRADA'
      const anotacion: Anotacion = {
        ...a, estado, clave: `original-${i}`, usuario_id: '00000000-0000-4000-8000-000000000001',
        hecho_en: new Date().toISOString(), orden: i + 1, descripcion: a.operacion, intentos: 1,
        ...(estado === 'RECHAZADA' ? { ultimo_error: 'Rechazo ficticio' } : {}),
      }
      await almacen.guardar(anotacion)
    }
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, almacen)
    const reintentar = await screen.findByRole('button', { name: boton })
    await waitFor(() => expect(reintentar).toBeEnabled())
    expect(screen.getByText(/Rechazo ficticio/)).toBeInTheDocument()
    await userEvent.click(reintentar)
    await waitFor(async () => {
      const nuevas = (await anotadas(almacen)).slice(2)
      expect(nuevas).toEqual([[paso, originales.find((a) => a.operacion === paso)?.args]])
    })
    expect(screen.queryByRole('button', { name: boton })).not.toBeInTheDocument()
  })

  it.each([
    { sinFilas: true, eleccion: 'Sí, completo', accion: 'Mantenimiento hecho', completo: true },
    { sinFilas: false, eleccion: 'No, queda parte', accion: 'Anotar servicio parcial', completo: false },
  ])('sin cantidad: envía completo=$completo aunque no haya equipos contados', async ({ sinFilas, eleccion, accion, completo }) => {
    const almacen = montar(73, undefined, 'tecnico', sinFilas)
    expect(await screen.findByRole('button', { name: 'Registrar el resultado del servicio' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: eleccion }))
    await userEvent.click(screen.getByRole('button', { name: accion }))
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_registrar_resultado', { trabajo_id: 73, fecha: FECHA, notas: null, completo }]]))
  })

  it('antes de la migración no ofrece «No realizado», pero sí el resultado de siempre', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, true)
    expect(await screen.findByText(/«No realizado» aún no está disponible/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No realizado' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anotar servicio parcial' })).toBeEnabled()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('la oficina no la usa', async () => {
    montar(71, '/trabajos/71/centro', 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })
})

// F1 (P2-4 de #450): la misma comprobación en «Mantenimiento en el centro» (?parada=). Es un bloqueo de la app: el servidor no lo exige.
describe('Mantenimiento en el centro · parada cancelada por la oficina (F1c)', () => {
  afterEach(() => { localStorage.clear() })
  const TEC = '00000000-0000-4000-8000-000000000001'
  const sinEscribir = () => {
    expect(screen.queryByRole('button', { name: /^Hecho/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Todo hecho/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Anotar servicio parcial|Mantenimiento hecho|Registrar el resultado del servicio/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeDisabled()
  }

  it('según la base: aviso y ninguna acción que escriba; nada en la cola', async () => {
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO',
      [{ id: 53, cancelada_en: '2026-12-15T08:00:00Z' }])
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.getByRole('alert')).toHaveTextContent('Desde aquí no se pueden registrar los equipos, el resultado ni «No realizado» de este mantenimiento.')
    sinEscribir()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('F1d (1): con el formulario de «No realizado» ya abierto, si llega tarde la cancelación se cierra y no entra nada en la cola', async () => {
    let soltar!: (c: string | null) => Promise<void>
    const almacen = montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', undefined,
      (cliente) => { soltar = retrasarParadas(cliente, 53) })
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    const form = screen.getByRole('form', { name: 'No realizado' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Centro cerrado' }))
    await soltar('2026-12-15T08:00:00Z')                       // la cancelación llega con el formulario abierto
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    expect(screen.queryByRole('form', { name: 'No realizado' })).toBeNull()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeDisabled()
    expect(await anotadas(almacen)).toEqual([])                // ni trabajo_no_realizado ni parada_posponer
  })

  it('F1e (5): el formulario de «No realizado» abierto para una parada no pasa a la siguiente al cambiar ?parada=', async () => {
    function Ir() { const ir = useNavigate(); return <button onClick={() => ir('/trabajos/71/centro?parada=54')}>ir a la otra parada</button> }
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO',
      [{ id: 53, cancelada_en: null }, { id: 54, cancelada_en: null }], undefined, <Ir />)
    await userEvent.click(await screen.findByRole('button', { name: 'No realizado' }))
    expect(screen.getByRole('form', { name: 'No realizado' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'ir a la otra parada' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'No realizado' })).toBeNull())
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeEnabled()
  })

  it('solo según la copia de la ruta guardada en el móvil (la base no dice nada): lo mismo', async () => {
    guardarRutaConCancelada(TEC, hoyEnEspana(), { id: 53, accion: 'MANTENIMIENTO_CENTRO', trabajo_id: 71, cancelada_en: '2026-12-15T08:00:00Z' })
    const almacen = montar(71, '/trabajos/71/centro?parada=53')
    expect(await screen.findByRole('alert')).toHaveTextContent('La oficina ha cancelado esta parada')
    sinEscribir()
    expect(await anotadas(almacen)).toEqual([])
  })

  it('parada vigente: todo sigue como antes y sin aviso', async () => {
    montar(71, '/trabajos/71/centro?parada=53', 'tecnico', false, false, new AlmacenMemoria(), 'CENTRO', 'MANTENIMIENTO', [{ id: 53, cancelada_en: null }])
    expect(await screen.findByRole('button', { name: 'Todo hecho (2)' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'No realizado' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })

  it('sin ?parada= (se entra por el trabajo) no se comprueba ninguna parada', async () => {
    montar(71)
    expect(await screen.findByRole('button', { name: 'Todo hecho (2)' })).toBeEnabled()
    expect(screen.queryByText(/La oficina ha cancelado esta parada/)).toBeNull()
  })
})

describe('Mantenimiento en el centro · aspecto (repaso del móvil, 21/12/2026)', () => {
  it('cabecera «T-xxxxx · Mantenimiento»; con «Todo hecho» a la vista, ese es el destacado y el resultado queda en segundo plano', async () => {
    montar(71)
    expect(await screen.findByRole('heading', { level: 1, name: 'T-00071 · Mantenimiento' })).toBeInTheDocument()
    expect(screen.getByText('Cliente ficticio 9001 · Centro ficticio 01')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Todo hecho (2)' })).not.toHaveClass('secundario')
    expect(screen.getByRole('button', { name: 'Anotar servicio parcial' })).toHaveClass('secundario')
    await userEvent.click(screen.getByRole('button', { name: 'Todo hecho (2)' }))
    expect(await screen.findByRole('button', { name: 'Mantenimiento hecho' })).not.toHaveClass('secundario')
  })
})

// 21/12: en el centro, con el equipo delante, la foto de dónde está instalado y en qué estado.
describe('Mantenimiento en el centro · foto del equipo (entorno y estado)', () => {
  it('cada equipo identificado ofrece la foto y entra en la cola de fotos de su fila', async () => {
    const almacen = montar(71)
    const fila = await screen.findByRole('listitem', { name: 'Generador ficticio A · nº FIC-0003' })
    expect(within(fila).getByText('Para ver dónde está instalado y en qué estado está.')).toBeInTheDocument()
    const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'equipo.jpg', { type: 'image/jpeg' })
    await userEvent.upload(within(fila).getByLabelText('Foto del equipo (entorno y estado)'), archivo)
    await userEvent.click(within(fila).getByRole('button', { name: 'Usar foto' }))
    await waitFor(async () => expect((await almacen.todas()).filter((a) => a.operacion === 'foto_registrar').map((a) => a.args))
      .toEqual([expect.objectContaining({ tabla: 'trabajo_equipos', registro_id: 3 })]))
  })
})

