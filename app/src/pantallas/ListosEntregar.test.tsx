// Aviso «listo para entregar» (decisiones del administrador del 15/12, 23:32), con datos ficticios 9001. [C-PC]
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { tablasRuta } from '../pruebas/rutaFicticia'
import { borradorCorreoListo, esListoParaEntregar, leerListosEntregar } from '../lib/listosEntregar'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const centros = (n: string) => ({ centros: { nombre: `Centro ficticio ${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const progreso = (trabajo_id: number, o: Record<string, unknown>) =>
  ({ trabajo_id, plan_id: `9001-0${trabajo_id % 10}-01`, tipo: 'REPARACION', estado: 'ABIERTO', completo: true, terminados: 2, pendientes_entrega: 2, ...o })

/** 91 listo (taller); 92 a medias; 93 ya entregado todo; 94 en el centro; 95 cerrado; 96 listo con uno entregado y otro por entregar. */
function datos() {
  return {
    v_trabajos_progreso: [
      progreso(91, {}), progreso(92, { completo: false, terminados: 1 }), progreso(93, { pendientes_entrega: 0 }),
      progreso(94, {}), progreso(95, { estado: 'CERRADO' }), progreso(96, { terminados: 3, pendientes_entrega: 1 }),
    ],
    trabajos_listos: [
      { id: 91, donde_se_hace: 'TALLER', planes: centros('01') }, { id: 92, donde_se_hace: 'TALLER', planes: centros('02') },
      { id: 93, donde_se_hace: 'TALLER', planes: centros('03') }, { id: 94, donde_se_hace: 'CENTRO', planes: centros('04') },
      { id: 95, donde_se_hace: 'TALLER', planes: centros('05') }, { id: 96, donde_se_hace: 'TALLER', planes: centros('06') },
    ],
  }
}
function conListos<T extends Record<string, unknown[]>>(t: T): T {
  const d = datos()
  return { ...t, v_trabajos_progreso: d.v_trabajos_progreso, trabajos: [...((t.trabajos ?? []) as unknown[]), ...d.trabajos_listos] }
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Listo para entregar · reglas', () => {
  it('solo los trabajos de taller abiertos con todo terminado y algo por entregar', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: conListos({}) })
    const l = await leerListosEntregar(f.cliente)
    expect(l.map((x) => x.trabajo_id)).toEqual([91, 96])
    expect(l[0]).toMatchObject({ cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01', terminados: 2 })
  })

  it('en la ficha: taller, abierto y nada pendiente salvo entregar', () => {
    const e = (o: Record<string, number>) => ({ enCliente: 0, recogidos: 0, enTaller: 0, aMedias: 0, terminados: 2, entregados: 0, total: 2, ...o })
    const t = { estado: 'ABIERTO', donde_se_hace: 'TALLER' }
    expect(esListoParaEntregar(e({}), t)).toBe(true)
    expect(esListoParaEntregar(e({ entregados: 1 }), t)).toBe(true)
    expect(esListoParaEntregar(e({ enTaller: 1 }), t)).toBe(false)
    expect(esListoParaEntregar(e({ aMedias: 1 }), t)).toBe(false)
    expect(esListoParaEntregar(e({ terminados: 0, entregados: 2 }), t)).toBe(false)
    expect(esListoParaEntregar(e({}), { ...t, donde_se_hace: 'CENTRO' })).toBe(false)
    expect(esListoParaEntregar(e({}), { ...t, estado: 'CERRADO' })).toBe(false)
    expect(esListoParaEntregar(undefined, t)).toBe(false)
  })

  it('el borrador de correo no lleva precios ni importes', () => {
    const b = borradorCorreoListo({ trabajo_id: 91, plan_id: '9001-01-01', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01', equipos: 2 })
    expect(b.asunto).toBe('Equipos listos para entregar · T-00091')
    expect(b.cuerpo).toContain('los 2 equipos del centro Centro ficticio 01 (plan 9001-01-01)')
    expect(b.cuerpo).not.toMatch(/€|precio|importe|euros|IVA/i)
    expect(borradorCorreoListo({ trabajo_id: 5, plan_id: null, cliente: null, centro: null, equipos: 1 }).cuerpo).toContain('Está listo para entregar.')
  })
})

describe('Listo para entregar · dónde se ve', () => {
  const montar = (rol: string, ruta: string, tablas: Record<string, unknown[]>) => {
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }

  it.each(['oficina', 'administracion'])('%s: en el inicio del móvil y en Avisos, con enlace a la ficha y a Entregar', async (rol) => {
    // En el PC, el Panel (maqueta del 20/12) los resume en la cifra «Terminados sin entrega asignada», que lleva al
    // Taller → Por entregar (PanelPc.test.tsx); el bloque con la lista sigue en el inicio del móvil y en Avisos.
    montar(rol, '/', conListos({ ...tablasPaneles() }))
    const bloque = await screen.findByRole('region', { name: 'Listos para entregar' })
    expect(within(bloque).getByRole('heading')).toHaveTextContent('Listos para entregar (2)')
    expect(within(bloque).getByRole('link', { name: 'T-00091' })).toHaveAttribute('href', '/trabajos/91')
    expect(within(bloque).getAllByRole('link', { name: 'Entregar' })[0]).toHaveAttribute('href', '/trabajos/91/entrega')
    document.body.innerHTML = ''
    montar(rol, '/avisos', conListos({ ...tablasAvisos() }))
    expect(await screen.findByRole('region', { name: 'Listos para entregar' })).toHaveTextContent('T-00096')
  })

  it('el técnico lo ve en su ruta (sin enlace a la ficha, que es de oficina)', async () => {
    montar('tecnico', '/ruta?fecha=2026-12-02', conListos(tablasRuta() as unknown as Record<string, unknown[]>))
    const bloque = await screen.findByRole('region', { name: 'Listos para entregar' })
    expect(within(bloque).queryByRole('link', { name: 'T-00091' })).toBeNull()
    expect(bloque).toHaveTextContent('T-00091')
    expect(within(bloque).getAllByRole('link', { name: 'Entregar' })).toHaveLength(2)
    // 21/12: al técnico se le destaca el centro (a donde va), no el cliente.
    expect([...bloque.querySelectorAll('strong')].map((e) => e.textContent)).toEqual(['Centro ficticio 01', 'Centro ficticio 06'])
    expect(bloque).not.toHaveTextContent('Cliente ficticio 9001')
  })

  it('sin ninguno listo no ocupa sitio', async () => {
    montar('oficina', '/', { ...tablasPaneles(), v_trabajos_progreso: [] })
    await screen.findByRole('heading', { name: 'Mantenimientos' })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('region', { name: 'Listos para entregar' })).toBeNull()
  })
})

describe('Listo para entregar · ficha del trabajo', () => {
  const tablasFicha = (situacion2: string) => ({
    trabajos: [{ id: 91, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: null,
      abierto_en: '2026-12-01T09:00:00Z', cerrado_en: null, notas: null, planes: { centros: { id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } }],
    trabajo_equipos: [
      { id: 1, trabajo_id: 91, equipo_id: null, cantidad: 1, situacion: 'TERMINADO', anulado: false },
      { id: 2, trabajo_id: 91, equipo_id: null, cantidad: 1, situacion: situacion2, anulado: false },
    ],
    eventos: [], usuarios: [],
  })
  const montar = (t: Record<string, unknown[]>) => {
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos/91']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  }

  it('con todo terminado: aviso y borrador de correo sin precios para copiar (no se envía nada)', async () => {
    const escribir = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: escribir } })
    montar(tablasFicha('TERMINADO'))
    expect(await screen.findByText(/todos sus equipos están terminados/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Preparar correo para el cliente' }))
    expect(screen.getByLabelText('Asunto')).toHaveValue('Equipos listos para entregar · T-00091')
    expect((screen.getByLabelText('Texto') as HTMLTextAreaElement).value).not.toMatch(/€|precio/i)
    expect(screen.getByText(/La app no envía el correo/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    await waitFor(() => expect(screen.getByText('Copiado.')).toBeInTheDocument())
    expect(escribir).toHaveBeenCalledWith(expect.stringMatching(/^Asunto: Equipos listos para entregar · T-00091\n\nHola, Cliente ficticio 9001:/))
  })

  it('si se puede copiar no, lo dice', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async () => { throw new Error('no') } } })
    montar(tablasFicha('TERMINADO'))
    await userEvent.click(await screen.findByRole('button', { name: 'Preparar correo para el cliente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    await waitFor(() => expect(screen.getByText(/No se ha podido copiar/)).toBeInTheDocument())
  })

  it('con algún equipo aún en el taller: ni aviso ni borrador', async () => {
    montar(tablasFicha('EN_TALLER'))
    await screen.findByRole('heading', { name: 'Equipos' })
    expect(screen.queryByRole('button', { name: 'Preparar correo para el cliente' })).toBeNull()
    expect(screen.queryByText(/todos sus equipos están terminados/)).toBeNull()
  })
})
