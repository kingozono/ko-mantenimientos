import { describe, expect, it } from 'vitest'
import { comprobarVersion, esMomentoSeguro, textoVersion } from './version'

const resp = (o: { ok?: boolean; type?: ResponseType; tipo?: string; json?: unknown }) => async () => ({
  ok: o.ok ?? true, type: o.type ?? 'basic',
  headers: new Headers({ 'content-type': o.tipo ?? 'application/json' }),
  json: async () => o.json,
})

describe('versión de la app (#253)', () => {
  it('igual, nueva, sin acceso (redirección de Access o HTML) y sin red', async () => {
    expect(await comprobarVersion(resp({ json: { version: 'abc@07/12 13:00' } }), 'abc@07/12 13:00')).toEqual({ tipo: 'igual' })
    expect(await comprobarVersion(resp({ json: { version: 'def@07/12 14:00' } }), 'abc@07/12 13:00')).toEqual({ tipo: 'nueva', version: 'def@07/12 14:00' })
    expect(await comprobarVersion(resp({ type: 'opaqueredirect', ok: false }), 'abc')).toEqual({ tipo: 'sin_acceso' })
    expect(await comprobarVersion(resp({ tipo: 'text/html' }), 'abc')).toEqual({ tipo: 'sin_acceso' })
    expect(await comprobarVersion(async () => { throw new TypeError('Failed to fetch') }, 'abc')).toEqual({ tipo: 'sin_red' })
  })

  it('pide version.json sin caché y sin seguir redirecciones', async () => {
    let init: RequestInit | undefined
    let url = ''
    await comprobarVersion(async (u, i) => { url = u; init = i; return (await resp({ json: { version: 'x' } })()) }, 'x')
    expect(url).toMatch(/^\/version\.json\?t=\d+$/)
    expect(init).toMatchObject({ cache: 'no-store', redirect: 'manual' })
  })

  it('momento seguro: no mientras se escribe en un campo; sí con la pestaña oculta', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    expect(esMomentoSeguro(document)).toBe(false)
    expect(esMomentoSeguro({ activeElement: input, visibilityState: 'hidden' })).toBe(true)
    input.blur()
    expect(esMomentoSeguro(document)).toBe(true)
    input.remove()
  })

  it('texto corto de la versión', () => {
    expect(textoVersion('0123456789abcdef@07/12 13:30')).toBe('07/12 13:30 · 0123456')
    expect(textoVersion('local')).toBe('local')
  })
})
