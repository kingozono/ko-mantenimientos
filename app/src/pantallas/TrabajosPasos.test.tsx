// 23/12 · Siguiente paso a la izquierda de «Cerrar trabajo» (lista de Trabajos y ficha). Datos ficticios 9001. Repositorio público.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { siguientePaso, terminadosPorEntregar } from '../lib/pasoTrabajo'
import { argsResultado, validarResultado } from '../lib/registrarResultado'
import type { EquiposDelTrabajo } from '../lib/trabajoEquipos'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const FALTA = 'Falta registrar el resultado REALIZADO'
const centro = (n: string) => ({ centros: { id: 7, nombre: `Centro ficticio ${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const T = (id: number, tipo: string, donde = 'TALLER', plan: string | null = '9001-01-01') => ({
  id, plan_id: plan, tipo, estado: 'ABIERTO', donde_se_hace: donde, tecnico_id: null, abierto_en: `2026-12-${String(id - 80).padStart(2, '0')}T09:00:00Z`,
  cerrado_en: null, notas: null, planes: plan ? centro(plan.slice(5, 7)) : null,
})
const E = (id: number, trabajo_id: number, situacion: string, cantidad = 1, extra: Record<string, unknown> = {}) =>
  ({ id, trabajo_id, equipo_id: null, cantidad, situacion, anulado: false, actualizado_en: '2026-12-20T09:00:00Z', ...extra })
const P = (trabajo_id: number, alcance: number | null, pendientes: number, extra: Record<string, unknown> = {}) => ({
  trabajo_id, estado: 'ABIERTO', alcance_vigente: alcance, pendientes, pendientes_entrega: 0,
  completo: alcance != null && alcance > 0 && pendientes === 0, fecha_ultimo_terminado: '2026-12-18',
  se_puede_cerrar: false, motivo_no_cerrable: FALTA, ...extra,
})

function tablas() {
  return {
    trabajos: [
      T(81, 'MANTENIMIENTO'),                    // todo entregado, falta el resultado
      T(82, 'REPARACION'),                       // 1 terminado por entregar
      T(83, 'MANTENIMIENTO', 'CENTRO'),          // sin cantidad, falta el resultado
      T(84, 'DES', 'TALLER', null),              // desinstalación: 0 de 2 terminados, 2 en el taller
      T(85, 'MANTENIMIENTO', 'TALLER', '9001-02-01'), // ya se puede cerrar
      T(86, 'MANTENIMIENTO', 'CENTRO', '9001-03-01'), // del centro, terminado allí (no se entrega) y uno recibido en el taller
    ],
    trabajo_equipos: [
      E(1, 81, 'ENTREGADO', 3), E(2, 82, 'TERMINADO'), E(3, 84, 'EN_TALLER', 2), E(4, 85, 'ENTREGADO', 2),
      E(5, 86, 'TERMINADO', 2), E(6, 86, 'TERMINADO', 1, { recibido_en: '2026-12-15T09:00:00Z' }),
    ],
    v_trabajos_progreso: [
      P(81, 3, 0), P(82, 1, 0, { pendientes_entrega: 1, motivo_no_cerrable: FALTA }), P(83, null, 0), P(84, 2, 2),
      P(85, 2, 0, { se_puede_cerrar: true, motivo_no_cerrable: null }), P(86, 3, 0, { pendientes_entrega: 3 }),
    ],
    usuarios: [], trabajo_tipos: [], ajustes_empresa: [{ tecnico_predeterminado_id: null }], eventos: [],
  }
}

function montar(rol: 'administracion' | 'oficina', ruta = '/trabajos', rpc?: (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>) {
  const f = clienteFalso({ sesionInicial: true, tablas: tablas(), perfil: { nombre: 'Persona ficticia', rol, activo: true }, rpc })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const filaDe = (cod: string) => screen.getByRole('link', { name: `Abrir el trabajo ${cod}` }).closest('tr') as HTMLElement
const acciones = (cod: string) => filaDe(cod).querySelector('.acciones-trabajo') as HTMLElement

describe('siguientePaso (reglas de la base, sin inventar)', () => {
  const eq = (p: Partial<EquiposDelTrabajo>): EquiposDelTrabajo => ({ enCliente: 0, recogidos: 0, enTaller: 0, aMedias: 0, terminados: 0, entregados: 0, total: 1, ...p })
  const base = { id: 9, estado: 'ABIERTO', donde_se_hace: 'TALLER' as const, se_puede_cerrar: false, motivo_no_cerrable: FALTA }
  it('orden: entrada → entregar → resultado; terminar para los tipos de fn_trabajo_terminar', () => {
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ recogidos: 1, terminados: 2 }) }, 'administracion')?.tipo).toBe('entrada')
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ enCliente: 1, terminados: 2 }) }, 'administracion')).toEqual({ tipo: 'en_cliente', n: 1 })
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ enCliente: 2, recogidos: 1 }) }, 'administracion')).toMatchObject({ tipo: 'entrada', n: 1, enCliente: 2 })
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ terminados: 2 }) }, 'administracion')).toMatchObject({ tipo: 'entregar', n: 2, a: '/trabajos/9/entrega' })
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ entregados: 2 }) }, 'administracion')).toMatchObject({ tipo: 'resultado', puede: true })
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', equipos: eq({ entregados: 2 }) }, 'oficina')).toMatchObject({ tipo: 'resultado', puede: false })
    expect(siguientePaso({ ...base, tipo: 'DES', equipos: eq({ enTaller: 2 }) }, 'oficina')).toMatchObject({ tipo: 'terminar', texto: 'Terminar desinstalación', a: '/trabajos/9#terminar' })
  })
  it('nada si ya se puede cerrar, si no está abierto o si el motivo no es el del resultado', () => {
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', se_puede_cerrar: true }, 'administracion')).toBeNull()
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', estado: 'CERRADO' }, 'administracion')).toBeNull()
    expect(siguientePaso({ ...base, tipo: 'MANTENIMIENTO', motivo_no_cerrable: 'Quedan 2 equipos por entregar', equipos: eq({ enTaller: 2 }) }, 'administracion')).toBeNull()
    expect(siguientePaso({ ...base, tipo: 'XYZ' }, 'administracion')).toBeNull()
  })
  it('un trabajo del centro solo entrega lo que entró en el taller', () => {
    expect(terminadosPorEntregar(eq({ terminados: 3 }), 'CENTRO')).toBe(0)
    expect(terminadosPorEntregar(eq({ terminados: 3, terminadosEnTaller: 1 }), 'CENTRO')).toBe(1)
    expect(terminadosPorEntregar(eq({ terminados: 3 }), 'TALLER')).toBe(3)
  })
  it('el resultado se valida y se envía como en Entrega', () => {
    expect(validarResultado(true, 'MANTENIMIENTO', { completo: '', periodicidad: '', notas: '' })).toMatch(/completo/)
    expect(validarResultado(false, 'MANTENIMIENTO', { completo: '', periodicidad: '0', notas: '' })).toMatch(/1 a 60/)
    const a = argsResultado('k', 'u', 9, '2026-12-23', false, 'REPARACION', { completo: 'si', periodicidad: '12', notas: ' x ' })
    expect(a).toMatchObject({ p_completo: null, p_periodicidad_confirmada: null, p_notas: 'x', p_autor: 'u', p_origen: 'OFICINA' })
  })
})

describe('Trabajos: el paso que falta', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('cada fila enseña su paso según el estado real, y «Cerrar trabajo» activo solo cuando se puede', async () => {
    montar('administracion')
    await screen.findByText('6 trabajos abiertos')
    expect(within(acciones('T-00082')).getByRole('link', { name: 'Entregar (1)' })).toHaveAttribute('href', '/trabajos/82/entrega')
    expect(within(acciones('T-00081')).getByRole('button', { name: 'Registrar resultado' })).toBeInTheDocument()
    expect(within(acciones('T-00084')).getByRole('link', { name: 'Terminar desinstalación' })).toHaveAttribute('href', '/trabajos/84#terminar')
    // Del centro: los 2 mantenidos allí no se entregan; el recibido en el taller, sí.
    expect(within(acciones('T-00086')).getByRole('link', { name: 'Entregar (1)' })).toBeInTheDocument()
    const listo = acciones('T-00085')
    expect(within(listo).queryByRole('link')).toBeNull()
    expect(within(listo).getByRole('button', { name: 'Cerrar trabajo' })).toBeEnabled()
    // Donde no se puede cerrar no hay botón apagado: se lee qué falta.
    expect(within(acciones('T-00081')).queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
    expect(filaDe('T-00081')).toHaveTextContent('Para cerrar · Falta registrar el resultado')
    expect(listo.closest('tr')).not.toHaveTextContent('Para cerrar')
  })

  it('administración registra el resultado en la propia lista con fn_trabajo_registrar_resultado y la lista se vuelve a leer', async () => {
    const f = montar('administracion', '/trabajos', async (fn) => (fn === 'fn_trabajo_registrar_resultado' ? { data: 501, error: null, status: 200 } : { data: null, error: null, status: 200 }))
    await screen.findByText('6 trabajos abiertos')
    await userEvent.click(within(acciones('T-00081')).getByRole('button', { name: 'Registrar resultado' }))
    const dialogo = within(acciones('T-00081')).getByRole('dialog', { name: 'Resultado del trabajo T-00081' })
    expect(dialogo).toHaveTextContent('Completo: todos los equipos previstos están terminados.')
    expect(dialogo).toHaveTextContent('Renueva el vencimiento del plan desde el día en que se terminó el último equipo (18/12/2026).')
    await userEvent.type(within(dialogo).getByLabelText(/Periodicidad confirmada/), '12')
    await userEvent.type(within(dialogo).getByLabelText(/Notas/), 'Nota ficticia')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar mantenimiento realizado' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_trabajo_registrar_resultado', expect.objectContaining({
      p_trabajo_id: 81, p_completo: null, p_periodicidad_confirmada: 12, p_notas: 'Nota ficticia', p_origen: 'OFICINA',
    })))
    await waitFor(() => expect(within(acciones('T-00081')).queryByRole('dialog')).toBeNull())
  })

  it('25/12: «Registrar y cerrar» registra y cierra; si el cierre falla, no repite el resultado', async () => {
    let n = 0
    const f = montar('administracion', '/trabajos', async (fn) => {
      if (fn === 'fn_trabajo_cerrar' && n++ === 0) return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
      return { data: 501, error: null, status: 200 }
    })
    await screen.findByText('6 trabajos abiertos')
    await userEvent.click(within(acciones('T-00081')).getByRole('button', { name: 'Registrar resultado' }))
    await userEvent.click(within(acciones('T-00081')).getByRole('button', { name: 'Registrar y cerrar' }))
    expect(await within(acciones('T-00081')).findByRole('alert')).toHaveTextContent('El resultado está registrado, pero el trabajo sigue abierto')
    await userEvent.click(within(acciones('T-00081')).getByRole('button', { name: 'Reintentar el cierre' }))
    await waitFor(() => expect(within(acciones('T-00081')).queryByRole('dialog')).toBeNull())
    const llamadas = f.rpc.mock.calls.map((c: unknown[]) => c[0]).filter((x: unknown) => /resultado|cerrar/.test(String(x)))
    expect(llamadas).toEqual(['fn_trabajo_registrar_resultado', 'fn_trabajo_cerrar', 'fn_trabajo_cerrar'])
  })

  it('sin cantidad prevista hay que decir si está completo; un error de la base se enseña', async () => {
    montar('administracion', '/trabajos', async (fn) => (fn === 'fn_trabajo_registrar_resultado'
      ? { data: null, error: { message: 'El trabajo 83 ya tiene registrado su servicio realizado', code: 'P0001' }, status: 400 }
      : { data: null, error: null, status: 200 }))
    await screen.findByText('6 trabajos abiertos')
    await userEvent.click(within(acciones('T-00083')).getByRole('button', { name: 'Registrar resultado' }))
    const dialogo = within(acciones('T-00083')).getByRole('dialog')
    const enviar = within(dialogo).getByRole('button', { name: 'Registrar el resultado del servicio' })
    expect(enviar).toBeDisabled()
    await userEvent.click(within(dialogo).getByLabelText(/No, queda parte/))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Anotar servicio parcial' }))
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(/ya tiene registrado/)
  })

  it('la oficina ve el paso, pero el resultado no lo registra ella (decisión 02/12)', async () => {
    montar('oficina')
    await screen.findByText('6 trabajos abiertos')
    expect(within(acciones('T-00081')).queryByRole('button', { name: 'Registrar resultado' })).toBeNull()
    expect(acciones('T-00081')).toHaveTextContent('Falta el resultado: lo registra el técnico o administración.')
    expect(within(acciones('T-00082')).getByRole('link', { name: 'Entregar (1)' })).toBeInTheDocument()
  })

  it('la ficha del trabajo enseña el mismo paso y, sin botón apagado, qué falta para cerrar', async () => {
    montar('administracion', '/trabajos/82')
    const bloque = await screen.findByRole('group', { name: 'Siguiente paso' })
    expect(within(bloque).getByRole('link', { name: 'Entregar (1)' })).toHaveAttribute('href', '/trabajos/82/entrega')
    expect(screen.queryByRole('button', { name: 'Cerrar trabajo' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Qué toca ahora' })).getByText(/Para cerrar el trabajo/).closest('p')).toHaveTextContent(/·\s*\S+/)
  })
})
