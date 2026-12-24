// #541 · Mi jornada y Registro de jornada. Solo personas ficticias.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clienteFalso } from '../pruebas/clienteFalso'
import { MiJornada } from './MiJornada'
import { RegistroJornada } from './RegistroJornada'
import type { Perfil } from '../lib/sesion'

const YO = '00000000-0000-4000-8000-000000000001'
const TECNICO = { id: YO, nombre: 'Técnico ficticio', rol: 'tecnico', activo: true } as unknown as Perfil
const ADMIN = { id: YO, nombre: 'Administración ficticia', rol: 'administracion', activo: true } as unknown as Perfil

describe('#541 · Mi jornada', () => {
  it('sin la base instalada: Próximamente', async () => {
    render(<MiJornada cliente={clienteFalso({ sesionInicial: true, errorTabla: { code: 'PGRST205', message: 'Could not find the table' } } as never).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Próximamente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Fichar|Entrar/ })).not.toBeInTheDocument()
  })

  it('con la base instalada pero apagada: Próximamente', async () => {
    render(<MiJornada cliente={clienteFalso({ sesionInicial: true, tablas: { fichaje_ajustes: [{ activo: false, guardar_ubicacion: false }] } } as never).cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Próximamente')).toBeInTheDocument()
  })

  it('en marcha pero la persona no está dada de alta: lo dice', async () => {
    render(<MiJornada cliente={clienteFalso({ sesionInicial: true, tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [] } } as never).cliente} perfil={TECNICO} />)
    expect(await screen.findByText(/tu cuenta todavía no está dada de alta/)).toBeInTheDocument()
  })

  it('en marcha: ficha la entrada con la función de la base, sin ubicación si está apagada', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [{ usuario_id: YO, ficha: true, inicio_jornada: 'NAVE' }], v_fichajes_vigentes: [], fichaje_correcciones: [] },
      rpc: async () => ({ data: 1, error: null, status: 200 }) } as never)
    render(<MiJornada cliente={f.cliente} perfil={TECNICO} />)
    expect(await screen.findByText('Todavía no has fichado la entrada')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_fichar', expect.objectContaining({ p_tipo: 'ENTRADA', p_latitud: null, p_longitud: null })))
    expect(await screen.findByText('Fichaje registrado')).toBeInTheDocument()
  })
})

