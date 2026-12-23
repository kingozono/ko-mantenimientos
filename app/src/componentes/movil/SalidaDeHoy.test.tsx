// «Salida de hoy» en Mis trabajos y entrada del técnico en «Mis trabajos» (23/12/2026, administración). Datos ficticios 9001.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { App } from '../../App'
import { AlmacenMemoria } from '../../lib/cola/almacen'
import { clienteFalso } from '../../pruebas/clienteFalso'
import { tablasRuta } from '../../pruebas/rutaFicticia'
import { hoyEnEspana, type Ruta } from '../../lib/ruta'
import { resumenSalida, textoResumenSalida } from './SalidaDeHoy'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function montar(ruta: string, tablas: Record<string, unknown[]>, rol = 'tecnico', cambiar?: (c: SupabaseClient) => SupabaseClient) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Técnico ficticio', rol, activo: true } })
  const cliente = cambiar ? cambiar(f.cliente) : f.cliente
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}

const parada = (id: number, o: Record<string, unknown> = {}) => ({
  id, salida_id: 5, orden: id, plan_id: `9001-0${id}-01`, trabajo_id: null, accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'CONFIRMADA',
  cita_hora: null, notas: null, cliente: 'Cliente ficticio 9001', centro: `Centro ficticio 0${id}`, direccion: '', telefono: null,
  telefono_movil: null, contacto: null, equipos: null, ...o,
}) as Ruta['paradas'][number]
const rutaDe = (paradas: Ruta['paradas'], salidas = [{ id: 5, estado: 'CONFIRMADA', notas: null }]): Ruta =>
  ({ fecha: '2026-12-23', salidas, paradas, leida_en: '2026-12-23T08:00:00Z' })

describe('Salida de hoy · resumen', () => {
  it('sin salida: no hay resumen', () => {
    expect(resumenSalida(rutaDe([], []))).toBeNull()
  })

  it('cuenta las vigentes (sin canceladas ni aplazadas), las hechas y la siguiente con su hora', () => {
    const r = resumenSalida(rutaDe([
      parada(1, { accion: 'ENTREGA', trabajo_id: 11, trabajos: [{ id: 11, tipo: 'MANTENIMIENTO', progreso: { recogidos: 1, entregados: 1, por_entregar: 0, previstos: 1 } }] }),
      parada(2, { cita_hora: '12:30:00' }),
      parada(3, { confirmacion: 'APLAZADA' }),
      parada(4, { cancelada_en: '2026-12-23T07:00:00Z' }),
    ]))!
    expect(r).toEqual({ paradas: 2, hechas: 1, siguiente: { centro: 'Centro ficticio 02', hora: '12:30' } })
    expect(textoResumenSalida(r)).toBe('Hoy: 2 paradas · 1 hecha · siguiente: Centro ficticio 02 12:30')
  })

  it('todo hecho o sin paradas: lo dice sin «siguiente»', () => {
    expect(textoResumenSalida({ paradas: 1, hechas: 1, siguiente: null })).toBe('Hoy: 1 parada · 1 hecha · ruta hecha')
    expect(textoResumenSalida({ paradas: 0, hechas: 0, siguiente: null })).toBe('Hoy: 0 paradas · 0 hechas')
  })
})

describe('Técnico: entra en «Mis trabajos» y ve su salida de hoy', () => {
  it('al abrir la app (/) entra en «Mis trabajos», no en la Ruta', async () => {
    montar('/', { trabajos: [] })
    expect(await screen.findByRole('heading', { name: 'Mis trabajos' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Ruta del / })).toBeNull()
  })

  it('la oficina sigue entrando en su Panel', async () => {
    montar('/', { trabajos: [] }, 'oficina')
    expect(await screen.findByRole('heading', { name: 'Mantenimientos' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mis trabajos' })).toBeNull()
  })

  it('con salida hoy: tarjeta compacta arriba con paradas, hechas, siguiente y «Ver la ruta»', async () => {
    montar('/mis-trabajos', tablasRuta(hoyEnEspana()) as unknown as Record<string, unknown[]>)
    const tarjeta = await screen.findByRole('region', { name: 'Salida de hoy' })
    // Salida 5: paradas 51 (09:00) y 52 (12:30) vigentes; la 53 está aplazada. La anulada y las de otro técnico no cuentan.
    expect(tarjeta).toHaveTextContent('Hoy: 2 paradas · 0 hechas · siguiente: Centro ficticio 01 09:00')
    expect(within(tarjeta).getByRole('link', { name: 'Ver la ruta' })).toHaveAttribute('href', '/ruta')
    // Arriba: antes del título de la pantalla.
    const titulo = screen.getByRole('heading', { name: 'Mis trabajos' })
    expect(tarjeta.compareDocumentPosition(titulo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('sin salida hoy: no sale nada', async () => {
    montar('/mis-trabajos', tablasRuta('2026-01-01') as unknown as Record<string, unknown[]>)
    await screen.findByRole('heading', { name: 'Mis trabajos' })
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('region', { name: 'Salida de hoy' })).toBeNull()
  })

  it('si la lectura de la salida falla: no sale y la pantalla sigue', async () => {
    montar('/mis-trabajos', { ...(tablasRuta(hoyEnEspana()) as unknown as Record<string, unknown[]>), trabajos: [] }, 'tecnico', (c) => {
      const from = c.from.bind(c)
      return new Proxy(c, { get: (o, k) => (k === 'from' ? (t: string) => { if (t === 'salidas') throw new Error('Fallo ficticio'); return from(t) } : Reflect.get(o, k)) })
    })
    expect(await screen.findByRole('heading', { name: 'Mis trabajos' })).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('region', { name: 'Salida de hoy' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
