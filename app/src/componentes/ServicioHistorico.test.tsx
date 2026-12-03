import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasFicha } from '../pruebas/fichaFicticia'
import { ServicioHistorico } from './ServicioHistorico'

it('al reabrir una rectificación usa la fecha vigente recibida de la ficha', async () => {
  const usuario = userEvent.setup()
  const { cliente } = clienteFalso()
  const servicio = tablasFicha().servicios[0]
  const props = { cliente, usuarioId: 'usuario-ficticio', planId: servicio.plan_id, alGuardar: vi.fn() }
  const { rerender } = render(<ServicioHistorico {...props} servicio={servicio} />)

  await usuario.click(screen.getByRole('button', { name: 'Rectificar servicio' }))
  expect(screen.getByLabelText('Fecha real del servicio')).toHaveValue('2026-03-01')
  await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))

  rerender(<ServicioHistorico {...props} servicio={{ ...servicio, fecha: '2026-03-02' }} />)
  await usuario.click(screen.getByRole('button', { name: 'Rectificar servicio' }))
  expect(screen.getByLabelText('Fecha real del servicio')).toHaveValue('2026-03-02')
})
