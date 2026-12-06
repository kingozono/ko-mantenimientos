// Equipos: «Marcar terminado» (#217). Datos ficticios 9001-xx-xx. Va por la cola de anotaciones, como el taller.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'
import { hoyEnEspana } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

function montar(rol: string, buscables = true) {
  const almacen = new AlmacenMemoria()
  const p = tablasPaneles()
  // Contrato real de la vista: fila_id solo en los bloques sin identificar; en los identificados es null.
  const trabajo_equipos = !buscables ? [] : [{ id: 501, trabajo_id: 82, equipo_id: 903, anulado: false }, { id: 502, trabajo_id: 81, equipo_id: 901, anulado: false }]
  const f = clienteFalso({ sesionInicial: true, tablas: { ...p, trabajo_equipos, v_vencimientos: VISTA, centros: CENTROS, zonas: ZONAS }, rpc: async () => sinRed,
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/equipos']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen }
}
const fila = (texto: string) => screen.getByText(texto, { exact: false }).closest('tr') as HTMLElement

describe('Equipos · Marcar terminado', () => {
  it('administración lo ve solo en lo recogido, en el taller o a medias con trabajo visible', async () => {
    montar('administracion')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    expect(within(fila('Generador ficticio B · nº FIC-903')).getByRole('button', { name: 'Marcar terminado' })).toBeInTheDocument() // recogido
    expect(within(fila('Generador ficticio A · nº FIC-901')).getByRole('button', { name: 'Marcar terminado' })).toBeInTheDocument() // en el taller
    expect(within(fila('Generador ficticio A · nº FIC-902')).queryByRole('button')).toBeNull()   // ya terminado
    expect(within(fila('Generador ficticio C · nº FIC-904')).queryByRole('button')).toBeNull()   // terminado en el centro
    expect(within(fila('Generador ficticio D · nº FIC-905')).queryByRole('button')).toBeNull()   // trabajo que no puede ver
    expect(within(fila('Generador ficticio E · nº FIC-906')).queryByRole('button')).toBeNull()   // en el cliente
  })

  it('la oficina sin perfil de campo no ve el botón', async () => {
    montar('oficina')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    expect(screen.queryByRole('button', { name: 'Marcar terminado' })).toBeNull()
  })

  it('anota «terminar» con la fecha elegida (hoy por defecto) en la cola', async () => {
    const { almacen } = montar('administracion')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    const u = userEvent.setup()
    const r = fila('Generador ficticio B · nº FIC-903')
    await u.click(within(r).getByRole('button', { name: 'Marcar terminado' }))
    expect(within(r).getByLabelText('Terminado el')).toHaveValue(hoyEnEspana())
    await u.click(within(r).getByRole('button', { name: 'Confirmar' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => [a.operacion, a.args])).toEqual([
      ['trabajo_equipo_terminar', { trabajo_equipo_id: 501, fecha: hoyEnEspana() }],
    ]))
    expect(await within(r).findByRole('status')).toHaveTextContent('Anotado: terminado el')
  })

  it('un bloque sin identificar usa la fila que da la vista, sin buscarla', async () => {
    const { almacen } = montar('administracion')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    const u = userEvent.setup()
    const r = screen.getByText('2 equipos sin identificar').closest('tr') as HTMLElement
    await u.click(within(r).getByRole('button', { name: 'Marcar terminado' }))
    await u.click(within(r).getByRole('button', { name: 'Confirmar' }))
    await waitFor(async () => expect((await almacen.todas()).map((a) => a.args)).toEqual([{ trabajo_equipo_id: 77, fecha: hoyEnEspana() }]))
  })

  it('si no encuentra la fila del equipo en su trabajo, no anota y lo dice', async () => {
    const { almacen } = montar('administracion', false)
    await screen.findByText('Generador ficticio B · nº FIC-903')
    const u = userEvent.setup()
    const r = fila('Generador ficticio B · nº FIC-903')
    await u.click(within(r).getByRole('button', { name: 'Marcar terminado' }))
    await u.click(within(r).getByRole('button', { name: 'Confirmar' }))
    expect(await within(r).findByRole('alert')).toHaveTextContent('No se encuentra la fila de este equipo')
    expect(await almacen.todas()).toEqual([])
  })

  it('cancelar no anota nada', async () => {
    const { almacen } = montar('administracion')
    await screen.findByText('Generador ficticio B · nº FIC-903')
    const u = userEvent.setup()
    const r = fila('Generador ficticio B · nº FIC-903')
    await u.click(within(r).getByRole('button', { name: 'Marcar terminado' }))
    await u.click(within(r).getByRole('button', { name: 'Cancelar' }))
    expect(within(r).getByRole('button', { name: 'Marcar terminado' })).toBeInTheDocument()
    expect(await almacen.todas()).toEqual([])
  })
})
