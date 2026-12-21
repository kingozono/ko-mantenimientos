// #540 · Urgencia de los trabajos: cálculo de la vigente, aspecto y edición. Datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { EditarUrgencia, IconoUrgencia, MarcaUrgencia, claseUrgencia } from './Urgencia'
import { UrgenciaNoLeida, compararUrgencia, faltaEnLaBase, hoyMadrid, useUrgenciaDe, leerNivelesUrgencia, leerUrgenciaDe, nivelNormal, tonoUrgencia, urgenciaVigente, type NivelUrgencia } from '../lib/urgencia'

const YO = '00000000-0000-4000-8000-000000000001'
const CATALOGO: NivelUrgencia[] = [
  { codigo: 'URGENTE', nombre: 'Urgente', orden: 1, admite_caducidad: true },
  { codigo: 'ALTA', nombre: 'Alta', orden: 2, admite_caducidad: true },
  { codigo: 'NORMAL', nombre: 'Normal', orden: 3, admite_caducidad: false },
]
const nivel = (c: string) => CATALOGO.find((n) => n.codigo === c)!

describe('#540 · urgencia vigente', () => {
  it('sin fecha no caduca; con la fecha pasada vuelve a Normal; el mismo día aún vale', () => {
    expect(urgenciaVigente({ urgencia: 'URGENTE', urgencia_hasta: null }, CATALOGO, '2026-12-21')?.codigo).toBe('URGENTE')
    expect(urgenciaVigente({ urgencia: 'ALTA', urgencia_hasta: '2026-12-21' }, CATALOGO, '2026-12-21')?.codigo).toBe('ALTA')
    expect(urgenciaVigente({ urgencia: 'ALTA', urgencia_hasta: '2026-12-20' }, CATALOGO, '2026-12-21')?.codigo).toBe('NORMAL')
    // Un código que el catálogo no conoce cuenta como el de por defecto.
    expect(urgenciaVigente({ urgencia: 'RARO', urgencia_hasta: null }, CATALOGO, '2026-12-21')?.codigo).toBe('NORMAL')
  })

  it('el de por defecto, el tono y el orden salen del catálogo, no de una lista en el código', () => {
    expect(nivelNormal(CATALOGO)?.codigo).toBe('NORMAL')
    expect(CATALOGO.map(tonoUrgencia)).toEqual(['urgente', 'alta', null])
    const l = [nivel('NORMAL'), null, nivel('URGENTE'), nivel('ALTA')]
    expect([...l].sort(compararUrgencia).map((n) => n?.codigo ?? '—')).toEqual(['URGENTE', 'ALTA', 'NORMAL', '—'])
  })

  it('hoy se cuenta en la hora de Madrid', () => {
    expect(hoyMadrid(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21')
    expect(hoyMadrid(new Date('2026-12-20T22:30:00Z'))).toBe('2026-12-20')
  })

  it('sin esta parte en la base de datos, devuelve «sin datos» y no rompe', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: {}, errorTabla: 'relation "public.trabajo_urgencias" does not exist' } as never)
    expect(await leerNivelesUrgencia(f.cliente)).toBeNull()
    expect(await leerUrgenciaDe(f.cliente, [1])).toBeNull()
    // Filas sin la columna (base antigua): no se inventa ninguna urgencia.
    const g = clienteFalso({ sesionInicial: true, tablas: { trabajos: [{ id: 1, plan_id: '9001-01-01' }] } } as never)
    expect((await leerUrgenciaDe(g.cliente, [1]))?.size).toBe(0)
  })
})

