// F3 · ordenar paradas (#297). Solo datos ficticios.
import { describe, expect, it, vi } from 'vitest'
import { AlmacenMemoria } from './cola/almacen'
import { enviarPendientes, type EnviarRpc } from './cola/envio'
import type { Anotacion } from './cola/tipos'
import { colocar, fijadasEnMovil, igual, mover, ordenParaOrdenar, ordenVisto, paradasConOrdenPendiente, textoOrdenRechazado } from './reordenar'
import type { Parada, Ruta } from './ruta'

const YO = 'usuario-tecnico'
const par = (id: number, orden: number, o: Partial<Parada> = {}): Parada => ({
  id, salida_id: 5, orden, plan_id: `9001-0${id % 10}-01`, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE', cita_hora: null, notas: null,
  cliente: `Cliente 9001`, centro: `Centro ${id}`, direccion: 'Calle de Prueba', telefono: null, telefono_movil: null, contacto: null, equipos: null, ...o })
const ruta = (extra: Partial<Ruta> = {}): Ruta => ({
  fecha: '2026-12-02', salidas: [{ id: 5, estado: 'EN_CURSO', notas: null }],
  paradas: [par(51, 1, { trabajo_id: 21 }), par(52, 2, { accion: 'ENTREGA', trabajo_id: 11 }), par(53, 3, { confirmacion: 'APLAZADA' }), par(54, 4), par(55, 5)],
  leida_en: '2026-12-02T08:00:00.000Z', movibles: { 5: [51, 52, 54, 55] }, ...extra })
let n = 0
const anot = (operacion: Anotacion['operacion'], args: Record<string, unknown>, o: Partial<Anotacion> = {}): Anotacion => {
  n++
  return { clave: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, operacion, args, hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: YO,
    descripcion: `Anotación ${n}`, orden: n, estado: 'PENDIENTE', intentos: 0, ...o }
}
const REORDEN = (nuevo: number[], antes = [51, 52, 54, 55], o: Partial<Anotacion> = {}) => anot('salida_reordenar', { salida_id: 5, antes, nuevo }, o)

describe('mover e igual', () => {
  it('sube y baja un puesto; en los extremos no hace nada', () => {
    expect(mover([1, 2, 3], 2, -1)).toEqual([2, 1, 3])
    expect(mover([1, 2, 3], 2, 1)).toEqual([1, 3, 2])
    expect(mover([1, 2, 3], 1, -1)).toEqual([1, 2, 3])
    expect(mover([1, 2, 3], 3, 1)).toEqual([1, 2, 3])
    expect(mover([1, 2, 3], 9, 1)).toEqual([1, 2, 3])
    expect(igual([1, 2], [1, 2])).toBe(true)
    expect(igual([1, 2], [2, 1])).toBe(false)
  })
})

describe('colocar', () => {
  it('las movibles ocupan los mismos puestos que tenían y lo demás no se mueve', () => {
    const ps = [par(51, 1), par(52, 2), par(53, 3, { confirmacion: 'APLAZADA' }), par(54, 4), par(55, 5)]
    expect(colocar(ps, [51, 52, 54, 55], [55, 54, 52, 51]).map((p) => p.id)).toEqual([55, 54, 53, 52, 51])
    expect(colocar(ps, [52, 55], [55, 52]).map((p) => p.id)).toEqual([51, 55, 53, 54, 52])
  })
})

