// Equipos por revisar (#152) con datos ficticios: casos, decisiones de administración y permisos.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const centro = (n: number) => ({ nombre: `Centro ficticio 0${n}`, poblacion: 'Municipio A', clientes: { nombre: 'Cliente ficticio' } })
const equipo = (id: number, modelo: string | null, serie: string | null, n = 1) =>
  ({ id, modelo, numero_serie: serie, activo: true, centro_id: n, centros: centro(n) })

const CASOS = [
  { id: 1, tipo: 'DUPLICADO', equipo_id: 701, otro_equipo_id: 702, trabajo_id: null, creado_en: '2026-12-03T10:00:00Z', resuelto_en: null,
    equipo: equipo(701, 'Generador ficticio A', 'FIC-0001'), otro: equipo(702, 'Generador ficticio A', 'FIC 0001'), anterior: null, nuevo: null },
  { id: 2, tipo: 'MOVIMIENTO', equipo_id: 703, otro_equipo_id: null, trabajo_id: 55, creado_en: '2026-12-03T11:00:00Z', resuelto_en: null,
    equipo: equipo(703, 'Generador ficticio B', 'FIC-0003', 2), otro: null, anterior: centro(1), nuevo: centro(2) },
  { id: 3, tipo: 'SIN_IDENTIDAD', equipo_id: 704, otro_equipo_id: null, trabajo_id: null, creado_en: '2026-12-03T12:00:00Z', resuelto_en: null,
    equipo: equipo(704, 'Generador ficticio A', null), otro: null, anterior: null, nuevo: null },
  { id: 4, tipo: 'DUPLICADO', equipo_id: 705, otro_equipo_id: 706, trabajo_id: null, creado_en: '2026-12-02T10:00:00Z', resuelto_en: '2026-12-02T11:00:00Z',
    equipo: equipo(705, 'Resuelto', 'X'), otro: equipo(706, 'Resuelto', 'X'), anterior: null, nuevo: null },
]
const EQUIPOS = [
  { ...equipo(701, 'Generador ficticio A', 'FIC-0001') }, { ...equipo(704, 'Generador ficticio A', null) },
  { ...equipo(707, 'Generador ficticio C', 'FIC-0007') },
]

