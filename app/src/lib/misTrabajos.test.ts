import { describe, expect, it } from 'vitest'
import { avance, siguientePaso, vaPorElCentro, type TrabajoTecnico } from './misTrabajos'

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

// 21/12: los equipos de un trabajo de taller llegan sin recogida (mensajería del cliente). En el móvil el técnico
// no abre la ficha del trabajo: Mis trabajos tiene que llevarle a darles entrada. 23/12 (administración): si hay equipos aún en el
// cliente, primero la ruta (sin recoger) y dar entrada detrás; sin nada en el cliente, dar entrada sigue siendo lo principal.
describe('Mis trabajos · «Ha llegado al taller: dar entrada»', () => {
  const sinId = (id: number, situacion: TrabajoTecnico['equipos'][number]['situacion'], cantidad: number) =>
    ({ id, nombre: `${cantidad} sin identificar`, situacion, cantidad })

  // 23/12, administración: sin recoger primero. Con equipos EN_CLIENTE, primero la ruta (están sin recoger) y después dar entrada.
  it('taller con una fila de 2 sin identificar en el cliente: primero «sin recoger» (ruta) y dar entrada detrás', () => {
    const t = trabajo({ id: 9101, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'EN_CLIENTE', 2)] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'ruta', cuantos: 2 }, { tipo: 'recibir', cuantos: 2 }] })
  })

  it('23/12 · como T-00023: 2 equipos identificados en el cliente → ruta primero, «Dar entrada» segundo', () => {
    const t = trabajo({ id: 9023, tipo: 'MANTENIMIENTO', dondeSeHace: 'TALLER', resultado: null, equipos: [
      { id: 1, nombre: 'Generador ficticio 9001-01-01 A', situacion: 'EN_CLIENTE', cantidad: 1 },
      { id: 2, nombre: 'Generador ficticio 9001-01-01 B', situacion: 'EN_CLIENTE', cantidad: 1 }] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'ruta', cuantos: 2 }, { tipo: 'recibir', cuantos: 2 }] })
  })

  it('recogido de camino: también lo principal es dar entrada; «Seguir en el taller» detrás', () => {
    const t = trabajo({ id: 9105, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'RECOGIDO', 1)] })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'recibir', cuantos: 1 }, { tipo: 'taller', cuantos: 1 }] })
  })

  it('cuenta en el cliente y recogidos de camino; no lo que ya está en el taller ni lo terminado', () => {
    const t = trabajo({ id: 9102, tipo: 'MANTENIMIENTO', dondeSeHace: 'TALLER', resultado: null,
      equipos: [sinId(1, 'EN_CLIENTE', 2), sinId(2, 'RECOGIDO', 1), sinId(3, 'EN_TALLER', 4), sinId(4, 'TERMINADO', 1)] })
    const s = siguientePaso(t)
    // 23/12: hay equipos en el cliente, así que la ruta va primero; dar entrada (en el cliente + de camino) justo después.
    expect(s.tipo === 'pasos' && s.pasos.map((p) => p.tipo)).toEqual(['ruta', 'recibir', 'taller', 'entregar'])
    expect(s.tipo === 'pasos' && s.pasos[0]).toEqual({ tipo: 'ruta', cuantos: 2 })
    expect(s.tipo === 'pasos' && s.pasos[1]).toEqual({ tipo: 'recibir', cuantos: 3 })
  })

  it('sin equipos por entrar no aparece; en un trabajo del centro tampoco (allí no se da entrada así)', () => {
    const todo = trabajo({ id: 9103, tipo: 'MANTENIMIENTO', dondeSeHace: 'TALLER', resultado: null, equipos: [sinId(1, 'EN_TALLER', 2)] })
    expect(siguientePaso(todo)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'taller', cuantos: 2 }] })
    const centro = trabajo({ id: 9104, tipo: 'MANTENIMIENTO', dondeSeHace: 'CENTRO', resultado: null, equipos: [sinId(1, 'EN_CLIENTE', 2)] })
    expect(siguientePaso(centro)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'centro', cuantos: 2 }] })
  })
})

describe('Mis trabajos · equipos que ya no le tocan a este trabajo (auditoría I04 y M01)', () => {
  const eq = (id: number, situacion: TrabajoTecnico['equipos'][number]['situacion'], mas = {}) => ({ id, nombre: `Equipo ficticio ${id}`, situacion, cantidad: 1, ...mas })

  it('uno que pasó a otro trabajo no cuenta en el avance: «3 de 3», no «3 de 4»', () => {
    const t = trabajo({ id: 9301, tipo: 'MANTENIMIENTO', equipos: [eq(1, 'TERMINADO'), eq(2, 'TERMINADO'), eq(3, 'ENTREGADO'), eq(4, 'TRASLADADO')] })
    expect(avance(t)).toEqual({ hechos: 3, total: 3 })
  })

  it('uno dado de baja sin reparar ni cuenta ni manda al taller', () => {
    const t = trabajo({ id: 9302, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [eq(1, 'EN_TALLER', { baja: true }), eq(2, 'TERMINADO')] })
    expect(avance(t)).toEqual({ hechos: 1, total: 1 })
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'entregar', cuantos: 1 }] })
  })

  it('si todos están de baja, falta el resultado y no hay avance que enseñar', () => {
    const t = trabajo({ id: 9303, tipo: 'REPARACION', dondeSeHace: 'TALLER', resultado: null, equipos: [eq(1, 'EN_TALLER', { baja: true })] })
    expect(avance(t)).toBeNull()
    expect(siguientePaso(t)).toEqual({ tipo: 'pasos', pasos: [{ tipo: 'resultado', comprobado: true }] })
  })
})
