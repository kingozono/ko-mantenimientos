import { describe, expect, it } from 'vitest'
import { desdeCuando, diasParado, filtrarEquipos, filtrarTrabajos, leerEquipos, leerTrabajosAbiertos, leerTrabajosCerrados, ordenarEquipos, type FilaEquipo, type TrabajoAbierto } from './paneles'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'

const base = { situacion: 'TERMINADO' as const, terminado_en: '2026-12-04', situacion_desde: '2026-12-06T10:00:00+01:00', dias_en_situacion: 0 }

describe('desdeCuando', () => {
  it('terminado: cuenta desde la fecha en que se terminó, no desde la última edición', () => {
    expect(desdeCuando(base, '2026-12-06')).toEqual({ dias: 2, fecha: '2026-12-04' })
  })
  it('terminado hoy: 0 días', () => {
    expect(desdeCuando({ ...base, terminado_en: '2026-12-06' }, '2026-12-06')).toEqual({ dias: 0, fecha: '2026-12-06' })
  })
  it('terminado_en con hora: se pasa a la fecha de España', () => {
    expect(desdeCuando({ ...base, terminado_en: '2026-12-03T23:30:00Z' }, '2026-12-06')).toEqual({ dias: 2, fecha: '2026-12-04' })
  })
  it('no terminado: cuenta desde la situación', () => {
    expect(desdeCuando({ ...base, situacion: 'EN_TALLER', terminado_en: null, situacion_desde: '2026-12-05T09:00:00+01:00' }, '2026-12-06')).toEqual({ dias: 1, fecha: '2026-12-05' })
  })
  it('sin fechas: usa los días de la vista, sin fecha', () => {
    expect(desdeCuando({ situacion: 'RECOGIDO', terminado_en: null, situacion_desde: null, dias_en_situacion: 3 }, '2026-12-06')).toEqual({ dias: 3, fecha: '' })
    expect(desdeCuando({ situacion: 'RECOGIDO', terminado_en: null, situacion_desde: null, dias_en_situacion: null }, '2026-12-06')).toBeNull()
  })
})

// ----------------------------------------------------------------------------- sin plan (#403, D09). Datos ficticios 9001.
const SIN_FILTRO = { situacion: '', tipo: '', sinTecnico: false, conTrabajo: false, texto: '' }
const equipo = (extra: Partial<FilaEquipo>): FilaEquipo => ({
  fila_id: null, equipo_id: 1, modelo: 'Generador ficticio', numero_serie: 'FIC-1', cantidad: 1, situacion: 'EN_TALLER', situacion_desde: null,
  dias_en_situacion: null, terminado_en: null, entregado_en: null, trabajos_abiertos: 1, trabajo_id: 81, trabajo_visible: true, trabajo_tipo: 'MANTENIMIENTO',
  donde_se_hace: 'TALLER', tecnico_id: null, plan_id: '9001-01-01', centro_id: 1, cliente_codigo: '9001', cliente: 'Cliente ficticio 9001', centro_numero: '01',
  centro: 'Centro ficticio 01', poblacion: 'Municipio ficticio', zona_codigo: '99.01', alcance_vigente: 1, trabajo_terminados: 0, trabajo_pendientes: 1,
  trabajo_pendientes_entrega: 0, vencimiento: '2026-12-20', dias_vencimiento: 6, estado_plan: 'PRÓXIMO', prioridad: 'P2', ...extra } as FilaEquipo)
