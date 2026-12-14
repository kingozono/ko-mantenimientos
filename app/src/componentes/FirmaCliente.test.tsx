// Justificante del cliente (#320): firmar con el dedo, borrar y repetir; «Sin firma» con motivo; cantidad si no se sabe.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FirmaCliente, TEXTO_RECOGIDA_MANTENIMIENTO } from './FirmaCliente'

const ctx = { setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  save: vi.fn(), restore: vi.fn(), fillStyle: '', lineWidth: 0, lineCap: '', lineJoin: '', strokeStyle: '' }
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob(['png ficticio'], { type: 'image/png' })) })
})
afterEach(() => { vi.restoreAllMocks() })

const lineas = [{ texto: 'Generador ficticio A · nº FIC-0001', cantidad: 1 }, { texto: 'Sin identificar', cantidad: 2 }]
function montar(cantidad = 3) {
  const alConfirmar = vi.fn()
  const alCancelar = vi.fn()
  render(<FirmaCliente titulo="Justificante de recogida" lineas={lineas} cantidad={cantidad} botonConfirmar="Confirmar recogida"
    alConfirmar={alConfirmar} alCancelar={alCancelar} />)
  return { alConfirmar, alCancelar }
}
const firmar = () => {
  const c = screen.getByRole('img', { name: 'Firma del cliente (con el dedo)' })
  fireEvent.pointerDown(c, { clientX: 10, clientY: 10, pointerId: 1 })
  fireEvent.pointerMove(c, { clientX: 40, clientY: 30, pointerId: 1 })
  fireEvent.pointerUp(c, { pointerId: 1 })
}

describe('FirmaCliente (#320)', () => {
  it('muestra los equipos de la operación; sin firma no se confirma; firmar, borrar y repetir; confirma con el PNG', async () => {
    const { alConfirmar } = montar()
    expect(screen.getByText('3 equipos:')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Equipos del justificante' })).toHaveTextContent('Generador ficticio A · nº FIC-0001Sin identificar × 2')
    const confirmar = screen.getByRole('button', { name: 'Confirmar recogida' })
    expect(confirmar).toBeDisabled()
    expect(screen.getByText('Falta la firma del cliente (o «Sin firma»).')).toBeInTheDocument()
    firmar()
    expect(confirmar).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Borrar firma' }))
    expect(confirmar).toBeDisabled()
    firmar()
    await userEvent.click(confirmar)
    expect(alConfirmar).toHaveBeenCalledTimes(1)
    const r = alConfirmar.mock.calls[0][0]
    expect(r).toMatchObject({ motivo: null, cantidad: 3 })
    expect(r.firma).toBeInstanceOf(Blob)
    expect(r.firma.type).toBe('image/png')
  })

  it('«Sin firma» pide un motivo (también «Otro» con texto) y no atribuye ninguna firma', async () => {
    const { alConfirmar } = montar()
    firmar()                                                   // aunque se hubiera empezado a firmar
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    const confirmar = screen.getByRole('button', { name: 'Confirmar recogida' })
    expect(confirmar).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: 'Otro' }))
    await userEvent.type(screen.getByLabelText('Motivo'), 'no')
    expect(confirmar).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Motivo'), ' está el encargado')
    await userEvent.click(confirmar)
    expect(alConfirmar).toHaveBeenCalledWith({ firma: null, motivo: 'no está el encargado', cantidad: 3 })
  })

  it('si no se sabe cuántos equipos son, el técnico lo escribe antes de confirmar', async () => {
    const { alConfirmar } = montar(0)
    await userEvent.click(screen.getByRole('button', { name: 'Sin firma' }))
    await userEvent.click(screen.getByRole('radio', { name: 'El cliente no está' }))
    const confirmar = screen.getByRole('button', { name: 'Confirmar recogida' })
    expect(confirmar).toBeDisabled()
    expect(screen.getByText('Escribe cuántos equipos son.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('¿Cuántos equipos son?'), '4')
    await userEvent.click(confirmar)
    expect(alConfirmar).toHaveBeenCalledWith({ firma: null, motivo: 'El cliente no está', cantidad: 4 })
  })

  it('cancelar no confirma nada', async () => {
    const { alConfirmar, alCancelar } = montar()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(alCancelar).toHaveBeenCalled()
    expect(alConfirmar).not.toHaveBeenCalled()
  })
})

