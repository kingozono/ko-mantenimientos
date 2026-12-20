// #545 · Lectura del fichero de Líder. Solo datos ficticios (códigos 9001-…).
import { describe, expect, it } from 'vitest'
import { aCentimos, aPorcentaje, aSiNo, convertirFilas, leerTabla, reconocerColumnas } from './articulos'

describe('#545 · importar artículos: formatos', () => {
  it('precios en céntimos, con coma, punto y miles', () => {
    expect(aCentimos('12,50')).toBe(1250)
    expect(aCentimos('12.5')).toBe(1250)
    expect(aCentimos('1.234,56')).toBe(123456)
    expect(aCentimos('1,234.56')).toBe(123456)
    expect(aCentimos('1.234')).toBe(123400)
    expect(aCentimos('12 €')).toBe(1200)
    expect(aCentimos('')).toBeNull()
    expect(aCentimos('doce')).toBeNaN()
  })
  it('IVA y sí/no', () => {
    expect(aPorcentaje('21')).toBe(21)
    expect(aPorcentaje('10,00 %')).toBe(10)
    expect(aPorcentaje('121')).toBeNaN()
    expect(aSiNo('Sí')).toBe(true)
    expect(aSiNo('N')).toBe(false)
    expect(aSiNo('')).toBeNull()
  })
})

describe('#545 · importar artículos: el fichero', () => {
  it('lee lo pegado de Excel (tabuladores) y conserva los ceros a la izquierda', () => {
    const t = leerTabla('Código\tDescripción\tPVP\n09001001\tLámpara ficticia\t12,50\n')
    expect(t).toEqual([['Código', 'Descripción', 'PVP'], ['09001001', 'Lámpara ficticia', '12,50']])
  })
  it('lee CSV con punto y coma y comillas', () => {
    expect(leerTabla('codigo;descripcion\n"09001002";"Filtro; ficticio ""A"""')).toEqual([['codigo', 'descripcion'], ['09001002', 'Filtro; ficticio "A"']])
  })
  it('reconoce las columnas por su nombre, sin importar tildes ni mayúsculas', () => {
    const c = reconocerColumnas(['Referencia', 'DESCRIPCIÓN', 'Precio de venta', '% IVA', '¿Es de servicio?', 'Vigente', 'Familia', 'Unidad'])
    expect(c).toEqual({ codigo: 0, descripcion: 1, pvp: 2, iva: 3, servicio: 4, vigente: 5, familia_codigo: 6, unidad: 7 })
  })
  it('reconoce los rótulos de Líder y no confunde el precio de compra ni las tarifas 2 a 9 con el de venta', () => {
    const c = reconocerColumnas(['Código de Artículo', 'Descripción', 'Precio de Compra', 'Precio de Venta', 'Precio de Venta 2', 'Porcentaje de IVA',
      'Código de la Familia', 'Nombre de la Familia', 'Servicio Técnico'])
    expect(c).toEqual({ codigo: 0, descripcion: 1, pvp: 3, iva: 5, familia_codigo: 6, familia_nombre: 7, servicio: 8 })
  })
  it('convierte las filas y señala cada problema con su número de fila', () => {
    const datos = leerTabla([
      'Código\tDescripción\tPVP\t¿Es de servicio?\tVigente',
      '09001001\tLámpara ficticia\t12,50\tNo\tSí',
      '09001003\tHora ficticia\t30\tSí\t',
      '\t\t\t\t',
      '09001004\t\t1\t\t',
      '09001001\tRepetida\t1\t\t',
      '09001005\tMal precio\tdoce\t\t',
      '09001006\tMal vigente\t1\t\tquizá',
    ].join('\n'))
    const r = convertirFilas(datos.slice(1), reconocerColumnas(datos[0]))
    expect(r.filas).toEqual([
      { codigo: '09001001', descripcion: 'Lámpara ficticia', pvp_centimos: 1250, es_servicio: false, vigente: true },
      // Celda vacía de «Vigente»: no se manda, el dato guardado se conserva.
      { codigo: '09001003', descripcion: 'Hora ficticia', pvp_centimos: 3000, es_servicio: true },
    ])
    expect(r.errores).toEqual([
      'Fila 5: el artículo 09001004 no tiene descripción',
      'Fila 6: el código 09001001 ya venía en la fila 2',
      'Fila 7: el precio de 09001005 no se entiende («doce»)',
      'Fila 8: «vigente» de 09001006 no se entiende («quizá»)',
    ])
    expect(r.columnas).toEqual(['codigo', 'descripcion', 'pvp', 'servicio', 'vigente'])
  })
  it('una columna que no viene no se manda: el dato guardado se conserva (P1 del dictamen)', () => {
    const r = convertirFilas([['09001001', 'X']], { codigo: 0, descripcion: 1 })
    expect(r.filas[0]).toEqual({ codigo: '09001001', descripcion: 'X' })
    expect('vigente' in r.filas[0]).toBe(false)
    expect('es_servicio' in r.filas[0]).toBe(false)
  })
})