/** Como lo da la base tras #412: sin plan no hay vencimiento, días, estado ni prioridad. */
const SIN_PLAN = { plan_id: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null }
const identificado = equipo({ ...SIN_PLAN, equipo_id: 950, numero_serie: 'FIC-950', trabajo_id: 95, trabajo_tipo: 'REPARACION', cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 02' })
const porCantidad = equipo({ ...SIN_PLAN, equipo_id: null, fila_id: 951, modelo: null, numero_serie: null, cantidad: 2, trabajo_id: 95, trabajo_tipo: 'REPARACION',
  centro_id: null, cliente_codigo: null, cliente: null, centro_numero: null, centro: null, poblacion: null, zona_codigo: null })

describe('Equipos · filas sin plan', () => {
  const conPlan = [equipo({ equipo_id: 2, plan_id: '9001-02-01' }), equipo({ equipo_id: 1, plan_id: '9001-01-01' })]

  it('ordenarEquipos: no falla; con plan, el orden de siempre; sin plan (sin prioridad), al final de su situación', () => {
    expect(ordenarEquipos(conPlan).map((f) => f.plan_id)).toEqual(['9001-01-01', '9001-02-01'])           // sin regresión
    const r = ordenarEquipos([porCantidad, identificado, ...conPlan])
    expect(r.map((f) => [f.plan_id, f.equipo_id])).toEqual([['9001-01-01', 1], ['9001-02-01', 2], [null, null], [null, 950]])   // entre sí, el desempate de siempre (la fila por cantidad primero)
    // También cuando empatan en todo lo demás (misma prioridad vacía): el caso que antes lanzaba TypeError.
    expect(() => ordenarEquipos([porCantidad, identificado, equipo({ prioridad: null })])).not.toThrow()
  })

  it('ordenarEquipos: sin plan no se cuela delante de un plan con prioridad (no es P1 ni «al día»)', () => {
    const r = ordenarEquipos([identificado, equipo({ equipo_id: 3, prioridad: 'P4', plan_id: '9001-03-01' })])
    expect(r.map((f) => f.plan_id)).toEqual(['9001-03-01', null])
  })

  it('filtrarEquipos: «null» y «undefined» no encuentran nada; se encuentra por cliente, centro o serie; los demás filtros no lo excluyen', () => {
    const todas = [identificado, porCantidad, ...conPlan]
    for (const pc of [false, true]) {
      expect(filtrarEquipos(todas, { ...SIN_FILTRO, texto: 'null' }, pc)).toEqual([])
      expect(filtrarEquipos(todas, { ...SIN_FILTRO, texto: 'undefined' }, pc)).toEqual([])
      expect(filtrarEquipos(todas, { ...SIN_FILTRO, texto: 'ficticio 9002' }, pc)).toEqual([identificado])
    }
    expect(filtrarEquipos(todas, { ...SIN_FILTRO, texto: 'fic-950' })).toEqual([identificado])
    expect(filtrarEquipos(todas, { ...SIN_FILTRO, tipo: 'REPARACION' })).toEqual([identificado, porCantidad])
    expect(filtrarEquipos(todas, { ...SIN_FILTRO, situacion: 'EN_TALLER', conTrabajo: true })).toHaveLength(4)
    expect(filtrarEquipos(todas, { ...SIN_FILTRO, texto: '9001-01-01' })).toEqual([conPlan[1]])              // con plan, igual que antes
  })

  it('leerEquipos: las filas sin plan llegan tal cual (plan, vencimiento, estado y prioridad vacíos: ni ceros ni fechas inventadas)', async () => {
    const t = tablasPaneles()
    t.v_equipos_situacion = [...t.v_equipos_situacion, identificado as unknown as Record<string, unknown>, porCantidad as unknown as Record<string, unknown>]
    const filas = await leerEquipos(clienteFalso({ tablas: t }).cliente)
    const suyas = filas.filter((f) => f.trabajo_id === 95)
    expect(suyas).toHaveLength(2)
    for (const f of suyas) expect([f.plan_id, f.vencimiento, f.dias_vencimiento, f.estado_plan, f.prioridad]).toEqual([null, null, null, null, null])
    expect(filas.filter((f) => f.plan_id === '9001-01-01').length).toBeGreaterThan(0)                        // las de plan siguen ahí
  })
})

describe('Trabajos abiertos · trabajo sin plan', () => {
  const tablas = () => {
    const t = tablasPaneles()
    t.trabajos.push({ id: 95, plan_id: null, tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: null, abierto_en: '2026-12-01T09:00:00Z', planes: null })
    t.v_trabajos_progreso.push({ trabajo_id: 95, estado: 'ABIERTO', alcance_vigente: 2, pendientes: 2, pendientes_entrega: 0 })
    return { ...t, planes: [{ id: '9001-01-01', modalidad_sat: 'RUTA_TALLER' }, { id: '9001-02-01', modalidad_sat: null }] }
  }

  it('leerTrabajosAbiertos: sale con plan vacío, sin cliente ni centro inventados y sin tipo de SAT de otro plan; los demás, igual', async () => {
    const l = await leerTrabajosAbiertos(clienteFalso({ tablas: tablas() }).cliente)
    expect(l.map((x) => x.id)).toEqual([81, 82, 83, 95])
    expect(l.find((x) => x.id === 95)).toMatchObject({ plan_id: null, cliente: '', centro: '', modalidad_sat: null, alcance_vigente: 2, pendientes: 2 })
    expect(l.find((x) => x.id === 81)).toMatchObject({ plan_id: '9001-01-01', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01', modalidad_sat: 'RUTA_TALLER' })
  })

  it('filtrarTrabajos: buscar no falla con un trabajo sin plan ni lo encuentra por «null»; los filtros de siempre lo incluyen', () => {
    const tr = (id: number, extra: Partial<TrabajoAbierto>): TrabajoAbierto => ({ id, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER',
      tecnico_id: null, tecnico: null, abierto_en: '2026-12-01T09:00:00Z', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01',
      alcance_vigente: null, pendientes: null, pendientes_entrega: null, ...extra })
    const l = [tr(81, {}), tr(95, { plan_id: null, tipo: 'REPARACION', cliente: '', centro: '' })]
    const f = { tipo: '', sinTecnico: false, texto: '' }
    expect(filtrarTrabajos(l, { ...f, texto: '9001-01' }).map((x) => x.id)).toEqual([81])
    expect(filtrarTrabajos(l, { ...f, texto: 'null' })).toEqual([])
    expect(filtrarTrabajos(l, { ...f, tipo: 'REPARACION' }).map((x) => x.id)).toEqual([95])
    expect(filtrarTrabajos(l, { ...f, sinTecnico: true }).map((x) => x.id)).toEqual([81, 95])
  })
})

describe('Trabajos cerrados (#E-12)', () => {
  // Tres cerrados en fechas distintas y dos abiertos, para ver que cada lista trae lo suyo.
  const tablas = () => {
    const t = tablasPaneles()
    const cerrado = (id: number, cerrado_en: string) => ({
      id, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO' as const, estado: 'CERRADO', donde_se_hace: 'TALLER' as const,
      tecnico_id: null, abierto_en: '2026-10-01T09:00:00Z', cerrado_en,
      planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } },
    })
    t.trabajos.push(cerrado(70, '2026-12-10T10:00:00Z'), cerrado(71, '2026-12-17T10:00:00Z'), cerrado(72, '2026-12-01T10:00:00Z'))
    t.v_trabajos_progreso.push(
      { trabajo_id: 70, estado: 'CERRADO', alcance_vigente: 1, pendientes: 0, pendientes_entrega: 0 },
      { trabajo_id: 71, estado: 'CERRADO', alcance_vigente: 2, pendientes: 0, pendientes_entrega: 0 },
      { trabajo_id: 72, estado: 'CERRADO', alcance_vigente: 1, pendientes: 0, pendientes_entrega: 0 },
    )
    return t
  }

  it('trae los cerrados, los más recientes primero', async () => {
    const l = await leerTrabajosCerrados(clienteFalso({ tablas: tablas() }).cliente)
    expect(l.map((x) => x.id)).toEqual([71, 70, 72, 84])
    expect(l[0]).toMatchObject({ id: 71, cerrado_en: '2026-12-17T10:00:00Z', cliente: 'Cliente ficticio 9001' })
  })

  it('no trae ninguno de los abiertos', async () => {
    const l = await leerTrabajosCerrados(clienteFalso({ tablas: tablas() }).cliente)
    expect(l.map((x) => x.id)).not.toContain(81)
    expect(l.map((x) => x.id)).not.toContain(82)
  })

  it('respeta el tope: la lista crece sin fin y no se lee entera', async () => {
    const l = await leerTrabajosCerrados(clienteFalso({ tablas: tablas() }).cliente, 2)
    expect(l.map((x) => x.id)).toEqual([71, 70])
  })

  // Dictamen de #526: esta prueba miraba solo que faltara el valor. Lo que tiene que proteger es la
  // POSICIÓN: Postgres pone los nulos delante al ordenar hacia atrás, así que un cerrado sin fecha
  // encabezaba la lista de los más recientes.
  it('un cerrado sin fecha de cierre va al final, no el primero', async () => {
    const t = tablas()
    t.trabajos.push({ id: 73, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO', donde_se_hace: 'TALLER',
      tecnico_id: null, abierto_en: '2026-09-01T09:00:00Z', cerrado_en: null,
      planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } } })
    const l = await leerTrabajosCerrados(clienteFalso({ tablas: t }).cliente)
    const ids = l.map((x) => x.id)
    expect(ids.indexOf(73)).toBe(ids.length - 1)      // el último, no el primero
    expect(ids.slice(0, 3)).toEqual([71, 70, 72])     // los que sí tienen fecha, los más recientes delante
    expect(l[l.length - 1].cerrado_en).toBeUndefined()
  })

  it('la lista de abiertos sigue sin incluir los cerrados', async () => {
    const l = await leerTrabajosAbiertos(clienteFalso({ tablas: tablas() }).cliente)
    expect(l.map((x) => x.id)).toEqual([81, 82, 83])
  })
})

