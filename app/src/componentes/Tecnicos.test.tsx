// #306 · Técnico habitual, predeterminado y asignar trabajos sin técnico. Usuarios ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { AsignarTecnico, TecnicoAlAbrir, TecnicoHabitual, TecnicoPredeterminado } from './Tecnicos'
import { argsRegistrar } from '../lib/avisos'
import type { Perfil } from '../lib/sesion'

const YO = '00000000-0000-4000-8000-000000000001'
const TA = '00000000-0000-4000-8000-0000000000a1'
const TB = '00000000-0000-4000-8000-0000000000b2'
const perfil = (rol: string) => ({ id: YO, nombre: 'Persona ficticia', rol, activo: true }) as unknown as Perfil
const usuarios = (ts: string[]) => ts.map((id, i) => ({ id, nombre: `Técnico ficticio ${'AB'[i]}`, rol: 'tecnico', activo: true }))
type Llamada = [string, Record<string, unknown>]

function montar(opciones: { tecnicos?: string[]; habitual?: string | null; pred?: string | null; prevision?: unknown; sinBase?: boolean }) {
  const llamadas: Llamada[] = []
  const f = clienteFalso({
    sesionInicial: true,
    tablas: {
      usuarios: usuarios(opciones.tecnicos ?? [TA]),
      planes: [{ id: '9001-01-01', tecnico_habitual_id: opciones.habitual ?? null }],
      ajustes_empresa: [{ id: true, tecnico_predeterminado_id: opciones.pred ?? null }],
    },
    ...(opciones.sinBase ? { errorTabla: 'relation "public.ajustes_empresa" does not exist' } : {}),
    rpc: async (fn: string, a: Record<string, unknown>) => {
      llamadas.push([fn, a])
      if (fn === 'fn_tecnico_para_plan') {
        return opciones.sinBase ? { data: null, error: { code: 'PGRST202', message: 'sin función' }, status: 404 }
          : { data: [opciones.prevision ?? { tecnico_id: TA, origen: 'UNICO_ACTIVO' }], error: null, status: 200 }
      }
      return { data: 1, error: null, status: 200 }
    },
  } as never)
  return { f, llamadas }
}

