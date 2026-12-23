// Ficha única del equipo (encargo de administración del 23/12/2026): una sola ficha en /equipos/:id para consultar, editar
// datos y dar de baja; /datos/equipos/:id redirige; «Editar datos» solo con permiso; fotos e historial una sola vez.
// Solo datos ficticios 9001.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEquipoFicha } from '../pruebas/equipoFichaFicticia'
import { textoCamposDato } from '../lib/fichaEquipo'
import { abrirHistorial, pasos, titulosPasos } from '../pruebas/fichaEquipoPruebas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const ADMIN = '00000000-0000-4000-8000-0000000000b1'
type Tablas = Record<string, Record<string, unknown>[]>

function tablas(): Tablas {
  const t = tablasEquipoFicha()
  Object.assign(t.equipos.find((x) => x.id === 907)!, { donde_se_mantiene: 'TALLER', minutos_estimados: 30, baja_en: null })
  t.usuarios.push({ id: ADMIN, nombre: 'Administración ficticia', rol: 'administracion', activo: true })
  t.motivos_baja_equipo = [{ codigo: 'RECICLAJE', nombre: 'Reciclaje / achatarrado', exige_nota: false, orden: 1, activo: true }]
  Object.assign(t.equipos.find((x) => x.id === 907)!, { baja_motivo: null, baja_nota: null, baja_por: null })
  t.equipos_configuraciones = [{ id: 'c1', equipo_id: 907, trabajo_equipo_id: null, consigna: 2.5, unidad_consigna: 'g/h', modo: 'Automático',
    tiempos_minutos: [30], creado_en: '2026-11-01T10:00:00Z' }]
  return t
}

let ruta = ''
function Ruta() { ruta = useLocation().pathname; return null }

