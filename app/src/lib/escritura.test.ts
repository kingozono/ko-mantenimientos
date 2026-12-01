// Clave por guardado (#109, #114, #118): misma clave en los reintentos y, en modo bloquear, nada de
// enviar otros datos mientras haya uno sin confirmar.
import { describe, expect, it } from 'vitest'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo } from './escritura'

describe('ClaveGuardado', () => {
  it('misma huella → misma clave; otra huella → otra clave (sin bloquear)', () => {
    const k = new ClaveGuardado()
    const a = k.para('a')
    expect(k.para('a')).toBe(a)
    expect(k.para('b')).not.toBe(a)
  })

  it('bloquear: con un guardado sin confirmar, otros datos no pasan; tras olvidarlo, sí', () => {
    const k = new ClaveGuardado(undefined, { bloquear: true })
    const a = k.para('a')
    expect(() => k.para('b')).toThrow(GuardadoPendiente)
    expect(k.para('a')).toBe(a)
    k.olvidar()
    expect(k.para('b')).not.toBe(a)
  })

  it('persistida: sobrevive a recrearla (y sigue bloqueando)', () => {
    const k = new ClaveGuardado<{ x: number }>('ko-mto-prueba', { bloquear: true })
    const a = k.para('a', { x: 1 })
    const otra = new ClaveGuardado<{ x: number }>('ko-mto-prueba', { bloquear: true })
    expect(otra.pendiente()).toEqual({ x: 1 })
    expect(otra.para('a')).toBe(a)
    expect(() => otra.para('b')).toThrow(GuardadoPendiente)
  })

  it('solo 400 y 403 son rechazos claros', () => {
    const r = (status: number) => ({ error: { message: 'x' }, status })
    expect([400, 403, 0, 401, 404, 409, 500, 502, 504].map((s) => esRechazoDefinitivo(r(s))))
      .toEqual([true, true, false, false, false, false, false, false, false])
  })
})
