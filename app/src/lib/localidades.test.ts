import { describe, expect, it } from 'vitest'
import { agruparPorLocalidad } from './localidades'
import type { Fila } from './vencimientos'

const f = (plan_id: string, poblacion: string, dias: number | null, prioridad: string | null = null) => ({ plan_id, poblacion, dias, prioridad }) as Fila
const ver = (filas: Fila[], todo?: boolean) => agruparPorLocalidad(filas, todo).map((g) => [g.nombre, g.dentro.map((x) => x.plan_id).join(' '), g.despues.map((x) => x.plan_id).join(' ')])

describe('agrupar por localidad', () => {
  it('junta los barrios con su localidad y conserva el orden de urgencia', () => {
    expect(ver([f('1', 'Villaficticia - Norte', -90), f('2', 'Puebla Ficticia', -20), f('3', 'villaficticia', 40), f('4', 'Villaficticia (Sur)', 10), f('5', 'Puerto - Puebla Ficticia', 5), f('6', '', 3)]))
      .toEqual([['Villaficticia', '1 3 4', ''], ['Puebla Ficticia', '2 5', ''], ['Sin localidad', '6', '']])
  })
  it('aparta los que vencen dentro de más de 100 días, salvo los P1 y los que no tienen fecha', () => {
    const filas = [f('1', 'A', 100), f('2', 'A', 101), f('3', 'A', 300, 'P1'), f('4', 'A', null)]
    expect(ver(filas)).toEqual([['A', '1 3 4', '2']])
    expect(ver([f('9', 'B', 200), ...filas]).map((g) => g[0])).toEqual(['A', 'B'])   // B, sin nada en el margen, al final
    expect(ver(filas, true)).toEqual([['A', '1 2 3 4', '']])
  })
})
