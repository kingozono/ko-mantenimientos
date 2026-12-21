// #301 [C-MÓVIL]: el salto a «Siguiente parada» CON firma del cliente y cuando falla el justificante. Datos ficticios 9001.
// Regla: el salto se ofrece solo si la operación quedó anotada y el justificante también; si el justificante falla,
// la recogida/entrega queda anotada UNA vez, se avisa de volver a firmar y NO se salta a la siguiente parada.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn() }
const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 1, orden, plan_id: `9001-0${orden}-01`, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: '10:00:00', notas: null,
  cliente: `Cliente 9001-0${orden}`, centro: `9001-0${orden}-01`, direccion: `Calle de Prueba, ${orden} · Zona 9001`, telefono: '000 000 001', telefono_movil: null,
  contacto: null, equipos: null, trabajos: [], ...o })
function guardarRuta(paradas: Parada[]) {
  localStorage.setItem('ko-mto-ruta', JSON.stringify({ usuarioId: TECNICO, ruta: { fecha: hoyEnEspana(), salidas: [{ id: 1, estado: 'EN_CURSO', notas: null }], paradas, leida_en: new Date().toISOString() } }))
}
/** Como el almacén real cuando no hay espacio: falla solo guardar la foto de la firma (el justificante), no la operación. */
class AlmacenSinEspacio extends AlmacenMemoria {
  async guardarFoto(): Promise<never> { throw new Error('Sin espacio ficticio') }
}
function montar(pantalla: 'recogida' | 'entrega', trabajo: number, query: string, tablas: unknown, almacen: AlmacenMemoria = new AlmacenMemoria()) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas as never, perfil: { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }, rpc: (async () => sinRed) as never })
  render(<MemoryRouter initialEntries={[`/trabajos/${trabajo}/${pantalla}${query}`]}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return almacen
}
const firmar = () => {
  const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
  fireEvent.pointerDown(c, { clientX: 5, clientY: 5, pointerId: 1 })
  fireEvent.pointerMove(c, { clientX: 30, clientY: 20, pointerId: 1 })
  fireEvent.pointerUp(c, { pointerId: 1 })
}
const rutaRecogida = () => [par(77, 1, { trabajo_id: 53 }), par(80, 2)]
const rutaEntrega = () => [par(78, 1, { accion: 'ENTREGA', trabajo_id: 71 }), par(81, 2)]
const ops = async (a: AlmacenMemoria, op: string) => (await a.todas()).filter((x) => x.operacion === op)

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('salto a Siguiente parada con firma del cliente', () => {
  it('recogida CON firma: se anotan la recogida y su justificante firmado, y entonces se ofrece la siguiente', async () => {
    guardarRuta(rutaRecogida())
    const almacen = montar('recogida', 53, '?parada=77', tablasRecogida())
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()    // aún firmando: sin salto
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    const region = await screen.findByRole('region', { name: 'Siguiente parada' })
    expect(region.textContent).toContain('9001-02-01')
    const [r] = await ops(almacen, 'trabajo_recoger')
    const [j] = await ops(almacen, 'justificante_registrar')
    expect(await ops(almacen, 'trabajo_recoger')).toHaveLength(1)
    expect(r.args).toMatchObject({ trabajo_id: 53, parada_id: 77 })
    expect(j.args).toMatchObject({ operacion: r.clave, tipo: 'RECOGIDA', firmado: true })
    expect(await screen.findByText(/Recogida anotada con la firma del cliente/)).toBeInTheDocument()
  })

  it('entrega CON firma: se anotan la entrega y su justificante firmado, y entonces se ofrece la siguiente', async () => {
    guardarRuta(rutaEntrega())
    const almacen = montar('entrega', 71, '?parada=78', tablasEntrega())
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    const region = await screen.findByRole('region', { name: 'Siguiente parada' })
    expect(region.textContent).toContain('9001-02-01')
    const [e] = await ops(almacen, 'trabajo_entregar')
    const [j] = await ops(almacen, 'justificante_registrar')
    expect(await ops(almacen, 'trabajo_entregar')).toHaveLength(1)
    expect(e.args).toMatchObject({ trabajo_id: 71, parada_id: 78 })
    expect(j.args).toMatchObject({ operacion: e.clave, tipo: 'ENTREGA', firmado: true })
  })
})

describe('salto a Siguiente parada cuando falla el justificante', () => {
  it('recogida: falla guardar el justificante → NO salta, avisa de volver a firmar y la recogida queda una sola vez', async () => {
    guardarRuta(rutaRecogida())
    const almacen = montar('recogida', 53, '?parada=77', tablasRecogida(), new AlmacenSinEspacio())
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    expect(await screen.findByText(/La recogida ha quedado anotada, pero no se ha podido guardar el justificante/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()
    expect(screen.queryByText(/Recogida anotada con la firma del cliente/)).toBeNull()          // no se da por buena con firma
    const falta = screen.getByRole('heading', { name: 'Falta el justificante' }).closest('section') as HTMLElement
    expect(within(falta).getByRole('button', { name: 'Firmar el justificante' })).toBeInTheDocument()   // ofrece volver a firmar
    expect(await ops(almacen, 'trabajo_recoger')).toHaveLength(1)                               // la recogida no se repite
    expect(await ops(almacen, 'justificante_registrar')).toHaveLength(0)
  })

  it('entrega: falla guardar el justificante → NO salta, avisa de volver a firmar y la entrega queda una sola vez', async () => {
    guardarRuta(rutaEntrega())
    const almacen = montar('entrega', 71, '?parada=78', tablasEntrega(), new AlmacenSinEspacio())
    await userEvent.click(await screen.findByRole('button', { name: 'Entregar 2 de 2' }))
    firmar()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }))
    expect(await screen.findByText(/La entrega ha quedado anotada, pero no se ha podido guardar el justificante/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()
    expect(await ops(almacen, 'trabajo_entregar')).toHaveLength(1)
    expect(await ops(almacen, 'justificante_registrar')).toHaveLength(0)
  })

  it('«Sin firma» con el justificante fallando tampoco salta (la regla no depende de firmar)', async () => {
    guardarRuta(rutaRecogida())
    montar('recogida', 53, '?parada=77', tablasRecogida(), new class extends AlmacenMemoria {
      async guardar(a: Parameters<AlmacenMemoria['guardar']>[0]) { if (a.operacion === 'justificante_registrar') throw new Error('Sin espacio ficticio'); return super.guardar(a) }
    }())
    await userEvent.click(await screen.findByRole('button', { name: 'Dar recepción de equipos' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar recogida' }))
    await waitFor(() => expect(screen.getByText(/no se ha podido guardar el justificante/)).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: /Siguiente parada|Fin de ruta/ })).toBeNull()
  })
})