describe('Trabajos (Encargo 2): más de 1000, centro propio y días parado', () => {
  it('lee los abiertos enteros aunque pasen de 1000 (de página en página), con su avance', async () => {
    const t = tablasPaneles()
    for (let i = 0; i < 1205; i++) {
      t.trabajos.push({ id: 2000 + i, plan_id: null, tipo: 'INT', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: null,
        abierto_en: '2026-12-01T09:00:00Z', centro_id: null, planes: null, centros: null })
      t.v_trabajos_progreso.push({ trabajo_id: 2000 + i, estado: 'ABIERTO', alcance_vigente: 1, pendientes: 1, pendientes_entrega: 0 })
    }
    const f = clienteFalso({ tablas: t })
    const l = await leerTrabajosAbiertos(f.cliente)
    expect(l).toHaveLength(1208)
    expect(new Set(l.map((x) => x.id)).size).toBe(1208)
    expect(l.find((x) => x.id === 3204)).toMatchObject({ alcance_vigente: 1, pendientes: 1, cliente: '', centro: '', centro_id: null })
    // Los más antiguos primero, como siempre.
    expect(l.slice(0, 3).map((x) => x.id)).toEqual([81, 82, 83])
  })

  it('un trabajo sin plan toma cliente y centro de su propio centro; uno con plan sigue con los suyos', async () => {
    const t = tablasPaneles()
    t.trabajos.push({ id: 96, plan_id: null, tipo: 'INC', estado: 'ABIERTO', donde_se_hace: 'CENTRO', tecnico_id: null, abierto_en: '2026-12-01T09:00:00Z',
      centro_id: 4, planes: null, centros: { nombre: 'Centro ficticio 04', clientes: { nombre: 'Cliente ficticio 9002' } } })
    const l = await leerTrabajosAbiertos(clienteFalso({ tablas: t }).cliente)
    expect(l.find((x) => x.id === 96)).toMatchObject({ cliente: 'Cliente ficticio 9002', centro: 'Centro ficticio 04', centro_id: 4 })
    expect(l.find((x) => x.id === 81)).toMatchObject({ cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01' })
  })

  it('último movimiento: el cambio más reciente de sus equipos o, sin ninguno, la apertura', async () => {
    const t = { ...tablasPaneles(), trabajo_equipos: [
      { id: 1, trabajo_id: 81, cantidad: 1, situacion: 'EN_TALLER', anulado: false, actualizado_en: '2026-12-10T08:00:00Z' },
      { id: 2, trabajo_id: 81, cantidad: 1, situacion: 'TERMINADO', anulado: false, actualizado_en: '2026-12-15T08:00:00Z' },
    ] }
    const l = await leerTrabajosAbiertos(clienteFalso({ tablas: t }).cliente)
    expect(l.find((x) => x.id === 81)!.ultimo_movimiento).toBe('2026-12-15T08:00:00Z')
    expect(l.find((x) => x.id === 82)!.ultimo_movimiento).toBe('2026-11-25T09:00:00Z')
  })

  it('diasParado cuenta días naturales de España; sin dato, null', () => {
    const ahora = new Date('2026-12-20T23:30:00Z')   // ya 21/12 en España
    expect(diasParado({ ultimo_movimiento: '2026-12-15T08:00:00Z' }, ahora)).toBe(6)
    expect(diasParado({ ultimo_movimiento: '2026-12-20T23:10:00Z' }, ahora)).toBe(0)
    expect(diasParado({}, ahora)).toBeNull()
  })
})
