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
    const historial = screen.getByRole('region', { name: 'Historial' })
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

  it('historial unificado: alta del registro, cambios de datos, configuración y trabajos en una sola lista (sin «Sin altas ni cambios»)', async () => {
    const t = tablas()
    t.eventos.push({ id: 60, tipo: 'dato_editar', tabla: 'equipos', registro_id: '907', autor: ADMIN,
      datos: { campos: { donde_se_mantiene: { antes: 'CENTRO', despues: 'TALLER' } } }, ocurrido_en: '2026-01-05T10:00:00Z', registrado_en: '2026-01-05T10:00:00Z' })
    t.equipos_configuraciones.push({ id: 'c2', equipo_id: 907, trabajo_equipo_id: 502, consigna: null, unidad_consigna: null, modo: 'Manual',
      tiempos_minutos: null, creado_en: '2026-06-05T11:00:00Z' })
    montar('/equipos/907', { t })
    const historial = await screen.findByRole('region', { name: 'Historial' })
    await userEvent.click(await within(historial).findByRole('button', { name: /Ver los \d+ eventos/ }))
    const titulos = within(historial).getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)
    expect(titulos).toEqual(expect.arrayContaining(['Alta del equipo', 'Datos cambiados', 'Configuración de referencia',
      'Cambio de configuración observado', 'Recogido en el cliente']))
    expect(titulos.filter((x) => x === 'Alta del equipo')).toHaveLength(1)
    expect(historial).toHaveTextContent('Dónde se mantiene: CENTRO → TALLER')
    expect(historial).toHaveTextContent('Consigna 2,5 g/h · Modo Automático · Tiempos 30 min')
    expect(historial).toHaveTextContent('Modo Manual')
    expect(document.body).not.toHaveTextContent('Sin altas ni cambios')
    expect(screen.getAllByRole('heading', { name: 'Historial' })).toHaveLength(1)
    // Abrir los datos no añade otro historial ni otra lista de fotos.
    await userEvent.click(screen.getByRole('button', { name: 'Editar datos' }))
    await screen.findByRole('form', { name: 'Editar equipo' })
    expect(screen.getAllByRole('heading', { name: 'Historial' })).toHaveLength(1)
    expect(screen.queryByText(/^Historial \(\d+\)$/)).toBeNull()
    expect(screen.getAllByRole('heading', { name: /^Fotos/ })).toHaveLength(1)
  })

  it('un alta hecha desde la app sale una vez, como «Alta del equipo» con sus datos (no se repite con la del registro)', async () => {
    const t = tablas()
    t.eventos.push({ id: 61, tipo: 'dato_crear', tabla: 'equipos', registro_id: '907', autor: ADMIN,
      datos: { campos: { modelo: { antes: null, despues: 'Generador ficticio F' } } }, ocurrido_en: '2025-12-10T09:00:00Z', registrado_en: '2025-12-10T09:00:00Z' })
    montar('/equipos/907', { t })
    const historial = await screen.findByRole('region', { name: 'Historial' })
    await userEvent.click(await within(historial).findByRole('button', { name: /Ver los \d+ eventos/ }))
    const altas = within(historial).getAllByRole('listitem').filter((li) => li.querySelector('strong')?.textContent === 'Alta del equipo')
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
    const historial = screen.getByRole('region', { name: 'Historial' })
    await waitFor(() => expect(historial).toHaveTextContent('Recogido en el cliente'))
    expect(historial).toHaveTextContent('Ves lo que has anotado tú')
    expect(await screen.findByText('Solo salen las fotos que has hecho tú.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: /Editar datos|Ver datos|Dar de baja|Cerrar datos/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Datos y configuración' })).toBeNull()
    expect(screen.queryByRole('link', { name: /Ver trabajo|Dar entrada al taller|Entregar|Abrir en Planes SAT|9001-01-01/ })).toBeNull()
    expect(document.body).not.toHaveTextContent(/\b(null|undefined|NaN)\b/)
  })

  it('textoCamposDato usa las etiquetas y formatos de Datos', () => {
    expect(textoCamposDato({ campos: { minutos_estimados: { antes: null, despues: 20 }, numero_serie: { antes: 'A', despues: 'KO-00001' } } }, false))
      .toBe('Minutos estimados: — → 20 · Número de serie: A → KO-00001')
    expect(textoCamposDato(null, true)).toBe('')
  })
})
