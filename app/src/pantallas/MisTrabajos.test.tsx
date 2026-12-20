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

function montar(trabajos: Record<string, unknown>[], rol = 'tecnico', opciones: Parameters<typeof clienteFalso>[0] = {}, trabajo_equipos: Record<string, unknown>[] = []) {
  const tablas = { trabajos, trabajo_equipos, centros: [{ id: 1, nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } }] } as Record<string, Record<string, unknown>[]>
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
afterEach(() => { localStorage.clear(); vi.unstubAllEnvs() })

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
    expect(a).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 01')
    expect(screen.getAllByRole('listitem').filter((l) => l.classList.contains('mt-tarjeta')).map((l) => l.getAttribute('aria-label')))
      .toEqual(['Trabajo T-00071', 'Trabajo T-00072', 'Trabajo T-00073', 'Trabajo T-00076'])
    const sin = await abrir('T-00076')
    expect(sin).toHaveTextContent('Sin técnico asignado')
    expect(within(sin).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/76/cerrar')
    expect(a).not.toHaveTextContent('Sin técnico asignado')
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

  it('si no se pueden leer los equipos, la tarjeta lo dice (no los da por vacíos ni ofrece un paso inventado)', async () => {
    montar([{ id: 81, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: '9001-01-01', centro_id: 1, tecnico_id: YO },
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO }],
    'tecnico', { sinColumna: { tabla: 'trabajo_equipos', columna: 'situacion' } })
    const t81 = await abrir('T-00081')
    expect(t81).toHaveTextContent('No se han podido leer los equipos de este trabajo.')
    expect(within(t81).queryByRole('link')).toBeNull()
    expect(within(await abrir('T-00071')).getByRole('link', { name: 'Terminar trabajo' })).toBeInTheDocument()
  })

  it('resumen por tipo: pulsar filtra (y otra vez, quita el filtro); «Desplegar todo» abre las tarjetas a la vista', async () => {
    montar([
      { id: 71, tipo: 'FAB', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 73, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
      { id: 77, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', plan_id: null, centro_id: 1, tecnico_id: YO },
    ])
    const resumen = await screen.findByRole('group', { name: 'Trabajos por tipo' })
    expect(within(resumen).getAllByRole('button').map((b) => b.textContent)).toEqual(['3Todos', '2Mantenimiento', '1Fabricación'])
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
})
