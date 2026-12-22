// 22/12 (administración): parada hecha desde la oficina, que ya no hace falta o de otro técnico. Datos ficticios (cliente 9001).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { TECNICO, tablasRuta } from '../pruebas/rutaFicticia'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const tecnico = { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }
const OFICINA = '00000000-0000-4000-8000-0000000000f1'

type Tablas = ReturnType<typeof tablasRuta> & Record<string, unknown[]>
function montar(tablas: Tablas, opciones: Parameters<typeof clienteFalso>[0] = {}) {
  const f = clienteFalso({ sesionInicial: true, perfil: tecnico, tablas, ...opciones })
  render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const paradas = () => screen.getAllByRole('listitem').filter((li) => li.classList.contains('parada'))
const entrega = (t: Tablas) => t.paradas.find((p) => p.id === 52)! as Record<string, unknown>
/** Sin botones de ir ni de hacer: ni la acción, ni «Ver mapa», «Navegar», «Llamar» al cliente, ni «Posponer esta parada». */
function sinBotonesDeIr(li: HTMLElement) {
  expect(within(li).queryByRole('link', { name: /Registrar|Ver o corregir|Registrar más/ })).toBeNull()
  expect(within(li).queryByRole('link', { name: /Ver mapa|Navegar|Llamar/ })).toBeNull()
  expect(within(li).queryByRole('button', { name: /Posponer/ })).toBeNull()
}

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

describe('Ruta: parada que ya no hay que hacer (22/12)', () => {
  it('sin la migración: entrega registrada por la oficina y trabajo cerrado → tarjeta verde con la hora, solo «Ver detalle»', async () => {
    const t = tablasRuta() as Tablas
    t.trabajos.find((x) => x.id === 11)!.estado = 'CERRADO'
    t.trabajo_equipos = [{ trabajo_id: 11, cantidad: 2, situacion: 'ENTREGADO', anulado: false, actualizado_por: OFICINA, actualizado_en: '2026-12-02T11:56:00Z' }]
    montar(t)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).toHaveTextContent('✓ Entregado · registrado por oficina 12:56')
    expect(p.classList.contains('resuelta-hecha')).toBe(true)
    expect(p).not.toHaveTextContent('Confirmada')
    expect(p).not.toHaveTextContent('avisa a la oficina')
    sinBotonesDeIr(p)
    expect(within(p).getByText('Ver detalle')).toBeInTheDocument()
    // El avance la cuenta como hecha (la recogida sigue pendiente).
    expect(screen.getByText('1 de 2 hechas')).toBeInTheDocument()
  })

  it('con la migración: la base dice HECHA por la oficina con el trabajo aún abierto → tarjeta verde', async () => {
    const t = tablasRuta() as Tablas
    Object.assign(entrega(t), { resuelta_como: 'HECHA', resuelta_por: OFICINA, resuelta_en: '2026-12-02T11:56:00Z' })
    montar(t)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).toHaveTextContent('✓ Entregado · registrado por oficina 12:56')
    sinBotonesDeIr(p)
  })

  it('con la migración: hecha por el propio técnico con el trabajo abierto → se ve como siempre', async () => {
    const t = tablasRuta() as Tablas
    Object.assign(entrega(t), { resuelta_como: 'HECHA', resuelta_por: TECNICO, resuelta_en: '2026-12-02T11:56:00Z' })
    montar(t)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).not.toHaveTextContent('registrado por oficina')
    expect(within(p).getByRole('link', { name: /Registrar entrega/ })).toBeInTheDocument()
  })

  it('trabajo cerrado sin la entrega → «ya no hace falta» y «Quitar de mi ruta», que llama a la base y vuelve a leer', async () => {
    const t = tablasRuta() as Tablas
    t.trabajos.find((x) => x.id === 11)!.estado = 'CERRADO'
    const rpc = vi.fn(async (fn: string) => fn === 'fn_parada_quitar_de_ruta'
      ? { data: 52, error: null, status: 200 } : { data: null, error: { message: 'sin función' }, status: 404 })
    const f = montar(t, { rpc })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).toHaveTextContent('Ya no hace falta esta parada: el trabajo T-00011 se cerró')
    sinBotonesDeIr(p)
    expect(within(p).queryByRole('link', { name: 'Llamar a oficina' })).toBeNull()   // sin teléfono de oficina configurado
    const lecturas = f.from.mock.calls.length
    await userEvent.click(within(p).getByRole('button', { name: 'Quitar de mi ruta' }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('fn_parada_quitar_de_ruta', expect.objectContaining({ p_parada_id: 52 })))
    await waitFor(() => expect(f.from.mock.calls.length).toBeGreaterThan(lecturas))
    // No cuenta en el avance: solo la recogida.
    expect(document.querySelector('.ruta-avance-texto')?.textContent).toBe('0 de 1 hecha')
  })

  it('«Quitar de mi ruta» con una base sin la función → aviso claro de avisar a la oficina', async () => {
    const t = tablasRuta() as Tablas
    t.trabajos.find((x) => x.id === 11)!.estado = 'ANULADO'
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_parada_quitar_de_ruta' }, status: 404 }))
    montar(t, { rpc })
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).toHaveTextContent('Ya no hace falta esta parada: el trabajo T-00011 se anuló')
    await userEvent.click(within(p).getByRole('button', { name: 'Quitar de mi ruta' }))
    expect(await within(p).findByRole('alert')).toHaveTextContent('Todavía no se puede quitar desde el móvil: avisa a la oficina.')
  })

  it('trabajo de otro técnico (no se puede leer) → «asignado a otro técnico», sin botones ni «Quitar»', async () => {
    const t = tablasRuta() as Tablas
    entrega(t).trabajo_id = 77
    montar(t)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    const p = paradas()[1]
    expect(p).toHaveTextContent('Este trabajo está asignado a otro técnico')
    sinBotonesDeIr(p)
    expect(within(p).queryByRole('button', { name: 'Quitar de mi ruta' })).toBeNull()
  })

  it('con la migración: ya no hace falta (cancelada por la base) → aparte de las canceladas por la oficina', async () => {
    const t = tablasRuta() as Tablas
    t.trabajos.find((x) => x.id === 11)!.estado = 'CERRADO'
    Object.assign(entrega(t), { resuelta_como: 'NO_HACE_FALTA', resuelta_en: '2026-12-02T11:56:00Z', resuelta_por: OFICINA,
      cancelada_en: '2026-12-02T11:56:00Z', cancelada_motivo: 'Ya no hace falta: el trabajo T-00011 se cerró' })
    montar(t)
    await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
    expect(screen.getByText('1 parada (y 1 aplazada) · 1 ya no hace falta')).toBeInTheDocument()
    expect(screen.getByText('Ya no hacen falta: fuera de la ruta')).toBeInTheDocument()
    expect(screen.queryByText('Canceladas por la oficina: no se hacen')).toBeNull()
    const p = paradas()[2]
    expect(p).toHaveTextContent('Ya no hace falta esta parada: el trabajo T-00011 se cerró · ya no está en tu ruta')
    sinBotonesDeIr(p)
    expect(within(p).queryByRole('button', { name: 'Quitar de mi ruta' })).toBeNull()
  })
})