function montar(rol = 'administracion', rpc?: NonNullable<Parameters<typeof clienteFalso>[0]>['rpc']) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true },
    tablas: { equipos_revision: CASOS.map((c) => ({ ...c })), equipos: EQUIPOS, v_centros_revisar: [] },
    rpc: rpc ?? (async () => ({ data: 701, error: null, status: 200 })) })
  render(<MemoryRouter initialEntries={['/equipos-revisar']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const llamadas = (f: ReturnType<typeof clienteFalso>, fn: string) =>
  f.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>)
const caso = (nombre: RegExp) => screen.getByRole('listitem', { name: nombre })

describe('Equipos por revisar', () => {
  it('lista los casos pendientes (sin los resueltos) con su tipo, equipos y centros; pestañas de Revisar', async () => {
    montar()
    const lista = await screen.findByRole('list', { name: 'Casos pendientes' })
    expect(within(lista).getAllByRole('listitem', { name: /:/ })).toHaveLength(3)
    expect(screen.queryByText(/Resuelto/)).toBeNull()
    const dup = caso(/^Posible duplicado/)
    expect(within(dup).getByRole('link', { name: 'Generador ficticio A · nº FIC-0001' })).toHaveAttribute('href', '/equipos/701')
    expect(within(dup).getByRole('link', { name: 'Generador ficticio A · nº FIC 0001' })).toHaveAttribute('href', '/equipos/702')
    expect(caso(/^Cambio de centro/)).toHaveTextContent('De Cliente ficticio · Centro ficticio 01, Municipio A a Cliente ficticio · Centro ficticio 02, Municipio A (recogida del trabajo 55)')
    expect(caso(/^Sin modelo o sin número de serie/)).toHaveTextContent('Generador ficticio A · sin nº de serie')
    const nav = screen.getByRole('navigation', { name: 'Qué revisar' })
    expect(within(nav).getByRole('link', { name: 'Centros' })).toHaveAttribute('href', '/centros-revisar')
  })

  it('arriba, cuántos casos hay de cada tipo (sin contar los resueltos)', async () => {
    montar()
    await screen.findByRole('list', { name: 'Casos pendientes' })
    const tipos = ['Posible duplicado', 'Cambio de centro por confirmar', 'Sin modelo o sin número de serie']
    expect(tipos.map((t) => screen.getByText(t, { selector: 'dt' }).nextElementSibling?.textContent)).toEqual(['1', '1', '1'])
  })

  it('unir un duplicado pide motivo y envía el destino elegido; un corte de red reintenta con la misma clave', async () => {
    let fallos = 1
    const f = montar('administracion', async () => (fallos-- > 0
      ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      : { data: 702, error: null, status: 200 }))
    await screen.findByRole('list', { name: 'Casos pendientes' })
    const dup = caso(/^Posible duplicado/)
    await userEvent.click(within(dup).getByRole('button', { name: 'Unir: queda el nº 702' }))
    const form = within(dup).getByRole('form', { name: /Confirmar: queda/ })
    expect(within(form).getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    await userEvent.type(within(form).getByLabelText('Motivo'), 'Misma placa, distinto guion')
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmar' }))
    expect(await within(dup).findByRole('alert')).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Caso resuelto: queda Generador ficticio A · nº FIC 0001 (nº 702)')
    const [a, b] = llamadas(f, 'fn_equipo_revision_resolver')
    expect(b).toMatchObject({ p_caso_id: 1, p_decision: 'UNIR', p_equipo_destino_id: 702, p_motivo: 'Misma placa, distinto guion' })
    expect(b.p_clave).toBe(a.p_clave)
  })

  it('un cambio de centro se confirma o se deshace; sin identidad se une a otro equipo del centro o se cierra', async () => {
    const f = montar()
    await screen.findByRole('list', { name: 'Casos pendientes' })
    const mov = caso(/^Cambio de centro/)
    await userEvent.click(within(mov).getByRole('button', { name: 'Deshacer el cambio' }))
    await userEvent.type(within(mov).getByLabelText('Motivo'), 'Número mal tecleado')
    await userEvent.click(within(mov).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(llamadas(f, 'fn_equipo_revision_resolver')).toHaveLength(1))
    expect(llamadas(f, 'fn_equipo_revision_resolver')[0]).toMatchObject({ p_caso_id: 2, p_decision: 'DESHACER_MOVIMIENTO', p_equipo_destino_id: null })

    const sin = await screen.findByRole('listitem', { name: /^Sin modelo o sin número de serie/ })
    await userEvent.click(within(sin).getByRole('button', { name: 'Es otro equipo del centro…' }))
    const otros = await within(sin).findByRole('list', { name: 'Otros equipos del centro' })
    expect(within(otros).getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('FIC-0001'), expect.stringContaining('FIC-0007')]))
    expect(within(otros).queryByText(/sin nº de serie/)).toBeNull()      // el propio equipo no se ofrece
    await userEvent.click(within(otros).getAllByRole('button', { name: 'Es este' })[0])
    await userEvent.type(within(sin).getByLabelText('Motivo'), 'Es el mismo, sin placa')
    await userEvent.click(within(sin).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(llamadas(f, 'fn_equipo_revision_resolver')).toHaveLength(2))
    expect(llamadas(f, 'fn_equipo_revision_resolver')[1]).toMatchObject({ p_caso_id: 3, p_decision: 'UNIR', p_equipo_destino_id: 701 })
  })

  it('administración busca duplicados; oficina ve los casos sin poder decidir', async () => {
    const f = montar('administracion', async () => ({ data: 2, error: null, status: 200 }))
    await userEvent.click(await screen.findByRole('button', { name: 'Buscar duplicados' }))
    expect(await screen.findByRole('status')).toHaveTextContent('2 casos nuevos.')
    expect(llamadas(f, 'fn_equipos_detectar_duplicados')).toHaveLength(1)
  })

  it('oficina ve los casos, sin botones de decisión', async () => {
    montar('oficina')
    await screen.findByRole('list', { name: 'Casos pendientes' })
    expect(screen.getByText('Los decide administración.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Unir|Confirmar|Deshacer|Buscar/ })).toBeNull()
  })
})
