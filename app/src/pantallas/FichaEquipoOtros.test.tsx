// Ficha del equipo (petición de administración del 23/12/2026, 13:43): nº de serie y estado grandes; el cliente y el centro
// enlazan a sus fichas (oficina; el técnico, texto); debajo, «Otros equipos de este centro» y «Otros equipos de este cliente
// (en otros centros)». Solo datos ficticios 9001.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEquipoFicha } from '../pruebas/equipoFichaFicticia'
import { ordenarOtros, type OtroEquipo } from '../lib/otrosEquipos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>

function tablas(): Tablas {
  const t = tablasEquipoFicha()
  const e907 = t.equipos.find((x) => x.id === 907)!
  Object.assign(e907, { baja_en: null, baja_motivo: null, baja_nota: null, baja_por: null,
    centros: { id: 1, cliente_id: 1, numero: '01', nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio',
      clientes: { id: 1, codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } })
  t.equipos.push(
    { id: 930, modelo: 'Generador ficticio A', numero_serie: 'FIC-930', centro_id: 1, activo: false, centros: null },
    { id: 931, modelo: 'Generador ficticio B', numero_serie: 'FIC-931', centro_id: 1, activo: true, centros: null },
    { id: 940, modelo: 'Generador ficticio C', numero_serie: 'FIC-940', centro_id: 2, activo: true, centros: null },
    { id: 950, modelo: 'Generador ficticio Z', numero_serie: 'FIC-950', centro_id: 9, activo: true, centros: null },
  )
  t.centros = [
    { id: 1, cliente_id: 1, numero: '01', nombre: 'Centro ficticio 01' },
    { id: 2, cliente_id: 1, numero: '02', nombre: 'Centro ficticio 02' },
    { id: 9, cliente_id: 2, numero: '01', nombre: 'Centro ficticio de otro cliente' },
  ]
  t.v_equipos_situacion.push({ ...t.v_equipos_situacion.find((x) => x.equipo_id === 904)!, equipo_id: 940, modelo: 'Generador ficticio C', numero_serie: 'FIC-940' })
  t.v_equipos_situacion.push({ ...t.v_equipos_situacion.find((x) => x.equipo_id === 901)!, equipo_id: 931, modelo: 'Generador ficticio B', numero_serie: 'FIC-931' })
  t.motivos_baja_equipo = [{ codigo: 'RECICLAJE', nombre: 'Reciclaje / achatarrado', exige_nota: false, orden: 1, activo: true }]
  return t
}

let ruta = ''
function Ruta() { ruta = useLocation().pathname; return null }

function montar(inicio: string, { rol = 'administracion', t = tablas(), pc = true, sinColumna }: { rol?: string; t?: Tablas; pc?: boolean; sinColumna?: { tabla: string; columna: string } } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: pc && q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
  const f = clienteFalso({ sesionInicial: true, tablas: t, sinColumna, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[inicio]}><Ruta /><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return { f, t }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Ficha del equipo: nº de serie grande, enlaces a cliente y centro, otros equipos (23/12, 13:43)', () => {
  it('cabecera: el nº de serie y «De alta» en su propia línea grande', async () => {
    montar('/equipos/907')
    await screen.findByRole('heading', { level: 1, name: 'Generador ficticio F' })
    const serie = document.querySelector('.ficha-equipo-cabecera .ficha-equipo-serie') as HTMLElement
    expect(serie).toHaveTextContent('Nº de serie KO-00007 · De alta')
    expect(within(serie).getByText('De alta')).toHaveClass('insignia-ok')
  })

  it('oficina: el cliente y el centro enlazan a sus fichas de Datos, y se llega a la del centro', async () => {
    montar('/equipos/907', { rol: 'oficina' })
    const dueno = await screen.findByRole('group', { name: 'De quién es' })
    expect(within(dueno).getByRole('link', { name: '9001 Cliente ficticio 9001' })).toHaveAttribute('href', '/datos/clientes/1')
    const centro = within(dueno).getByRole('link', { name: 'centro 01 · Centro ficticio 01 · Municipio ficticio' })
    expect(centro).toHaveAttribute('href', '/datos/centros/1')
    await userEvent.click(centro)
    await waitFor(() => expect(ruta).toBe('/datos/centros/1'))
  })

  it('técnico: cliente y centro como texto, sin enlace (no tiene esas fichas)', async () => {
    montar('/equipos/907', { rol: 'tecnico', pc: false })
    const dueno = await screen.findByRole('group', { name: 'De quién es' })
    expect(dueno).toHaveTextContent('9001 Cliente ficticio 9001centro 01 · Centro ficticio 01 · Municipio ficticio')
    expect(within(dueno).queryAllByRole('link')).toHaveLength(0)
    // La línea grande del nº de serie también en el móvil.
    expect(document.querySelector('.ficha-equipo-serie')).toHaveTextContent('Nº de serie KO-00007 · De alta')
  })

  it('sin el número del cliente en la lectura, el cliente queda como texto (no se inventa el enlace); el centro sigue enlazado', async () => {
    const t = tablas()
    const c = t.equipos.find((x) => x.id === 907)!.centros as Record<string, unknown>
    delete c.cliente_id; (c.clientes as Record<string, unknown>).id = null
    montar('/equipos/907', { t })
    const dueno = await screen.findByRole('group', { name: 'De quién es' })
    expect(within(dueno).queryByRole('link', { name: /Cliente ficticio 9001/ })).toBeNull()
    expect(within(dueno).getByRole('link', { name: /Centro ficticio 01/ })).toHaveAttribute('href', '/datos/centros/1')
    // Sin cliente, no hay lista de otros centros del cliente; la del centro, sí.
    expect(await screen.findByRole('region', { name: 'Otros equipos de este centro' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Otros equipos de este cliente/ })).toBeNull()
  })

  it('otros equipos del centro (sin el actual; de baja al final y atenuado) y del cliente en otros centros, con enlace a su ficha', async () => {
    montar('/equipos/907')
    const delCentro = await screen.findByRole('region', { name: 'Otros equipos de este centro' })
    const filas = within(delCentro).getAllByRole('listitem')
    expect(filas.map((li) => within(li).getByRole('link').textContent)).toEqual(['Generador ficticio B', 'Generador ficticio S', 'Generador ficticio A'])
    expect(within(delCentro).queryByRole('link', { name: 'Generador ficticio F' })).toBeNull()
    expect(within(filas[0]).getByRole('link')).toHaveAttribute('href', '/equipos/931')
    expect(filas[0]).toHaveTextContent('Nº FIC-931')
    expect(filas[0]).toHaveTextContent('En el taller')
    expect(filas[0]).toHaveTextContent('De alta')
    expect(filas[1]).toHaveTextContent('Sin situación registrada')
    expect(filas[2]).toHaveClass('de-baja')
    expect(filas[2]).toHaveTextContent('De baja')

    const delCliente = screen.getByRole('region', { name: 'Otros equipos de este cliente (en otros centros)' })
    const otras = within(delCliente).getAllByRole('listitem')
    expect(otras).toHaveLength(1)                                   // ni los del centro ni los de otro cliente
    expect(within(otras[0]).getByRole('link', { name: 'Generador ficticio C' })).toHaveAttribute('href', '/equipos/940')
    expect(otras[0]).toHaveTextContent('centro 02 · Centro ficticio 02 · En el cliente')

    // Se sigue el enlace: la ficha del otro equipo, ya sin él en su propia lista.
    await userEvent.click(within(otras[0]).getByRole('link'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Generador ficticio C' })).toBeInTheDocument()
    expect(ruta).toBe('/equipos/940')
    expect(document.body).not.toHaveTextContent(/\b(null|undefined|NaN)\b/)
  })

  it('muchos: los 20 primeros y «Ver todos» despliega el resto', async () => {
    const t = tablas()
    for (let i = 0; i < 25; i++) t.equipos.push({ id: 1000 + i, modelo: `Modelo ficticio ${String(i).padStart(2, '0')}`, numero_serie: `FIC-${1000 + i}`, centro_id: 2, activo: true, centros: null })
    montar('/equipos/907', { t })
    const delCliente = await screen.findByRole('region', { name: 'Otros equipos de este cliente (en otros centros)' })
    expect(within(delCliente).getAllByRole('listitem')).toHaveLength(20)
    await userEvent.click(within(delCliente).getByRole('button', { name: 'Ver todos (26)' }))
    expect(within(delCliente).getAllByRole('listitem')).toHaveLength(26)
    expect(within(delCliente).queryByRole('button', { name: /Ver todos/ })).toBeNull()
  })

  it('sin otros equipos que se puedan ver (RLS), los bloques no salen; si falla la lectura de los centros, solo sale el del centro', async () => {
    const t = tablas()
    t.equipos = t.equipos.filter((x) => x.id === 907)
    montar('/equipos/907', { t, rol: 'tecnico', pc: false })
    await screen.findByRole('group', { name: 'De quién es' })
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('region', { name: /Otros equipos/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
    montar('/equipos/907', { sinColumna: { tabla: 'centros', columna: 'numero' } })
    expect(await screen.findByRole('region', { name: 'Otros equipos de este centro' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Otros equipos de este cliente/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('orden: de alta primero (por modelo y nº de serie), los de baja al final', () => {
    const q = (id: number, modelo: string, activo: boolean | null, numero_serie = 'FIC'): OtroEquipo => ({ id, modelo, numero_serie, activo, centro_id: 1, centro: null, donde: null })
    expect(ordenarOtros([q(1, 'B', false), q(2, 'C', true), q(3, 'A', null), q(4, 'A', true, 'FIC-10'), q(5, 'A', true, 'FIC-9')]).map((x) => x.id))
      .toEqual([3, 5, 4, 2, 1])
  })
})