describe('#540 · P1 del revisor: falta la migración o falla la comunicación', () => {
  it('solo la tabla o la columna que no existen cuentan como «sin esta parte»; lo demás es un error que se avisa', async () => {
    expect(faltaEnLaBase({ code: 'PGRST205', message: 'Could not find the table' })).toBe(true)
    expect(faltaEnLaBase({ code: '42703', message: 'column trabajos.urgencia does not exist' })).toBe(true)
    expect(faltaEnLaBase({ message: 'TypeError: Failed to fetch' })).toBe(false)
    expect(faltaEnLaBase({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(false)
    const f = clienteFalso({ sesionInicial: true, sinRed: true } as never)
    await expect(leerNivelesUrgencia(f.cliente)).rejects.toBeInstanceOf(UrgenciaNoLeida)
    await expect(leerUrgenciaDe(f.cliente, [1])).rejects.toBeInstanceOf(UrgenciaNoLeida)
  })
})

describe('#540 · aspecto', () => {
  it('Urgente y Alta se marcan con su palabra; Normal no lleva marca', () => {
    const { rerender, container } = render(<MarcaUrgencia nivel={nivel('URGENTE')} catalogo={CATALOGO} />)
    expect(screen.getByText('Urgente')).toHaveClass('marca-urgencia', 'urgente')
    rerender(<MarcaUrgencia nivel={nivel('ALTA')} catalogo={CATALOGO} hasta="2026-12-23" />)
    expect(screen.getByText(/Alta · hasta 23\/12/)).toHaveClass('alta')
    rerender(<MarcaUrgencia nivel={nivel('NORMAL')} catalogo={CATALOGO} />)
    expect(container).toBeEmptyDOMElement()
    expect(claseUrgencia(nivel('URGENTE'), CATALOGO)).toBe(' con-urgencia urgente')
    expect(claseUrgencia(nivel('NORMAL'), CATALOGO)).toBe('')
    expect(claseUrgencia(nivel('URGENTE'), null)).toBe('')
  })

  it('cada nivel lleva su símbolo, el mismo en todas partes; Normal se ve en la ficha (conNormal)', () => {
    const trazo = (c: HTMLElement) => c.querySelector('svg.icono-urgencia path')?.getAttribute('d')
    const { rerender, container } = render(<MarcaUrgencia nivel={nivel('URGENTE')} catalogo={CATALOGO} />)
    const urgente = trazo(container)
    rerender(<MarcaUrgencia nivel={nivel('ALTA')} catalogo={CATALOGO} />)
    const alta = trazo(container)
    rerender(<MarcaUrgencia nivel={nivel('NORMAL')} catalogo={CATALOGO} conNormal />)
    expect(screen.getByText('Normal')).toHaveClass('marca-urgencia', 'normal')
    const normal = trazo(container)
    expect(new Set([urgente, alta, normal]).size).toBe(3)
    // El selector de la ficha usa los mismos símbolos.
    render(<IconoUrgencia tono="alta" />)
    expect(document.querySelectorAll('svg.icono-urgencia path')[1].getAttribute('d')).toBe(alta)
  })
})

describe('#540 · marcar la urgencia (oficina y administración)', () => {
  function montar() {
    const llamadas: [string, Record<string, unknown>][] = []
    const f = clienteFalso({
      sesionInicial: true, tablas: {},
      rpc: async (fn: string, a: Record<string, unknown>) => { llamadas.push([fn, a]); return { data: 1, error: null, status: 200 } },
    } as never)
    let guardado = 0
    render(<EditarUrgencia cliente={f.cliente} usuarioId={YO} trabajoId={9001} catalogo={CATALOGO}
      actual={{ urgencia: 'NORMAL', urgencia_hasta: null }} alGuardar={() => { guardado++ }} />)
    return { llamadas, guardados: () => guardado }
  }

  it('sin caducidad: elige Urgente y guarda con la función de la base, sin fecha', async () => {
    const m = montar()
    const guardar = screen.getByRole('button', { name: 'Guardar urgencia' })
    expect(guardar).toBeDisabled()
    // Normal no ofrece fecha.
    expect(screen.queryByRole('checkbox')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'Urgente' }))
    expect(screen.getByText('Sin fecha, se queda así hasta que alguien la cambie.')).toBeInTheDocument()
    await userEvent.click(guardar)
    await waitFor(() => expect(m.guardados()).toBe(1))
    expect(m.llamadas).toHaveLength(1)
    expect(m.llamadas[0][0]).toBe('fn_trabajo_urgencia')
    expect(m.llamadas[0][1]).toMatchObject({ p_trabajo_id: 9001, p_urgencia: 'URGENTE', p_hasta: null })
    expect(typeof m.llamadas[0][1].p_clave).toBe('string')
  })

  it('con caducidad: pide un día de hoy en adelante y lo envía', async () => {
    const m = montar()
    await userEvent.click(screen.getByRole('radio', { name: 'Alta' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Que deje de ser alta/ }))
    const guardar = screen.getByRole('button', { name: 'Guardar urgencia' })
    expect(guardar).toBeDisabled()
    expect(screen.getByText('Elige un día de hoy en adelante.')).toBeInTheDocument()
    const dia = '2099-01-15'
    await userEvent.type(screen.getByLabelText('Vale hasta el'), dia)
    expect(guardar).toBeEnabled()
    await userEvent.click(guardar)
    await waitFor(() => expect(m.guardados()).toBe(1))
    expect(m.llamadas[0][1]).toMatchObject({ p_urgencia: 'ALTA', p_hasta: dia })
  })
})

describe('#540 · P1 de Codex: «Actualizar» trae la urgencia aunque los trabajos sean los mismos', () => {
  it('cada lectura nueva de la pantalla vuelve a pedir la urgencia', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { trabajo_urgencias: CATALOGO, trabajos: [{ id: 1, urgencia: 'NORMAL', urgencia_hasta: null }] } } as never)
    const pedidas = () => f.from.mock.calls.filter(([t]) => t === 'trabajos').length
    const { rerender } = renderHook(({ r }) => useUrgenciaDe(f.cliente, [1], r), { initialProps: { r: {} as unknown } })
    await waitFor(() => expect(pedidas()).toBe(1))
    rerender({ r: {} })
    await waitFor(() => expect(pedidas()).toBe(2))
  })
})
