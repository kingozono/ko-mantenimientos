import { describe, expect, it } from 'vitest'
import { cargarTrabajo, resumenDetalle, yaRecogido } from './recogida'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasRecogida } from '../pruebas/recogidaFicticia'

const cargar = (id: number) => cargarTrabajo(clienteFalso({ tablas: tablasRecogida() }).cliente, id)

describe('recogida: lectura del trabajo', () => {
  it('las cuatro formas de detalle', async () => {
    const [ident, cant, mixto, sin] = await Promise.all([51, 52, 53, 54].map(cargar))
    expect(ident).toMatchObject({ plan_id: '9001-01-01', nivel_detalle: 'IDENTIFICADOS', identificados: 2, sin_identificar: 0,
      cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01' })
    expect(ident!.filas.map((f) => [f.modelo, f.numero_serie])).toEqual([['Generador ficticio A', 'FIC-0001'], ['Generador ficticio A', null]])
    expect(resumenDetalle(ident!)).toBe('2 equipos identificados')
    expect(resumenDetalle(cant!)).toBe('3 equipos previstos, 3 sin identificar')
    expect(resumenDetalle(mixto!)).toBe('1 identificado y 2 sin identificar (3 previstos)')
    expect(sin!.filas).toEqual([])
    expect(resumenDetalle(sin!)).toBe('Sin cantidad prevista')
    // 30/12: identificados todos, no se habla de lo que falta.
    expect(resumenDetalle({ ...cant!, alcance: 1, identificados: 1, sin_identificar: 0 })).toBe('1 equipo identificado')
    expect(resumenDetalle({ ...cant!, alcance: 3, identificados: 2, sin_identificar: 0 })).toBe('2 equipos identificados (3 previstos)')
  })

  it('ya recogido solo si hay filas y ninguna sigue en el cliente', async () => {
    expect(yaRecogido((await cargar(55))!)).toBe(true)
    expect(yaRecogido((await cargar(52))!)).toBe(false)
    expect(yaRecogido((await cargar(54))!)).toBe(false)     // sin cantidad: no se sabe aquí
  })

  it('un trabajo que no existe (o no es suyo) da null', async () => {
    expect(await cargar(999)).toBeNull()
  })
})
