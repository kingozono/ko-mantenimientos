// Paneles (#49 y #36) con datos ficticios 9001: cifras que llevan a su pantalla y situación de equipos.
import { describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(ruta: string, rol = 'oficina') {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS },
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const grupo = (n: string) => screen.findByRole('group', { name: n })
const fila = (texto: string) => screen.getByText(texto, { exact: false }).closest('tr') as HTMLElement

describe('Panel de oficina', () => {
  it('cada cifra lleva a su pantalla (y los ceros se ven, apagados)', async () => {
    const f = montar('/')
    const v = await grupo('Vencimientos')
    expect(f.from).toHaveBeenCalledWith('v_panel_oficina')
    expect(within(v).getByRole('link', { name: /^3\s*Prioridad P1/ })).toHaveAttribute('href', '/vencimientos?prioridad=P1')
    expect(within(v).getByRole('link', { name: /Vencidos/ })).toHaveAttribute('href', '/vencimientos?estado=VENCIDO')
    expect(within(v).getByRole('link', { name: /Por resolver/ })).toHaveAttribute('href', '/vencimientos?estado=POR_RESOLVER')
    expect(within(v).getByRole('link', { name: /Reclaman/ })).toHaveAttribute('href', '/vencimientos?reclama=1')
    expect(within(v).getByRole('link', { name: /Prioridad P4/ }).closest('li')).toHaveClass('cero')
    const t = await grupo('Trabajos y equipos')
    expect(within(t).getByRole('link', { name: /Equipos en el taller/ })).toHaveAttribute('href', '/equipos?situacion=EN_TALLER')
    expect(within(t).getByRole('link', { name: /Equipos por entregar/ })).toHaveAttribute('href', '/equipos?situacion=POR_ENTREGAR')
    expect(within(t).getByRole('link', { name: /Trabajos sin técnico/ })).toHaveAttribute('href', '/trabajos?sin_tecnico=1')
    expect(within(t).getByRole('link', { name: /Trabajos abiertos/ })).toHaveAttribute('href', '/trabajos')
    expect(within(t).getByRole('link', { name: /Reparaciones abiertas/ })).toHaveAttribute('href', '/trabajos?tipo=REPARACION')
    // Mismo bloque: primera fila, los trabajos; debajo, tras una línea fina, los equipos.
    const [trabajos, equiposFila] = within(t).getAllByRole('list')
    expect(within(trabajos).getAllByRole('link').map((a) => a.textContent?.replace(/^\d+/, ''))).toEqual(
      ['Trabajos abiertos', 'Mantenimientos abiertos', 'Reparaciones abiertas', 'Trabajos sin técnico'])
    expect(equiposFila).toHaveClass('fila-siguiente')
    expect(within(equiposFila).getAllByRole('link').every((a) => /Equipos/.test(a.textContent ?? ''))).toBe(true)
    const o = await grupo('Oficina')
    expect(within(o).getByRole('link', { name: /Avisos abiertos/ })).toHaveAttribute('href', '/avisos')
    expect(within(o).getByRole('link', { name: /sin importar/ })).toHaveAttribute('href', '/pedidos')
    expect(within(o).getByRole('link', { name: /Centros por revisar/ })).toHaveAttribute('href', '/centros-revisar')
    expect(within(o).getByRole('link', { name: /Conflictos por decidir/ })).toHaveAttribute('href', '#conflictos')
    // Los conflictos llevan a la ficha de cada plan.
    expect(screen.getByRole('link', { name: '9001-02-01' })).toHaveAttribute('href', '/planes/9001-02-01')
    expect(screen.getByText(/2 conflictos: se decide en su ficha/)).toBeInTheDocument()
  })

  it('desde el panel, «Por resolver» y «Reclaman» filtran Vencimientos', async () => {
    montar('/')
    await userEvent.click(within(await grupo('Vencimientos')).getByRole('link', { name: /Reclaman/ }))
    expect(await screen.findByRole('checkbox', { name: 'Solo los que reclaman' })).toBeChecked()
    expect(await screen.findByText(/de 6 planes/)).toBeInTheDocument()
  })

  it('sin fila en la vista: todo a cero, sin fallar', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: {}, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    expect(within(await grupo('Vencimientos')).getByRole('link', { name: /^0\s*Prioridad P1/ })).toBeInTheDocument()
  })
})

