import { describe, expect, it } from 'vitest'
import { siguientePaso, vaPorElCentro, type TrabajoTecnico } from './misTrabajos'

const base = { cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01' }
const trabajo = (t: Partial<TrabajoTecnico> & Pick<TrabajoTecnico, 'id' | 'tipo'>): TrabajoTecnico =>
  ({ ...base, equipos: [], ...t }) as TrabajoTecnico

describe('P1 de Codex sobre dfeb236: la pantalla de centro, solo para mantenimientos', () => {
  it('una REPARACION con plan «en el centro» y sin nada pendiente registra el resultado en la entrega, no en /centro', () => {
    const t = trabajo({ id: 9001, tipo: 'REPARACION', dondeSeHace: 'CENTRO', resultado: null })
    expect(vaPorElCentro(t)).toBe(false)
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'resultado', comprobado: true }] })
  })

  it('una REPARACION «en el centro» con un equipo aún en el cliente va a la ruta, no al mantenimiento en el centro', () => {
    const t = trabajo({ id: 9002, tipo: 'REPARACION', dondeSeHace: 'CENTRO', resultado: null,
      equipos: [{ id: 1, nombre: 'Generador ficticio A', situacion: 'EN_CLIENTE', cantidad: 1 }] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'ruta', cuantos: 1 }] })
  })

  it('un MANTENIMIENTO «en el centro» sigue yendo a su pantalla de centro', () => {
    const t = trabajo({ id: 9003, tipo: 'MANTENIMIENTO', dondeSeHace: 'CENTRO', resultado: null,
      equipos: [{ id: 1, nombre: 'Generador ficticio A', situacion: 'EN_CLIENTE', cantidad: 1 }] })
    expect(vaPorElCentro(t)).toBe(true)
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'centro', cuantos: 1 }] })
  })
})
