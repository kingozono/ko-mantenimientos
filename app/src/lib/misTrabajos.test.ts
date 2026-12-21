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

// 21/12 (caso real T-00016): los equipos de un trabajo de taller llegan sin recogida (mensajería del cliente). En el móvil el técnico
// no abre la ficha del trabajo: Mis trabajos tiene que llevarle a darles entrada, como acción PRINCIPAL; la ruta, en segundo plano.
describe('Mis trabajos · «Ha llegado al taller: dar entrada»', () => {
  const sinId = (id: number, situacion: TrabajoTecnico['equipos'][number]['situacion'], cantidad: number) =>
    ({ id, nombre: `${cantidad} sin identificar`, situacion, cantidad })

  it('taller con una fila de 2 sin identificar en el cliente: dar entrada es lo principal y la ruta va detrás', () => {
    const t = trabajo({ id: 9101, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'EN_CLIENTE', 2)] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'recibir', cuantos: 2 }, { tipo: 'ruta', cuantos: 2 }] })
  })

  it('recogido de camino: también lo principal es dar entrada; «Seguir en el taller» detrás', () => {
    const t = trabajo({ id: 9105, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'RECOGIDO', 1)] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'recibir', cuantos: 1 }, { tipo: 'taller', cuantos: 1 }] })
  })

  it('cuenta en el cliente y recogidos de camino; no lo que ya está en el taller ni lo terminado', () => {
    const t = trabajo({ id: 9102, tipo: 'MANTENIMIENTO', dondeSeHace: 'TALLER', resultado: null,
      equipos: [sinId(1, 'EN_CLIENTE', 2), sinId(2, 'RECOGIDO', 1), sinId(3, 'EN_TALLER', 4), sinId(4, 'TERMINADO', 1)] })
    const s = siguientePaso(t)
    expect(s.tipo === 'pasos' && s.pasos.map((p) => p.tipo)).toEqual(['recibir', 'taller', 'entregar', 'ruta'])
    expect(s.tipo === 'pasos' && s.pasos[0]).toEqual({ tipo: 'recibir', cuantos: 3 })
  })

  it('sin equipos por entrar no aparece; en un trabajo del centro tampoco (allí no se da entrada así)', () => {
    const todo = trabajo({ id: 9103, tipo: 'MANTENIMIENTO', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'EN_TALLER', 2)] })
    expect(siguientePaso(todo)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'taller', cuantos: 2 }] })
    const centro = trabajo({ id: 9104, tipo: 'MANTENIMIENTO', dondeSeHace: 'CENTRO', resultado: null, equipos: [sinId(1, 'EN_CLIENTE', 2)] })
    expect(siguientePaso(centro)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'centro', cuantos: 2 }] })
  })
})
