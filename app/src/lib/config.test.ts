import { describe, expect, it } from 'vitest'
import { leerConfig } from './config'

// Claves de mentira con la forma de un JWT: solo cambia el rol. Sin datos reales.
const jwt = (rol: string) => `x.${btoa(JSON.stringify({ role: rol }))}.y`

describe('leerConfig', () => {
  it('sin variables, la app no arranca y explica qué falta', () => {
    const c = leerConfig({})
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.motivo).toMatch(/VITE_SUPABASE_URL/)
  })
  it('acepta la URL https y la clave pública', () => {
    expect(leerConfig({ VITE_SUPABASE_URL: 'https://ejemplo.supabase.co/', VITE_SUPABASE_ANON_KEY: jwt('anon') }))
      .toEqual({ ok: true, url: 'https://ejemplo.supabase.co', clave: jwt('anon') })
  })
  it('acepta las claves publicables nuevas', () => {
    expect(leerConfig({ VITE_SUPABASE_URL: 'https://ejemplo.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_publishable_ficticia' }).ok).toBe(true)
  })
  it('rechaza la clave de servicio (JWT service_role)', () => {
    const c = leerConfig({ VITE_SUPABASE_URL: 'https://ejemplo.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('service_role') })
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.motivo).toMatch(/servicio/)
  })
  it('rechaza la clave secreta nueva (sb_secret_)', () => {
    expect(leerConfig({ VITE_SUPABASE_URL: 'https://ejemplo.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_ficticia' }).ok).toBe(false)
  })
  it('rechaza http salvo en local', () => {
    expect(leerConfig({ VITE_SUPABASE_URL: 'http://ejemplo.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' }).ok).toBe(false)
    expect(leerConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'k' }).ok).toBe(true)
  })
})
