// Tipos de servicio: la lógica va por los parámetros, y la app vale con la tabla y sin ella. Datos ficticios.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clienteFalso } from '../pruebas/clienteFalso'
import { camposDe } from './datosMaestros'
import {
  TIPOS_DE_SIEMPRE, cambioDePlan, camposConTipos, dondeDelTipo, leerTiposConPlanes, leerTiposServicio, movimientosDe, textoTipoServicio, tiposElegibles,
  type TipoServicio,
} from './tiposServicio'

const propios: TipoServicio[] = [
  { codigo: 'A_DOMICILIO', nombre: 'A domicilio', explicacion: 'Ejemplo ficticio.', donde_se_hace: 'CENTRO', movimiento: 'NO_SE_MUEVE', orden: 20, activo: true },
  { codigo: 'RUTA_CENTRO', nombre: 'Nombre engañoso', explicacion: null, donde_se_hace: 'TALLER', movimiento: 'AGENCIA', orden: 10, activo: false },
]
const campo = (cs: ReturnType<typeof camposConTipos>, n: string) => cs.find((c) => c.nombre === n)!

describe('tipos de servicio', () => {
  it('los cinco de siempre son los mismos que carga la migración', () => {
    const sql = readFileSync('../supabase/migrations/20261224120000_tipos_servicio.sql', 'utf8')
    const filas = [...sql.matchAll(/^ {2}\('([A-Z_]+)',\s+'([^']+)',\s+'([^']+)',\s+'([A-Z]+)',\s+'([A-Z_]+)',\s+(\d+)\)/gm)]
      .map(([, codigo, nombre, explicacion, donde_se_hace, movimiento, orden]) => ({ codigo, nombre, explicacion, donde_se_hace, movimiento, orden: Number(orden), activo: true }))
    expect(filas).toEqual(TIPOS_DE_SIEMPRE)
  })
  it('sin la tabla, sin red o vacía: los cinco de siempre; con ella, los de la base en su orden', async () => {
    expect(await leerTiposServicio(clienteFalso({ errorTabla: 'Could not find the table' }).cliente)).toBe(TIPOS_DE_SIEMPRE)
    expect(await leerTiposServicio(clienteFalso({ sinRed: true }).cliente)).toBe(TIPOS_DE_SIEMPRE)
    expect(await leerTiposServicio(clienteFalso().cliente)).toBe(TIPOS_DE_SIEMPRE)
    expect((await leerTiposServicio(clienteFalso({ tablas: { tipos_servicio: propios } }).cliente)).map((t) => t.codigo)).toEqual(['RUTA_CENTRO', 'A_DOMICILIO'])
    expect(await leerTiposConPlanes(clienteFalso({ errorTabla: 'Could not find the table' }).cliente)).toBeNull()
    await expect(leerTiposConPlanes(clienteFalso({ errorTabla: 'permission denied' }).cliente)).rejects.toThrow('permission denied')
  })
  it('manda el parámetro, no el código: RUTA_CENTRO con «taller» da TALLER', () => {
    expect(dondeDelTipo(propios, 'RUTA_CENTRO')).toBe('TALLER')
    expect(dondeDelTipo(propios, 'A_DOMICILIO')).toBe('CENTRO')
    expect([dondeDelTipo(TIPOS_DE_SIEMPRE, 'REMOTO'), dondeDelTipo(TIPOS_DE_SIEMPRE, null), dondeDelTipo(TIPOS_DE_SIEMPRE, 'OTRO')]).toEqual([null, null, null])
    expect([movimientosDe('CENTRO'), movimientosDe('REMOTO'), movimientosDe('TALLER').length]).toEqual([['NO_SE_MUEVE'], ['NO_SE_MUEVE'], 3])
  })
  it('nombres y tipos que se ofrecen', () => {
    expect([textoTipoServicio(propios, 'A_DOMICILIO'), textoTipoServicio(propios, 'OTRO'), textoTipoServicio(propios, null)]).toEqual(['A domicilio', 'OTRO', 'Sin definir'])
    expect(tiposElegibles(propios).map((t) => t.codigo)).toEqual(['A_DOMICILIO'])
    expect(tiposElegibles(propios, 'RUTA_CENTRO').map((t) => t.codigo)).toEqual(['A_DOMICILIO', 'RUTA_CENTRO'])
  })
  it('ficha del plan: «Dónde se hace» derivado, editable a distancia o sin tipo, y editable si no cuadra', () => {
    const base = camposDe('planes', false)
    const de = (modalidad_sat: string, donde_se_hace: string) => camposConTipos(base, TIPOS_DE_SIEMPRE, { modalidad_sat, donde_se_hace })
    expect(campo(de('RUTA_TALLER', 'TALLER'), 'donde_se_hace').derivado).toBe('Lo pone el tipo de SAT. El equipo lo recoge y lo devuelve el técnico.')
    expect(campo(de('RUTA_TALLER', 'TALLER'), 'modalidad_sat').ayuda).toBe('King-Ozono recoge los equipos, los trabaja en taller y los devuelve.')
    expect(campo(de('REMOTO', 'TALLER'), 'donde_se_hace').derivado).toBeUndefined()
    expect(campo(de('', 'TALLER'), 'donde_se_hace').derivado).toBeUndefined()
    expect(campo(de('RUTA_CENTRO', 'TALLER'), 'donde_se_hace')).toMatchObject({ ayuda: 'No cuadra con el tipo de SAT, que se hace en el centro del cliente.' })
    expect(campo(de('RUTA_CENTRO', 'TALLER'), 'donde_se_hace').derivado).toBeUndefined()
    // Un código que la app no conoce no se pierde.
    expect(campo(de('NUEVO', 'TALLER'), 'modalidad_sat').opciones).toContain('NUEVO')
  })
  it('elegir y quitar un tipo no deja cambiado «Dónde se hace»', () => {
    let t: Record<string, string> = { modalidad_sat: '', donde_se_hace: 'CENTRO' }
    t = { ...t, ...cambioDePlan(TIPOS_DE_SIEMPRE, t, 'modalidad_sat', 'MENSAJERIA', 'CENTRO') }
    expect(t.donde_se_hace).toBe('TALLER')
    t = { ...t, ...cambioDePlan(TIPOS_DE_SIEMPRE, t, 'modalidad_sat', '', 'CENTRO') }
    expect(t.donde_se_hace).toBe('CENTRO')
    expect(cambioDePlan(TIPOS_DE_SIEMPRE, { modalidad_sat: '', donde_se_hace: 'TALLER' }, 'modalidad_sat', 'REMOTO', 'CENTRO')).toEqual({ modalidad_sat: 'REMOTO' })
    expect(cambioDePlan(TIPOS_DE_SIEMPRE, t, 'notas', 'x', 'CENTRO')).toEqual({ notas: 'x' })
  })
})