describe('Equipos: las tres preguntas', () => {
  it('dónde está, qué queda y cuándo vence; orden del proceso: en el cliente, recogido, en el taller, por entregar, terminado en el centro', async () => {
    const f = montar('/equipos')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    expect(f.from).toHaveBeenCalledWith('v_equipos_situacion')
    const r = fila('Generador ficticio B · nº FIC-903')
    expect(r).toHaveTextContent('Recogido, de camino al taller')
    expect(within(r).getByRole('link', { name: 'Reparación 82' })).toHaveAttribute('href', '/planes/9001-01-01')
    const t = fila('Generador ficticio A · nº FIC-902')
    expect(t).toHaveTextContent('Terminado en el taller, por entregar')
    expect(within(t).getByRole('link', { name: 'Entregar trabajo 81' })).toHaveAttribute('href', '/trabajos/81/entrega')
    expect(within(t).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(t).toHaveTextContent('2 por terminar · 1 por entregar')
    expect(t).toHaveTextContent('P2')
    expect(t).toHaveTextContent('20/12/2026')
    const centro = fila('Generador ficticio C · nº FIC-904')
    expect(centro).toHaveTextContent('Mantenido en el centro')
    expect(within(centro).queryByRole('link', { name: /Entregar trabajo/ })).toBeNull()
    expect(fila('2 equipos sin identificar')).toHaveTextContent('En el taller')
    const filas = screen.getAllByRole('row').slice(1).map((x) => within(x).getAllByRole('cell')[0].textContent)
    const pos = (t: string) => filas.indexOf(t)
    expect(filas[0]).toBe('Generador ficticio E · nº FIC-906')                       // en el cliente, primero
    expect(pos('Generador ficticio E · nº FIC-906')).toBeLessThan(pos('Generador ficticio B · nº FIC-903'))   // luego recogido
    expect(pos('Generador ficticio B · nº FIC-903')).toBeLessThan(pos('2 equipos sin identificar'))          // luego en el taller
    expect(pos('2 equipos sin identificar')).toBeLessThan(pos('Generador ficticio A · nº FIC-902'))          // luego por entregar
    expect(pos('Generador ficticio A · nº FIC-902')).toBeLessThan(pos('Generador ficticio C · nº FIC-904'))  // luego terminado en el centro
  })

  it('muestra el intercambio y la sustitución: qué entra, qué sale, fecha y autor (#177)', async () => {
    const tablas = { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS,
      usuarios: [{ id: 'u-1', nombre: 'Técnico ficticio' }],
      equipos: [{ id: 902, modelo: 'Generador ficticio A', numero_serie: 'FIC-902' }, { id: 904, modelo: 'Generador ficticio C', numero_serie: 'FIC-904' }],
      eventos: [
        { tipo: 'trabajo_equipo_intercambiar', ocurrido_en: '2026-12-05T10:00:00Z', autor: 'u-1',
          datos: { equipo_dejado_id: 904, retirado_equipo_id: 902, fecha_visita: '2026-12-05' } },
        { tipo: 'trabajo_equipo_sustituir', ocurrido_en: '2026-12-04T10:00:00Z', autor: null,
          datos: { equipo_dejado_id: 906, equipo_averiado_id: 901 } },
      ] }
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await screen.findByText('Generador ficticio C · nº FIC-904', { selector: '.valor' })
    const filaDe = (n: string) => screen.getAllByRole('row').find((x) => within(x).queryByText(n, { selector: '.valor' })) as HTMLElement
    await waitFor(() => expect(filaDe('Generador ficticio C · nº FIC-904'))
      .toHaveTextContent('Entró en el intercambio del 05/12/2026: sale Generador ficticio A · nº FIC-902, que va al almacén · por Técnico ficticio'))
    expect(filaDe('Generador ficticio A · nº FIC-902'))
      .toHaveTextContent('Retirado en el intercambio del 05/12/2026, al almacén: entró Generador ficticio C · nº FIC-904 · por Técnico ficticio')
    expect(filaDe('Generador ficticio E · nº FIC-906'))
      .toHaveTextContent('Entró en la sustitución del 04/12/2026')
    expect(filaDe('Generador ficticio E · nº FIC-906')).toHaveTextContent('por usuario no identificado')
  })

  it('si el trabajo no es visible: solo «En el taller», sin enlace ni detalle del trabajo', async () => {
    montar('/equipos')
    const r = await screen.findByText('Generador ficticio D · nº FIC-905')
    const tr = r.closest('tr') as HTMLElement
    expect(within(tr).getByText('En el taller')).toBeInTheDocument()
    expect(within(tr).queryByRole('link', { name: /Trabajo|Reparación/ })).toBeNull()
    expect(within(tr).getAllByRole('cell')[2]).toHaveTextContent('—')
    expect(tr).not.toHaveTextContent('desde hace')
  })

  it('filtros desde el panel: en el taller, por entregar, sin técnico, reparación', async () => {
    montar('/equipos?situacion=POR_ENTREGAR')
    expect(await screen.findByText('1 de 7 filas')).toBeInTheDocument()
    expect(screen.getByText('Generador ficticio A · nº FIC-902')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Dónde está'), 'EN_TALLER')
    expect(screen.getByText('3 de 7 filas')).toBeInTheDocument()                   // 901, 905 (no visible) y 2 sin identificar
    await userEvent.selectOptions(screen.getByLabelText('Dónde está'), '')
    await userEvent.selectOptions(screen.getByLabelText('Trabajo'), 'REPARACION')
    expect(screen.getByText('1 de 7 filas')).toBeInTheDocument()
  })

  // Móvil V1.2 · 1C (23/12/2026): el técnico en el móvil ve la pantalla nueva (EquiposMovil). Las mismas reglas: cada equipo lleva a
  // su pantalla según el momento y la ficha del plan no se le ofrece. Más casos en EquiposMovil.test.tsx.
  it('el técnico también la ve; el trabajo le lleva a su pantalla según el momento', async () => {
    montar('/equipos', 'tecnico')
    const a = (await screen.findByText('Nº FIC-902')).closest('li') as HTMLElement
    const tarjeta = a.closest('.mv-grupo') as HTMLElement   // 30/12: las acciones, una vez por trabajo
    expect(within(tarjeta).getByRole('link', { name: 'Preparar entrega' })).toHaveAttribute('href', '/trabajos/81/entrega')
    const t = screen.getByText('Nº FIC-901').closest('.mv-grupo') as HTMLElement
    expect(within(t).getByRole('link', { name: 'Seguir en el taller' })).toHaveAttribute('href', '/taller?trabajo=81')
    expect(screen.queryAllByRole('link').map((x) => x.getAttribute('href')).filter((h) => h?.startsWith('/planes/'))).toEqual([])
    // Terminado en el centro: no está pendiente (no sale sin buscar); buscándolo, a la entrega, donde se registra el resultado.
    expect(screen.queryByText('Nº FIC-904')).toBeNull()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar equipos' }), 'FIC-904')
    const c = (await screen.findByText('Nº FIC-904')).closest('.mv-grupo') as HTMLElement
    expect(within(c).getByRole('link', { name: 'Abrir el trabajo' })).toHaveAttribute('href', '/trabajos/81/entrega')
  })

  it('técnico: un equipo ya entregado de un trabajo abierto lleva a la entrega (resultado pendiente)', async () => {
    const tablas = tablasPaneles()
    tablas.v_equipos_situacion = tablas.v_equipos_situacion.map((x) => (x.equipo_id === 902 ? { ...x, situacion: 'ENTREGADO' } : x))
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'tecnico', activo: true } })
    render(<MemoryRouter initialEntries={['/equipos?buscar=FIC-902']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const r = (await screen.findByText('Nº FIC-902')).closest('.mv-grupo') as HTMLElement
    expect(within(r).getByRole('link', { name: 'Abrir el trabajo' })).toHaveAttribute('href', '/trabajos/81/entrega')
  })
})

describe('Trabajos abiertos (detalle de las cifras de trabajos)', () => {
  const fila = (n: string) => screen.getByText(n).closest('tr') as HTMLElement   // n = código del trabajo (T-00083)
  it('salen todos los abiertos, también el que no tiene equipos; cada uno a la ficha de su plan', async () => {
    const f = montar('/trabajos')
    expect(await screen.findByText('3 trabajos abiertos')).toBeInTheDocument()
    expect(f.from).toHaveBeenCalledWith('trabajos')
    const sinEquipos = fila('T-00083')
    expect(sinEquipos).toHaveTextContent('Sin cantidad prevista')
    expect(sinEquipos).toHaveTextContent('Mantenimiento')
    expect(sinEquipos).toHaveTextContent('Se trabaja en el centro del cliente')
    expect(within(sinEquipos).getByRole('link', { name: '9001-02-01' })).toHaveAttribute('href', '/planes/9001-02-01')
    expect(fila('T-00081')).toHaveTextContent('Técnico ficticio')
    expect(fila('T-00081')).toHaveTextContent('1 de 3 terminados')
    expect(fila('T-00081')).toHaveTextContent('1 por entregar')
    expect(screen.queryByText('T-00084')).toBeNull()                       // cerrado
  })

  it('cada trabajo lleva su código único, también las reparaciones, y se busca por él', async () => {
    montar('/trabajos')
    await screen.findByText('3 trabajos abiertos')
    const codigos = screen.getAllByText(/^T-\d{5}$/).map((x) => x.textContent)
    expect(codigos.sort()).toEqual(['T-00081', 'T-00082', 'T-00083'])
    expect(within(fila('T-00082')).getByText('Reparación')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Buscar'), 't-83')
    expect(screen.getByText('1 de 3 trabajos abiertos')).toBeInTheDocument()
    expect(screen.getByText('T-00083')).toBeInTheDocument()
    expect(screen.queryByText('T-00081')).toBeNull()
  })

  it('desde el panel: reparaciones y sin técnico', async () => {
    montar('/trabajos?tipo=REPARACION')
    expect(await screen.findByText('1 de 3 trabajos abiertos · Reparación')).toBeInTheDocument()
    expect(screen.getByText('T-00082')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: /Todos los tipos/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Solo sin técnico' }))
    expect(screen.getByText('2 de 3 trabajos abiertos')).toBeInTheDocument()
    expect(within(fila('T-00083')).getByText('Sin técnico')).toBeInTheDocument()
  })

  it('el técnico no entra', async () => {
    montar('/trabajos', 'tecnico')
    expect(await screen.findByRole('heading', { name: 'Solo para la oficina' })).toBeInTheDocument()
  })

  it('cerrar (#151): sin el dato de la base de datos no hay columna ni filtro; con él, «Listos para cerrar» y el botón', async () => {
    montar('/trabajos')
    await screen.findByText('3 trabajos abiertos')
    expect(screen.queryByLabelText(/Listos para cerrar/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
    cleanup()
    const tablas = { ...tablasPaneles(), v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }
    tablas.v_trabajos_progreso = tablas.v_trabajos_progreso.map((x) => ({ ...x,
      se_puede_cerrar: x.trabajo_id === 83, motivo_no_cerrable: x.trabajo_id === 83 ? null : 'Falta registrar el resultado REALIZADO' }))
    const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true },
      rpc: async () => ({ data: 83, error: null, status: 200 }) })
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    await userEvent.click(await screen.findByLabelText('Listos para cerrar (1)'))
    expect(screen.getByText('1 de 3 trabajos abiertos')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar trabajo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar cierre' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_cerrar', expect.objectContaining({ p_trabajo_id: 83, p_notas: null })))
  })
})

describe('Trabajos abiertos: dónde están los equipos, tipo de SAT y trabajo sin plan', () => {
  const T1 = '00000000-0000-4000-8000-000000000001'
  const montarCon = (extra: Record<string, unknown[]>, tablasBase = tablasPaneles()) => {
    const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasBase, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, ...extra },
      perfil: { nombre: 'Persona ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/trabajos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    return f
  }
  const F = (trabajo_id: number, situacion: string, cantidad = 1) => ({ trabajo_id, situacion, cantidad, anulado: false })
  const filaDe = (cod: string) => screen.getByText(cod).closest('tr') as HTMLElement

  it('«Se trabaja en el taller» no es dónde están: un trabajo de taller con equipos en el cliente ofrece dar entrada a los recogidos y programar el resto', async () => {
    montarCon({ trabajo_equipos: [F(81, 'EN_CLIENTE', 2), F(81, 'RECOGIDO', 1)], planes: [{ id: '9001-01-01', modalidad_sat: 'RUTA_TALLER' }] })
    await screen.findByText('3 trabajos abiertos')
    const f81 = filaDe('T-00081')
    expect(f81).toHaveTextContent('Se trabaja en el taller')
    expect(f81).toHaveTextContent('2 en el cliente')
    expect(f81).toHaveTextContent('1 recogido, de camino al taller')
    expect(within(f81).getByRole('link', { name: 'Dar entrada al taller (1)' })).toHaveAttribute('href', '/trabajos/81/recogida')
    expect(await within(f81).findByRole('link', { name: 'Programar recogida' })).toHaveClass('secundario')
    expect(f81).toHaveTextContent('Quedan 2 en el cliente')
    expect(f81).toHaveTextContent('Plan 9001-01-01 · SAT Ruta Taller')
  })

  it('con los equipos ya en el taller no hay «Dar entrada» y se dice que están en el taller', async () => {
    montarCon({ trabajo_equipos: [F(81, 'EN_TALLER', 2), F(81, 'TERMINADO', 1)] })
    await screen.findByText('3 trabajos abiertos')
    const f81 = filaDe('T-00081')
    expect(f81).toHaveTextContent('2 en el taller')
    expect(f81).toHaveTextContent('1 terminado, por entregar')
    expect(within(f81).queryByRole('link', { name: /Dar entrada/ })).toBeNull()
  })

  it('un trabajo que se hace en el centro no ofrece dar entrada al taller aunque los equipos estén en el cliente', async () => {
    montarCon({ trabajo_equipos: [F(83, 'EN_CLIENTE', 4)] })
    await screen.findByText('3 trabajos abiertos')
    const f83 = filaDe('T-00083')
    expect(f83).toHaveTextContent('4 en el cliente')
    expect(within(f83).queryByRole('link', { name: /Dar entrada/ })).toBeNull()
  })

  // 23/12 (queja del administrador): en vez del aviso «Antes hay que dar entrada…», el botón del paso, junto a «Cerrar trabajo».
  it('«Dar entrada al taller» sale una sola vez en la fila; lo que falta para cerrar se lee, sin botón apagado', async () => {
    const tablas = tablasPaneles()
    tablas.v_trabajos_progreso = tablas.v_trabajos_progreso.map((x) => ({ ...x, se_puede_cerrar: false, motivo_no_cerrable: 'Falta registrar el resultado REALIZADO' }))
    montarCon({ trabajo_equipos: [F(81, 'RECOGIDO', 3)] }, tablas)
    await screen.findByText('3 trabajos abiertos')
    const f81 = filaDe('T-00081')
    const acciones = f81.querySelector('.acciones-trabajo') as HTMLElement
    const entrada = within(acciones).getByRole('link', { name: 'Dar entrada al taller (3)' })
    expect(entrada).toHaveAttribute('href', '/trabajos/81/recogida')
    expect(within(f81).getAllByRole('link', { name: /Dar entrada/ })).toHaveLength(1)
    expect(within(f81).queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
    expect(f81).toHaveTextContent('Para cerrar · Falta registrar el resultado')
    expect(f81).not.toHaveTextContent('REALIZADO')
    expect(f81).not.toHaveTextContent('Antes hay que dar entrada')
    expect(within(filaDe('T-00083')).queryByRole('link', { name: /Dar entrada/ })).toBeNull()
  })

  it('sin equipos contados lo dice; si la lectura de apoyo falla, la lista sale igual y no inventa dónde están', async () => {
    montarCon({})
    await screen.findByText('3 trabajos abiertos')
    expect(filaDe('T-00081')).toHaveTextContent('Sin equipos contados')
    expect(filaDe('T-00081')).toHaveTextContent('Plan 9001-01-01 · Sin definir')
  })

  it('un trabajo sin plan se identifica por su código y no rompe la lista', async () => {
    const tablas = tablasPaneles()
    ;(tablas.trabajos as Record<string, unknown>[]).push({ id: 90, plan_id: null, tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: T1,
      abierto_en: '2026-12-01T09:00:00Z', planes: null })
    montarCon({}, tablas)
    await screen.findByText('4 trabajos abiertos')
    const f90 = filaDe('T-00090')
    expect(f90).toHaveTextContent('Sin plan de mantenimiento')
    expect(f90).toHaveTextContent('Reparación')
    expect(within(f90).queryByRole('link', { name: /^\d{4}-/ })).toBeNull()
  })
})

describe('Equipos: desplegable «Dónde está» en el orden del proceso', () => {
  it('En el cliente, recogidos, en el taller, a medias, por entregar, terminados y entregados', async () => {
    montar('/equipos')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    const opciones = within(screen.getByLabelText('Dónde está')).getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toEqual(['Todos', 'En el cliente', 'Recogidos', 'En el taller', 'A medias', 'Por entregar', 'Terminados (taller o centro)', 'Entregados'])
  })
})

describe('Equipos · filas de un trabajo sin plan (#403)', () => {
  /** Reparación 95 sin plan, como la da la base tras #412: un equipo identificado (con su centro) y una fila por cantidad sin centro. */
  const tablas = () => {
    const t = tablasPaneles()
    const base = (t.v_equipos_situacion as Record<string, unknown>[])[0]
    const extra = { trabajo_id: 95, trabajo_tipo: 'REPARACION', trabajo_visible: true, plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null }
    return { ...t, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS, v_equipos_situacion: [...(t.v_equipos_situacion as Record<string, unknown>[]),
      { ...base, ...extra, equipo_id: 950, modelo: 'Generador ficticio S', numero_serie: 'FIC-950', situacion: 'EN_TALLER', cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02' },
      { ...base, ...extra, equipo_id: null, fila_id: 951, modelo: null, numero_serie: null, situacion: 'EN_TALLER', cantidad: 2,
        cliente: null, cliente_codigo: null, centro: null, centro_id: null, centro_numero: null, poblacion: null, zona_codigo: null }] }
  }
  const montarCon = (rol: string) => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  }
  const filaDe = async (texto: string) => (await screen.findByText(texto)).closest('tr') as HTMLElement

  it.each(['oficina', 'administracion'])('%s: «Sin plan de mantenimiento», sin enlace a ningún plan, vencimiento «—» y sin «null»', async (rol) => {
    montarCon(rol)
    const tr = await filaDe('Generador ficticio S · nº FIC-950')
    const celdas = within(tr).getAllByRole('cell')
    expect(celdas[4]).toHaveTextContent(/^Sin plan de mantenimiento\s+Cliente ficticio 9002 · Centro ficticio 02$/)
    expect(celdas[3]).toHaveTextContent(/^—$/)                                                 // ni vencido ni al día: sin fecha ni estado
    expect(within(tr).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('/planes/'))).toEqual([])
    expect(screen.getByRole('table')).not.toHaveTextContent(/null|undefined/)
    expect(screen.queryAllByRole('link').map((a) => a.getAttribute('href'))).not.toContain('/planes/null')
    // La fila por cantidad, sin cliente ni centro: solo el texto.
    const cantidad = (await screen.findAllByText('Sin plan de mantenimiento')).map((x) => x.closest('tr') as HTMLElement).find((x) => x !== tr)!
    expect(within(cantidad).getAllByRole('cell')[4]).toHaveTextContent(/^Sin plan de mantenimiento$/)
  })

  it('oficina: el trabajo sin plan («Reparación 95») enlaza a la ficha del trabajo, /trabajos/95, nunca a un plan; el técnico sigue yendo a su pantalla', async () => {
    montarCon('oficina')
    const tr = await filaDe('Generador ficticio S · nº FIC-950')
    expect(within(tr).getByRole('link', { name: 'Reparación 95' })).toHaveAttribute('href', '/trabajos/95')
    expect(within(tr).queryAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h?.startsWith('/planes/'))).toEqual([])
    cleanup()
    montarCon('tecnico')   // Móvil V1.2 · 1C: en su lista nueva, «Seguir en el taller»
    const suya = (await screen.findByText('Nº FIC-950')).closest('.mv-grupo') as HTMLElement
    expect(within(suya).getByRole('link', { name: 'Seguir en el taller' })).toHaveAttribute('href', '/taller?trabajo=95')
  })

  it.each(['oficina'])('%s · equipo en un trabajo que el perfil no ve (#412, caso 29): dice «Plan no visible», no «Sin plan de mantenimiento»', async (rol) => {
    // Como lo da la base: sin trabajo ni plan (no se ven), con su ubicación y su centro.
    const t = tablas()
    const base = (t.v_equipos_situacion as Record<string, unknown>[])[0]
    t.v_equipos_situacion.push({ ...base, equipo_id: 960, modelo: 'Generador ficticio N', numero_serie: 'FIC-960', situacion: 'EN_TALLER', trabajo_id: null,
      trabajo_visible: false, trabajo_tipo: null, plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null,
      cliente: 'Cliente ficticio 9003', centro: 'Centro ficticio 03' })
    const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
    render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
    const tr = await filaDe('Generador ficticio N · nº FIC-960')
    const celdas = within(tr).getAllByRole('cell')
    expect(tr).not.toHaveTextContent('Sin plan de mantenimiento')
    expect(celdas[4]).toHaveTextContent(/^Plan no visible\s+Cliente ficticio 9003 · Centro ficticio 03$/)
    expect(within(tr).queryAllByRole('link')).toEqual([])
    expect(tr).not.toHaveTextContent(/null|undefined/)
    // El que de verdad no tiene plan (trabajo a la vista) sigue diciéndolo.
    expect(await filaDe('Generador ficticio S · nº FIC-950')).toHaveTextContent('Sin plan de mantenimiento')
  })

  it('con plan, igual que antes: la oficina enlaza a la ficha del plan y el técnico ve su código', async () => {
    montarCon('oficina')
    const tr = await filaDe('Generador ficticio A · nº FIC-901')
    expect(within(tr).getByRole('link', { name: '9001-01-01' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(within(tr).getByRole('link', { name: 'Mantenimiento 81' })).toHaveAttribute('href', '/planes/9001-01-01')
    expect(tr).not.toHaveTextContent('Sin plan de mantenimiento')
  })

  it('administración: también enlaza a la ficha del trabajo sin plan; el enlace abre una ruta que existe (no «No encontrado»)', async () => {
    montarCon('administracion')
    const tr = await filaDe('Generador ficticio S · nº FIC-950')
    const enlace = within(tr).getByRole('link', { name: 'Reparación 95' })
    expect(enlace).toHaveAttribute('href', '/trabajos/95')
    await userEvent.click(enlace)
    // La ficha de consulta (#408): el trabajo 95 no está en las tablas de esta prueba, así que da su estado neutro.
    expect(await screen.findByRole('heading', { name: 'Trabajo no disponible' })).toBeInTheDocument()
  })
})

describe('Trabajos abiertos: el código abre la ficha del trabajo (#408)', () => {
  it('cada código es un enlace a /trabajos/:id', async () => {
    montar('/trabajos')
    await screen.findByText('3 trabajos abiertos')
    expect(screen.getByRole('link', { name: 'Abrir el trabajo T-00083' })).toHaveAttribute('href', '/trabajos/83')
    expect(screen.getByRole('link', { name: 'Abrir el trabajo T-00081' })).toHaveAttribute('href', '/trabajos/81')
  })
})
