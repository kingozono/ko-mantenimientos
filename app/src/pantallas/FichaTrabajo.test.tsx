// Ficha de consulta del trabajo (#408): solo lectura, con datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { accionesFicha, cargarFichaTrabajo, idDeRuta } from '../lib/fichaTrabajo'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TEC = '00000000-0000-4000-8000-0000000000aa'
const planes = (id: string) => ({ centros: { id: 7, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }, id })

function tablas() {
  return {
    // Dos trabajos del MISMO plan (uno abierto, uno cerrado) y uno de otro plan.
    trabajos: [
      { id: 11, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: TEC,
        abierto_en: '2026-11-20T09:00:00Z', cerrado_en: null, notas: null, planes: planes('9001-01-01') },
      { id: 3, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', donde_se_hace: 'TALLER', tecnico_id: null,
        abierto_en: '2026-02-20T09:00:00Z', cerrado_en: '2026-03-02T09:00:00Z', notas: null, planes: planes('9001-01-01') },
      { id: 12, plan_id: '9001-02-01', tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'CENTRO', tecnico_id: null,
        abierto_en: '2026-11-21T09:00:00Z', cerrado_en: null, notas: 'Nota ficticia', planes: planes('9001-02-01') },
    ],
    usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }],
    trabajo_equipos: [
      { id: 1, trabajo_id: 11, equipo_id: null, cantidad: 2, situacion: 'TERMINADO', anulado: false },
      { id: 2, trabajo_id: 11, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', anulado: false },
      { id: 3, trabajo_id: 11, equipo_id: null, cantidad: 5, situacion: 'EN_CLIENTE', anulado: true },
      { id: 4, trabajo_id: 3, equipo_id: null, cantidad: 2, situacion: 'ENTREGADO', anulado: false },
      // Trabajo 12 (se hace en el centro del cliente): 2 terminados allí y 1 a medias.
      { id: 5, trabajo_id: 12, equipo_id: null, cantidad: 2, situacion: 'TERMINADO', anulado: false },
      { id: 6, trabajo_id: 12, equipo_id: null, cantidad: 1, situacion: 'PARCIAL', anulado: false },
    ],
    eventos: [
      { id: 101, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '11', datos: { plan_id: '9001-01-01' }, origen: 'OFICINA',
        ocurrido_en: '2026-11-20T09:00:00Z', registrado_en: '2026-11-20T09:00:00Z' },
      { id: 102, tipo: 'trabajo_equipo_terminar', tabla: 'trabajo_equipos', registro_id: '1', datos: { trabajo_id: 11 }, origen: 'MOVIL',
        ocurrido_en: '2026-11-25T10:00:00Z', registrado_en: '2026-11-25T12:00:00Z' },
      // Entrega del trabajo 3: su registro_id (11) es el número de filas y coincide con el id del otro trabajo. No es de la 11.
      { id: 103, tipo: 'trabajo_entregar', tabla: 'trabajos', registro_id: '11', datos: { trabajo_id: 3, filas: 11 }, origen: 'MOVIL',
        ocurrido_en: '2026-03-01T12:00:00Z', registrado_en: '2026-03-01T12:00:00Z' },
      { id: 104, tipo: 'trabajo_cerrar', tabla: 'trabajos', registro_id: '3', datos: { plan_id: '9001-01-01' }, origen: 'OFICINA',
        ocurrido_en: '2026-03-02T09:00:00Z', registrado_en: '2026-03-02T09:00:00Z' },
    ],
  }
}

function montar(ruta: string, rol: 'administracion' | 'oficina' | 'tecnico' = 'oficina', t: Record<string, unknown[]> = tablas()) {
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, t }
}

describe('idDeRuta', () => {
  it('solo acepta un número de trabajo (con o sin «T-»)', () => {
    expect(idDeRuta('11')).toBe(11)
    expect(idDeRuta('T-00011')).toBe(11)
    expect(idDeRuta('t11')).toBe(11)
    for (const malo of ['', '0', '-1', '1.5', 'abc', '11/recogida', '99999999999999999999']) expect(idDeRuta(malo)).toBeNull()
  })
})

