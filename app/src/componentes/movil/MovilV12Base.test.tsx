// Móvil V1.2 · 1A (base visual, validada el 23/12/2026): cabecera con marca y sincronización, barra inferior y piezas comunes.
// Solo datos ficticios.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { Marco } from '../Marco'
import { ProveedorCola, useCola } from '../../lib/cola/ProveedorCola'
import { AlmacenIndexedDB } from '../../lib/cola/almacen'
import { clienteFalso } from '../../pruebas/clienteFalso'
import { PildoraSincronizacion, estadoSincronizacion } from './PildoraSincronizacion'
import { AvanceMovil, AvisoMovil, CifraPulsable, CifrasPulsables, FilaRapida, FilasRapidas, Pildora, TarjetaMovil } from './PiezasMovil'

const TECNICO = '00000000-0000-4000-8000-000000000001'
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
const aplicada = { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }

function ponerEnLinea(v: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => v })
}
afterEach(() => { ponerEnLinea(true) })

function Anotar() {
  const { anotar } = useCola()
  return <button onClick={() => void anotar('trabajo_recoger', { trabajo_id: 1, fecha: '2026-12-02' }, 'Recogida · 9001-01-01')}>Anotar</button>
}

function montarConCola(red: { hay: boolean }) {
  const f = clienteFalso({ sesionInicial: true, rpc: async () => (red.hay ? aplicada : sinRed) })
  return render(
    <MemoryRouter>
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={new AlmacenIndexedDB()} intervaloMs={60_000}>
        <PildoraSincronizacion />
        <Anotar />
      </ProveedorCola>
    </MemoryRouter>,
  )
}

describe('Píldora de sincronización', () => {
  it('textos: Al día, n pendientes, Sin red · n y lo no aplicado', () => {
    expect(estadoSincronizacion(true, 0, 0)).toMatchObject({ texto: 'Al día', tono: 'ok' })
    expect(estadoSincronizacion(true, 1, 0).texto).toBe('1 pendiente')
    expect(estadoSincronizacion(true, 3, 0).texto).toBe('3 pendientes')
    expect(estadoSincronizacion(false, 2, 1)).toMatchObject({ texto: 'Sin red · 2', tono: 'aviso' })
    expect(estadoSincronizacion(true, 2, 1)).toMatchObject({ texto: '1 no aplicada', tono: 'alerta' })
    expect(estadoSincronizacion(true, 0, 2).texto).toBe('2 no aplicadas')
  })

  it('con la cola real: «Al día» → sin red «Sin red · 1» → al volver la red, «Al día»; siempre lleva a Enviado', async () => {
    const red = { hay: false }
    montarConCola(red)
    const pildora = await screen.findByRole('link', { name: 'Al día. Abrir Enviado' })
    expect(pildora).toHaveAttribute('href', '/anotaciones')

    ponerEnLinea(false)
    act(() => { window.dispatchEvent(new Event('offline')) })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Anotar' }))
    expect(await screen.findByRole('link', { name: 'Sin red · 1. Abrir Enviado' })).toHaveAttribute('href', '/anotaciones')

    ponerEnLinea(true)
    red.hay = true
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(await screen.findByRole('link', { name: 'Al día. Abrir Enviado' })).toBeInTheDocument()
  })

  it('con red pero sin poder enviar: «1 pendiente»', async () => {
    const red = { hay: false }
    montarConCola(red)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Anotar' }))
    expect(await screen.findByRole('link', { name: '1 pendiente. Abrir Enviado' })).toBeInTheDocument()
  })
})

describe('Cabecera y barra del móvil del técnico', () => {
  it('marca KING-OZONO® en texto y barra Trabajos · Ruta · Equipos · Más con su icono, en ese orden', () => {
    render(<MemoryRouter initialEntries={['/mis-trabajos']}><Marco tecnico /></MemoryRouter>)
    const cabecera = screen.getByRole('banner')
    expect(cabecera).toHaveTextContent('KING-OZONO®')
    expect(within(cabecera).queryByRole('img', { name: 'King Ozono' })).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const enlaces = within(nav).getAllByRole('link')
    expect(enlaces.map((a) => a.textContent)).toEqual(['Trabajos', 'Ruta', 'Equipos', 'Más'])
    for (const a of enlaces) expect(a.querySelector('svg.icono-barra')).not.toBeNull()
  })

  it('sin red, el técnico ve «Sin red · 0» en la píldora (no el aviso antiguo)', () => {
    ponerEnLinea(false)
    render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Sin red · 0. Abrir Enviado' })).toBeInTheDocument()
    expect(screen.queryByText('Sin conexión')).not.toBeInTheDocument()
  })

  it('el PC y la oficina no cambian: logo, sin píldora y «Sin conexión» de siempre', () => {
    ponerEnLinea(false)
    render(<MemoryRouter><Marco oficina /></MemoryRouter>)
    expect(screen.getByRole('img', { name: 'King Ozono' })).toBeInTheDocument()
    expect(screen.getByText('Sin conexión')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Abrir Enviado/ })).not.toBeInTheDocument()
  })

  it('el técnico en el PC conserva su cabecera con logo', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      render(<MemoryRouter><Marco tecnico /></MemoryRouter>)
      expect(screen.getByRole('img', { name: 'King Ozono' })).toBeInTheDocument()
      expect(screen.queryByText('KING-OZONO®')).not.toBeInTheDocument()
    } finally { vi.unstubAllGlobals() }
  })
})

describe('Piezas comunes del móvil (para 1B–1E)', () => {
  it('cifra pulsable: aria-pressed y llamada al pulsar; avance con texto; aviso y píldora con texto', async () => {
    const pulsar = vi.fn()
    render(
      <MemoryRouter>
        <TarjetaMovil urgente etiqueta="Trabajo ficticio 9001-01-01">
          <Pildora tono="alerta">Urgente</Pildora>
          <AvanceMovil hechos={1} total={3} />
        </TarjetaMovil>
        <CifrasPulsables etiqueta="Filtrar equipos">
          <CifraPulsable valor={4} texto="Por recibir" elegida alPulsar={pulsar} />
          <CifraPulsable valor={2} texto="Por entregar" alPulsar={pulsar} />
        </CifrasPulsables>
        <AvisoMovil tono="alerta" titulo="No se ha podido leer">Se muestra lo último guardado.</AvisoMovil>
        <FilasRapidas etiqueta="Mi día"><FilaRapida a="/jornada" texto="Mi jornada" detalle="Entrar, pausa y salir" /></FilasRapidas>
      </MemoryRouter>,
    )
    const tarjeta = screen.getByRole('region', { name: 'Trabajo ficticio 9001-01-01' })
    expect(tarjeta).toHaveClass('mv-tarjeta', 'mv-tarjeta-urgente')
    expect(within(tarjeta).getByText('Urgente')).toHaveClass('mv-pildora', 'mv-pildora-alerta')
    expect(screen.getByRole('progressbar', { name: '1 de 3 hechos' })).toHaveAttribute('aria-valuenow', '1')
    const grupo = screen.getByRole('group', { name: 'Filtrar equipos' })
    expect(within(grupo).getByRole('button', { name: /Por recibir/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.setup().click(within(grupo).getByRole('button', { name: /Por entregar/ }))
    expect(pulsar).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toHaveTextContent('No se ha podido leerSe muestra lo último guardado.')
    expect(screen.getByRole('link', { name: /Mi jornada/ })).toHaveAttribute('href', '/jornada')
  })
})
