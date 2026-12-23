// Diagnóstico por equipo (encargo 3 del móvil V1.2, 23/12/2026) con datos ficticios 9001: botón en el Taller (REP y DIA),
// pantalla del técnico por la cola del móvil y lectura en la ficha del trabajo de la oficina.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { YO, tablasTaller } from '../pruebas/tallerFicticio'
import { argsDiagnostico, leerHoras, seDiagnostica, TEXTO_DIAGNOSTICADO, TEXTO_NO_DISPONIBLE } from '../lib/diagnostico'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

/** Taller ficticio con el trabajo 63 como DIA y el 61 como reparación (para el diagnóstico). */
function tablas(diagnosticos: Record<string, unknown>[] = []) {
  const t = tablasTaller() as Record<string, Record<string, unknown>[]>
  t.trabajos = t.trabajos.map((w) => (w.id === 61 ? { ...w, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-01-01' }
    : w.id === 63 ? { ...w, tipo: 'DIA', estado: 'ABIERTO', plan_id: '9001-03-01', tecnico_id: YO }
    : w.id === 62 ? { ...w, estado: 'ABIERTO', plan_id: '9001-02-01' } : w))
  t.trabajo_diagnosticos = diagnosticos
  return t
}
const diag = (id: number, fila: number, trabajo: number, extra: Record<string, unknown> = {}) => ({
  id, trabajo_id: trabajo, trabajo_equipo_id: fila, averia: 'No arranca (ficticio)', causa: 'Fuente ficticia', necesita: 'Fuente nueva ficticia',
  horas_estimadas: 1.5, autor: YO, diagnosticado_en: '2026-12-23T09:15:00Z', origen: 'MOVIL', sustituido_en: null, ...extra,
})

/** Cliente cuya base aún no tiene `trabajo_diagnosticos` (migración sin aplicar). */
function sinTabla(c: SupabaseClient): SupabaseClient {
  const from = c.from.bind(c)
  return { ...c, from: (t: string) => (t === 'trabajo_diagnosticos'
    ? consultaFalsa([], { code: 'PGRST205', message: "Could not find the table 'public.trabajo_diagnosticos' in the schema cache" })
    : from(t)) } as unknown as SupabaseClient
}

function montar(ruta: string, opciones: { t?: Record<string, unknown[]>; rol?: string; envolver?: (c: SupabaseClient) => SupabaseClient; rpc?: typeof sinRed } = {}) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, tablas: opciones.t ?? tablas(), rpc: async () => opciones.rpc ?? sinRed,
    perfil: { nombre: 'Persona ficticia', rol: opciones.rol ?? 'tecnico', activo: true } })
  const cliente = opciones.envolver ? opciones.envolver(f.cliente) : f.cliente
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
async function abrir(n: number) {
  const t = await screen.findByRole('article', { name: `Trabajo ${n}` })
  const cab = t.querySelector('h2 button') as HTMLElement | null
  if (cab && cab.getAttribute('aria-expanded') === 'false') await userEvent.click(cab)
  return t
}

afterEach(() => { cleanup(); localStorage.clear() })

describe('lib/diagnostico', () => {
  it('solo en reparaciones y diagnósticos', () => {
    expect(['REPARACION', 'DIA', 'MANTENIMIENTO', 'INC', '', null].map(seDiagnostica)).toEqual([true, true, false, false, false, false])
  })
  it('horas con coma o punto, dos decimales como mucho, entre 0 y 999', () => {
    expect(['', '1', '1,5', '0.25', '999', '1000', '-1', '1,255', 'uno'].map(leerHoras)).toEqual([null, 1, 1.5, 0.25, 999, 'mal', 'mal', 'mal', 'mal'])
  })
  it('«qué le pasa» es obligatorio; los apartados vacíos no se envían', () => {
    expect(argsDiagnostico(7, { averia: '  ', causa: '', necesita: '', horas: '' })).toEqual({ error: 'Escribe qué le pasa al equipo.' })
    expect(argsDiagnostico(7, { averia: ' Ruido ', causa: '', necesita: ' Junta ', horas: '0,5' }))
      .toEqual({ args: { trabajo_equipo_id: 7, averia: 'Ruido', necesita: 'Junta', horas_estimadas: 0.5 } })
    expect(argsDiagnostico(7, { averia: 'x', causa: '', necesita: '', horas: '2 h' })).toHaveProperty('error')
  })
})