describe('fijadasEnMovil: lo que la cola enviará antes y deja la parada fija', () => {
  const r = ruta()
  it('posponer sin enviar y operaciones que empiezan la parada (por parada_id o por trabajo)', () => {
    expect([...fijadasEnMovil(r.paradas, [anot('parada_posponer', { parada_id: 54, motivo: 'OTRO' })], r.leida_en)]).toEqual([54])
    expect([...fijadasEnMovil(r.paradas, [anot('trabajo_recoger', { trabajo_id: 21, fecha: r.fecha, parada_id: 51 })], r.leida_en)]).toEqual([51])
    expect([...fijadasEnMovil(r.paradas, [anot('trabajo_registrar_resultado', { trabajo_id: 11, fecha: r.fecha })], r.leida_en)]).toEqual([52])
  })
  it('no cuentan las rechazadas, las ya reflejadas en la ruta leída ni las operaciones que no empiezan nada', () => {
    const lista = [
      anot('parada_posponer', { parada_id: 54 }, { estado: 'RECHAZADA' }),
      anot('trabajo_recoger', { trabajo_id: 21, parada_id: 51 }, { estado: 'REGISTRADA', enviada_en: '2026-12-02T07:00:00.000Z' }),
      anot('trabajo_recoger', { trabajo_id: 21, parada_id: 51 }, { estado: 'CONFLICTO', enviada_en: '2026-12-02T09:30:00.000Z' }),
      anot('salida_reordenar', { salida_id: 5, antes: [], nuevo: [] }),
    ]
    expect(fijadasEnMovil(r.paradas, lista, r.leida_en).size).toBe(0)
  })
  it('una enviada DESPUÉS de leer la ruta sí cuenta (la ruta leída aún no la refleja)', () => {
    const a = anot('parada_posponer', { parada_id: 55 }, { estado: 'REGISTRADA', enviada_en: '2026-12-02T09:30:00.000Z' })
    expect([...fijadasEnMovil(r.paradas, [a], r.leida_en)]).toEqual([55])
  })
})

describe('ordenVisto y ordenParaOrdenar', () => {
  it('sin movibles (base antigua, sin conexión al leer) no se ofrece ordenar', () => {
    expect(ordenVisto(ruta({ movibles: undefined }), 5, [])).toBeNull()
    expect(ordenParaOrdenar(ruta({ movibles: undefined }), 5, [])).toBeNull()
  })
  it('lo leído, sin cambios', () => expect(ordenParaOrdenar(ruta(), 5, [])).toEqual([51, 52, 54, 55]))
  it('un orden pendiente se ve aplicado, y el siguiente «antes» es ese orden', () => {
    const a = [REORDEN([52, 51, 54, 55])]
    expect(ordenVisto(ruta(), 5, a)).toEqual([52, 51, 54, 55])
    expect(ordenParaOrdenar(ruta(), 5, a)).toEqual([52, 51, 54, 55])
  })
  it('dos órdenes pendientes se aplican en el orden de envío', () => {
    const a = [REORDEN([55, 54, 52, 51], undefined, { orden: 2 }), REORDEN([52, 51, 54, 55], undefined, { orden: 1 })]
    expect(ordenVisto(ruta(), 5, a)).toEqual([55, 54, 52, 51])
  })
  it('descuenta lo que el móvil ya empezó o pospuso: así «antes» coincide con lo que verá el servidor', () => {
    const a = [anot('parada_posponer', { parada_id: 54 }), anot('trabajo_recoger', { trabajo_id: 21, parada_id: 51 })]
    expect(ordenParaOrdenar(ruta(), 5, a)).toEqual([52, 55])
  })
  it('un orden rechazado o ya reflejado en la ruta leída no se aplica otra vez', () => {
    expect(ordenVisto(ruta(), 5, [REORDEN([52, 51, 54, 55], undefined, { estado: 'RECHAZADA' })])).toEqual([51, 52, 54, 55])
    expect(ordenVisto(ruta(), 5, [REORDEN([52, 51, 54, 55], undefined, { estado: 'REGISTRADA', enviada_en: '2026-12-02T07:00:00.000Z' })])).toEqual([51, 52, 54, 55])
  })
  it('otra salida no se mezcla', () => {
    const otra = anot('salida_reordenar', { salida_id: 9, antes: [1, 2], nuevo: [2, 1] })
    expect(ordenVisto(ruta(), 5, [otra])).toEqual([51, 52, 54, 55])
  })
})

describe('paradasConOrdenPendiente', () => {
  it('muestra el orden pendiente respetando los puestos de la aplazada', () => {
    const v = paradasConOrdenPendiente(ruta(), [REORDEN([55, 54, 52, 51])])
    expect(v.map((p) => p.id)).toEqual([55, 54, 53, 52, 51])
  })
  it('sin orden pendiente deja la ruta como está', () => {
    expect(paradasConOrdenPendiente(ruta(), []).map((p) => p.id)).toEqual([51, 52, 53, 54, 55])
  })
})

