// Ficha del plan · ciclo anclado: vencimiento según contrato, aviso «ciclo por decidir» y decisión de administración.
// Solo datos ficticios (cliente 9001).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CicloPlan } from './CicloPlan'
import { clienteFalso } from '../pruebas/clienteFalso'
import type { Perfil } from '../lib/sesion'

afterEach(cleanup)

const ADMIN = { id: '00000000-0000-4000-8000-000000000001', nombre: 'Administración ficticia', rol: 'administracion' } as unknown as Perfil
const OFICINA = { ...ADMIN, rol: 'oficina' } as unknown as Perfil
const cicloFila = (x: Record<string, unknown> = {}) => ({
  plan_id: '9001-01-01', fecha_visita: null, margen_dias: 90, ciclo_por_decidir: false, servicio_por_decidir: null,
  fecha_por_decidir: null, ciclo_base: '2026-06-15', ciclo_numero: 1, ...x,
})

describe('CicloPlan', () => {
  it('enseña el vencimiento según contrato y el margen', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { v_vencimientos_ciclo: [cicloFila()] } })
    render(<CicloPlan cliente={f.cliente} perfil={OFICINA} planId="9001-01-01" vencimiento="2027-06-15" alDecidir={() => {}} />)
    expect(await screen.findByText('15/06/2027')).toBeInTheDocument()
    expect(screen.getByText(/margen ± 90 días/)).toBeInTheDocument()
    expect(screen.queryByText(/Ciclo por decidir/)).toBeNull()
  })

  it('ciclo por decidir: oficina lo ve sin botones', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { v_vencimientos_ciclo: [cicloFila({ ciclo_por_decidir: true, servicio_por_decidir: 71, fecha_por_decidir: '2027-09-23' })] } })
    render(<CicloPlan cliente={f.cliente} perfil={OFICINA} planId="9001-01-01" vencimiento="2027-06-15" alDecidir={() => {}} />)
    expect(await screen.findByText(/Ciclo por decidir/)).toBeInTheDocument()
    expect(screen.getByText(/100 días después del vencimiento/)).toBeInTheDocument()
    expect(screen.getByText('Lo decide administración.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mantener el ciclo' })).toBeNull()
  })

  it('administración mantiene el ciclo: llama a la función con la visita y la decisión', async () => {
    const rpc = vi.fn(async () => ({ data: 1, error: null, status: 200 }))
    const f = clienteFalso({ sesionInicial: true, rpc, tablas: { v_vencimientos_ciclo: [cicloFila({ ciclo_por_decidir: true, servicio_por_decidir: 71, fecha_por_decidir: '2027-09-23' })] } })
    const alDecidir = vi.fn()
    render(<CicloPlan cliente={f.cliente} perfil={ADMIN} planId="9001-01-01" vencimiento="2027-06-15" alDecidir={alDecidir} />)
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Motivo (opcional)'), 'Ruta ficticia')
    await u.click(screen.getByRole('button', { name: 'Mantener el ciclo' }))
    expect(rpc).toHaveBeenCalledWith('fn_plan_ciclo_decidir', expect.objectContaining({
      p_plan_id: '9001-01-01', p_servicio_id: 71, p_decision: 'MANTENER', p_motivo: 'Ruta ficticia',
    }))
    expect(alDecidir).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reiniciar desde esa fecha' })).toBeInTheDocument()
  })

  it('sin el ciclo en la base: lo dice (no lo pinta como si no hubiera nada)', async () => {
    const f = clienteFalso({ sesionInicial: true, errorTabla: { code: 'PGRST205', message: 'Could not find the table public.v_vencimientos_ciclo' } } as never)
    render(<CicloPlan cliente={f.cliente} perfil={ADMIN} planId="9001-01-01" vencimiento="2027-06-15" alDecidir={() => {}} />)
    expect(await screen.findByText(/aún no tiene el ciclo anclado/)).toBeInTheDocument()
  })

  it('un fallo de lectura se ve como fallo', async () => {
    const f = clienteFalso({ sesionInicial: true, errorTabla: { code: '500', message: 'fallo ficticio' } } as never)
    render(<CicloPlan cliente={f.cliente} perfil={ADMIN} planId="9001-01-01" vencimiento="2027-06-15" alDecidir={() => {}} />)
    expect(await screen.findByText(/No se ha podido leer el ciclo del plan/)).toBeInTheDocument()
  })
})