describe('FirmaCliente · texto que acepta el cliente (decisión del 13/12)', () => {
  it('sin texto propio, el general («no es la aceptación de un presupuesto»); con texto, ese, visible antes de firmar', () => {
    const { unmount } = render(<FirmaCliente titulo="Justificante de entrega" lineas={[]} cantidad={1} botonConfirmar="Confirmar entrega"
      alConfirmar={() => {}} alCancelar={() => {}} />)
    expect(screen.getByText(/La firma acredita esta entrega de estos equipos; no es la aceptación de un presupuesto\./)).toBeInTheDocument()
    unmount()
    render(<FirmaCliente titulo="Justificante de recogida" lineas={[]} cantidad={1} botonConfirmar="Confirmar recogida"
      texto={TEXTO_RECOGIDA_MANTENIMIENTO} alConfirmar={() => {}} alCancelar={() => {}} />)
    expect(screen.getByText(TEXTO_RECOGIDA_MANTENIMIENTO)).toHaveClass('texto-firma')
    expect(screen.queryByText(/no es la aceptación de un presupuesto/)).toBeNull()
  })
})

describe('SAT Ruta · consentimiento de intercambio', () => {
  it('no presume el intercambio y cambiar la autorización invalida el trazo', async () => {
    const guardar = vi.fn()
    render(<FirmaCliente titulo="Recogida" texto={TEXTO_RECOGIDA_MANTENIMIENTO} modalidad="recogida"
      lineas={lineas} cantidad={3} botonConfirmar="Guardar" alConfirmar={guardar} alCancelar={() => {}} />)
    const casilla = screen.getByRole('checkbox')
    const boton = screen.getByRole('button', { name: 'Guardar' })
    expect(casilla).not.toBeChecked()
    firmar()
    expect(boton).toBeEnabled()
    await userEvent.click(casilla)
    expect(boton).toBeDisabled()
    firmar()
    await userEvent.click(boton)
    expect(guardar.mock.calls[0][0].textoFirmado).toContain('Autorizo el intercambio definitivo')
  })

  it('la firma conjunta exige consentimiento y no se reutiliza el trazo al pasar a Sin firma', async () => {
    const guardar = vi.fn()
    render(<FirmaCliente titulo="Intercambio" texto="Visita" modalidad="intercambio" lineas={lineas.slice(0,1)}
      cantidad={1} botonConfirmar="Guardar" alConfirmar={guardar} alCancelar={() => {}} />)
    const boton = screen.getByRole('button', { name: 'Guardar' })
    firmar()
    expect(boton).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox'))
    firmar()
    expect(boton).toBeEnabled()
    await userEvent.click(screen.getByRole('button', {name:'Sin firma'}))
    await userEvent.click(screen.getByRole('radio', {name:'No puede firmar'}))
    expect(boton).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/Referencia de la autorización/), 'SAT-9001')
    await userEvent.click(boton)
    expect(guardar).toHaveBeenCalledWith({ firma:null, cantidad:1, motivo:'No puede firmar · Autorización previa: SAT-9001' })
  })

  it('un doble toque mientras se prepara la imagen solo genera un registro', async () => {
    const guardar = vi.fn()
    let completar!: BlobCallback
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => { completar = cb })
    render(<FirmaCliente titulo="Recogida" cantidad={3} lineas={lineas} botonConfirmar="Guardar" alConfirmar={guardar} alCancelar={()=>{}} />)
    firmar()
    const boton = screen.getByRole('button', { name:'Guardar' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    expect(boton).toBeDisabled()
    completar(new Blob(['ficticio'],{type:'image/png'}))
    await screen.findByText('Guardar')
    expect(guardar).toHaveBeenCalledTimes(1)
  })
})

it('al cambiar la política invalida el trazo y la autorización previa', async () => {
  const props = { titulo: 'Recogida', lineas, cantidad: 3, botonConfirmar: 'Guardar', alConfirmar: vi.fn(), alCancelar: vi.fn() }
  const { rerender } = render(<FirmaCliente {...props} modalidad="recogida" />)
  await userEvent.click(screen.getByRole('checkbox'))
  firmar()
  expect(screen.getByText('Guardar')).toBeEnabled()
  rerender(<FirmaCliente {...props} />)
  expect(screen.getByText('Guardar')).toBeDisabled()
  rerender(<FirmaCliente {...props} modalidad="recogida" />)
  expect(screen.getByRole('checkbox')).not.toBeChecked()
  expect(screen.getByText('Guardar')).toBeDisabled()
})
