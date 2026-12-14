import { describe, expect, it } from 'vitest'
import { SIN_FILTROS, SIN_PRIORIDAD, SIN_ZONA, TEXTO_SIN_PLAN, compararPlan, esProvincia, fechaCorta, filtrar, opciones, ordenDeParam, ordenar, unir, zonaNivel1, zonaNivel2, type FilaVista } from './vencimientos'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const filas = unir(VISTA, CENTROS, ZONAS)
const ids = (xs: { plan_id: string }[]) => xs.map((x) => x.plan_id)

describe('vencimientos', () => {
  it('une la vista con nombres y zona de nivel 2 sin tocar estado, prioridad ni días', () => {
    const x = filas.find((f) => f.plan_id === '9001-01-01')!
    expect(x).toMatchObject({ cliente: 'Cliente ficticio', centro: 'Centro ficticio 01', zona: '48.01',
      zonaNombre: 'Zona ficticia uno', estado: 'PRÓXIMO', prioridad: 'P2', dias: 13 })
  })
  it('zona de nivel 2', () => {
    expect(zonaNivel2('48.01.02')).toBe('48.01')
    expect(zonaNivel2('48.01')).toBe('48.01')
    expect(zonaNivel2('31')).toBe('31')
    expect(zonaNivel2(null)).toBe('')
  })
  it('orden: prioridad (P1 primero, sin prioridad al final) y después días', () => {
    expect(ids(ordenar(filas))).toEqual(['9001-01-02', '9001-03-01', '9001-01-01', '9001-03-02', '9001-02-02', '9001-02-01'])
  })
  describe('ordenar por vencimiento o por zona de nivel 2 (#159)', () => {
    // Además de las seis filas: un empate de fecha en 48.01 y un centro con solo provincia (sin nivel 2).
    const extra = unir([
      { ...VISTA[0], plan_id: '9001-04-01', centro_id: 4, vencimiento: '2026-12-15', prioridad: 'P3' },
      { ...VISTA[0], plan_id: '9001-05-01', centro_id: 5, vencimiento: '2026-10-01', prioridad: 'P1' },
    ], [
      { id: 4, nombre: 'Centro ficticio 04', poblacion: 'Municipio A', zona_codigo: '48.01', clientes: { nombre: 'Cliente ficticio' } },
      { id: 5, nombre: 'Centro ficticio 05', poblacion: 'Municipio A', zona_codigo: '48', clientes: { nombre: 'Cliente ficticio' } },
    ], ZONAS)
    const todas = [...extra, ...filas]

    it('vencimiento: el más antiguo primero sin mirar la prioridad; empate por plan; sin fecha al final', () => {
      expect(ids(ordenar(todas, 'vencimiento'))).toEqual(
        ['9001-01-02', '9001-05-01', '9001-03-01', '9001-03-02', '9001-01-01', '9001-04-01', '9001-02-02', '9001-02-01'])
    })
    it('zona: NN.NN ascendente (la subzona 48.01.02 cuenta como 48.01), vencimiento dentro, sin zona de nivel 2 al final', () => {
      expect(ids(ordenar(todas, 'zona'))).toEqual(
        ['9001-01-02', '9001-01-01', '9001-04-01', '9001-02-02', '9001-02-01', '9001-05-01', '9001-03-01', '9001-03-02'])
    })
    it('el resultado no depende del orden de llegada (desempate estable por plan)', () => {
      for (const o of ['prioridad', 'vencimiento', 'zona'] as const)
        expect(ids(ordenar([...todas].reverse(), o))).toEqual(ids(ordenar(todas, o)))
    })
    it('sin orden o con uno desconocido en la dirección: por prioridad, como siempre', () => {
      expect(ordenDeParam(null)).toBe('prioridad')
      expect(ordenDeParam('otro')).toBe('prioridad')
      expect(ordenDeParam('zona')).toBe('zona')
      expect(ids(ordenar(filas))).toEqual(ids(ordenar(filas, 'prioridad')))
    })
  })
  it('filtra por estado, prioridad (también «sin») y zona (también «sin»)', () => {
    expect(ids(filtrar(filas, { ...SIN_FILTROS, estado: ['VENCIDO'] }))).toEqual(['9001-01-02', '9001-03-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: ['P1'] }))).toEqual(['9001-01-02', '9001-03-01'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: [SIN_PRIORIDAD] }))).toEqual(['9001-02-01', '9001-02-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, zona: ['48.01'] }))).toEqual(['9001-01-01', '9001-01-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, zona: [SIN_ZONA] }))).toEqual(['9001-03-01', '9001-03-02'])
  })
  it('filtros combinados y búsqueda sin acentos', () => {
    expect(ids(filtrar(filas, { ...SIN_FILTROS, estado: ['VENCIDO'], zona: ['48.01'] }))).toEqual(['9001-01-02'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, texto: 'municipio n' }))).toEqual(['9001-03-01', '9001-03-02'])
    // Varios valores a la vez: cualquiera de ellos (dentro de un filtro) y todos los filtros a la vez.
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: ['P1', 'P2'] }))).toEqual(['9001-01-01', '9001-01-02', '9001-03-01'])
    expect(ids(filtrar(filas, { ...SIN_FILTROS, prioridad: ['P1', SIN_PRIORIDAD], zona: ['48.01', SIN_ZONA] }))).toEqual(['9001-01-02', '9001-03-01'])
  })
  it('opciones de los filtros salen de los datos', () => {
    const o = opciones(filas)
    expect(o.prioridades).toEqual(['P1', 'P2', 'P3'])
    expect(o.hayPrioridadVacia).toBe(true)
    expect(o.zonas.map((z) => z.codigo)).toEqual(['48.01', '48.02'])
    expect(o.hayZonaVacia).toBe(true)
  })
  it('fecha dd/mm/aaaa sin desfase horario', () => {
    expect(fechaCorta('2026-12-01')).toBe('01/12/2026')
    expect(fechaCorta(null)).toBe('—')
  })

  describe('filtro por provincia (nivel 1) o por zona (nivel 2) · árbol ficticio 99 (#110)', () => {
    const v = (plan_id: string, centro_id: number): FilaVista => ({ plan_id, centro_id, situacion: 'ACTIVO', reclama: false,
      vencimiento: '2027-01-01', dias: 30, estado: 'AL DÍA', prioridad: null, ultimo_servicio_vigente: '2026-01-01' })
    const centro = (id: number, zona_codigo: string | null) =>
      ({ id, nombre: `Centro ficticio ${id}`, poblacion: 'Municipio ficticio', zona_codigo, clientes: { nombre: 'Cliente ficticio' } })
    const arbol = [
      { codigo: '98', nombre: 'Otra provincia ficticia' }, { codigo: '98.01', nombre: 'Sector ficticio A' },
      { codigo: '99', nombre: 'Provincia ficticia' }, { codigo: '99.01', nombre: 'Sector ficticio uno' },
      { codigo: '99.01.01', nombre: 'Zona ficticia' }, { codigo: '99.02', nombre: 'Sector ficticio dos' },
    ]
    const filas99 = unir(
      [v('9001-01-01', 1), v('9001-02-01', 2), v('9001-03-01', 3), v('9001-04-01', 4), v('9001-05-01', 5)],
      [centro(1, '99.01.01'), centro(2, '99.02'), centro(3, '99'), centro(4, '98.01'), centro(5, null)], arbol)
    const planes = (zona: string) => ids(filtrar(filas99, { ...SIN_FILTROS, zona: [zona] }))

    it('provincia y zona de nivel 2 a partir de cualquier nivel', () => {
      expect(zonaNivel1('99.01.01')).toBe('99')
      expect(zonaNivel1('99')).toBe('99')
      expect(zonaNivel1(null)).toBe('')
      expect(esProvincia('99')).toBe(true)
      expect(esProvincia('99.01')).toBe(false)
      expect(filas99[0]).toMatchObject({ zona: '99.01', zonaNombre: 'Sector ficticio uno', provincia: '99', provinciaNombre: 'Provincia ficticia' })
    })
    it('elegir la provincia filtra todas sus zonas (también un centro con solo el nivel 1)', () => {
      expect(planes('99')).toEqual(['9001-01-01', '9001-02-01', '9001-03-01'])
      expect(planes('98')).toEqual(['9001-04-01'])
    })
    it('elegir una zona de nivel 2 filtra solo esa', () => {
      expect(planes('99.01')).toEqual(['9001-01-01'])
      expect(planes('99.02')).toEqual(['9001-02-01'])
    })
    it('«Sin zona» se mantiene', () => {
      expect(planes(SIN_ZONA)).toEqual(['9001-05-01'])
    })
    it('opciones agrupadas: cada provincia con sus zonas de nivel 2, en orden', () => {
      expect(opciones(filas99).provincias).toEqual([
        { codigo: '98', nombre: 'Otra provincia ficticia', zonas: [{ codigo: '98.01', nombre: 'Sector ficticio A' }] },
        { codigo: '99', nombre: 'Provincia ficticia', zonas: [
          { codigo: '99.01', nombre: 'Sector ficticio uno' }, { codigo: '99.02', nombre: 'Sector ficticio dos' }] },
      ])
      expect(opciones(filas99).hayZonaVacia).toBe(true)
    })
  })
})

