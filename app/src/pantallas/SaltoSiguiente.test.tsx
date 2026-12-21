// #301 [C-MÓVIL]: el salto a «Siguiente parada» desde Recogida y Entrega, solo tras confirmar de verdad. Datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { hoyEnEspana, type Parada } from '../lib/ruta'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasEntrega } from '../pruebas/entregaFicticia'
import { tablasRecogida } from '../pruebas/recogidaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const TECNICO = '00000000-0000-4000-8000-000000000001'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 1, orden, plan_id: `9001-0${orden}-01`, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: '10:00:00', notas: null,
  cliente: `Cliente 9001-0${orden}`, centro: `9001-0${orden}-01`, direccion: `Calle de Prueba, ${orden} · Zona 9001`, telefono: '000 000 001', telefono_movil: null,
  contacto: null, equipos: null, trabajos: [], ...o })

function guardarRuta(paradas: Parada[]) {
  localStorage.setItem('ko-mto-ruta', JSON.stringify({ usuarioId: TECNICO, ruta: { fecha: hoyEnEspana(), salidas: [{ id: 1, estado: 'EN_CURSO', notas: null }], paradas, leida_en: new Date().toISOString() } }))
}
function montar(pantalla: 'recogida' | 'entrega', trabajo: number, query: string, tablas: unknown) {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, tablas: tablas as never, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: (async () => sinRed) as never })
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/${pantalla}${query}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return almacen
}
async function recogerSinFirma() {
  await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
  const sinFirma = screen.queryByRole('button', { name: 'Sin firma' })
  if (sinFirma) {
    await userEvent.click(sinFirma)
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    const cuantos = screen.queryByLabelText('¿Cuántos equipos son?')
    if (cuantos) await userEvent.type(cuantos, '2')
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
  }
}
const ruta = () => [par(77, 1, { trabajo_id: 52 }), par(2, 2, { confirmacion: 'APLAZADA' }), par(3, 3, { cancelada_en: '2026-12-14T08:00:00Z' } as Partial<Parada>), par(80, 4)]

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('salto a Siguiente parada', () => {
  it('tras confirmar la recogida desde una parada: ofrece la 4.ª (no la aplazada ni la cancelada) y la recogida sigue anotándose una vez', async () => {
    guardarRuta(ruta())
    const almacen = montar('recogida', 52, '?parada=77', tablasRecogida())
    expect(screen.queryByRole('region', { name: 'Siguiente parada' })).toBeNull()
    await recogerSinFirma()
    const region = await screen.findByRole('region', { name: 'Siguiente parada' })
    expect(region.textContent).toContain('9001-04-01')
    expect(region.textContent).not.toContain('9001-02-01')
    const ops = (await almacen.todas()).filter((a) => a.operacion === 'trabajo_recoger')
    expect(ops).toHaveLength(1)
    expect(ops[0].args).toMatchObject({ trabajo_id: 52, parada_id: 77 })
  })

  it('sin pulsar confirmar no hay salto; y entrando sin parada tampoco', async () => {
    guardarRuta(ruta())
    montar('recogida', 52, '', tablasRecogida())
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()
  })

  it('si no queda ninguna pendiente, fin de ruta', async () => {
    guardarRuta([par(77, 1, { trabajo_id: 52 }), par(2, 2, { confirmacion: 'APLAZADA' })])
    montar('recogida', 52, '?parada=77', tablasRecogida())
    await recogerSinFirma()
    expect(await screen.findByRole('region', { name: 'Fin de ruta' })).toBeInTheDocument()
  })

  it('tras confirmar la entrega desde una parada, también ofrece la siguiente', async () => {
    guardarRuta([par(78, 1, { accion: 'ENTREGA', trabajo_id: 71 }), par(81, 2)])
    montar('entrega', 71, '?parada=78', tablasEntrega())
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Siguiente parada' }).textContent).toContain('9001-02-01'))
  })

  it('ofrece Ver mapa y Navegar como simples enlaces (aprobado el 15/12): abrirlos no cambia la cola', async () => {
    guardarRuta(ruta())
    const almacen = montar('recogida', 52, '?parada=77', tablasRecogida())
    await recogerSinFirma()
    const antes = (await almacen.todas()).length
    const region = await screen.findByRole('region', { name: 'Siguiente parada' })
    const ver = within(region).getByRole('link', { name: 'Ver mapa' }), nav = within(region).getByRole('link', { name: 'Navegar' })
    expect(ver.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/)
    expect(nav.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/)
    for (const a of [ver, nav]) { a.addEventListener('click', (e) => e.preventDefault()); await userEvent.click(a) }
    expect((await almacen.todas()).length).toBe(antes)
  })
})
