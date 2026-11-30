import { describe, expect, it } from 'vitest'
import { MENSAJES, mensajeDeError } from './errores'

describe('mensajeDeError', () => {
  it('contraseña mala → mensaje claro', () => {
    expect(mensajeDeError({ name: 'AuthApiError', status: 400, code: 'invalid_credentials' })).toBe(MENSAJES.credenciales)
    expect(mensajeDeError({ status: 400, message: 'Invalid login credentials' })).toBe(MENSAJES.credenciales)
  })
  it('sin red', () => {
    expect(mensajeDeError({ name: 'AuthRetryableFetchError', status: 0 })).toBe(MENSAJES.sinConexion)
    expect(mensajeDeError(new TypeError('Failed to fetch'))).toBe(MENSAJES.sinConexion)
  })
  it('demasiados intentos', () => {
    expect(mensajeDeError({ status: 429, code: 'over_request_rate_limit' })).toBe(MENSAJES.demasiados)
  })
  it('cuenta sin activar', () => {
    expect(mensajeDeError({ status: 400, code: 'email_not_confirmed' })).toBe(MENSAJES.sinConfirmar)
  })
  it('otro error: genérico con el código', () => {
    expect(mensajeDeError({ status: 500 })).toBe('No se ha podido entrar (error 500). Inténtalo de nuevo.')
  })
})
