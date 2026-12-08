// Simulador del técnico (#271): el marco no sale a la red ni toca el almacenamiento real.
import { describe, expect, it } from 'vitest'
import { AlmacenamientoMemoria, NOMBRE_MARCO, aislar, marcoValido, urlPermitida } from './aislamiento'

describe('Simulador · aislamiento del marco (#271)', () => {
  it('solo arranca dentro de un marco de la propia web con su nombre', () => {
    expect(marcoValido(window)).toBe(false)                         // ventana suelta
    const marco = { name: NOMBRE_MARCO, location: { origin: 'https://komto.invalid' }, parent: { location: { origin: 'https://komto.invalid' } } }
    expect(marcoValido(marco as unknown as Window)).toBe(true)
    expect(marcoValido({ ...marco, name: 'otro' } as unknown as Window)).toBe(false)
    const ajeno = { ...marco, parent: { get location(): Location { throw new Error('origen distinto') } } }
    expect(marcoValido(ajeno as unknown as Window)).toBe(false)
  })

  it('solo deja pedir a la propia web', () => {
    expect(urlPermitida('/assets/x.wasm', 'https://komto.invalid')).toBe(true)
    expect(urlPermitida('https://proyecto.supabase.co/rest/v1/paradas', 'https://komto.invalid')).toBe(false)
    expect(urlPermitida('https://maps.google.com/', 'https://komto.invalid')).toBe(false)
  })

  it('corta fetch y XMLHttpRequest hacia fuera, lleva el almacenamiento a memoria y manda en «en línea»', async () => {
    const w = {
      location: { origin: 'https://komto.invalid' },
      fetch: async () => new Response('ok'),
      XMLHttpRequest: class { open() { /* nada */ } },
      navigator: {},
    } as unknown as Window & typeof globalThis
    const estado = aislar(w)
    await expect(w.fetch('https://proyecto.supabase.co/rest/v1/rpc/fn_movil_enviar', { method: 'POST' })).rejects.toThrow(/Bloqueado/)
    expect(await (await w.fetch('/version.json')).text()).toBe('ok')
    expect(() => new w.XMLHttpRequest().open('POST', 'https://proyecto.supabase.co/x')).toThrow(/Bloqueado/)
    expect(estado.bloqueadas).toEqual(['https://proyecto.supabase.co/rest/v1/rpc/fn_movil_enviar', 'https://proyecto.supabase.co/x'])
    expect(w.localStorage).toBeInstanceOf(AlmacenamientoMemoria)
    expect(w.sessionStorage).toBeInstanceOf(AlmacenamientoMemoria)
    w.localStorage.setItem('k', 'v')
    expect(globalThis.localStorage.getItem('k')).toBeNull()        // el real, intacto
    estado.conectado = false
    expect(w.navigator.onLine).toBe(false)
  })
})
