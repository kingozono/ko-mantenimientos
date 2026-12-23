// Configuración y mediciones (#153) con datos ficticios: validaciones, referencia vigente, alta de
// referencia (administración), mediciones y cambios observados en una intervención, reintento sin duplicar.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos } from '../pruebas/datosFicticios'
import { numero, textoConfiguracion, tiempos, validarConfiguracion } from '../lib/configuracion'
import { IntervencionEquipo } from './ConfiguracionEquipo'
import { abrirHistorial } from '../pruebas/fichaEquipoPruebas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const conf = (id: string, creado: string, extra: Record<string, unknown>) => ({
  id, equipo_id: 501, trabajo_equipo_id: null, consigna: null, unidad_consigna: null, modo: null, tiempos_minutos: null, creado_en: creado, ...extra,
})
const CONFS = [
  conf('c2', '2026-12-02T10:00:00Z', { trabajo_equipo_id: 9, modo: 'Manual' }),               // observado: no es referencia
  conf('c1', '2026-12-01T10:00:00Z', { consigna: 2.5, unidad_consigna: 'g/h', modo: 'Automático', tiempos_minutos: [30, 15] }),
]

describe('Configuración: validaciones', () => {
  it('números con coma, tiempos en minutos y consigna con unidad', () => {
    expect(numero('0,05')).toBe(0.05)
    expect(numero('')).toBeNull()
    expect(numero('-1')).toBeNaN()
    expect(tiempos('10, 20;5')).toEqual([10, 20, 5])
    expect(tiempos('10 min')).toEqual({ error: 'Los tiempos van en minutos enteros, separados por comas.' })
    expect(validarConfiguracion({ consigna: '2', unidad: '', modo: '', tiempos: '' })).toEqual({ error: 'La consigna y su unidad van juntas.' })
    expect(validarConfiguracion({ consigna: '', unidad: '', modo: '', tiempos: '' })).toEqual({ error: 'Indica al menos la consigna, el modo o los tiempos.' })
    expect(validarConfiguracion({ consigna: '2,5', unidad: 'g/h', modo: ' Auto ', tiempos: '30' }))
      .toEqual({ consigna: 2.5, unidad_consigna: 'g/h', modo: 'Auto', tiempos_minutos: [30] })
    expect(textoConfiguracion(CONFS[1] as never)).toBe('Consigna 2,5 g/h · Modo Automático · Tiempos 30, 15 min')
  })
})

