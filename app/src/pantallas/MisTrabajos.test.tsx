// «Mis trabajos» (técnico; pestaña «Trabajos» de la barra del móvil, maqueta MovilTrabajos del 20/12): sus trabajos abiertos de todos
// los tipos, con resumen por tipo que filtra, tarjetas plegables y la forma de seguir de cada uno. Datos ficticios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(trabajos: Record<string, unknown>[], rol = 'tecnico', opciones: Parameters<typeof clienteFalso>[0] = {}, trabajo_equipos: Record<string, unknown>[] = [],
  servicios: Record<string, unknown>[] = []) {
  const tablas = { trabajos, trabajo_equipos, servicios, centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }] } as Record<string, Record<string, unknown>[]>
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true }, ...opciones })
  const { unmount } = render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { ...f, unmount }
}
const YO = '00000000-0000-4000-8000-000000000001'
const eq = (id: number, trabajo_id: number, situacion: string, extra: Record<string, unknown> = {}) =>
  ({ id, trabajo_id, equipo_id: 900 + id, cantidad: 1, situacion, anulado: false, equipos: { modelo: 'Generador ficticio', numero_serie: `F-${id}` }, ...extra })
/** Abre la tarjeta (las tarjetas empiezan plegadas). */
async function abrir(codigo: string) {
  const li = await screen.findByRole('listitem', { name: `Trabajo ${codigo}` })
  await userEvent.click(within(li).getByRole('button', { name: new RegExp(codigo) }))
  return li
}
beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co') })
afterEach(() => { localStorage.clear(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Mis trabajos', () => {
  it('lista mis trabajos abiertos de todos los tipos y los sin técnico (marcados, al final); nunca los cerrados ni los de otro', async () => {
    montar([
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 72, tipo: 'REM', estado: 'ABIERTO', plan_id: null, centro_id: null, tecnico_id: YO },
      { id: 73, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },  // 20/12: también sale
      { id: 74, tipo: 'INT', estado: 'CERRADO', plan_id: null, centro_id: 1, tecnico_id: YO },            // ya cerrado
      { id: 75, tipo: 'INC', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: 'otro-tecnico' }, // de otro
      { id: 76, tipo: 'DIA', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: null },          // sin técnico (P1-1)
    ])
    const a = await abrir('T-00071')
    expect(within(a).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/71/cerrar')
    expect(a).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 01')   // V1.2 (23/12): cliente · centro, como la maqueta
    expect(screen.getAllByRole('listitem').filter((l) => l.classList.contains('mt-tarjeta')).map((l) => l.getAttribute('aria-label')))
      .toEqual(['Trabajo T-00071', 'Trabajo T-00072', 'Trabajo T-00073', 'Trabajo T-00076'])
    // V1.2 (23/12): dos grupos, «Míos» y «Sin técnico asignado», cada uno con su cuenta.
    const mios = screen.getByRole('region', { name: 'Míos' })
    const libres = screen.getByRole('region', { name: 'Sin técnico asignado' })
    expect(within(mios).getByRole('heading', { level: 2 })).toHaveTextContent('Míos')
    expect(mios).toHaveTextContent(/Míos\s*3/)
    expect(libres).toHaveTextContent(/Sin técnico asignado\s*1/)
    expect(within(mios).queryByRole('listitem', { name: 'Trabajo T-00076' })).toBeNull()
    const sin = await abrir('T-00076')
    expect(libres).toContainElement(sin)
    expect(within(sin).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/76/cerrar')
    expect(mios).toContainElement(a)
    // Plegadas también guardan la copia local para abrir el cierre sin red (un enlace por tipo que se cierra en el móvil).
    expect(Object.keys(localStorage).filter((k) => k.startsWith('komto:cierre:')).length).toBe(3)
  })

  it('cada tarjeta lleva a donde se sigue con sus equipos (taller, entrega o ruta), con su avance; nada se marca aquí', async () => {
    montar([
      { id: 81, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO },
      { id: 82, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 83, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-02', centro_id: 1, tecnico_id: YO },
      { id: 84, tipo: 'INS', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
    ], 'tecnico', {}, [
      eq(1, 81, 'TERMINADO'), eq(2, 81, 'EN_TALLER'), eq(3, 81, 'RECOGIDO'), eq(4, 81, 'EN_TALLER', { anulado: true }),
      eq(5, 82, 'TERMINADO'), eq(6, 82, 'ENTREGADO'),
      eq(7, 83, 'EN_CLIENTE'), eq(8, 83, 'EN_CLIENTE'),
    ])
    const t81 = await screen.findByRole('listitem', { name: 'Trabajo T-00081' })
    expect(t81).toHaveTextContent('2 equipos por terminar en el taller.')     // se ve con la tarjeta plegada
    expect(t81).toHaveTextContent('1 de 3 hechos')                             // sin el anulado
    await abrir('T-00081')
    expect(within(t81).getByRole('link', { name: 'Seguir en el taller' })).toHaveAttribute('href', '/taller')
    expect(within(t81).getByRole('progressbar', { name: '1 de 3 hechos' })).toHaveAttribute('aria-valuenow', '1')
    expect(within(t81).queryByRole('checkbox')).toBeNull()
    expect(within(within(t81).getByRole('list', { name: 'Equipos' })).getAllByRole('listitem')).toHaveLength(3)
    const t82 = await abrir('T-00082')
    expect(within(t82).getByRole('link', { name: 'Entregar' })).toHaveAttribute('href', '/trabajos/82/entrega')
    const t83 = await abrir('T-00083')
    expect(within(t83).getByRole('link', { name: 'Ir a la ruta del día' })).toHaveAttribute('href', '/ruta')
    const t84 = await abrir('T-00084')
    expect(t84).toHaveTextContent('Desde el móvil no hay nada pendiente en este trabajo.')
    expect(within(t84).queryByRole('link')).toBeNull()
  })

  it('P1 de Codex (#568): en un trabajo «en el centro» distingue dónde está cada equipo, no solo cómo va', async () => {
    montar([
      // Uno hecho en el centro y otro aún sin hacer allí: se sigue en el centro, no «Entregar».
      { id: 91, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
      // A medias sin haber entrado en el taller: tampoco va al Taller (cargarTaller no lo enseñaría).
      { id: 92, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-02', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
      // A medias y recibido en el taller (recibido_en): ese sí, al Taller.
      { id: 93, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-03', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
      // Uno sigue en el centro y otro, recibido y terminado en el taller: lo principal es el centro; «Entregar», en segundo plano.
      { id: 94, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-04', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
    ], 'tecnico', {}, [
      eq(5, 94, 'EN_CLIENTE', { recibido_en: null }), eq(6, 94, 'TERMINADO', { recibido_en: '2026-12-20T09:00:00Z' }),
      eq(1, 91, 'TERMINADO', { recibido_en: null }), eq(2, 91, 'EN_CLIENTE', { recibido_en: null }),
      eq(3, 92, 'PARCIAL', { recibido_en: null }),
      eq(4, 93, 'PARCIAL', { recibido_en: '2026-12-20T09:00:00Z' }),
    ])
    const t91 = await abrir('T-00091')
    expect(within(t91).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]))
      .toEqual([['Abrir visita', '/trabajos/91/centro']])   // V1.2: texto de la maqueta; mismo destino
    expect(t91).toHaveTextContent('1 equipo por hacer en el centro.')
    const t92 = await abrir('T-00092')
    expect(within(t92).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]))
      .toEqual([['Abrir visita', '/trabajos/92/centro']])
    const t93 = await abrir('T-00093')
    expect(within(t93).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Seguir en el taller', '/taller']])
    const t94 = await abrir('T-00094')
    expect(within(t94).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href'), a.classList.contains('mt-accion')]))
      .toEqual([['Abrir visita', '/trabajos/94/centro', true], ['Entregar', '/trabajos/94/entrega', false]])
  })

  it('P1 de Codex (#568): con todo entregado pero sin el resultado registrado, la tarjeta no dice que no queda nada', async () => {
    montar([
      { id: 95, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
      { id: 96, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-02', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
      { id: 97, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-03', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
    ], 'tecnico', {}, [eq(1, 95, 'ENTREGADO'), eq(2, 95, 'ENTREGADO'), eq(3, 96, 'ENTREGADO'), eq(4, 97, 'TERMINADO', { recibido_en: null })],
    [{ id: 1, trabajo_id: 96, resultado: 'REALIZADO', anulado: false }, { id: 2, trabajo_id: 95, resultado: 'REALIZADO', anulado: true }])
    const t95 = await abrir('T-00095')
    expect(t95).toHaveTextContent('Falta registrar el resultado del servicio.')
    expect(t95).not.toHaveTextContent('no hay nada pendiente')
    expect(within(t95).getByRole('link', { name: 'Registrar el resultado' })).toHaveAttribute('href', '/trabajos/95/entrega')
    // Con el servicio REALIZADO ya registrado, no queda nada.
    const t96 = await abrir('T-00096')
    expect(t96).toHaveTextContent('Desde el móvil no hay nada pendiente en este trabajo.')
    expect(within(t96).queryByRole('link')).toBeNull()
    // En el centro, el resultado se registra en el mantenimiento en el centro.
    expect(within(await abrir('T-00097')).getByRole('link', { name: 'Registrar el resultado' })).toHaveAttribute('href', '/trabajos/97/centro')
  })

  it('P1 de Codex (#568, 5014b90): un mantenimiento sin equipos contados y sin servicio REALIZADO conserva «Registrar el resultado»', async () => {
    montar([
      { id: 101, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
      { id: 102, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
      { id: 103, tipo: 'MTP', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO, donde_se_hace: 'CENTRO' },
    ], 'tecnico', {}, [], [{ id: 1, trabajo_id: 103, resultado: 'REALIZADO', anulado: false }])
    const t101 = await abrir('T-00101')
    expect(t101).toHaveTextContent('Falta registrar el resultado del servicio.')
    expect(within(t101).getByRole('link', { name: 'Registrar el resultado' })).toHaveAttribute('href', '/trabajos/101/centro')
    expect(within(await abrir('T-00102')).getByRole('link', { name: 'Registrar el resultado' })).toHaveAttribute('href', '/trabajos/102/entrega')
    const t103 = await abrir('T-00103')
    expect(t103).toHaveTextContent('Desde el móvil no hay nada pendiente en este trabajo.')
    expect(within(t103).queryByRole('link')).toBeNull()
  })

  it('P1 de Codex (#568, 5014b90): a los tipos que la base no deja registrar resultado (INS, DES, PRE, EST) no se les propone', async () => {
    montar(['INS', 'DES', 'PRE', 'EST'].map((tipo, i) => ({ id: 111 + i, tipo, estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO })),
      'tecnico', {}, [eq(1, 111, 'ENTREGADO'), eq(2, 112, 'ENTREGADO'), eq(3, 113, 'TERMINADO'), eq(4, 113, 'ENTREGADO')])
    for (const n of [111, 112]) {
      const t = await abrir(`T-00${n}`)
      expect(t).toHaveTextContent('el trabajo lo cierra la oficina')
      expect(within(t).queryByRole('link')).toBeNull()
    }
    expect(within(await abrir('T-00113')).getByRole('link', { name: 'Entregar' })).toBeInTheDocument()   // lo suyo, sí
    const t114 = await abrir('T-00114')                                                                  // sin equipos
    expect(t114).toHaveTextContent('Desde el móvil no hay nada pendiente en este trabajo.')
    expect(within(t114).queryByRole('link')).toBeNull()
  })

  it('si no se puede leer el resultado, no se da por registrado: se ofrece registrarlo', async () => {
    montar([{ id: 95, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO }],
      'tecnico', { sinColumna: { tabla: 'servicios', columna: 'resultado' } }, [eq(1, 95, 'ENTREGADO')])
    const t95 = await abrir('T-00095')
    expect(t95).toHaveTextContent('No se ha podido comprobar si el resultado está registrado.')
    expect(within(t95).getByRole('link', { name: 'Registrar el resultado' })).toHaveAttribute('href', '/trabajos/95/entrega')
  })

  it('si no se pueden leer los equipos, la tarjeta lo dice (no los da por vacíos ni ofrece un paso inventado)', async () => {
    montar([{ id: 81, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO },
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO }],
    'tecnico', { sinColumna: { tabla: 'trabajo_equipos', columna: 'situacion' } })
    const t81 = await abrir('T-00081')
    expect(t81).toHaveTextContent('No se han podido leer los equipos de este trabajo.')
    expect(within(t81).queryByRole('link')).toBeNull()
    expect(within(await abrir('T-00071')).getByRole('link', { name: 'Terminar trabajo' })).toBeInTheDocument()
  })

  it('cifras por tipo: pulsar filtra (y otra vez, o «Todos los tipos», quita el filtro); «Desplegar todo» abre las tarjetas a la vista', async () => {
    montar([
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 73, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 77, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
    ])
    const resumen = await screen.findByRole('group', { name: 'Trabajos por tipo' })
    expect(within(resumen).getAllByRole('button').map((b) => b.textContent)).toEqual(['2Mantenimiento', '1Fabricación'])
    expect(screen.getByText('3 trabajos abiertos')).toBeInTheDocument()
    const tarjetas = () => screen.getAllByRole('listitem').filter((l) => l.classList.contains('mt-tarjeta')).map((l) => l.getAttribute('aria-label'))
    await userEvent.click(within(resumen).getByRole('button', { name: /Mantenimiento/ }))
    expect(within(resumen).getByRole('button', { name: /Mantenimiento/ })).toHaveAttribute('aria-pressed', 'true')
    expect(tarjetas()).toEqual(['Trabajo T-00073', 'Trabajo T-00077'])
    await userEvent.click(screen.getByRole('button', { name: 'Desplegar todo' }))
    for (const b of screen.getAllByRole('button', { expanded: true })) expect(b).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Plegar todo' }))
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0)
    await userEvent.click(within(resumen).getByRole('button', { name: /Mantenimiento/ }))
    expect(tarjetas()).toHaveLength(3)
    expect(within(resumen).getByRole('button', { name: /Mantenimiento/ })).toHaveAttribute('aria-pressed', 'false')
    // «Todos los tipos» también quita el filtro.
    await userEvent.click(within(resumen).getByRole('button', { name: /Fabricación/ }))
    expect(tarjetas()).toEqual(['Trabajo T-00071'])
    await userEvent.click(screen.getByRole('button', { name: 'Todos los tipos' }))
    expect(tarjetas()).toHaveLength(3)
    expect(within(resumen).getByRole('button', { name: /Fabricación/ })).toHaveAttribute('aria-pressed', 'false')
  })

  describe('bloque «Entregar» (21/12): lo mismo que «Listos para entregar» de la Ruta, arriba de Trabajos', () => {
    const plan = (n: string) => ({ centros: { nombre: `Centro ficticio ${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
    const progreso = (trabajo_id: number, o: Record<string, unknown> = {}) =>
      ({ trabajo_id, plan_id: `9001-0${trabajo_id % 10}-01`, tipo: 'REPARACION', estado: 'ABIERTO', completo: true, terminados: 2, pendientes_entrega: 2, ...o })
    // 91 listo; 92 a medias (no sale); 93 listo, ya entregó uno de tres; 94 listo pero sin centro (sale el cliente).
    const trabajos = [
      { id: 91, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER', planes: plan('01') },
      { id: 92, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-02-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER', planes: plan('02') },
      { id: 93, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-03-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER', planes: plan('03') },
      { id: 94, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-04-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER',
        planes: { centros: { nombre: null, clientes: { nombre: 'Cliente ficticio 9001' } } } },
    ]
    const progresos = [progreso(91), progreso(92, { completo: false, terminados: 1 }), progreso(93, { tipo: 'MANTENIMIENTO', terminados: 3, pendientes_entrega: 1 }),
      progreso(94, { terminados: 1, pendientes_entrega: 1 })]

    it('sale arriba, con trabajo · tipo, centro, cuántos y «Entregar» a su pantalla de entrega; solo los listos', async () => {
      const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
        tablas: { trabajos, trabajo_equipos: [], servicios: [], centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }], v_trabajos_progreso: progresos } })
      render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
      const bloque = await screen.findByRole('region', { name: /^Entregar/ })
      expect(within(bloque).getByRole('heading', { level: 2 })).toHaveTextContent('Entregar (3)')
      const filas = within(bloque).getAllByRole('listitem')
      expect(filas.map((l) => l.getAttribute('aria-label'))).toEqual(['Entregar T-00091', 'Entregar T-00093', 'Entregar T-00094'])
      expect(filas[0]).toHaveTextContent('T-00091 · Reparación')
      expect(filas[0]).toHaveTextContent('Centro ficticio 01')
      expect(filas[0]).toHaveTextContent('2 equipos terminados, por entregar')
      expect(filas[0]).not.toHaveTextContent('Cliente ficticio 9001')
      expect(filas[1]).toHaveTextContent('T-00093 · Mantenimiento')
      expect(filas[1]).toHaveTextContent('1 equipo terminado, por entregar')     // solo lo que falta entregar
      expect(filas[2]).toHaveTextContent('Cliente ficticio 9001')                 // sin centro: el cliente de respaldo
      expect(within(filas[0]).getByRole('link', { name: 'Entregar' })).toHaveAttribute('href', '/trabajos/91/entrega')
      expect(within(filas[1]).getByRole('link', { name: 'Entregar' })).toHaveAttribute('href', '/trabajos/93/entrega')
      // Va arriba: antes del resumen por tipo y de las tarjetas.
      const resumen = await screen.findByRole('group', { name: 'Trabajos por tipo' })
      expect(bloque.compareDocumentPosition(resumen) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('sin nada por entregar, el bloque no sale', async () => {
      const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
        tablas: { trabajos, trabajo_equipos: [], servicios: [], centros: [], v_trabajos_progreso: [progreso(92, { completo: false })] } })
      render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
      await screen.findByRole('listitem', { name: 'Trabajo T-00091' })
      await new Promise((r) => setTimeout(r, 20))
      expect(screen.queryByRole('region', { name: /^Entregar/ })).toBeNull()
    })

    it('si no se puede leer, lo dice en una línea (no lo da por vacío)', async () => {
      const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true },
        tablas: { trabajos, trabajo_equipos: [], servicios: [], centros: [], v_trabajos_progreso: progresos },
        sinColumna: { tabla: 'v_trabajos_progreso', columna: 'pendientes_entrega' } })
      render(<MemoryRouter initialEntries={['/mis-trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
      expect(await screen.findByText('No se ha podido comprobar si hay equipos terminados por entregar.')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: /^Entregar/ })).toBeNull()
    })
  })

  it('sin trabajos: lo dice', async () => {
    montar([])
    expect(await screen.findByText('No tienes trabajos abiertos.')).toBeInTheDocument()
  })

  it('sin cobertura al leer la lista: lo dice sin inventar nada', async () => {
    montar([], 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin cobertura')
  })

  it('sin cobertura: enseña la última lista vista con cobertura, avisando de que puede no estar al día', async () => {
    const f = clienteFalso({ sesionInicial: true })
    const yo = (await f.cliente.auth.getSession()).data.session!.user.id
    const trabajos = [{ id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo }]
    const { unmount } = montar(trabajos)
    await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    unmount()
    montar(trabajos, 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('listitem', { name: 'Trabajo T-00071' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('última lista guardada')
    expect(within(await abrir('T-00071')).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/71/cerrar')
  })

  it('la lista guardada es de este entorno: con otra base no se enseña', async () => {
    const f = clienteFalso({ sesionInicial: true })
    const yo = (await f.cliente.auth.getSession()).data.session!.user.id
    const trabajos = [{ id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: yo }]
    const { unmount } = montar(trabajos)
    await screen.findByRole('listitem', { name: 'Trabajo T-00071' })
    unmount()
    const k = Object.keys(localStorage).find((x) => x.startsWith('komto:mis-trabajos:'))!
    localStorage.setItem(k.replace('ejemplo.supabase.co', 'otra-base.ficticia'), localStorage.getItem(k)!); localStorage.removeItem(k)
    montar(trabajos, 'tecnico', { errorTabla: 'TypeError: Failed to fetch' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin cobertura')
  })

  it('es del técnico: la oficina no ve la lista', async () => {
    montar([], 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
  })

  // 21/12 (móvil del técnico): llegan al taller por mensajería del cliente los 2 equipos (sin identificar) de un
  // trabajo de taller que nadie recogió. Antes solo salía «Ir a la ruta del día»; la ficha del trabajo es de oficina.
  // 23/12, administración: sin recoger primero. Con equipos aún en el cliente, primero «en el cliente: se recogen desde su parada»
  // (acción principal: la ruta) y después «si ya han llegado, falta darles entrada» («Dar entrada», en segundo plano pero visible).
  it('trabajo de taller con una fila de 2 sin identificar en el cliente: primero «sin recoger» (ruta) y «Dar entrada» detrás, visible', async () => {
    montar([
      { id: 98, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-03-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
    ], 'tecnico', {}, [eq(1, 98, 'EN_CLIENTE', { equipo_id: null, cantidad: 2, equipos: null })])
    const t98 = await screen.findByRole('listitem', { name: 'Trabajo T-00098' })
    expect([...t98.querySelectorAll('.mt-paso')].map((l) => l.textContent)).toEqual([   // se ve plegada, en este orden
      '2 equipos en el cliente: se recogen desde su parada.', 'Si los 2 equipos ya han llegado al taller, falta darles entrada.'])
    await abrir('T-00098')
    const ruta = within(t98).getByRole('link', { name: 'Ir a la ruta del día' })
    expect(ruta).toHaveClass('mt-accion', 'mv-boton')                          // la acción principal, botón grande del móvil
    const llegado = within(t98).getByRole('link', { name: 'Dar entrada' })
    expect(llegado).toHaveAttribute('href', '/trabajos/98/recogida')
    expect(llegado).toHaveClass('mt-accion-otra')                              // en segundo plano, pero no se pierde
    expect(within(t98).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ruta', '/trabajos/98/recogida'])
  })

  it('23/12 · como T-00023 (2 equipos en el cliente), en el PC: primero sin recoger; «Ha llegado al taller: dar entrada» detrás', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    montar([
      { id: 23, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
    ], 'tecnico', {}, [eq(1, 23, 'EN_CLIENTE'), eq(2, 23, 'EN_CLIENTE')])
    const t23 = await screen.findByRole('listitem', { name: 'Trabajo T-00023' })
    expect([...t23.querySelectorAll('.mt-paso')].map((l) => l.textContent)).toEqual([
      '2 equipos en el cliente: se recogen desde su parada.', 'Si los 2 equipos ya han llegado al taller, falta darles entrada.'])
    await abrir('T-00023')
    expect(within(t23).getByRole('link', { name: 'Ir a la ruta del día' })).toHaveClass('boton', 'mt-accion')
    expect(within(t23).getByRole('link', { name: 'Ha llegado al taller: dar entrada' })).toHaveClass('mt-accion-otra')
    expect(within(t23).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ruta', '/trabajos/23/recogida'])
  })

  it('recogido de camino (nada en el cliente): «Dar entrada» sigue siendo lo principal, como desde el 21/12', async () => {
    montar([
      { id: 97, tipo: 'REPARACION', estado: 'ABIERTO', plan_id: '9001-03-02', centro_id: 1, tecnico_id: YO, donde_se_hace: 'TALLER' },
    ], 'tecnico', {}, [eq(1, 97, 'RECOGIDO')])
    const t97 = await abrir('T-00097')
    expect(within(t97).getByRole('link', { name: 'Dar entrada' })).toHaveClass('mt-accion', 'mv-boton')
    expect(within(t97).queryByRole('link', { name: 'Ir a la ruta del día' })).toBeNull()
  })
})

describe('Mis trabajos · móvil V1.2 (1B, 23/12) y PC sin cambios', () => {
  const trabajos = [
    { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
    { id: 81, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO },
    { id: 76, tipo: 'DIA', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: null },
  ]
  const equipos = [eq(1, 81, 'TERMINADO'), eq(2, 81, 'EN_TALLER')]

  it('móvil: «Nuevo trabajo» arriba, antes de las cifras; tarjetas plegadas con su avance (sin equipos, sin barra)', async () => {
    montar(trabajos, 'tecnico', {}, equipos)
    const resumen = await screen.findByRole('group', { name: 'Trabajos por tipo' })
    const nuevo = screen.getByRole('link', { name: 'Nuevo trabajo' })
    expect(nuevo).toHaveAttribute('href', '/mis-trabajos/nuevo')
    expect(nuevo).toHaveClass('mv-boton')
    expect(nuevo.compareDocumentPosition(resumen) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const t81 = screen.getByRole('listitem', { name: 'Trabajo T-00081' })
    expect(within(t81).getByRole('button', { name: /T-00081/ })).toHaveAttribute('aria-expanded', 'false')
    expect(within(t81).getByRole('progressbar')).toHaveAccessibleName('1 de 2 hechos')
    expect(within(screen.getByRole('listitem', { name: 'Trabajo T-00071' })).queryByRole('progressbar')).toBeNull()
    // Plegada: los equipos y la acción no se ven; al desplegar, cada equipo con su situación y UNA acción principal.
    expect(within(t81).queryByRole('list', { name: 'Equipos' })).toBeNull()
    await abrir('T-00081')
    const filas = within(within(t81).getByRole('list', { name: 'Equipos' })).getAllByRole('listitem')
    expect(filas.map((f) => f.querySelector('.mv-pildora')?.textContent)).toHaveLength(2)
    expect(t81.querySelectorAll('.mt-accion')).toHaveLength(1)
  })

  it('PC (≥ 1024 px): la pantalla de siempre, sin grupos ni piezas del móvil', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    montar(trabajos, 'tecnico', {}, equipos)
    const resumen = await screen.findByRole('group', { name: 'Trabajos por tipo' })
    expect(within(resumen).getAllByRole('button').map((b) => b.textContent)).toEqual(['3Todos', '1Mantenimiento', '1Diagnóstico', '1Fabricación'])
    expect(screen.queryByRole('region', { name: 'Míos' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Todos los tipos' })).toBeNull()
    const sin = screen.getByRole('listitem', { name: 'Trabajo T-00076' })
    expect(sin).toHaveTextContent('Sin técnico asignado')
    expect(document.querySelector('.mv-tarjeta, .mv-cifra, .mt-v12')).toBeNull()
    const t81 = await abrir('T-00081')
    expect(within(t81).getByRole('link', { name: 'Seguir en el taller' })).toHaveClass('boton', 'mt-accion')
  })
})