describe('Taller: botón «Diagnóstico» por equipo', () => {
  it('sale en reparaciones (secundario) y en diagnósticos (principal); no en mantenimientos', async () => {
    montar('/taller')
    const rep = await abrir(61)
    const l = within(within(rep).getByRole('listitem', { name: 'Generador ficticio A · nº FIC-0001' })).getByRole('link', { name: /Diagnóstico de/ })
    expect(l).toHaveAttribute('href', '/trabajos/61/diagnostico/1')
    expect(l.className).toContain('secundario')
    const dia = await abrir(63)
    expect(within(dia).getByRole('link', { name: /Diagnóstico de/ }).className).toContain('boton-grande')
    const mto = await abrir(62)
    expect(within(mto).queryByRole('link', { name: /Diagnóstico de/ })).toBeNull()
  })

  it('con diagnóstico vigente: «Diagnosticado · presupuesto en oficina» y «Ver o corregir diagnóstico»', async () => {
    montar('/taller', { t: tablas([diag(1, 1, 61)]) })
    const rep = await abrir(61)
    const f = within(rep).getByRole('listitem', { name: 'Generador ficticio A · nº FIC-0001' })
    expect(await within(f).findByText(TEXTO_DIAGNOSTICADO)).toBeInTheDocument()
    expect(within(f).getByRole('link', { name: /Diagnóstico de/ })).toHaveTextContent('Ver o corregir diagnóstico')
    expect(within(within(rep).getByRole('listitem', { name: 'Generador ficticio A · nº FIC-0002' })).queryByText(TEXTO_DIAGNOSTICADO)).toBeNull()
  })

  it('sin la tabla en la base (migración sin aplicar), el taller funciona igual y no marca nada', async () => {
    montar('/taller', { envolver: sinTabla })
    const rep = await abrir(61)
    expect(within(rep).getAllByRole('link', { name: /Diagnóstico de/ }).length).toBeGreaterThan(0)
    expect(within(rep).queryByText(TEXTO_DIAGNOSTICADO)).toBeNull()
  })
})

