// Fotos de etiqueta en la ficha del equipo (#339), con datos ficticios: solo lectura, sin foto oficial,
// orden de la más reciente, fotos de otros equipos fuera, pendientes fuera, enlace firmado al verla.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { ordenarFotos } from '../lib/fotosEquipo'
import { FotosEquipo } from './FotosEquipo'

const U = '00000000-0000-4000-8000-0000000000'
const foto = (id: number, tabla: string, registro: number, creado: string, estado = 'ENVIADA') => ({
  id, tabla, registro_id: registro, creado_en: creado, estado_envio: estado, ruta_storage: `${tabla}/${registro}/${U}${String(id).padStart(2, '0')}.jpg`,
})
const tablas = () => ({
  trabajo_equipos: [
    { id: 4, trabajo_id: 53, equipo_id: 501 }, { id: 5, trabajo_id: 54, equipo_id: 501 }, { id: 6, trabajo_id: 55, equipo_id: 502 },
  ],
  fotos: [
    foto(1, 'trabajo_equipos', 4, '2026-12-01T09:00:00Z'),
    foto(2, 'trabajo_equipos', 5, '2026-12-05T09:00:00Z'),
    foto(3, 'equipos', 501, '2026-12-03T09:00:00Z'),
    foto(4, 'trabajo_equipos', 6, '2026-12-09T09:00:00Z'),            // otro equipo
    foto(5, 'equipos', 502, '2026-12-09T09:00:00Z'),                  // otro equipo
    foto(6, 'trabajo_equipos', 5, '2026-12-10T09:00:00Z', 'PENDIENTE'), // aún no enviada
  ],
})