describe('Configuración en la ficha del equipo', () => {
  // Ficha única (23/12/2026): /datos/equipos/501 lleva a /equipos/501; la configuración está en «Datos y configuración».
  function montar(rol = 'administracion') {
    const tablas = { ...tablasDatos(), equipos_configuraciones: CONFS.map((c) => ({ ...c })) }
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true },
      rpc: async () => ({ data: null, error: null, status: 200 }) })
    render(<MemoryRouter initialEntries={['/datos/equipos/501']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return { f, tablas }
  }

  const abrirDatos = async (boton: string) => userEvent.click(await screen.findByRole('button', { name: boton }))

  it('muestra la referencia vigente (la última sin intervención); su historial va en el del equipo', async () => {
    montar('oficina')
    await abrirDatos('Ver datos')
    expect(await screen.findByLabelText('Referencia vigente')).toHaveTextContent('Consigna 2,5 g/h · Modo Automático · Tiempos 30, 15 min')
    expect(screen.queryByText('Historial (2)')).toBeNull()                                              // no se repite
    const historial = await abrirHistorial()
    await waitFor(() => expect(historial).toHaveTextContent('Configuración de referencia'))
    expect(historial).toHaveTextContent('Consigna 2,5 g/h · Modo Automático · Tiempos 30, 15 min')
    expect(historial).toHaveTextContent('Cambio de configuración observado')
    expect(screen.queryByRole('form', { name: 'Nueva configuración de referencia' })).toBeNull()      // oficina no la cambia
  })

  it('administración guarda una referencia nueva desde la ficha y sale en el historial', async () => {
    const { tablas, f } = montar()
    await abrirDatos('Editar datos')
    const form = await screen.findByRole('form', { name: 'Nueva configuración de referencia' })
    const lecturasFicha = () => f.from.mock.calls.filter(([t]) => t === 'v_equipos_situacion').length
    const antes = lecturasFicha()
    await userEvent.type(within(form).getByLabelText('Consigna'), '3')
    await userEvent.type(within(form).getByLabelText('Unidad'), 'g/h')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar referencia' }))
    await waitFor(() => expect(tablas.equipos_configuraciones).toHaveLength(3))
    expect(tablas.equipos_configuraciones[2]).toMatchObject({ equipo_id: 501, trabajo_equipo_id: null, consigna: 3, unidad_consigna: 'g/h', modo: null, tiempos_minutos: null })
    // La ficha (con su historial) se relee sin cerrar el bloque.
    await waitFor(() => expect(lecturasFicha()).toBeGreaterThan(antes))
    expect(screen.getByRole('region', { name: 'Datos y configuración' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Nueva configuración de referencia' })).toBeInTheDocument()
  })
})

describe('Mediciones y ajustes en una intervención', () => {
  function montar(fallos = 0) {
    const tablas = { equipos_configuraciones: CONFS.map((c) => ({ ...c })), equipos_mediciones: [] as Record<string, unknown>[] }
    const f = clienteFalso({ tablas })
    const original = f.cliente.from.bind(f.cliente)
    let quedan = fallos
    // Primer envío de la medición: se corta la red (el registro no llega).
    ;(f.cliente as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      const q = original(t) as unknown as Record<string, unknown>
      if (t !== 'equipos_mediciones' || quedan <= 0) return q
      return { ...q, insert: () => { quedan--; return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch' } }) } }
    }
    render(<IntervencionEquipo cliente={f.cliente} equipoId={501} trabajoEquipoId={9} nombre="Generador ficticio A" />)
    return { tablas }
  }

  it('medición con su unidad fija y fase; el reintento lleva el mismo id', async () => {
    const { tablas } = montar(1)
    await userEvent.click(screen.getByRole('button', { name: 'Mediciones y ajustes de Generador ficticio A' }))
    expect(await screen.findByText(/Consigna 2,5 g\/h/)).toBeInTheDocument()
    // #349: fuera del Taller (Recogida, móvil) el texto y la distribución siguen como antes
    expect(screen.getByText(/Necesitan conexión/)).toBeInTheDocument()
    expect(screen.queryByText(/requiere conexión/)).toBeNull()
    const form = screen.getByRole('form', { name: 'Nueva medición' })
    await userEvent.selectOptions(within(form).getByLabelText('Qué se mide'), 'OZONO_AGUA')
    expect(within(form).getByLabelText('Valor (mg/L)')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Valor (mg/L)'), '0,4')
    await userEvent.selectOptions(within(form).getByLabelText('Momento'), 'DESPUES')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar medición' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indica el punto de medida y el instrumento.')
    await userEvent.type(within(form).getByLabelText('Punto de medida'), 'Salida del depósito')
    await userEvent.type(within(form).getByLabelText('Instrumento'), 'Medidor ficticio')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar medición' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no se duplica')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar medición' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Medición guardada.')
    expect(tablas.equipos_mediciones).toHaveLength(1)
    expect(tablas.equipos_mediciones[0]).toMatchObject({ equipo_id: 501, trabajo_equipo_id: 9, magnitud: 'OZONO_AGUA', valor: 0.4,
      unidad: 'mg/L', fase: 'DESPUES', punto: 'Salida del depósito', instrumento: 'Medidor ficticio' })
    expect(await screen.findByRole('list', { name: 'Mediciones de esta intervención' })).toHaveTextContent('Después · Ozono en agua: 0,4 mg/L')
  })

  it('cambio de configuración observado, ligado a la intervención', async () => {
    const { tablas } = montar()
    await userEvent.click(screen.getByRole('button', { name: 'Mediciones y ajustes de Generador ficticio A' }))
    const form = await screen.findByRole('form', { name: 'Cambio de configuración observado' })
    await userEvent.type(within(form).getByLabelText('Modo'), 'Manual')
    await userEvent.click(within(form).getByRole('button', { name: 'Anotar cambio' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Cambio anotado.')
    expect(tablas.equipos_configuraciones.at(-1)).toMatchObject({ equipo_id: 501, trabajo_equipo_id: 9, modo: 'Manual', consigna: null })
  })
})
