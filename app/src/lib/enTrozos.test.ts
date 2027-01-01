import { describe, expect, it } from 'vitest'
import { enTrozos, TROZO } from './enTrozos'

const ids = Array.from({ length: 500 }, (_, i) => i + 1)
describe('enTrozos (AUD-11)', () => {
  it('con 500 identificadores no falta ninguno y ninguna consulta pasa del trozo', async () => {
    const pedidos: number[] = []
    const r = await enTrozos<{ id: number }, number>(ids, async (t) => { pedidos.push(t.length); return { data: t.map((id) => ({ id })), error: null } })
    expect(r.map((x) => x.id)).toEqual(ids)
    expect(Math.max(...pedidos)).toBe(TROZO)
  })
  it('si un trozo falla, falla la lectura entera, con su código', async () => {
    await expect(enTrozos(ids, async (t) => (t[0] === 1 ? { data: [], error: null } : { data: null, error: { message: 'no va', code: '42703' } })))
      .rejects.toMatchObject({ message: 'no va', code: '42703' })
  })
  it('sin identificadores no pregunta nada', async () => {
    expect(await enTrozos([], async () => { throw new Error('no debería') })).toEqual([])
  })
})