describe('Fotos de la etiqueta en la ficha del equipo', () => {
  it('lista solo las del equipo, enviadas, de la más reciente a la más antigua; sin foto oficial ni botones de cambio', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Admin ficticia', rol: 'administracion', activo: true } })
    render(<FotosEquipo cliente={f.cliente} equipoId={501} />)
    const lista = await screen.findByRole('list', { name: 'Fotos de la etiqueta' })
    const filas = within(lista).getAllByRole('listitem')
    expect(filas.map((li) => li.textContent?.replace(/^[^·]*· /, '').replace('Ver foto', '').trim()))
      .toEqual(['trabajo 54Última foto', 'desde la ficha', 'trabajo 53'])
    expect(screen.getByText(/Todavía no hay foto oficial/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /oficial|Sustituir|Retirar|Borrar/i })).toBeNull()
  })

  const admin = { nombre: 'Admin ficticia', rol: 'administracion', activo: true }

  it('«Ver foto» enseña la foto en la ficha con un enlace normal para abrirla; nunca abre ventanas emergentes', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: admin })
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    render(<FotosEquipo cliente={f.cliente} equipoId={501} />)
    const lista = await screen.findByRole('list', { name: 'Fotos de la etiqueta' })
    await userEvent.click(within(lista).getAllByRole('button', { name: 'Ver foto' })[0])
    const url = `https://firmado.invalid/fotos/trabajo_equipos/5/${U}02.jpg`
    expect(await within(lista).findByRole('img', { name: /Foto de la etiqueta del/ })).toHaveAttribute('src', url)
    const enlace = within(lista).getByRole('link', { name: 'Abrir en otra pestaña' })
    expect(enlace).toHaveAttribute('href', url)
    expect(enlace).toHaveAttribute('target', '_blank')
    expect(enlace).toHaveAttribute('rel', 'noopener noreferrer')
    expect(abrir).not.toHaveBeenCalled()
    await userEvent.click(within(lista).getByRole('button', { name: 'Ocultar foto' }))
    expect(within(lista).queryByRole('img')).toBeNull()
    abrir.mockRestore()
  })

  it('respuesta demorada: «Preparando la foto…» hasta que llega; si se pide otra antes, gana la última', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: admin })
    const sueltas: ((x: unknown) => void)[] = []
    const original = f.cliente.storage.from.bind(f.cliente.storage)
    ;(f.cliente.storage as unknown as { from: (b: string) => unknown }).from = (b: string) => ({ ...original(b),
      createSignedUrl: (ruta: string) => new Promise((ok) => sueltas.push(() => ok({ data: { signedUrl: `https://firmado.invalid/${ruta}` }, error: null }))) })
    render(<FotosEquipo cliente={f.cliente} equipoId={501} />)
    const lista = await screen.findByRole('list', { name: 'Fotos de la etiqueta' })
    const [b1, b2] = within(lista).getAllByRole('button', { name: 'Ver foto' })
    await userEvent.click(b1)
    expect(within(lista).getByRole('status')).toHaveTextContent('Preparando la foto…')
    await userEvent.click(b2)
    sueltas[1](null)                                    // la segunda llega antes
    expect(await within(lista).findByRole('img')).toHaveAttribute('src', expect.stringContaining('equipos/501/'))
    sueltas[0](null)                                    // la primera, tarde: no pisa
    await new Promise((r) => setTimeout(r, 0))
    expect(within(lista).getAllByRole('img')).toHaveLength(1)
    expect(within(lista).getByRole('img')).toHaveAttribute('src', expect.stringContaining('equipos/501/'))
  })

  it('si no se puede preparar el enlace o la imagen no carga, error visible y «Volver a intentar»', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: admin })
    const original = f.cliente.storage.from.bind(f.cliente.storage)
    let falla = true
    ;(f.cliente.storage as unknown as { from: (b: string) => unknown }).from = (b: string) => ({ ...original(b),
      createSignedUrl: async (ruta: string) => (falla ? { data: null, error: { message: 'Object not found' } } : { data: { signedUrl: `https://firmado.invalid/${ruta}` }, error: null }) })
    render(<FotosEquipo cliente={f.cliente} equipoId={501} />)
    const lista = await screen.findByRole('list', { name: 'Fotos de la etiqueta' })
    await userEvent.click(within(lista).getAllByRole('button', { name: 'Ver foto' })[0])
    expect(await within(lista).findByRole('alert')).toHaveTextContent('No se ha podido preparar la foto: Object not found')
    falla = false
    await userEvent.click(within(lista).getByRole('button', { name: 'Volver a intentar' }))
    const img = await within(lista).findByRole('img')
    fireEvent.error(img)                                // la imagen no carga (p. ej., enlace caducado)
    expect(await within(lista).findByRole('alert')).toHaveTextContent('No se ha podido cargar la foto')
    await userEvent.click(within(lista).getByRole('button', { name: 'Volver a intentar' }))
    expect(await within(lista).findByRole('img')).toBeInTheDocument()
  })

  it('sin fotos lo dice', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_equipos: [], fotos: [] }, perfil: { nombre: 'Admin ficticia', rol: 'administracion', activo: true } })
    render(<FotosEquipo cliente={f.cliente} equipoId={777} />)
    expect(await screen.findByText('Sin fotos enviadas de este equipo.')).toBeInTheDocument()
  })

  it('ordenarFotos: quita duplicados y desempata por id', () => {
    const t = new Map([[4, 53]])
    const r = ordenarFotos([
      { id: 1, tabla: 'trabajo_equipos', registro_id: 4, creado_en: '2026-12-01T09:00:00Z', ruta_storage: 'a' },
      { id: 2, tabla: 'equipos', registro_id: 9, creado_en: '2026-12-01T09:00:00Z', ruta_storage: 'b' },
      { id: 1, tabla: 'trabajo_equipos', registro_id: 4, creado_en: '2026-12-01T09:00:00Z', ruta_storage: 'a' },
    ], t)
    expect(r.map((x) => [x.id, x.trabajo_id])).toEqual([[2, null], [1, 53]])
  })
})