describe('Pantalla Diagnóstico (móvil)', () => {
  it('guarda en la cola la operación trabajo_equipo_diagnosticar con los datos del equipo; sin precios ni presupuesto', async () => {
    const { almacen } = montar('/trabajos/61/diagnostico/1')
    expect(await screen.findByText(/En el móvil solo se diagnostica/)).toBeInTheDocument()
    expect(screen.getByText('Generador ficticio A · nº FIC-0001')).toBeInTheDocument()
    expect(screen.queryByText(/presupuesto valorado/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /presupuesto/i })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar diagnóstico a la oficina' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe qué le pasa al equipo.')
    await userEvent.type(screen.getByLabelText('Qué le pasa al equipo'), 'No arranca (ficticio)')
    await userEvent.type(screen.getByLabelText('Causa'), 'Fuente ficticia')
    await userEvent.type(screen.getByLabelText('Qué haría falta'), 'Fuente nueva ficticia')
    await userEvent.type(screen.getByLabelText('Tiempo de trabajo estimado (horas)'), '1,5')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar diagnóstico a la oficina' }))
    expect(await screen.findByText('Diagnóstico guardado.')).toBeInTheDocument()
    const a = (await almacen.todas()).filter((x) => x.operacion === 'trabajo_equipo_diagnosticar')
    expect(a.map((x) => x.args)).toEqual([{ trabajo_equipo_id: 1, averia: 'No arranca (ficticio)', causa: 'Fuente ficticia',
      necesita: 'Fuente nueva ficticia', horas_estimadas: 1.5 }])
    expect(screen.getByText('Pendiente de enviar')).toBeInTheDocument()
  })

  it('si llega en CONFLICTO no dice que la oficina ya lo tiene: queda pendiente de resolución y la anotación se conserva', async () => {
    const conflicto = { data: { estado: 'CONFLICTO', resultado: null, conflicto_id: 7 }, error: null, status: 200 }
    const { almacen } = montar('/trabajos/61/diagnostico/1', { rpc: conflicto as unknown as typeof sinRed })
    await userEvent.type(await screen.findByLabelText('Qué le pasa al equipo'), 'Motor bloqueado (ficticio)')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar diagnóstico a la oficina' }))
    expect(await screen.findByText('Diagnóstico guardado.')).toBeInTheDocument()
    expect(await screen.findByText('Pendiente de resolución por la oficina')).toBeInTheDocument()
    expect(screen.getByText(/todavía no se ha aplicado/)).toBeInTheDocument()
    expect(screen.queryByText(/La oficina ya lo tiene/)).toBeNull()
    const a = (await almacen.todas()).filter((x) => x.operacion === 'trabajo_equipo_diagnosticar')
    expect(a.map((x) => [x.estado, x.args.averia])).toEqual([['CONFLICTO', 'Motor bloqueado (ficticio)']])
    // Al corregir se parte de lo anotado (no aplicado) y sigue el aviso de que la oficina lo tiene pendiente.
    await userEvent.click(screen.getByRole('button', { name: 'Corregir' }))
    expect(await screen.findByDisplayValue('Motor bloqueado (ficticio)')).toBeInTheDocument()
    expect(screen.getByText('Pendiente de resolución por la oficina')).toBeInTheDocument()
    expect(screen.queryByText(/La oficina ya lo tiene/)).toBeNull()
  })

  it('con diagnóstico vigente, lo trae para corregirlo', async () => {
    montar('/trabajos/61/diagnostico/1', { t: tablas([diag(1, 1, 61)]) })
    expect(await screen.findByDisplayValue('No arranca (ficticio)')).toBeInTheDocument()
    expect(screen.getByDisplayValue('1,5')).toBeInTheDocument()
    expect(screen.getByText(TEXTO_DIAGNOSTICADO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar diagnóstico corregido a la oficina' })).toBeInTheDocument()
  })

  it('si la base aún no tiene el diagnóstico, lo dice y no encola nada', async () => {
    const { almacen } = montar('/trabajos/61/diagnostico/1', { envolver: sinTabla })
    expect(await screen.findByText(TEXTO_NO_DISPONIBLE)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enviar diagnóstico/ })).toBeNull()
    expect((await almacen.todas()).filter((x) => x.operacion === 'trabajo_equipo_diagnosticar')).toEqual([])
  })

  it('en un mantenimiento no se ofrece el formulario', async () => {
    montar('/trabajos/62/diagnostico/3')
    expect(await screen.findByText('El diagnóstico es de los trabajos de reparación y de diagnóstico.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enviar diagnóstico/ })).toBeNull()
  })

  it('la oficina no lo escribe desde el móvil: lo consulta en la ficha', async () => {
    montar('/trabajos/61/diagnostico/1', { rol: 'oficina' })
    expect(await screen.findByText(/La oficina lo ve en la ficha del trabajo/)).toBeInTheDocument()
  })
})

describe('Ficha del trabajo (oficina): diagnóstico de cada equipo, solo lectura', () => {
  function tablasFicha(diagnosticos: Record<string, unknown>[]) {
    return {
      trabajos: [{ id: 61, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: YO,
        abierto_en: '2026-12-20T09:00:00Z', cerrado_en: null, notas: null,
        planes: { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }, id: '9001-01-01' } }],
      trabajo_equipos: [{ id: 1, trabajo_id: 61, equipo_id: 901, cantidad: 1, situacion: 'EN_TALLER', anulado: false,
        equipos: { modelo: 'Generador ficticio A', numero_serie: 'FIC-0001' } }],
      usuarios: [{ id: YO, nombre: 'Técnico ficticio' }],
      fotos: [{ id: 5, ruta_storage: 'trabajo_equipos/1/00000000-0000-4000-8000-0000000000f1.jpg', tabla: 'trabajo_equipos', registro_id: 1, estado_envio: 'ENVIADA' }],
      trabajo_diagnosticos: diagnosticos,
      eventos: [],
    }
  }
  it('enseña avería, causa, qué haría falta, horas, autor y fotos; sin botones para cambiarlo', async () => {
    montar('/trabajos/61', { rol: 'oficina', t: tablasFicha([diag(1, 1, 61)]) })
    const s = await screen.findByRole('region', { name: 'Diagnóstico de los equipos' })
    expect(await within(s).findByText('No arranca (ficticio)')).toBeInTheDocument()
    expect(within(s).getByText('Fuente ficticia')).toBeInTheDocument()
    expect(within(s).getByText('Fuente nueva ficticia')).toBeInTheDocument()
    expect(within(s).getByText('1,5 h')).toBeInTheDocument()
    await waitFor(() => expect(within(s).getByText('Generador ficticio A · nº FIC-0001')).toBeInTheDocument())
    expect(within(s).getByText(/Técnico ficticio · móvil/)).toBeInTheDocument()
    expect(within(s).getByText(TEXTO_DIAGNOSTICADO)).toBeInTheDocument()
    await userEvent.click(within(s).getByRole('button', { name: 'Ver foto 1' }))
    expect(await within(s).findByRole('img')).toHaveAttribute('src', expect.stringContaining('firmado.invalid/fotos/trabajo_equipos/1/'))
    expect(within(s).queryByRole('textbox')).toBeNull()
  })
  it('sin diagnósticos lo dice; sin la tabla en la base no sale el apartado; en un mantenimiento tampoco', async () => {
    montar('/trabajos/61', { rol: 'oficina', t: tablasFicha([]) })
    expect(await screen.findByText('Todavía no hay ningún equipo diagnosticado.')).toBeInTheDocument()
    cleanup()
    montar('/trabajos/61', { rol: 'oficina', t: tablasFicha([]), envolver: sinTabla })
    expect(await screen.findByText('Equipos')).toBeInTheDocument()
    // Mientras lee, el apartado dice «Cargando el diagnóstico…»; al saber que la tabla no existe, desaparece.
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Diagnóstico de los equipos' })).toBeNull())
    cleanup()
    const t = tablasFicha([diag(1, 1, 61)]); t.trabajos[0].tipo = 'MANTENIMIENTO'
    montar('/trabajos/61', { rol: 'oficina', t })
    expect(await screen.findByText('Equipos')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Diagnóstico de los equipos' })).toBeNull()
  })
})