describe('#541 · Registro de jornada (administración)', () => {
  it('apagado: poner en marcha exige confirmar la asesoría y la información a la plantilla', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { fichaje_ajustes: [{ activo: false, guardar_ubicacion: false }], fichaje_personas: [], fichaje_correcciones: [], v_fichajes_vigentes: [],
        usuarios: [{ id: '00000000-0000-4000-8000-0000000092a1', nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }] },
      rpc: async () => ({ data: true, error: null, status: 200 }) } as never)
    render(<RegistroJornada cliente={f.cliente} perfil={ADMIN} />)
    const boton = await screen.findByRole('button', { name: 'Poner en marcha' })
    expect(boton).toBeDisabled()
    await userEvent.click(screen.getByLabelText(/La asesoría laboral lo ha revisado/))
    await userEvent.click(boton)
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_fichaje_ajustes_guardar', expect.objectContaining({ p_activo: true, p_guardar_ubicacion: false })))
  })

  it('aprobar una corrección vuelve a leer el informe del mes sin cambiar de mes (P1 del dictamen)', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [], v_fichajes_vigentes: [],
        fichaje_correcciones: [{ id: 9, usuario_id: YO, accion: 'NUEVO', fichaje_id: null, tipo: 'SALIDA', hora_propuesta: '2026-12-19T15:05:00Z',
          motivo: 'Olvido ficticio', estado: 'PENDIENTE', pedida_en: '2026-12-19T19:00:00Z', respuesta: null }] },
      rpc: async () => ({ data: 9, error: null, status: 200 }) } as never)
    render(<RegistroJornada cliente={f.cliente} perfil={ADMIN} />)
    const informe = () => f.from.mock.calls.filter(([t]) => t === 'v_fichajes_vigentes').length
    const aprobar = await screen.findByRole('button', { name: 'Aprobar' })
    await waitFor(() => expect(informe()).toBeGreaterThan(0))
    const antes = informe()
    await userEvent.click(aprobar)
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_fichaje_decidir_correccion', expect.objectContaining({ p_aprobar: true })))
    await waitFor(() => expect(informe()).toBeGreaterThan(antes))
  })

  it('P1-2 del dictamen: dos anulaciones con el mismo motivo se distinguen por el fichaje original (día, hora y tipo)', async () => {
    const pet = (id: number, fichaje_id: number) => ({ id, usuario_id: YO, accion: 'ANULAR', fichaje_id, tipo: null, hora_propuesta: null,
      motivo: 'Fichaje repetido', estado: 'PENDIENTE', pedida_en: '2026-12-19T19:00:00Z', respuesta: null })
    const f = clienteFalso({ sesionInicial: true,
      tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [], v_fichajes_vigentes: [],
        usuarios: [{ id: YO, nombre: 'Persona ficticia', rol: 'tecnico', activo: true }],
        fichajes: [{ id: 501, usuario_id: YO, tipo: 'ENTRADA', hora: '2026-12-18T07:02:00Z' }, { id: 502, usuario_id: YO, tipo: 'SALIDA', hora: '2026-12-18T15:31:00Z' }],
        fichaje_correcciones: [pet(1, 501), pet(2, 502)] },
      rpc: async () => ({ data: 1, error: null, status: 200 }) } as never)
    render(<RegistroJornada cliente={f.cliente} perfil={ADMIN} />)
    await waitFor(() => expect(screen.getAllByText(/Fichaje original:/)).toHaveLength(2))
    const [a, b] = screen.getAllByRole('listitem', { name: 'Corrección de Persona ficticia' })
    expect(a).toHaveTextContent(/Fichaje original: Entrada del .*18\/12 08:02/)
    expect(b).toHaveTextContent(/Fichaje original: Salida del .*18\/12 16:31/)
    expect(within(a).getByRole('button', { name: 'Aprobar' })).toBeEnabled()
    // 23/12: aprobar una anulación es anular: relleno rojo. «Rechazar» no.
    expect(within(a).getByRole('button', { name: 'Aprobar' })).toHaveClass('peligro')
    expect(within(a).getByRole('button', { name: 'Rechazar' })).not.toHaveClass('peligro')
  })

  it('P1-2 del dictamen: si no se encuentra el fichaje original, no se puede aprobar (sí rechazar)', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { fichaje_ajustes: [{ activo: true, guardar_ubicacion: false }], fichaje_personas: [], v_fichajes_vigentes: [], fichajes: [],
        usuarios: [{ id: YO, nombre: 'Persona ficticia', rol: 'tecnico', activo: true }],
        fichaje_correcciones: [{ id: 3, usuario_id: YO, accion: 'CAMBIAR', fichaje_id: 777, tipo: 'ENTRADA', hora_propuesta: '2026-12-18T07:00:00Z',
          motivo: 'Fiché tarde', estado: 'PENDIENTE', pedida_en: '2026-12-19T19:00:00Z', respuesta: null }] } } as never)
    render(<RegistroJornada cliente={f.cliente} perfil={ADMIN} />)
    expect(await screen.findByText(/No se encuentra el fichaje original/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aprobar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Rechazar' })).toBeEnabled()
  })

  it('la oficina lo ve sin poder cambiar nada', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { fichaje_ajustes: [{ activo: false, guardar_ubicacion: false }] } } as never)
    render(<RegistroJornada cliente={f.cliente} perfil={{ ...ADMIN, rol: 'oficina' } as Perfil} />)
    expect(await screen.findByText('Solo administración configura el registro de jornada.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Poner en marcha' })).not.toBeInTheDocument()
  })
})
