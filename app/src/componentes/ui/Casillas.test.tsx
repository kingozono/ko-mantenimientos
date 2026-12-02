// Casillas con Mayús + clic (rango) y «Marcar todo lo visible».
import { describe, expect, it } from 'vitest'
import { marcarTodas, pulsarConRango, rangoEntre, estadoTodas } from './Casillas'

describe('Casillas: rango y todo', () => {
  const l = ['a', 'b', 'c', 'd', 'e']
  it('rango en el orden de la lista, hacia arriba o hacia abajo', () => {
    expect(rangoEntre(l, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangoEntre(l, 'd', 'b')).toEqual(['b', 'c', 'd'])
    expect(rangoEntre(l, null, 'c')).toEqual(['c'])
    expect(rangoEntre(l, 'z', 'c')).toEqual(['c'])                // la última ya no se ve: solo esta
  })
  it('Mayús + clic marca o desmarca todo el rango según cómo queda la pulsada', () => {
    const u = { current: null as string | null }
    let s = pulsarConRango(l, new Set(), u, 'b', true, false)
    s = pulsarConRango(l, s, u, 'd', true, true)
    expect([...s].sort()).toEqual(['b', 'c', 'd'])
    s = pulsarConRango(l, s, u, 'c', false, true)                 // desmarca de d a c
    expect([...s].sort()).toEqual(['b'])
  })
  it('todo lo visible sin tocar lo oculto; a medias', () => {
    const elegidos = new Set(['x', 'a'])
    expect([...marcarTodas(['a', 'b'], elegidos, true)].sort()).toEqual(['a', 'b', 'x'])
    expect([...marcarTodas(['a', 'b'], elegidos, false)]).toEqual(['x'])
    expect(estadoTodas(['a', 'b'], elegidos)).toEqual({ todas: false, algunas: true })
    expect(estadoTodas([], elegidos)).toEqual({ todas: false, algunas: false })
  })
})
