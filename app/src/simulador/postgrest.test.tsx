// Simulador del técnico (#271): la app real sobre el Postgres del navegador, con datos ficticios.
import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { PGlite } from '@electric-sql/pglite'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { crearBdSimulada } from './bd'
import { crearClienteSimulado } from './postgrest'
import { TECNICO_SIMULADO } from './escenario'
import { hoyEnEspana } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://simulado.invalid', clave: 'simulada' }
let db: PGlite
beforeAll(async () => { db = await crearBdSimulada(hoyEnEspana()) }, 60000)

async function montar(url: string) {
  const s = await crearClienteSimulado(db, { usuarioId: TECNICO_SIMULADO, email: 'tecnico.simulado@example.com', sinRed: () => false })
  render(<MemoryRouter initialEntries={[url]}><App config={configOk} cliente={s.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return s
}

describe('Simulador · la app del técnico sobre el esquema real (#271)', () => {
  it('Ruta del día: las cuatro paradas ficticias con sus acciones', async () => {
    await montar('/ruta')
    const lista = await screen.findAllByRole('listitem', {}, { timeout: 15000 })
    const paradas = lista.filter((l) => l.className.includes('parada'))
    expect(paradas.length).toBe(4)
    expect(within(paradas[0]).getByRole('link', { name: 'Registrar recogida' })).toBeInTheDocument()
  }, 30000)
})

describe('Simulador · capa tipo PostgREST sobre el esquema real (#271)', () => {
  it('valen los permisos de fila: el técnico no ve salidas de otros y una escritura directa prohibida se rechaza', async () => {
    const s = await crearClienteSimulado(db, { usuarioId: TECNICO_SIMULADO, email: 't@example.com', sinRed: () => false })
    const salidas = await s.cliente.from('salidas').select('id, tecnico_id')
    expect(salidas.error).toBeNull()
    expect((salidas.data as { tecnico_id: string }[]).every((x) => x.tecnico_id === TECNICO_SIMULADO)).toBe(true)
    const cambio = await s.cliente.from('planes').update({ periodicidad_meses: 1 }).eq('id', '9001-01-01').select('id')
    expect(cambio.error !== null || (cambio.data as unknown[]).length === 0).toBe(true)
  })

  it('incrusta recursos y rechaza una relación ambigua como PostgREST', async () => {
    const s = await crearClienteSimulado(db, { usuarioId: TECNICO_SIMULADO, email: 't@example.com', sinRed: () => false })
    const bien = await s.cliente.from('paradas').select('id, planes(id, centros(numero, clientes(codigo_erp)))').order('id').limit(1).single()
    expect(bien.error).toBeNull()
    expect((bien.data as unknown as { planes: { centros: { clientes: { codigo_erp: string } } } }).planes.centros.clientes.codigo_erp).toBe('9001')
    const ambigua = await s.cliente.from('trabajo_equipos').select('id, equipos(modelo)')
    expect(ambigua.error?.message).toMatch(/ambigua/)
    const conPista = await s.cliente.from('trabajo_equipos').select('id, equipos!trabajo_equipos_equipo_id_fkey(modelo)')
    expect(conPista.error).toBeNull()
  })

  it('las funciones reales responden por rpc y, sin cobertura, nada llega a la base de datos', async () => {
    let red = true
    const s = await crearClienteSimulado(db, { usuarioId: TECNICO_SIMULADO, email: 't@example.com', sinRed: () => !red })
    const mia = await s.cliente.rpc('fn_mi_rol')
    expect(mia).toMatchObject({ data: 'tecnico', error: null })
    red = false
    const sin = await s.cliente.rpc('fn_mi_rol')
    expect(sin.status).toBe(0)
    expect(sin.error?.message).toMatch(/Failed to fetch/)
    const noExiste = await (red = true, s.cliente.rpc('fn_que_no_existe'))
    expect(noExiste.error?.code).toBe('PGRST202')
  })
})
