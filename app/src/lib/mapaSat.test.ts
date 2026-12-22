// Cifras del Mapa de Planes SAT con los datos ficticios 9001 (cuentas hechas a mano en el fichero de datos).
import { describe, expect, it } from 'vitest'
import {
  ESCALA, SIN_DATOS, anualizar, calcularCartera, colorDe, cumplimiento, equiposPorPlan, haceUnAnio, porcentajeCumplido, textoMetrica, tramos,
  ultimoImportePorPlan, valorMetrica,
} from './mapaSat'
import { datosMapaFicticios, HOY_MAPA } from '../pruebas/mapaSatFicticio'

describe('Mapa de Planes SAT · cálculos', () => {
  it('ventana de 12 meses (también desde un 29 de febrero)', () => {
    expect(haceUnAnio('2026-12-22')).toBe('2025-12-22')
    expect(haceUnAnio('2028-02-29')).toBe('2027-02-28')
  })

  it('último importe de cada plan: albarán o pedido, el más reciente; fuera de 12 meses, a cero o abonos, no', () => {
    const r = ultimoImportePorPlan(datosMapaFicticios())
    expect(r.get('9001-01-01')).toEqual({ centimos: 12000, fecha: '2026-03-12', origen: 'albaran' })
    expect(r.get('9001-02-01')).toEqual({ centimos: 8000, fecha: '2026-12-01', origen: 'pedido' })
    expect(r.get('9001-03-01')).toEqual({ centimos: 6000, fecha: '2026-06-20', origen: 'albaran' })
    expect(r.has('9001-04-01')).toBe(false)
    expect(r.get('9001-05-01')?.centimos).toBe(5000)
    expect(r.has('9001-06-01')).toBe(false)
  })

  it('el mismo día, manda el albarán; dos albaranes del mismo día se suman', () => {
    const d = { hoy: HOY_MAPA,
      albaranes: [{ plan_id: '9001-09-01', fecha: '2026-05-05', importe: 10 }, { plan_id: '9001-09-01', fecha: '2026-05-05', importe: '5.50' }],
      trabajos: [{ id: 1, plan_id: '9001-09-01', abierto_en: '2026-05-05T08:00:00Z' }],
      lineas: [{ trabajo_id: 1, cantidad_centesimas: 100, pvp_centimos: 9999 }] }
    expect(ultimoImportePorPlan(d).get('9001-09-01')).toEqual({ centimos: 1550, fecha: '2026-05-05', origen: 'albaran' })
  })

  it('anualizar: importe × 12 / periodicidad; sin periodicidad, null', () => {
    expect(anualizar(6000, 6)).toBe(12000)
    expect(anualizar(12000, 12)).toBe(12000)
    expect(anualizar(1000, 3)).toBe(4000)
    expect(anualizar(1000, 24)).toBe(500)
    expect(anualizar(1000, null)).toBeNull()
    expect(anualizar(1000, 0)).toBeNull()
  })

  it('equipos: identificados de alta en el plan o, si es mayor, la cantidad prevista', () => {
    const e = equiposPorPlan(datosMapaFicticios())
    expect(Object.fromEntries(e)).toEqual({ '9001-01-01': 2, '9001-02-01': 5, '9001-03-01': 3, '9001-04-01': 0, '9001-05-01': 0, '9001-06-01': 1 })
  })

  it('cumplido del año: solo con lo que da la vista (vencimiento y último servicio)', () => {
    const p = datosMapaFicticios().planes
    expect(p.map((x) => cumplimiento(x, HOY_MAPA))).toEqual(['cumplido', 'pendiente', 'pendiente', 'cumplido', null, 'pendiente', 'pendiente'])
  })

  it('cifras de toda la cartera', () => {
    const c = calcularCartera(datosMapaFicticios())
    expect(c.anio).toBe(2026)
    expect(c.total).toEqual({
      clientes: 3, centros: 6, planes: 6, equipos: 11, facturacion: 32000, sinImporte: 3, zonas: 4,
      cumplidos: 2, pendientesAnio: 3, vencidos: 3, proximos: 2, p1: 2,
    })
    expect(porcentajeCumplido(c.total)).toBe(40)
    expect(c.centrosSinProvincia).toBe(1)
  })

  it('por provincia (del código postal) y por comunidad', () => {
    const c = calcularCartera(datosMapaFicticios())
    expect([...c.porProvincia.keys()]).toEqual(['01', '20', '28', '48'])
    expect(c.porProvincia.get('48')!.resumen).toMatchObject({ clientes: 1, centros: 2, planes: 2, equipos: 7, facturacion: 20000, vencidos: 2, cumplidos: 1, pendientesAnio: 1, zonas: 2 })
    expect(c.porProvincia.get('48')!.zonas).toEqual([
      { codigo: '48.01', nombre: 'Sector ficticio uno', centros: [{ id: 1, nombre: 'Centro ficticio 01', cliente: 'Cliente ficticio A' }] },
      { codigo: '48.02', nombre: 'Sector ficticio dos', centros: [{ id: 2, nombre: 'Centro ficticio 02', cliente: 'Cliente ficticio A' }] },
    ])
    expect(porcentajeCumplido(c.porProvincia.get('20')!.resumen)).toBe(0)
    expect(porcentajeCumplido(c.porProvincia.get('01')!.resumen)).toBe(100)
    expect(porcentajeCumplido(c.porProvincia.get('28')!.resumen)).toBeNull()
    expect([...c.porComunidad.keys()]).toEqual(['13', '16'])
    expect(c.porComunidad.get('16')!.resumen).toMatchObject({ clientes: 3, centros: 4, planes: 4, facturacion: 32000, cumplidos: 2, pendientesAnio: 2, zonas: 4 })
  })

  it('métrica en el mapa: valor, texto, tramos y color', () => {
    const c = calcularCartera(datosMapaFicticios())
    const r48 = c.porProvincia.get('48')!.resumen
    expect(valorMetrica(r48, 'centros')).toBe(2)
    expect(valorMetrica(r48, 'facturacion')).toBe(20000)
    expect(valorMetrica(r48, 'cumplido')).toBe(50)
    expect(textoMetrica(20000, 'facturacion').replace(/\s/g, ' ')).toBe('200 €')
    expect(textoMetrica(50, 'cumplido')).toBe('50 %')
    expect(textoMetrica(null, 'cumplido')).toBe('—')
    const t = tramos([2, 1, 1, 1], 'centros')
    expect(t).toHaveLength(5)
    expect(t.at(-1)!.hasta).toBe(2)
    expect(colorDe(2, 'centros', t)).toBe(ESCALA[4])
    expect(colorDe(0.3, 'centros', t)).toBe(ESCALA[0])
    expect(colorDe(0, 'centros', t)).toBe(SIN_DATOS)
    expect(colorDe(null, 'cumplido', tramos([null], 'cumplido'))).toBe(SIN_DATOS)
    expect(colorDe(0, 'cumplido', tramos([0], 'cumplido'))).toBe(ESCALA[0])     // 0 % es un dato: no es «sin datos»
    expect(tramos([0, 0], 'vencidos')).toEqual([])
  })
})