function montar(inicio: string, { rol = 'administracion', t = tablas(), pc = true }: { rol?: string; t?: Tablas; pc?: boolean } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    // fn_dato_editar como la base: comprueba los «antes», aplica los cambios y deja su evento (tabla equipos).
    rpc: async (fn, a) => {
      if (fn === 'fn_dato_editar') {
        const fila = t.equipos.find((x) => String(x.id) === a.p_registro)!
        const antes = a.p_antes as Record<string, unknown>
        if (Object.entries(antes).some(([k, v]) => (fila[k] ?? null) !== v)) return { data: null, error: { message: 'Otra persona ha cambiado este dato', code: '40001' }, status: 409 }
        const cambios = a.p_cambios as Record<string, unknown>
        Object.assign(fila, cambios)
        t.eventos.push({ id: 100 + t.eventos.length, tipo: 'dato_editar', tabla: 'equipos', registro_id: String(fila.id), autor: ADMIN,
          datos: { campos: Object.fromEntries(Object.keys(cambios).map((k) => [k, { antes: antes[k] ?? null, despues: cambios[k] }])) },
          ocurrido_en: '2026-12-23T10:00:00Z', registrado_en: '2026-12-23T10:00:00Z' })
        return { data: fila.id, error: null, status: 200 }
      }
      return { data: null, error: null, status: 200 }
    } })
  render(<MemoryRouter initialEntries={[inicio]}><Ruta /><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, t }
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) => f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Ficha única del equipo', () => {
  it('/datos/equipos/:id redirige a /equipos/:id (los enlaces antiguos no se rompen); el alta sigue en Datos', async () => {
    montar('/datos/equipos/907')
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(ruta).toBe('/equipos/907')
    cleanup()
    montar('/datos/equipos/nuevo?centro_id=1')
    expect(await screen.findByRole('heading', { name: 'Nuevo equipo' })).toBeInTheDocument()
    expect(ruta).toBe('/datos/equipos/nuevo')
  })

  it('la tabla de Configurar → Datos → Equipos lleva a la ficha única; los demás datos no cambian', async () => {
    montar('/datos?tabla=equipos')
    expect(await screen.findByRole('link', { name: /Generador ficticio F/ })).toHaveAttribute('href', '/equipos/907')
  })

  it('«Editar datos» solo para administración; la oficina «Ver datos» (sin cambiar nada); el técnico, nada. Plegado por defecto', async () => {
    montar('/equipos/907')
    const boton = await screen.findByRole('button', { name: 'Editar datos' })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: 'Datos y configuración' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toBeInTheDocument()
    await userEvent.click(boton)
    const bloque = await screen.findByRole('region', { name: 'Datos y configuración' })
    expect(await within(bloque).findByRole('form', { name: 'Editar equipo' })).toBeInTheDocument()
    expect(within(bloque).getByRole('form', { name: 'Nueva configuración de referencia' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar datos' })).toHaveAttribute('aria-expanded', 'true')
    cleanup()

    montar('/equipos/907', { rol: 'oficina' })
    expect(await screen.findByRole('button', { name: 'Dar de baja' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar datos' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Ver datos' }))
    const lectura = await screen.findByRole('region', { name: 'Datos y configuración' })
    await waitFor(() => expect(lectura).toHaveTextContent('Minutos estimados30'))
    expect(within(lectura).queryByRole('form')).toBeNull()
    expect(lectura).toHaveTextContent('Estos datos los cambia administración.')
    cleanup()

    montar('/equipos/907', { rol: 'tecnico', pc: false })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Editar datos|Ver datos|Dar de baja/ })).toBeNull()
  })

  it('guarda los datos desde la ficha (fn_dato_editar con sus «antes»), sin cerrar el bloque, y la cabecera y el historial se ponen al día', async () => {
    const { f } = montar('/equipos/907')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar datos' }))
    const form = await screen.findByRole('form', { name: 'Editar equipo' })
    const minutos = within(form).getByRole('spinbutton', { name: /Minutos estimados/ })
    await waitFor(() => expect(minutos).toHaveValue(30))
    await userEvent.clear(minutos); await userEvent.type(minutos, '45')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(llamadas(f, 'fn_dato_editar')).toHaveLength(1))
    expect(llamadas(f, 'fn_dato_editar')[0]).toMatchObject({ p_tabla: 'equipos', p_registro: '907', p_cambios: { minutos_estimados: 45 }, p_antes: { minutos_estimados: 30 } })
    expect(await screen.findByText('Guardado.')).toBeInTheDocument()
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Historial de trabajos' })).getByRole('button', { name: /Del equipo/ })).toHaveTextContent('3 anotaciones'))
    const historial = await abrirHistorial()
    await waitFor(() => expect(historial).toHaveTextContent('Datos cambiados'))
    expect(historial).toHaveTextContent('Minutos estimados: 30 → 45')
    expect(historial).toHaveTextContent('anotado por Administración ficticia')
    expect(screen.getByRole('region', { name: 'Datos y configuración' })).toBeInTheDocument()

    // El modelo cambia también arriba, en la cabecera de la ficha.
    const modelo = within(screen.getByRole('form', { name: 'Editar equipo' })).getByLabelText(/Modelo/)
    await userEvent.clear(modelo); await userEvent.type(modelo, 'Generador ficticio G')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio G' })).toBeInTheDocument()
  })

  it('validaciones y Deshacer como en Datos: la serie del taller exige KO- y 5 cifras; Deshacer vuelve a lo leído', async () => {
    const { f } = montar('/equipos/907')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar datos' }))
    const form = await screen.findByRole('form', { name: 'Editar equipo' })
    const serie = within(form).getByLabelText(/Número de serie/)
    await waitFor(() => expect(serie).toHaveValue('KO-00007'))
    await userEvent.clear(serie); await userEvent.type(serie, 'KO-7')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/KO- y 5 cifras/)
    expect(llamadas(f, 'fn_dato_editar')).toHaveLength(0)
    await userEvent.click(within(form).getByRole('button', { name: 'Deshacer' }))
    expect(serie).toHaveValue('KO-00007')
  })

  it('un solo historial: los pasos de cada trabajo en su tarjeta y lo del equipo (alta, datos, configuración) en «Del equipo»', async () => {
    const t = tablas()
    t.eventos.push({ id: 60, tipo: 'dato_editar', tabla: 'equipos', registro_id: '907', autor: ADMIN,
      datos: { campos: { donde_se_mantiene: { antes: 'CENTRO', despues: 'TALLER' } } }, ocurrido_en: '2026-01-05T10:00:00Z', registrado_en: '2026-01-05T10:00:00Z' })
    t.equipos_configuraciones.push({ id: 'c2', equipo_id: 907, trabajo_equipo_id: 502, consigna: null, unidad_consigna: null, modo: 'Manual',
      tiempos_minutos: null, creado_en: '2026-06-05T11:00:00Z' })
    montar('/equipos/907', { t })
    const historial = await abrirHistorial()
    const titulos = titulosPasos(historial)
    expect(titulos).toEqual(expect.arrayContaining(['Alta del equipo', 'Datos cambiados', 'Configuración de referencia',
      'Cambio de configuración observado', 'Recogido en el cliente']))
    // El cambio observado en una intervención va en los pasos de su trabajo (T-00004); la referencia, en «Del equipo».
    const t4 = within(historial).getByRole('list', { name: 'Pasos de T-00004' })
    expect(t4).toHaveTextContent('Cambio de configuración observado')
    expect(t4).not.toHaveTextContent('Configuración de referencia')
    expect(titulos.filter((x) => x === 'Alta del equipo')).toHaveLength(1)
    expect(historial).toHaveTextContent('Dónde se mantiene: CENTRO → TALLER')
    expect(historial).toHaveTextContent('Consigna 2,5 g/h · Modo Automático · Tiempos 30 min')
    expect(historial).toHaveTextContent('Modo Manual')
    expect(document.body).not.toHaveTextContent('Sin altas ni cambios')
    expect(screen.getAllByRole('heading', { name: /^Historial/ }).map((h) => h.textContent)).toEqual(['Historial de trabajos', 'Historial de planes'])
    // Abrir los datos no añade otro historial ni otra lista de fotos.
    await userEvent.click(screen.getByRole('button', { name: 'Editar datos' }))
    await screen.findByRole('form', { name: 'Editar equipo' })
    expect(screen.getAllByRole('heading', { name: /^Historial/ })).toHaveLength(2)
    expect(screen.queryByText(/^Historial \(\d+\)$/)).toBeNull()
    expect(screen.getAllByRole('heading', { name: /^Fotos/ })).toHaveLength(1)
  })

  it('un alta hecha desde la app sale una vez, como «Alta del equipo» con sus datos (no se repite con la del registro)', async () => {
    const t = tablas()
    t.eventos.push({ id: 61, tipo: 'dato_crear', tabla: 'equipos', registro_id: '907', autor: ADMIN,
      datos: { campos: { modelo: { antes: null, despues: 'Generador ficticio F' } } }, ocurrido_en: '2025-12-10T09:00:00Z', registrado_en: '2025-12-10T09:00:00Z' })
    montar('/equipos/907', { t })
    const historial = await abrirHistorial()
    const altas = [...historial.querySelectorAll('.ficha-equipo-evento')].filter((li) => li.querySelector('strong')?.textContent === 'Alta del equipo')
    expect(altas).toHaveLength(1)
    expect(altas[0]).toHaveTextContent('Dado de alta en la app · Modelo: Generador ficticio F')
    expect(altas[0]).toHaveTextContent('anotado por Administración ficticia')
  })

  it('técnico (móvil): entra, sin «Editar datos» ni «Dar de baja», y con lo que los permisos le dejan leer (como la base: sus eventos, sus fotos, su nombre) sale la ficha sin errores', async () => {
    const t = tablas()
    // Lo que devolvería la base al técnico con RLS: solo sus eventos (autor = él), sus fotos y su usuario; lo demás no llega.
    const TEC = '00000000-0000-4000-8000-0000000000a1'
    t.eventos = t.eventos.filter((e) => e.autor === TEC)
    t.usuarios = t.usuarios.filter((u) => u.id === TEC)
    t.fotos = []
    montar('/equipos/907', { rol: 'tecnico', t, pc: false })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    expect(ruta).toBe('/equipos/907')
    const historial = await abrirHistorial()
    await waitFor(() => expect(pasos(historial).some((x) => x.includes('Recogido en el cliente'))).toBe(true))
    expect(historial).toHaveTextContent('Ves lo que has anotado tú')
    expect(await screen.findByText('Solo salen las fotos que has hecho tú.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: /Editar datos|Ver datos|Dar de baja|Cerrar datos/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Datos y configuración' })).toBeNull()
    expect(screen.queryByRole('link', { name: /Ver trabajo|Dar entrada al taller|Entregar|Abrir en Planes SAT|9001-01-01/ })).toBeNull()
    expect(document.body).not.toHaveTextContent(/\b(null|undefined|NaN)\b/)
  })

  it('«Historial de trabajos»: una tarjeta por trabajo (más reciente arriba) con fechas, situación, resultado y técnico; «Ver último trabajo» arriba', async () => {
    const t = tablas()
    const te = (id: number) => t.trabajo_equipos.find((x) => x.id === id)!.trabajos as Record<string, unknown>
    Object.assign(te(503), { tecnico_id: '00000000-0000-4000-8000-0000000000a1' })
    Object.assign(te(502), { cerrado_en: '2026-06-20T10:00:00Z', tecnico_id: '00000000-0000-4000-8000-0000000000a1' })
    t.servicios = [
      { id: 1, plan_id: '9001-01-01', trabajo_id: 4, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-06-05', origen: 'APP', anulado: false },
      { id: 2, plan_id: '9001-01-01', trabajo_id: 2, tipo: 'REPARACION', resultado: 'PARCIAL', fecha: '2026-03-12', origen: 'APP', anulado: true },   // anulado: no cuenta
    ]
    montar('/equipos/907', { t })
    expect(await screen.findByRole('link', { name: 'Ver último trabajo T-00013' })).toHaveAttribute('href', '/trabajos/13')
    const bloque = screen.getByRole('region', { name: 'Historial de trabajos' })
    const filas = within(within(bloque).getByRole('list', { name: 'Trabajos del equipo' })).getAllByRole('listitem')
    expect(filas.map((f) => f.querySelector('strong')?.textContent)).toEqual(['T-00013 · Mantenimiento', 'T-00004 · Mantenimiento', 'T-00002 · Reparación'])
    expect(filas[0]).toHaveTextContent('Abierto el 15/12/2026 · sin cerrar')
    expect(filas[0]).toHaveTextContent('Recogido, de camino al taller')
    expect(filas[0]).toHaveTextContent('Técnico: Técnico A ficticio')
    expect(within(filas[0]).getByRole('link', { name: 'T-00013' })).toHaveAttribute('href', '/trabajos/13')
    expect(filas[1]).toHaveTextContent('Abierto el 01/06/2026 · cerrado el 20/06/2026')
    expect(filas[1]).toHaveTextContent('Entregado el 14/06/2026')
    expect(filas[1]).toHaveTextContent('Resultado: Realizado (05/06/2026)')
    expect(filas[2]).toHaveTextContent('Entregado el 14/03/2026 · sustituido mientras se reparaba')
    expect(filas[2]).toHaveTextContent('Sin resultado registrado')
    // Plegadas: al abrir una, sus pasos.
    expect(within(filas[1]).queryByRole('list', { name: 'Pasos de T-00004' })).toBeNull()
    await userEvent.click(within(filas[1]).getByRole('button', { name: /Ver 3 pasos/ }))
    expect(within(within(filas[1]).getByRole('list', { name: 'Pasos de T-00004' })).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent))
      .toEqual(['Entregado al cliente', 'Recogido en el cliente', 'Terminado'])
    expect(screen.queryByRole('region', { name: 'Historial' })).toBeNull()                       // ya no hay dos historiales
    expect(document.body).not.toHaveTextContent(/\b(null|undefined|NaN)\b/)
  })

  it('trabajo anulado y equipo mantenido en el centro, y el técnico ve el código sin enlace', async () => {
    const t = tablas()
    t.trabajo_equipos.push({ id: 510, trabajo_id: 20, equipo_id: 907, cantidad: 1, situacion: 'TERMINADO', terminado_en: '2026-12-20', entregado_en: null, anulado: false,
      trabajos: { id: 20, tipo: 'MANTENIMIENTO', estado: 'ANULADO', plan_id: '9001-01-01', donde_se_hace: 'CENTRO', abierto_en: '2026-12-20T08:00:00Z', anulado_en: '2026-12-21T08:00:00Z' } })
    montar('/equipos/907', { t, rol: 'tecnico', pc: false })
    const bloque = await screen.findByRole('region', { name: 'Historial de trabajos' })
    const t20 = await within(bloque).findByRole('listitem', { name: 'T-00020 · Mantenimiento' })
    expect(t20).toHaveTextContent('Anulado')
    expect(t20).toHaveTextContent('Abierto el 20/12/2026 · anulado el 21/12/2026')
    expect(t20).toHaveTextContent('Mantenido en el centro el 20/12/2026')
    expect(within(bloque).queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryByRole('link', { name: /Ver último trabajo/ })).toBeNull()
  })

  it('cabecera: insignia de estado, «Dar de baja» en rojo; primer bloque: de quién es · plan (tipo de SAT en negrita, vencimiento y días) · dónde está', async () => {
    const t = tablas()
    t.planes = [{ id: '9001-01-01', modalidad_sat: 'RUTA_TALLER' }]
    montar('/equipos/907', { t })
    expect(await screen.findByText('De alta')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toHaveClass('secundario', 'peligro')   // abre: borde rojo
    const bloque = screen.getByRole('region', { name: 'Situación del equipo' })
    expect(within(bloque).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['De quién es', 'Plan', 'Dónde está ahora'])
    const dueno = within(bloque).getByRole('group', { name: 'De quién es' })
    expect(dueno).toHaveTextContent('9001 Cliente ficticio 9001centro 01 · Centro ficticio 01 · Municipio ficticio')
    const plan = within(bloque).getByRole('group', { name: 'Plan' })
    expect(within(plan).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    await waitFor(() => expect(plan).toHaveTextContent('9001-01-01 · SAT Ruta Taller'))
    expect(within(plan).getByText('SAT Ruta Taller').tagName).toBe('STRONG')
    expect(plan).toHaveTextContent('Vence el 20/06/2027 · AL DÍA')
    expect(plan).toHaveTextContent('quedan 180 días')
    expect(within(bloque).getByRole('group', { name: 'Dónde está ahora' })).toHaveTextContent('Recogido, de camino al taller')
    // Lo de abajo, en su orden: historiales, fotos, otros equipos del centro (23/12, 13:43) y, al final, «Datos y configuración» (plegado).
    await screen.findByRole('region', { name: 'Otros equipos de este centro' })
    const titulos = [...document.querySelectorAll('.ficha-equipo h2')].map((h) => h.textContent)
    expect(titulos).toEqual(['Historial de trabajos', 'Historial de planes', 'Sustituciones', 'Fotos del equipo', 'Otros equipos de este centro (1)'])
    await userEvent.click(screen.getByRole('button', { name: 'Editar datos' }))
    const datos = await screen.findByRole('region', { name: 'Datos y configuración' })
    const fotos = screen.getByRole('region', { name: 'Fotos del equipo' })
    expect(fotos.compareDocumentPosition(datos) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('plan vencido y sin tipo de SAT («Sin definir», sin negrita); sin plan, «Sin plan de mantenimiento»; sin sustituciones, no sale el bloque', async () => {
    const t = tablas()
    Object.assign(t.v_equipos_situacion.find((x) => x.equipo_id === 907)!, { vencimiento: '2026-03-27', dias_vencimiento: -271, estado_plan: 'VENCIDO' })
    t.planes = [{ id: '9001-01-01', modalidad_sat: null }]
    t.eventos = t.eventos.filter((e) => e.tipo !== 'trabajo_equipo_sustituir')
    montar('/equipos/907', { t })
    const plan = await screen.findByRole('group', { name: 'Plan' })
    await waitFor(() => expect(plan).toHaveTextContent('Sin definir'))
    expect(within(plan).getByText('Sin definir').tagName).not.toBe('STRONG')
    expect(plan).toHaveTextContent('Vence el 27/03/2026 · VENCIDO')
    expect(plan).toHaveTextContent('vencido hace 271 días')
    expect(screen.queryByRole('region', { name: 'Sustituciones' })).toBeNull()
    cleanup()
    const u = tablas()
    Object.assign(u.v_equipos_situacion.find((x) => x.equipo_id === 907)!, { plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null })
    montar('/equipos/907', { t: u })
    expect(await screen.findByRole('group', { name: 'Plan' })).toHaveTextContent('Sin plan de mantenimiento')
  })

  it('«Historial de planes»: una tarjeta por plan con tipo de SAT, periodo, periodicidad, vencimiento y sus mantenimientos en ese periodo (con los del Excel)', async () => {
    const t = tablas()
    const centro = { numero: '01', nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } }
    t.plan_equipos = [
      { id: 1, plan_id: '9001-02-01', equipo_id: 907, alta_en: '2024-01-10', baja_en: '2025-06-30', planes: { id: '9001-02-01', periodicidad_meses: 6, modalidad_sat: 'MENSAJERIA', centros: { ...centro, numero: '02', nombre: 'Centro ficticio 02' } } },
      { id: 2, plan_id: '9001-01-01', equipo_id: 907, alta_en: '2025-07-01', baja_en: null, planes: { id: '9001-01-01', periodicidad_meses: 12, modalidad_sat: 'RUTA_TALLER', centros: centro } },
    ]
    t.v_vencimientos = [{ plan_id: '9001-01-01', vencimiento: '2027-06-20', dias: 180, estado: 'AL DÍA', periodicidad_aplicada: 12 },
      { plan_id: '9001-02-01', vencimiento: '2026-01-01', dias: -1, estado: 'VENCIDO', periodicidad_aplicada: 6 }]
    t.servicios = [
      { id: 10, plan_id: '9001-01-01', trabajo_id: 4, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2026-06-05', origen: 'APP', anulado: false },
      { id: 11, plan_id: '9001-01-01', trabajo_id: null, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-09-01', origen: 'MIGRACION', anulado: false },
      { id: 12, plan_id: '9001-01-01', trabajo_id: null, tipo: 'MANTENIMIENTO', resultado: 'REALIZADO', fecha: '2025-01-01', origen: 'MIGRACION', anulado: false }, // antes de entrar
      { id: 13, plan_id: '9001-01-01', trabajo_id: 2, tipo: 'REPARACION', resultado: 'REALIZADO', fecha: '2026-03-12', origen: 'APP', anulado: false },       // no es mantenimiento
      { id: 14, plan_id: '9001-01-01', trabajo_id: null, tipo: 'MANTENIMIENTO', resultado: 'PARCIAL', fecha: '2026-02-01', origen: 'APP', anulado: true },     // anulado
      { id: 15, plan_id: '9001-02-01', trabajo_id: null, tipo: 'MANTENIMIENTO', resultado: 'PARCIAL', fecha: '2024-07-15', origen: 'MIGRACION', anulado: false },
    ]
    montar('/equipos/907', { t })
    const bloque = await screen.findByRole('region', { name: 'Historial de planes' })
    const tarjetas = await within(bloque).findAllByRole('listitem', { name: /^Plan / })
    expect(tarjetas.map((x) => x.getAttribute('aria-label'))).toEqual(['Plan 9001-01-01', 'Plan 9001-02-01'])
    const actual = tarjetas[0]
    expect(within(actual).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(within(actual).getByText('SAT Ruta Taller').tagName).toBe('STRONG')
    expect(actual).toHaveTextContent('Actual')
    expect(actual).toHaveTextContent('9001 Cliente ficticio 9001 · centro 01 · Centro ficticio 01 · Municipio ficticio')
    expect(actual).toHaveTextContent('En el plan desde el 01/07/2025 hasta hoy')
    expect(actual).toHaveTextContent('Cada 12 meses · vence el 20/06/2027 · AL DÍA')
    // El plan actual sale con sus mantenimientos abiertos: los del periodo, de tipo mantenimiento y no anulados.
    const mant = within(actual).getByRole('list', { name: 'Mantenimientos del plan 9001-01-01' })
    expect(within(mant).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['05/06/2026RealizadoT-00004', '01/09/2025RealizadoImportado del Excel'])
    const anterior = tarjetas[1]
    expect(anterior).toHaveTextContent('Anterior')
    expect(within(anterior).getByText('SAT Mensajería').tagName).toBe('STRONG')
    expect(anterior).toHaveTextContent('En el plan desde el 10/01/2024 hasta el 30/06/2025')
    expect(anterior).not.toHaveTextContent('vence el')                                           // el vencimiento es del plan actual
    await userEvent.click(within(anterior).getByRole('button', { name: /1 mantenimiento/ }))
    expect(within(anterior).getByRole('list', { name: 'Mantenimientos del plan 9001-02-01' })).toHaveTextContent('15/07/2024ParcialImportado del Excel')
    expect(bloque).toHaveTextContent('Los mantenimientos se anotan por plan')
  })

  it('técnico: si la base no le deja leer planes ni servicios, «Historial de planes» no sale y no hay errores', async () => {
    const t = tablas()
    montar('/equipos/907', { t, rol: 'tecnico', pc: false })
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })).toBeInTheDocument()
    await screen.findByRole('region', { name: 'Historial de trabajos' })
    expect(screen.queryByRole('region', { name: 'Historial de planes' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('textoCamposDato usa las etiquetas y formatos de Datos', () => {
    expect(textoCamposDato({ campos: { minutos_estimados: { antes: null, despues: 20 }, numero_serie: { antes: 'A', despues: 'KO-00001' } } }, false))
      .toBe('Minutos estimados: — → 20 · Número de serie: A → KO-00001')
    expect(textoCamposDato(null, true)).toBe('')
  })
})

describe('Ficha del equipo · diseño nuevo (23/12/2026)', () => {
  it.each([['tecnico', false, false], ['tecnico', true, true], ['oficina', false, true]] as const)('%s, PC %s: diseño nuevo %s (el técnico en el móvil conserva el suyo)', async (rol, pc, nuevo) => {
    montar('/equipos/907', { rol, pc })
    const situacion = await screen.findByRole('region', { name: 'Situación del equipo' })
    expect(document.querySelector('.ficha-equipo')!.classList.contains('fv')).toBe(nuevo)
    expect(situacion.closest('header') !== null).toBe(nuevo)
    // En los dos, de quién es · plan · dónde está ahora, en ese orden.
    expect([...situacion.querySelectorAll('[role=group]')].map((g) => g.getAttribute('aria-label'))).toEqual(['De quién es', 'Plan', 'Dónde está ahora'])
  })
})