describe('Ficha del trabajo', () => {
  it('abre por el identificador exacto: cabecera con código, tipo, estado, técnico, centro y plan', async () => {
    montar('/trabajos/11')
    expect(await screen.findByRole('heading', { level: 1, name: 'T-00011' })).toBeInTheDocument()
    expect(screen.getByText(/Cliente ficticio 9001/)).toBeInTheDocument()
    const datos = screen.getByText('Técnico').closest('dl') as HTMLElement
    expect(within(datos).getByText('Técnico ficticio')).toBeInTheDocument()
    expect(within(datos).getByText('Se trabaja en el taller')).toBeInTheDocument()
    expect(screen.getByText('Centro ficticio 01')).toBeInTheDocument()   // una sola vez, junto al cliente
    expect(within(datos).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(screen.getByText('Mantenimiento')).toBeInTheDocument()
    expect(screen.getByText('Abierto', { selector: 'span' })).toBeInTheDocument()
  })

  it('dos trabajos del mismo plan son dos fichas distintas', async () => {
    montar('/trabajos/3')
    expect(await screen.findByRole('heading', { level: 1, name: 'T-00003' })).toBeInTheDocument()
    expect(screen.getByText('Cerrado', { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByText('Técnico ficticio')).toBeNull()
    expect(screen.getByText('Sin asignar')).toBeInTheDocument()
  })

  it('equipos por situación (los anulados no cuentan) y cronología solo de este trabajo', async () => {
    montar('/trabajos/11')
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(screen.getByText('2 terminados, por entregar')).toBeInTheDocument()
    expect(screen.getByText('1 en el taller')).toBeInTheDocument()
    expect(screen.queryByText(/en el cliente/)).toBeNull()
    const crono = screen.getByRole('region', { name: 'Cronología' })
    const lineas = within(crono).getAllByRole('listitem').map((li) => li.textContent)
    expect(lineas).toHaveLength(2)
    expect(lineas[0]).toMatch(/Equipo terminado/)   // la más reciente, arriba
    expect(lineas[1]).toMatch(/Trabajo abierto/)
    expect(crono).not.toHaveTextContent('Entrega')  // la entrega del trabajo 3 (registro_id 11 = nº de filas) no es de este
  })

  it('trabajo hecho en el centro: «terminado» es mantenido allí, sin entrega pendiente ni taller', async () => {
    montar('/trabajos/12')
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(screen.getByText('2 equipos mantenidos en el cliente')).toBeInTheDocument()
    expect(screen.getByText('1 equipo a medias (trabajo en el centro del cliente)')).toBeInTheDocument()
    const lista = screen.getByRole('region', { name: 'Equipos' })
    expect(lista).not.toHaveTextContent(/por entregar|taller/)
  })

  it('control de taller: el mismo reparto en un trabajo de taller sí es «por entregar» y «en el taller, a medias»', async () => {
    const t = tablas()
    ;(t.trabajos[2] as Record<string, unknown>).donde_se_hace = 'TALLER'
    montar('/trabajos/12', 'oficina', t)
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(screen.getByText('2 terminados, por entregar')).toBeInTheDocument()
    expect(screen.getByText('1 en el taller, a medias')).toBeInTheDocument()
    expect(screen.queryByText(/mantenidos en el cliente/)).toBeNull()
  })

  it('trabajo cerrado: se consulta, sin acciones', async () => {
    montar('/trabajos/3')
    await screen.findByRole('heading', { level: 1, name: 'T-00003' })
    expect(screen.getByText('2 entregados')).toBeInTheDocument()
    expect(screen.getByText(/Trabajo cerrado: solo consulta/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Recogida e identificación' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Cronología' })).getByText('Trabajo cerrado')).toBeInTheDocument()
  })

  const enlaces = () => ['Recogida e identificación', 'Entrega', 'Centro'].filter((n) => screen.queryByRole('link', { name: n }))

  it.each(['oficina', 'administracion'] as const)('%s · trabajo de taller abierto: Recogida y Entrega, y no Centro', async (rol) => {
    montar('/trabajos/11', rol)
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(enlaces()).toEqual(['Recogida e identificación', 'Entrega'])
    expect(screen.getByRole('link', { name: 'Recogida e identificación' })).toHaveAttribute('href', '/trabajos/11/recogida')
    expect(screen.getByRole('link', { name: 'Entrega' })).toHaveAttribute('href', '/trabajos/11/entrega')
  })

  it('mantenimiento en el centro del cliente: solo «Centro», y solo para administración; la oficina no tiene pantalla a la que ir', async () => {
    const t = tablas()
    Object.assign(t.trabajos[2], { tipo: 'MANTENIMIENTO' })           // el 12 se hace en el centro
    montar('/trabajos/12', 'administracion', t)
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(enlaces()).toEqual(['Centro'])
    expect(screen.getByRole('link', { name: 'Centro' })).toHaveAttribute('href', '/trabajos/12/centro')
    cleanup()
    montar('/trabajos/12', 'oficina', t)
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(enlaces()).toEqual([])
    expect(screen.getByText('Desde esta ficha no hay ninguna pantalla de trabajo para tu perfil.')).toBeInTheDocument()
  })

  it('reparación en el centro del cliente: ninguna pantalla (Centro es solo de mantenimiento), ni para administración; el resto de la ficha sale', async () => {
    montar('/trabajos/12', 'administracion')
    await screen.findByRole('heading', { level: 1, name: 'T-00012' })
    expect(enlaces()).toEqual([])
    expect(screen.getByText('Desde esta ficha no hay ninguna pantalla de trabajo para tu perfil.')).toBeInTheDocument()
    expect(screen.getByText('Reparación')).toBeInTheDocument()
    expect(screen.getByText('Sin técnico')).toBeInTheDocument()
    expect(screen.getByText('Nota ficticia')).toBeInTheDocument()
  })

  it('accionesFicha: la tabla completa', () => {
    const f = (estado: string, tipo: string, donde: string, rol: string) => accionesFicha({ estado, tipo, donde_se_hace: donde } as never, rol)
    expect(f('ABIERTO', 'MANTENIMIENTO', 'TALLER', 'oficina')).toEqual(['recogida', 'entrega'])
    expect(f('ABIERTO', 'REPARACION', 'TALLER', 'administracion')).toEqual(['recogida', 'entrega'])
    expect(f('ABIERTO', 'MANTENIMIENTO', 'CENTRO', 'administracion')).toEqual(['centro'])
    expect(f('ABIERTO', 'MANTENIMIENTO', 'CENTRO', 'oficina')).toEqual([])
    expect(f('ABIERTO', 'REPARACION', 'CENTRO', 'administracion')).toEqual([])
    for (const e of ['CERRADO', 'ANULADO']) expect(f(e, 'MANTENIMIENTO', 'TALLER', 'administracion')).toEqual([])
  })

  it.each(['/trabajos/9999', '/trabajos/abc', '/trabajos/0'])('no existe (%s): estado neutro', async (ruta) => {
    montar(ruta)
    expect(await screen.findByRole('heading', { name: 'Trabajo no disponible' })).toBeInTheDocument()
    expect(screen.getByText('No existe o no tienes permiso para verlo.')).toBeInTheDocument()
  })

  it('sin acceso a la base (no devuelve la fila) se ve igual que si no existiera', async () => {
    const sinPermiso = { ...tablas(), trabajos: [] }
    montar('/trabajos/11', 'oficina', sinPermiso)
    expect(await screen.findByRole('heading', { name: 'Trabajo no disponible' })).toBeInTheDocument()
    expect(screen.getByText('No existe o no tienes permiso para verlo.')).toBeInTheDocument()
    expect(screen.queryByText(/Cliente ficticio/)).toBeNull()
  })

  it('el técnico no entra: pantalla de oficina, sin datos del trabajo', async () => {
    montar('/trabajos/11', 'tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
    expect(screen.queryByText(/Cliente ficticio/)).toBeNull()
  })

  it('si fallan los equipos o la cronología, se dice y el resto sale', async () => {
    const t = tablas()
    // `trabajo_equipos` y `eventos` ausentes: la base no los da.
    const { f } = montar('/trabajos/11', 'administracion', { trabajos: t.trabajos, usuarios: t.usuarios })
    expect(await screen.findByRole('heading', { level: 1, name: 'T-00011' })).toBeInTheDocument()
    expect(f.from).toHaveBeenCalledWith('trabajo_equipos')
    expect(screen.getByText('Sin equipos contados.')).toBeInTheDocument()
    expect(screen.getByText('Sin eventos.')).toBeInTheDocument()
  })

  it('error de la base al leer el trabajo: se avisa, no se dice «no existe»', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    const original = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (n: string) => n === 'trabajos'
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'sin red' } }) }) }) } : original(n)
    render(<MemoryRouter initialEntries={['/trabajos/11']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido leer el trabajo: sin red')
    expect(screen.queryByText('No existe o no tienes permiso para verlo.')).toBeNull()
  })

  it('volver al listado; y desde el listado, el código abre la ficha', async () => {
    montar('/trabajos/11')
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    await userEvent.click(screen.getByRole('link', { name: '← Trabajos abiertos' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Trabajos' })).toBeInTheDocument()
  })

  it('ausencia de escrituras: solo lecturas; las tablas no cambian y no se llama a ninguna función', async () => {
    const t = tablas()
    const antes = JSON.stringify(t)
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
    const escrituras: string[] = []
    const original = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (n: string) => new Proxy(original(n) as object, {
      get: (o, k: string) => (['insert', 'update', 'upsert', 'delete'].includes(k) ? () => { escrituras.push(`${n}.${k}`); throw new Error('escritura') } : (o as Record<string, unknown>)[k]),
    })
    render(<MemoryRouter initialEntries={['/trabajos/11']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(escrituras).toEqual([])
    // 23/12: la única llamada es la sonda de «Anular trabajo» (administración): con la clave vacía, la función rechaza
    // antes de leer ni tocar nada.
    for (const [fn, args] of f.rpc.mock.calls) expect([fn, args]).toEqual(['fn_trabajo_anular', { p_clave: null, p_trabajo_id: 0, p_motivo: '' }])
    expect(f.functions.invoke).not.toHaveBeenCalled()
    expect(JSON.stringify(t)).toBe(antes)
    await expect(cargarFichaTrabajo(f.cliente, 11)).resolves.toMatchObject({ trabajo: { id: 11 } })
    expect(JSON.stringify(t)).toBe(antes)
  })
})

// 21/12: llegan al taller, por mensajería del cliente, los equipos de un trabajo de taller que nadie recogió (siguen «en el
// cliente», sin identificar). La ficha ofrece, arriba, «Han llegado al taller»; lleva a la pantalla del trabajo.
// 23/12 (18:29): como nadie los ha recogido, lo principal es programar la recogida, y «Han llegado» es la segunda opción.
describe('Ficha del trabajo · equipos que llegan sin recogida', () => {
  function tablasLlegada() {
    const t = tablas()
    ;(t.trabajos as Record<string, unknown>[]).push({ id: 21, plan_id: '9001-03-01', tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: null,
      abierto_en: '2026-12-18T09:00:00Z', cerrado_en: null, notas: null, planes: planes('9001-03-01') })
    ;(t.trabajo_equipos as Record<string, unknown>[]).push({ id: 31, trabajo_id: 21, equipo_id: null, cantidad: 2, situacion: 'EN_CLIENTE', anulado: false })
    return {
      ...t,
      v_trabajos_progreso: [{ trabajo_id: 21, plan_id: '9001-03-01', tipo: 'REPARACION', estado: 'ABIERTO', nivel_detalle: 'CANTIDAD',
        alcance_vigente: 2, identificados: 0, sin_identificar: 2 }],
      planes: [{ id: '9001-03-01', centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }],
    } as unknown as Record<string, unknown[]>
  }
  function montarLlegada(ruta: string, rol: 'administracion' | 'oficina', t = tablasLlegada()) {
    const f = clienteFalso({ sesionInicial: true, tablas: t as never, perfil: { nombre: 'Persona ficticia', rol, activo: true },
      rpc: async (fn) => (fn === 'fn_capacidad_trabajo_recibir' ? { data: true, error: null, status: 200 }
        : { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }) })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  }
  const boton = 'Han llegado al taller'

  it.each(['oficina', 'administracion'] as const)('%s · trabajo de taller con 2 sin identificar en el cliente: arriba, «Programar recogida» y, de segunda, «Han llegado al taller»', async (rol) => {
    montarLlegada('/trabajos/21', rol)
    const enlace = await screen.findByRole('link', { name: boton })
    expect(enlace).toHaveAttribute('href', '/trabajos/21/recogida')
    expect(enlace).toHaveClass('boton', 'secundario')
    const programar = await screen.findByRole('link', { name: 'Programar recogida' })
    expect(programar).toHaveAttribute('href', '/salidas/nueva?planes=9001-03-01')
    expect(programar).not.toHaveClass('secundario')
    // Arriba: antes de los datos del trabajo y de la lista de equipos (se ve sin bajar en el móvil).
    const datos = screen.getByText('Tiempo abierto').closest('dl') as HTMLElement
    expect(enlace.compareDocumentPosition(datos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // «Acciones» sigue con la pantalla del trabajo, ya con su nombre completo, en segundo plano.
    expect(screen.getByRole('link', { name: 'Recogida e identificación' })).toHaveClass('secundario')
  })

  it('al pulsarlo, la oficina llega a la pantalla del trabajo con «Dar entrada en el taller» para los 2', async () => {
    montarLlegada('/trabajos/21', 'oficina')
    await userEvent.click(await screen.findByRole('link', { name: boton }))
    const dar = await screen.findByRole('button', { name: 'Dar entrada en el taller: 2 sin identificar' })
    await userEvent.click(dar)
    const form = screen.getByRole('form', { name: 'Dar entrada en el taller: 2 sin identificar' })
    expect(within(form).getByLabelText('Mensajería del cliente')).toBeInTheDocument()
    expect(within(form).getByLabelText('¿Cuántos han llegado? (de 2)')).toHaveValue(2)
  })

  it('también con los equipos recogidos de camino; no cuenta los ya entrados ni los anulados', async () => {
    const t = tablasLlegada()
    ;(t.trabajo_equipos as Record<string, unknown>[]).push(
      { id: 32, trabajo_id: 21, equipo_id: null, cantidad: 1, situacion: 'RECOGIDO', anulado: false },
      { id: 33, trabajo_id: 21, equipo_id: null, cantidad: 4, situacion: 'EN_TALLER', anulado: false },
      { id: 34, trabajo_id: 21, equipo_id: null, cantidad: 5, situacion: 'EN_CLIENTE', anulado: true })
    montarLlegada('/trabajos/21', 'oficina', t)
    expect(await screen.findByRole('link', { name: 'Dar entrada al taller (1)' })).toBeInTheDocument()
    expect(screen.getByText(/Quedan 2 en el cliente/)).toBeInTheDocument()
  })

  it('no sale si no queda nada sin entrar, si el trabajo es del centro del cliente o si está cerrado', async () => {
    montar('/trabajos/11')                                    // taller: lo suyo ya está en el taller (el EN_CLIENTE está anulado)
    await screen.findByRole('heading', { level: 1, name: 'T-00011' })
    expect(screen.queryByRole('link', { name: /Han llegado/ })).toBeNull()
    cleanup()
    const centro = tablasLlegada()
    Object.assign((centro.trabajos as Record<string, unknown>[]).find((x) => x.id === 21)!, { donde_se_hace: 'CENTRO' })
    montarLlegada('/trabajos/21', 'administracion', centro)
    await screen.findByRole('heading', { level: 1, name: 'T-00021' })
    expect(screen.queryByRole('link', { name: /Han llegado/ })).toBeNull()
    cleanup()
    const cerrado = tablasLlegada()
    Object.assign((cerrado.trabajos as Record<string, unknown>[]).find((x) => x.id === 21)!, { estado: 'CERRADO', cerrado_en: '2026-12-20T09:00:00Z' })
    montarLlegada('/trabajos/21', 'administracion', cerrado)
    await screen.findByRole('heading', { level: 1, name: 'T-00021' })
    expect(screen.queryByRole('link', { name: /Han llegado/ })).toBeNull()
  })
})

// 23/12 · Diseño nuevo: los equipos uno a uno, los dados de baja y la cronología sin nombres técnicos.
describe('Ficha del trabajo · diseño nuevo', () => {
  const equipo = (id: number, activo: boolean) => ({ id, modelo: `Modelo ficticio ${id}`, numero_serie: `F-${id}`, activo, baja_motivo: activo ? null : 'DESGUACE' })
  function tablasDes(estado: 'ABIERTO' | 'CERRADO', activos: [boolean, boolean]) {
    const t = tablas() as unknown as Record<string, Record<string, unknown>[]>
    t.trabajos.push({ id: 30, plan_id: '9001-04-01', tipo: 'DES', estado, donde_se_hace: 'TALLER', tecnico_id: null,
      abierto_en: '2026-12-16T09:00:00Z', cerrado_en: estado === 'CERRADO' ? '2026-12-23T09:00:00Z' : null, notas: null, planes: planes('9001-04-01') })
    activos.forEach((a, i) => t.trabajo_equipos.push({ id: 40 + i, trabajo_id: 30, equipo_id: 70 + i, cantidad: 1, situacion: 'EN_TALLER', anulado: false, equipos: equipo(70 + i, a) }))
    t.eventos.push({ id: 201, tipo: 'trabajo_terminar', tabla: 'trabajos', registro_id: '30', datos: { trabajo_id: 30 }, origen: 'OFICINA', ocurrido_en: '2026-12-23T16:03:00Z', registrado_en: '2026-12-23T16:03:00Z' },
      { id: 202, tipo: 'algo_que_no_existe', tabla: 'trabajos', registro_id: '30', datos: { trabajo_id: 30 }, origen: 'MOVIL', ocurrido_en: '2026-12-21T16:03:00Z', registrado_en: '2026-12-21T16:03:00Z' })
    return t as Record<string, unknown[]>
  }

  it('desinstalación cerrada con sus 2 equipos de baja: «2 dados de baja», no «2 en el taller»; cada equipo enlaza a su ficha', async () => {
    montar('/trabajos/30', 'oficina', tablasDes('CERRADO', [false, false]))
    expect(await screen.findByText('2 dados de baja')).toBeInTheDocument()
    expect(screen.queryByText('2 en el taller')).toBeNull()
    const lista = screen.getByRole('region', { name: 'Equipos' })
    expect(within(lista).getByRole('link', { name: 'Modelo ficticio 70' })).toHaveAttribute('href', '/equipos/70')
    expect(within(lista).getByText('Nº de serie F-70')).toBeInTheDocument()
    expect(within(lista).getAllByText('Dado de baja')).toHaveLength(2)
  })

  it('desinstalación abierta con uno de baja y otro en el taller: se cuentan aparte', async () => {
    montar('/trabajos/30', 'oficina', tablasDes('ABIERTO', [false, true]))
    expect(await screen.findByText('1 dado de baja')).toBeInTheDocument()
    expect(screen.getByText('1 en el taller')).toBeInTheDocument()
  })

  it('la cronología va por días y nunca enseña un nombre técnico', async () => {
    montar('/trabajos/30', 'oficina', tablasDes('CERRADO', [false, false]))
    const crono = await screen.findByRole('region', { name: 'Cronología' })
    expect(within(crono).getByRole('heading', { name: 'Miércoles, 23 de diciembre de 2026' })).toBeInTheDocument()
    expect(within(crono).getByText('Trabajo terminado')).toBeInTheDocument()
    expect(within(crono).getByText('Otra anotación del trabajo')).toBeInTheDocument()
    expect(crono.textContent).not.toMatch(/[a-z]_[a-z]/)
  })
})