describe('#306 · técnico del plan, predeterminado y asignación', () => {
  it('ficha del plan: dice a quién irá un trabajo nuevo y por qué; la oficina fija el habitual', async () => {
    const { f, llamadas } = montar({ tecnicos: [TA, TB], prevision: { tecnico_id: TB, origen: 'PREDETERMINADO' } })
    render(<TecnicoHabitual cliente={f.cliente} perfil={perfil('oficina')} planId="9001-01-01" />)
    expect(await screen.findByText(/Un trabajo nuevo se asignará a Técnico ficticio B \(técnico predeterminado de la empresa\)\. Los trabajos ya abiertos no cambian\./)).toBeVisible()
    const form = screen.getByRole('form', { name: 'Técnico habitual del plan' })
    expect(within(form).getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await userEvent.selectOptions(within(form).getByLabelText('Técnico habitual del plan'), TA)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas.find((l) => l[0] === 'fn_plan_tecnico_habitual')?.[1]).toMatchObject({ p_plan_id: '9001-01-01', p_tecnico_id: TA }))
  })

  it('un único técnico activo y nada configurado: se usa ese sin hacer nada (Datos lo explica)', async () => {
    const { f } = montar({ tecnicos: [TA] })
    render(<TecnicoPredeterminado cliente={f.cliente} perfil={perfil('oficina')} />)
    expect(await screen.findByText(/Sin configurar: como solo hay un técnico activo \(Técnico ficticio A\), se usa ese automáticamente\./)).toBeVisible()
    expect(screen.getByText('Técnico ficticio A')).toBeVisible()
    expect(screen.queryByRole('combobox')).toBeNull()                       // la oficina no lo cambia
  })

  it('administración fija o quita el predeterminado', async () => {
    const { f, llamadas } = montar({ tecnicos: [TA, TB], pred: null })
    render(<TecnicoPredeterminado cliente={f.cliente} perfil={perfil('administracion')} />)
    const form = await screen.findByRole('form', { name: 'Técnico predeterminado de la empresa' })
    expect(screen.getByText(/Sin configurar y con varios técnicos activos/)).toBeVisible()
    await userEvent.selectOptions(within(form).getByRole('combobox'), TB)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas.find((l) => l[0] === 'fn_ajuste_tecnico_predeterminado')?.[1]).toMatchObject({ p_tecnico_id: TB }))
  })

  it('asignar un trabajo sin técnico: botón discreto con nombre accesible; exige elegir técnico', async () => {
    const { f, llamadas } = montar({ tecnicos: [TA] })
    let asignado = 0
    render(<AsignarTecnico cliente={f.cliente} usuarioId={YO} trabajoId={70} tecnicos={usuarios([TA, TB])} alAsignar={() => { asignado++ }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Asignar técnico al trabajo 70' }))
    const form = screen.getByRole('form', { name: 'Técnico del trabajo 70' })
    expect(within(form).getByRole('button', { name: 'Guardar' })).toBeDisabled()
    expect(within(form).queryByRole('option', { name: 'Ninguno' })).toBeNull()
    await userEvent.selectOptions(within(form).getByRole('combobox'), TB)
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(asignado).toBe(1))
    expect(llamadas.find((l) => l[0] === 'fn_trabajo_asignar')?.[1]).toMatchObject({ p_trabajo_id: 70, p_tecnico_id: TB })
  })

  it('si la base aún no tiene #306, no se muestra nada', async () => {
    const { f } = montar({ sinBase: true })
    const { container } = render(<><TecnicoHabitual cliente={f.cliente} perfil={perfil('oficina')} planId="9001-01-01" />
      <TecnicoPredeterminado cliente={f.cliente} perfil={perfil('administracion')} /></>)
    await new Promise((r) => setTimeout(r, 50))
    expect(container).toBeEmptyDOMElement()
  })

  it('al abrir un trabajo: «Automático» dice a quién irá y se puede elegir otro técnico activo', async () => {
    const { f } = montar({ tecnicos: [TA, TB], prevision: { tecnico_id: TA, origen: 'HABITUAL' } })
    let elegido = ''
    render(<TecnicoAlAbrir cliente={f.cliente} planId="9001-01-01" valor="" cambiar={(v) => { elegido = v }} />)
    const sel = await screen.findByLabelText('Técnico del trabajo')
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual(['Automático: Técnico ficticio A', 'Técnico ficticio A', 'Técnico ficticio B'])
    await userEvent.selectOptions(sel, TB)
    expect(elegido).toBe(TB)
  })

  it('al abrir sin la parte de #306 en la base: no se muestra el selector', async () => {
    const { f } = montar({ sinBase: true })
    const { container } = render(<TecnicoAlAbrir cliente={f.cliente} planId="9001-01-01" valor="" cambiar={() => undefined} />)
    await new Promise((r) => setTimeout(r, 50))
    expect(container).toBeEmptyDOMElement()
  })

  it('aviso: el técnico elegido solo se envía en una reparación (si no, la llamada de siempre)', () => {
    const base = { destino: { plan_id: '9001-01-01', centro_id: 1, texto: '' }, quien_llama: '', telefono: '', descripcion: 'No enciende' } as never
    expect(argsRegistrar('k', { ...(base as object), tipo: 'REPARACION', tecnico_id: TB } as never)).toMatchObject({ p_tecnico_id: TB })
    expect(argsRegistrar('k', { ...(base as object), tipo: 'REPARACION', tecnico_id: null } as never)).not.toHaveProperty('p_tecnico_id')
    expect(argsRegistrar('k', { ...(base as object), tipo: 'INCIDENCIA', tecnico_id: TB } as never)).not.toHaveProperty('p_tecnico_id')
  })
})
