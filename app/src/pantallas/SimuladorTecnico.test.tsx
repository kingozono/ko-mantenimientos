// Simular técnico en móvil (#271): solo administración; los mandos quedan fuera del marco del móvil.
import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { SimuladorTecnico } from './SimuladorTecnico'
import { NOMBRE_MARCO } from '../simulador/aislamiento'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const admin = { id: 'a', email: 'admin@example.com', nombre: 'Administración ficticia', rol: 'administracion' as const, activo: true }

describe('Simular técnico en móvil (#271)', () => {
  it('administración: enlace «Simular móvil» junto a «Ver como»; oficina no lo ve', async () => {
    const f = clienteFalso({ sesionInicial: true })
    render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: 'Simular móvil' })).toHaveAttribute('href', '/simular-tecnico')
    document.body.innerHTML = ''
    const o = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Oficina ficticia', rol: 'oficina', activo: true } })
    render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={o.cliente} /></MemoryRouter>)
    await screen.findByText(/Oficina ficticia/)
    expect(screen.queryByRole('link', { name: 'Simular móvil' })).toBeNull()
  })

  it('el marco del móvil lleva su nombre, la página aparte y el ancho elegido; los mandos están fuera', async () => {
    render(<MemoryRouter><SimuladorTecnico perfil={admin} /></MemoryRouter>)
    const marco = screen.getByTitle('Móvil del técnico (simulación)') as HTMLIFrameElement
    expect(marco.name).toBe(NOMBRE_MARCO)
    expect(marco.getAttribute('src')).toBe('/marco-simulador.html')
    expect(marco.style.width).toBe('360px')
    await userEvent.click(screen.getByRole('radio', { name: '320 px' }))
    expect(marco.style.width).toBe('320px')
    expect(marco.contains(screen.getByRole('group', { name: 'Mandos del simulador' }))).toBe(false)
    expect(screen.getByRole('link', { name: 'Volver a mi vista' })).toHaveAttribute('href', '/')
  })

  it('«Sin cobertura» avisa al marco; «Reiniciar» crea un marco nuevo con cobertura', async () => {
    render(<MemoryRouter><SimuladorTecnico perfil={admin} /></MemoryRouter>)
    const marco = screen.getByTitle('Móvil del técnico (simulación)') as HTMLIFrameElement
    const enviar = vi.spyOn(marco.contentWindow!, 'postMessage')
    await userEvent.click(screen.getByRole('radio', { name: 'Sin cobertura' }))
    expect(enviar).toHaveBeenCalledWith({ tipo: 'red', conectado: false }, window.location.origin)
    await userEvent.click(screen.getByRole('button', { name: 'Reiniciar simulación' }))
    expect(screen.getByTitle('Móvil del técnico (simulación)')).not.toBe(marco)
    expect(screen.getByRole('radio', { name: 'Con cobertura' })).toBeChecked()
  })

  it('arranque lento: la cobertura elegida mientras se prepara se reenvía al marco cuando está listo, también tras reiniciar', async () => {
    render(<MemoryRouter><SimuladorTecnico perfil={admin} /></MemoryRouter>)
    const desdeMarco = (data: unknown) => {
      const m = screen.getByTitle('Móvil del técnico (simulación)') as HTMLIFrameElement
      act(() => { window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin, source: m.contentWindow })) })
    }
    let marco = screen.getByTitle('Móvil del técnico (simulación)') as HTMLIFrameElement
    let enviar = vi.spyOn(marco.contentWindow!, 'postMessage')
    await userEvent.click(screen.getByRole('radio', { name: 'Sin cobertura' }))   // aún «Preparando…»
    enviar.mockClear()
    desdeMarco({ tipo: 'listo', migraciones: 46, ultima: 'x.sql' })
    expect(enviar).toHaveBeenCalledWith({ tipo: 'red', conectado: false }, window.location.origin)
    // El estado lo informa el propio marco
    desdeMarco({ tipo: 'estado', peticiones: 3, bloqueadas: 0, conectado: false })
    expect(screen.getByText('Cobertura en el móvil').nextElementSibling).toHaveTextContent('Sin cobertura')
    // Mensajes de otra ventana: se ignoran
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: { tipo: 'estado', peticiones: 99, bloqueadas: 0, conectado: true }, origin: window.location.origin, source: window })) })
    expect(screen.getByText('Cobertura en el móvil').nextElementSibling).toHaveTextContent('Sin cobertura')
    // Reiniciar: marco nuevo, con cobertura, y se le reenvía al estar listo
    await userEvent.click(screen.getByRole('button', { name: 'Reiniciar simulación' }))
    marco = screen.getByTitle('Móvil del técnico (simulación)') as HTMLIFrameElement
    enviar = vi.spyOn(marco.contentWindow!, 'postMessage')
    desdeMarco({ tipo: 'listo', migraciones: 46, ultima: 'x.sql' })
    expect(enviar).toHaveBeenCalledWith({ tipo: 'red', conectado: true }, window.location.origin)
  })

  it('otro perfil no puede usarlo', () => {
    render(<MemoryRouter><SimuladorTecnico perfil={{ ...admin, rol: 'oficina' }} /></MemoryRouter>)
    expect(screen.getByRole('alert')).toHaveTextContent('Solo administración')
    expect(screen.queryByTitle('Móvil del técnico (simulación)')).toBeNull()
  })
})
