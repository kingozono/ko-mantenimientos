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
  it('convierte las filas y señala cada problema con su número de fila', () => {
    const datos = leerTabla([
      'Código\tDescripción\tPVP\t¿Es de servicio?\tVigente',
      '09001001\tLámpara ficticia\t12,50\tNo\tSí',
      '09001003\tHora ficticia\t30\tSí\t',
      '\t\t\t\t',
      '09001004\t\t1\t\t',
      '09001001\tRepetida\t1\t\t',
      '09001005\tMal precio\tdoce\t\t',
    ].join('\n'))
    const r = convertirFilas(datos.slice(1), reconocerColumnas(datos[0]))
    expect(r.filas).toEqual([
      { codigo: '09001001', descripcion: 'Lámpara ficticia', pvp_centimos: 1250, iva_porcentaje: null, es_servicio: false, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null },
      { codigo: '09001003', descripcion: 'Hora ficticia', pvp_centimos: 3000, iva_porcentaje: null, es_servicio: true, vigente: true, familia_codigo: null, familia_nombre: null, unidad: null },
    ])
    expect(r.errores).toEqual([
      'Fila 5: el artículo 09001004 no tiene descripción',
      'Fila 6: el código 09001001 ya venía en la fila 2',
      'Fila 7: el precio de 09001005 no se entiende («doce»)',
    ])
  })
  it('si el fichero no trae la columna de servicio, no se inventa', () => {
    const r = convertirFilas([['09001001', 'X']], { codigo: 0, descripcion: 1 })
    expect(r.filas[0].es_servicio).toBeNull()
    expect(r.filas[0].vigente).toBe(true)
  })
})