describe('sin plan (#403): el listado no se rompe ni inventa nada', () => {
  // La vista de vencimientos da una fila por plan: un trabajo sin plan no llega aquí. Esto es la red por si llegara una fila sin código.
  const sinPlan = { ...filas[0], plan_id: null as unknown as string, vencimiento: null, dias: null, prioridad: null, estado: '—' }
  const todas = [sinPlan, ...filas]

  it('compararPlan: orden de siempre entre planes; lo que no tiene plan, al final; no lanza', () => {
    expect(['9001-02-01', null, '9001-01-01', undefined, ''].sort(compararPlan)).toEqual(['9001-01-01', '9001-02-01', null, '', undefined])
    expect(compararPlan('9001-01-01', '9001-01-01')).toBe(0)
    expect(compararPlan(null, undefined)).toBe(0)
    expect(TEXTO_SIN_PLAN).toBe('Sin plan de mantenimiento')
  })

  it.each(['prioridad', 'vencimiento', 'zona'] as const)('ordenar por %s: los planes en su orden de siempre y la fila sin plan no lo altera', (o) => {
    const conPlan = ordenar(filas, o).map((f) => f.plan_id)
    const r = ordenar(todas, o)
    expect(r).toHaveLength(todas.length)
    expect(r.filter((f) => f.plan_id).map((f) => f.plan_id)).toEqual(conPlan)   // sin regresión
  })

  it('buscar: una fila sin plan no coincide con «null» ni «undefined», y se sigue encontrando por su cliente', () => {
    expect(filtrar(todas, { ...SIN_FILTROS, texto: 'null' })).toEqual([])
    expect(filtrar(todas, { ...SIN_FILTROS, texto: 'undefined' })).toEqual([])
    expect(filtrar(todas, { ...SIN_FILTROS, texto: sinPlan.cliente })).toContain(sinPlan)
  })

  it('no cuenta como vencida ni como al día: sin prioridad y con el estado que traiga, nunca uno inventado', () => {
    expect(filtrar(todas, { ...SIN_FILTROS, prioridad: ['P1', 'P2', 'P3', 'P4'] })).not.toContain(sinPlan)
    expect(filtrar(todas, { ...SIN_FILTROS, estado: ['VENCIDO', 'AL DÍA', 'PRÓXIMO'] })).not.toContain(sinPlan)
    expect(filtrar(todas, { ...SIN_FILTROS, prioridad: [SIN_PRIORIDAD] })).toContain(sinPlan)
  })

  it('unir: sin código de plan no se le asigna el tipo de SAT de ningún plan', () => {
    const vista = [{ ...VISTA[0], plan_id: null as unknown as string }]
    const r = unir(vista, CENTROS, ZONAS, new Map([[VISTA[0].plan_id, 'RUTA_TALLER']]))
    expect(r[0].modalidad_sat).toBeNull()
  })
})
