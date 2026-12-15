// F3 (#297, P1-2 de R-037/R-039): la edición del orden se invalida si cambia la salida mientras se edita. Solo datos ficticios 9001.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { OrdenarParadas, type CambioOrden } from './OrdenarParadas'
import type { Anotacion } from '../lib/cola/tipos'
import type { Parada, Ruta } from '../lib/ruta'

const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 5, orden, plan_id: `9001-0${id % 10}-01`, trabajo_id: id * 10, accion: 'RECOGIDA', confirmacion: 'CONFIRMADA', cita_hora: null, notas: null,
  cliente: 'Cliente 9001', centro: `Centro ${id}`, direccion: 'Calle de Prueba', telefono: null, telefono_movil: null, contacto: null, equipos: null, ...o })
const PARADAS = [par(51, 1), par(52, 2), par(53, 3), par(54, 4)]
const ruta = (movibles: number[] = [51, 52, 53, 54], leida = '2026-12-02T08:00:00.000Z'): Ruta => ({
  fecha: '2026-12-02', salidas: [{ id: 5, estado: 'EN_CURSO', notas: null }], paradas: PARADAS, leida_en: leida, movibles: { 5: movibles } })
const posponer = (parada: number): Anotacion => ({ clave: `clave-${parada}`, operacion: 'parada_posponer', args: { parada_id: parada, motivo: 'OTRO' },
  hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: 'u', descripcion: 'Pospuesta · 9001', orden: 1, estado: 'PENDIENTE', intentos: 0 })

function montar(r: Ruta, anotaciones: Anotacion[], onGuardar = vi.fn(async (_: CambioOrden[]) => {})) {
  const props = (rr: Ruta, aa: Anotacion[]) => (
    <OrdenarParadas ruta={rr} activas={rr.paradas} anotaciones={aa} ocultas={0} onGuardar={onGuardar} onCerrar={() => {}} />)
  const v = render(props(r, anotaciones))
  return { onGuardar, cambiar: (rr: Ruta, aa: Anotacion[]) => v.rerender(props(rr, aa)) }
}
const bajar = (n: number) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^Bajar parada ${n} `) }))
const guardar = () => userEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
const AVISO = /La ruta ha cambiado mientras ordenabas/

describe('OrdenarParadas · la edición se invalida si cambia la salida', () => {
  it('sin cambios en la salida, lo movido se conserva aunque la pantalla se vuelva a pintar', async () => {
    const { cambiar, onGuardar } = montar(ruta(), [])
    await bajar(1)
    cambiar(ruta(), [])      // mismo `antes`
    expect(screen.queryByText(AVISO)).toBeNull()
    await guardar()
    expect(onGuardar).toHaveBeenCalledWith([{ salida_id: 5, antes: [51, 52, 53, 54], nuevo: [52, 51, 53, 54] }])
  })
  it('si una anotación de este móvil deja fija una parada, lo movido se descarta, se avisa y no se guarda un «nuevo» con ella', async () => {
    const { cambiar, onGuardar } = montar(ruta(), [])
    await bajar(1)
    cambiar(ruta(), [posponer(53)])      // otra pestaña pospone la 53: el servidor ya no la contará en «antes»
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^(Subir|Bajar) parada \d+ \(Cliente 9001 · Centro 53\)/ })).toBeNull()
    expect(onGuardar).not.toHaveBeenCalled()
  })
  it('si la oficina cambia la ruta (otras movibles al volver a leer), lo movido se descarta y se avisa', async () => {
    const { cambiar } = montar(ruta(), [])
    await bajar(1)
    cambiar(ruta([51, 54, 52, 53], '2026-12-02T08:05:00.000Z'), [])
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeDisabled()
  })
  it('tras el aviso se puede volver a ordenar sobre la lista nueva y se guarda con el «antes» NUEVO', async () => {
    const { cambiar, onGuardar } = montar(ruta(), [])
    await bajar(1)
    cambiar(ruta(), [posponer(53)])
    await bajar(1)      // sobre [51, 52, 54]
    expect(screen.queryByText(AVISO)).toBeNull()
    await guardar()
    expect(onGuardar).toHaveBeenCalledWith([{ salida_id: 5, antes: [51, 52, 54], nuevo: [52, 51, 54] }])
  })
  it('si ya no queda nada que ordenar, lo dice y no deja guardar', async () => {
    const { cambiar } = montar(ruta(), [])
    await bajar(1)
    cambiar(ruta([51]), [])
    expect(screen.getByText('Ya no hay paradas que se puedan ordenar.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar orden' })).toBeDisabled()
  })
})