describe('F3 · una parada empezada no se mueve en pantalla aunque el orden anotado no la nombre (P2 de R-039)', () => {
  // El técnico ordenó [51, 54, 55] (la 52 ya estaba empezada en el móvil) y luego sin red la sigue gestionando.
  const empezada = anot('trabajo_registrar_resultado', { trabajo_id: 11, fecha: '2026-12-02' })
  const orden = REORDEN([55, 54, 51], [51, 54, 55])
  it('ordenVisto deja la empezada en su puesto y las otras ocupan los suyos', () => {
    expect(ordenVisto(ruta(), 5, [orden, empezada])).toEqual([55, 52, 54, 51])
  })
  it('la lista que se ve mantiene la empezada en su sitio y la aplazada también', () => {
    expect(paradasConOrdenPendiente(ruta(), [orden, empezada]).map((p) => p.id)).toEqual([55, 52, 53, 54, 51])
  })
  it('un «nuevo» con ids desconocidos o repetidos no desordena nada', () => {
    expect(ordenVisto(ruta(), 5, [REORDEN([54, 99, 54, 51], [51, 54])])).toEqual([54, 52, 51, 55])
  })
})

describe('F3 · colocar da a cada parada el `orden` del puesto que ocupa (P1-1 de R-039)', () => {
  it('quien ordena por `orden` ve el mismo orden que la lista; lo no movible conserva el suyo', () => {
    const ps = [par(51, 1), par(52, 2), par(53, 3, { confirmacion: 'APLAZADA' }), par(54, 4)]
    const v = colocar(ps, [51, 52, 54], [54, 52, 51])
    expect(v.map((p) => [p.id, p.orden])).toEqual([[54, 1], [52, 2], [53, 3], [51, 4]])
    expect([...v].sort((a, b) => a.orden - b.orden).map((p) => p.id)).toEqual([54, 52, 53, 51])
  })
  it('no toca los objetos de entrada', () => {
    const ps = [par(51, 1), par(52, 2)]
    colocar(ps, [51, 52], [52, 51])
    expect(ps.map((p) => p.orden)).toEqual([1, 2])
  })
})

describe('textoOrdenRechazado', () => {
  it('«La ruta ha cambiado» tiene su texto; otros motivos se dicen tal cual', () => {
    expect(textoOrdenRechazado('La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar')).toMatch(/la ruta había cambiado/)
    expect(textoOrdenRechazado('Solo se reordena una salida en curso.')).toContain('Solo se reordena una salida en curso')
  })
})

describe('envío de salida_reordenar por la cola', () => {
  const aplicada = { data: { estado: 'APLICADA', resultado: 5, conflicto_id: null }, error: null, status: 200 }
  const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
  it('sin red queda pendiente y se reintenta con la MISMA clave y los mismos «antes» y «nuevo»', async () => {
    const al = new AlmacenMemoria()
    const a = REORDEN([52, 51, 54, 55])
    await al.guardar(a)
    const enviar = vi.fn<EnviarRpc>().mockResolvedValueOnce(sinRed).mockResolvedValueOnce(aplicada)
    expect(await enviarPendientes(al, enviar, YO)).toMatchObject({ enviadas: 0, pendientes: 1, parada: 'SIN_RED' })
    expect((await al.todas())[0]).toMatchObject({ estado: 'PENDIENTE', intentos: 1 })
    expect(await enviarPendientes(al, enviar, YO)).toMatchObject({ enviadas: 1, pendientes: 0 })
    expect((await al.todas())[0]).toMatchObject({ estado: 'REGISTRADA', clave: a.clave })
    expect(enviar).toHaveBeenCalledTimes(2)
    for (const llamada of enviar.mock.calls) expect(llamada[0]).toMatchObject({ clave: a.clave, operacion: 'salida_reordenar', args: { salida_id: 5, antes: [51, 52, 54, 55], nuevo: [52, 51, 54, 55] } })
  })
  it('«La ruta ha cambiado»: queda RECHAZADA con el motivo, no se reintenta y no se borra', async () => {
    const al = new AlmacenMemoria()
    await al.guardar(REORDEN([52, 51, 54, 55]))
    const motivo = 'La ruta ha cambiado desde que la abriste: actualízala y vuelve a ordenar'
    const enviar = vi.fn<EnviarRpc>(async () => ({ data: null, error: { message: motivo, code: 'P0001' }, status: 400 }))
    await enviarPendientes(al, enviar, YO)
    await enviarPendientes(al, enviar, YO)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect((await al.todas())[0]).toMatchObject({ estado: 'RECHAZADA', ultimo_error: motivo })
  })
})
