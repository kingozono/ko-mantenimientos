// Agenda Planes (#337), con datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { construirAgenda, indicadores, sumarMeses, textoImporte, visitasTrimestre, type FilaAgenda } from './agendaPlanes'

const HOY = '2026-03-10'
const fila = (plan: string, extra: Partial<FilaAgenda> = {}): FilaAgenda => ({
  plan_id: plan, centro_id: 1, situacion: 'ACTIVO', reclama: false, vencimiento: null, dias: null, estado: 'AL DÍA', prioridad: 'P4',
  ultimo_servicio_vigente: null, cliente: 'Cliente ficticio', centro: 'Centro ficticio', poblacion: 'Pueblo ficticio', zona: '48.01',
  zonaNombre: 'Zona ficticia', provincia: '48', provinciaNombre: 'Provincia ficticia', fecha_programada: null, cantidad_prevista: 2,
  periodicidad_aplicada: 12, periodicidad_origen: 'POR DEFECTO (12)', activo_efectivo: true, ...extra,
})

describe('sumarMeses (igual que Postgres: fin de mes ajustado)', () => {
  it('31/01 + 1 = 28/02; 31/01 + 2 = 31/03; 29/02/2028 + 12 = 28/02/2029; diciembre + 1 = enero del año siguiente', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28')
    expect(sumarMeses('2026-01-31', 2)).toBe('2026-03-31')
    expect(sumarMeses('2028-02-29', 12)).toBe('2029-02-28')
    expect(sumarMeses('2026-12-15', 1)).toBe('2027-01-15')
  })
})

describe('construirAgenda', () => {
  const filas: FilaAgenda[] = [
    // Mismo centro (1) y zona en abril y mayo (mismo trimestre): en T2 cuenta 1 centro y 1 zona
    fila('9001-01-01', { vencimiento: '2026-04-10', ultimo_servicio_vigente: '2025-04-10' }),
    fila('9001-01-02', { vencimiento: '2026-05-20', ultimo_servicio_vigente: '2025-05-20', cantidad_prevista: 3 }),
    // Trimestral con periodicidad conocida: vencimiento oficial + proyecciones desde la última renovación
    fila('9001-02-01', { centro_id: 2, zona: '48.02', vencimiento: '2026-04-30', ultimo_servicio_vigente: '2026-01-31',
      periodicidad_aplicada: 3, periodicidad_origen: 'PLAN', cantidad_prevista: null }),
    // Con fecha programada: una sola visita (no se duplica con su vencimiento)
    fila('9001-03-01', { centro_id: 3, zona: '', vencimiento: '2026-06-01', fecha_programada: '2026-06-15', ultimo_servicio_vigente: '2025-06-01' }),
    // Vencido: aviso aparte, no se arrastra
    fila('9001-04-01', { centro_id: 4, vencimiento: '2026-02-01', estado: 'VENCIDO', ultimo_servicio_vigente: '2025-02-01' }),
    // Sin fecha
    fila('9001-05-01', { centro_id: 5 }),
    // Cruce diciembre–enero, mensual conocido
    fila('9001-06-01', { centro_id: 6, vencimiento: '2026-12-15', ultimo_servicio_vigente: '2026-11-15', periodicidad_aplicada: 1, periodicidad_origen: 'SERVICIO' }),
    // De baja: fuera
    fila('9001-07-01', { centro_id: 7, vencimiento: '2026-05-01', activo_efectivo: false }),
  ]
  const a = construirAgenda(filas, 2026, HOY)
  const planes = (m: number) => a.meses[m].map((v) => `${v.plan_id}:${v.fecha}:${v.tipo}`)

  it('coloca cada visita en su mes; programada sin duplicar; enero, febrero y marzo vacíos (lo vencido no se arrastra)', () => {
    expect(planes(0)).toEqual([]); expect(planes(1)).toEqual([]); expect(planes(2)).toEqual([])
    expect(planes(3)).toEqual(['9001-01-01:2026-04-10:ESTIMADA', '9001-02-01:2026-04-30:ESTIMADA'])
    expect(planes(4)).toEqual(['9001-01-02:2026-05-20:ESTIMADA'])
    expect(planes(5)).toEqual(['9001-03-01:2026-06-15:PROGRAMADA'])
    expect(a.atrasados.map((f) => f.plan_id)).toEqual(['9001-04-01'])
    expect(a.sinFecha.map((f) => f.plan_id)).toEqual(['9001-05-01'])
    expect(a.meses.flat().some((v) => v.plan_id === '9001-07-01')).toBe(false)
  })

  it('proyecta el trimestral con la suma de la base de datos (31/01 + 6 = 31/07; + 9 = 31/10) y marca la proyección', () => {
    expect(planes(6)).toContain('9001-02-01:2026-07-31:PROYECCION')
    expect(planes(9)).toContain('9001-02-01:2026-10-31:PROYECCION')
    expect(a.meses.flat().filter((v) => v.plan_id === '9001-02-01')).toHaveLength(3)
  })

  it('sin periodicidad conocida («POR DEFECTO (12)») no proyecta', () => {
    expect(a.meses.flat().filter((v) => v.plan_id === '9001-01-01')).toHaveLength(1)
  })

  it('cruce diciembre–enero: en 2026 solo diciembre; en 2027 la proyección cae en enero y los siguientes meses', () => {
    expect(planes(11)).toEqual(['9001-06-01:2026-12-15:ESTIMADA'])
    const b = construirAgenda(filas, 2027, HOY)
    const de = (m: number) => b.meses[m].filter((v) => v.plan_id === '9001-06-01').map((v) => `${v.fecha}:${v.tipo}`)
    expect(de(0)).toEqual(['2027-01-15:PROYECCION'])
    expect(de(11)).toEqual(['2027-12-15:PROYECCION'])
  })

  it('trimestre: centros y zonas deduplicados entre meses (no se suman); sin zona aparte; equipos parciales', () => {
    const t2 = indicadores(visitasTrimestre(a, 1))
    expect(t2).toMatchObject({ visitas: 4, centros: 3, zonas: 2, centrosSinZona: 1, equipos: 7, equiposParcial: true })
    // Abril (centros 1 y 2) + mayo (centro 1) sumarían 3; juntos son 2 centros distintos
    expect(indicadores(a.meses[3]).centros + indicadores(a.meses[4]).centros).toBe(3)
    expect(indicadores([...a.meses[3], ...a.meses[4]]).centros).toBe(2)
  })

  it('importe: sin tarifa fiable, «Sin estimación (N sin importe)», nunca 0 €; periodo vacío, «—»', () => {
    const t2 = indicadores(visitasTrimestre(a, 1))
    expect(t2.importe).toBeNull()
    expect(textoImporte(t2)).toBe('Sin estimación (4 sin importe)')
    expect(textoImporte(indicadores([]))).toBe('—')
    expect(textoImporte({ ...t2, importe: 100, sinImporte: 1 })).toMatch(/100,00\s€ \(parcial: 1 sin importe\)/)
  })
})

describe('fecha programada pasada (P1 de revisión sobre bfb0844)', () => {
  it('ya atendida (estado oficial AL DÍA): no oculta el próximo vencimiento oficial, que se usa sin recalcular', () => {
    const f = fila('9001-08-01', { fecha_programada: '2026-02-20', estado: 'AL DÍA', ultimo_servicio_vigente: '2026-02-22', vencimiento: '2027-02-22' })
    const a = construirAgenda([f], 2027, HOY)
    expect(a.atrasados).toEqual([])
    expect(a.meses[1].map((v) => `${v.plan_id}:${v.fecha}:${v.tipo}`)).toEqual(['9001-08-01:2027-02-22:ESTIMADA'])
  })

  it('ya atendida con el vencimiento en este año: va a su mes como estimada', () => {
    const f = fila('9001-08-02', { fecha_programada: '2026-01-15', estado: 'PRÓXIMO', ultimo_servicio_vigente: '2025-04-01', vencimiento: '2026-04-01' })
    const a = construirAgenda([f], 2026, HOY)
    expect(a.meses[3].map((v) => `${v.fecha}:${v.tipo}`)).toEqual(['2026-04-01:ESTIMADA'])
    expect(a.atrasados).toEqual([])
  })

  it.each(['PENDIENTE DE RESULTADO', 'NO REALIZADO — REPROGRAMAR', 'PARCIAL — COMPLETAR'])(
    'aún pendiente (%s): atrasado, no se arrastra a un mes futuro aunque haya vencimiento futuro', (estado) => {
      const f = fila('9001-08-03', { fecha_programada: '2026-02-20', estado, ultimo_servicio_vigente: '2025-09-01', vencimiento: '2026-09-01' })
      const a = construirAgenda([f], 2026, HOY)
      expect(a.atrasados.map((x) => x.plan_id)).toEqual(['9001-08-03'])
      expect(a.meses.flat()).toEqual([])
    })

  it('programada de hoy o futura: es la próxima visita (programada), aunque el vencimiento sea otro', () => {
    const f = fila('9001-08-04', { fecha_programada: HOY, estado: 'PROGRAMADO', vencimiento: '2026-08-01', ultimo_servicio_vigente: '2025-08-01' })
    const a = construirAgenda([f], 2026, HOY)
    expect(a.meses.flat().map((v) => `${v.fecha}:${v.tipo}`)).toEqual([`${HOY}:PROGRAMADA`])
  })
})

// #345 · mover visitas y sugerencias por zona, con datos ficticios 9001
import { avisoPasaDelVencimiento, pasaDelVencimiento, sugerencias } from './agendaPlanes'

describe('#345 · visitas movibles y aviso de vencimiento', () => {
  const a = construirAgenda([
    fila('9001-02-01', { vencimiento: '2026-04-30', ultimo_servicio_vigente: '2026-01-31', periodicidad_aplicada: 3, periodicidad_origen: 'PLAN' }),
  ], 2026, HOY)
  it('la próxima visita se mueve; las proyecciones no (Parte 2)', () => {
    const todas = a.meses.flat()
    expect(todas.map((v) => [v.fecha, v.movible])).toEqual([
      ['2026-04-30', true], ['2026-07-31', false], ['2026-10-31', false],
    ])
    expect(todas[0].vencimiento).toBe('2026-04-30')
  })
  it('P1 de Codex (#573): las proyecciones trimestrales no salen como «pasa del vencimiento»; la próxima visita sí se compara', () => {
    expect(a.meses.flat().map((v) => [v.fecha, avisoPasaDelVencimiento(v)])).toEqual([
      ['2026-04-30', false], ['2026-07-31', false], ['2026-10-31', false],
    ])
    expect(avisoPasaDelVencimiento({ vencimiento: '2026-04-30', fecha: '2026-05-10', movible: true })).toBe(true)
  })
  it('pasa del vencimiento solo si la fecha nueva es posterior', () => {
    expect(pasaDelVencimiento({ vencimiento: '2026-04-30' }, '2026-04-30')).toBe(false)
    expect(pasaDelVencimiento({ vencimiento: '2026-04-30' }, '2026-05-01')).toBe(true)
    expect(pasaDelVencimiento({ vencimiento: null }, '2030-01-01')).toBe(false)
  })
})

describe('#345 · sugerencias para juntar salidas por zona', () => {
  const z = (plan: string, venc: string, zona = '20.01', extra: Partial<FilaAgenda> = {}) =>
    fila(plan, { vencimiento: venc, ultimo_servicio_vigente: null, zona, ...extra })
  it('lleva la visita suelta al mes vecino con más visitas de la zona, el día de la más cercana', () => {
    const a = construirAgenda([
      z('9001-01-01', '2026-05-06'), z('9001-01-02', '2026-05-20'), z('9001-01-03', '2026-06-03'),
      z('9001-02-01', '2026-09-10', '20.02'),
    ], 2026, HOY)
    expect(sugerencias(a, HOY).map((s) => [s.zona, s.desde, s.a, s.visitas.map((v) => v.plan_id), s.fecha, s.enDestino]))
      .toEqual([['20.01', 5, 4, ['9001-01-03'], '2026-05-20', 2]])
  })
  it('con empate, al mes anterior (adelantar); un mes que recibe no se vacía', () => {
    const a = construirAgenda([z('9001-01-01', '2026-05-06'), z('9001-01-02', '2026-06-03'), z('9001-01-03', '2026-07-01')], 2026, HOY)
    expect(sugerencias(a, HOY).map((s) => [s.desde, s.a, s.fecha])).toEqual([[5, 4, '2026-05-06']])
  })
  it('sin zona, meses no seguidos o solo proyecciones: nada', () => {
    const a = construirAgenda([
      z('9001-01-01', '2026-05-06', ''), z('9001-01-02', '2026-06-03', ''),
      z('9001-02-01', '2026-05-06', '20.03'), z('9001-02-02', '2026-08-03', '20.03'),
    ], 2026, HOY)
    expect(sugerencias(a, HOY)).toEqual([])
  })
})

describe('#363 · integridad de la agenda (auditoría 13/12)', () => {
  it('BAJA, CANAL y TRASPASADO (estado oficial «—») no cuentan por defecto aunque el indicador siga activo; se pueden pedir', () => {
    const filas = ['BAJA', 'CANAL', 'TRASPASADO'].map((situacion, i) => fila(`9001-01-0${i + 2}`, {
      situacion, estado: '—', prioridad: null, vencimiento: '2027-01-10', ultimo_servicio_vigente: '2026-01-10', periodicidad_origen: 'PLAN' }))
    const a = construirAgenda([...filas, fila('9001-01-01', { vencimiento: '2027-01-20' })], 2027, '2026-12-13')
    expect(a.meses[0].map((v) => v.plan_id)).toEqual(['9001-01-01'])
    expect(a.noOperativos).toBe(3)
    const todas = construirAgenda(filas, 2027, '2026-12-13', { incluirNoOperativos: true })
    expect(todas.meses[0]).toHaveLength(3)
    expect(todas.noOperativos).toBe(0)
  })

  it('un vencido con una visita futura programada sigue identificable como vencido; la visita sale una vez en su mes', () => {
    // Como lo da fn_vencimientos: estado PROGRAMADO (hay cita) y días oficiales negativos (el vencimiento pasó).
    const f = fila('9001-01-01', { vencimiento: '2026-11-15', dias: -28, estado: 'PROGRAMADO', fecha_programada: '2027-01-20', periodicidad_origen: 'PLAN' })
    const a = construirAgenda([f], 2027, '2026-12-13')
    expect(a.vencidosConCita.map((x) => x.plan_id)).toEqual(['9001-01-01'])
    expect(a.meses[0].filter((v) => v.plan_id === '9001-01-01')).toHaveLength(1)
    expect(a.meses[0][0]).toMatchObject({ tipo: 'PROGRAMADA', vencimiento: '2026-11-15', programada: '2027-01-20' })
    // No es un atrasado «sin cita» (no se arrastra) ni desaparece: cuenta una sola vez en la previsión.
    expect(a.atrasados).toHaveLength(0)
    // Al día con cita futura: no es vencido.
    expect(construirAgenda([fila('9001-01-02', { vencimiento: '2027-02-01', dias: 50, estado: 'PROGRAMADO', fecha_programada: '2027-01-20' })], 2027, '2026-12-13').vencidosConCita).toHaveLength(0)
  })
})

describe('#363 · la casilla y los inactivos (comprobación de Dot, 03:31)', () => {
  const opts = { estado: '—', prioridad: null, vencimiento: '2027-01-10', dias: 28, ultimo_servicio_vigente: '2026-01-10', periodicidad_origen: 'PLAN' }
  it('la casilla incluye los activos en BAJA/CANAL/TRASPASADO; un plan efectivamente inactivo no entra nunca y se cuenta aparte', () => {
    const filas = [
      fila('9001-01-01', { ...opts, situacion: 'CANAL' }),                                  // activo: la casilla lo incluye
      fila('9001-01-02', { ...opts, situacion: 'BAJA', activo_efectivo: false }),           // plan dado de baja
      fila('9001-01-03', { situacion: 'ACTIVO', vencimiento: '2027-01-15', dias: 33, activo_efectivo: false }),  // centro o cliente de baja
    ]
    const sin = construirAgenda(filas, 2027, '2026-12-13')
    expect(sin.meses[0]).toHaveLength(0)
    expect(sin.noOperativos).toBe(1)          // el contador de la casilla solo cuenta lo que la casilla puede incluir
    expect(sin.inactivos).toBe(2)
    const con = construirAgenda(filas, 2027, '2026-12-13', { incluirNoOperativos: true })
    expect(con.meses[0].map((v) => v.plan_id)).toEqual(['9001-01-01'])
    expect(con.inactivos).toBe(2)             // la casilla no cambia la regla de los inactivos (#337)
  })
})

describe('sin plan (#403): fuera de la previsión, sin cifras falsas', () => {
  // La agenda se construye con una fila por plan; un trabajo sin plan no genera citas (D09). Red por si llegara una fila sin código.
  const sinPlan = (extra: Partial<FilaAgenda> = {}) => fila(null as unknown as string, extra)
  const conPlan = [
    fila('9001-01-01', { vencimiento: '2026-04-10', ultimo_servicio_vigente: '2025-04-10' }),
    fila('9001-02-01', { vencimiento: '2026-04-10', ultimo_servicio_vigente: '2025-04-10' }),
    fila('9001-03-01', { vencimiento: '2026-01-10' }),   // atrasado
    fila('9001-04-01'),                                   // sin fecha
  ]

  it('una fila sin plan no entra en ningún mes, ni en atrasados, sin fecha o inactivos: se cuenta aparte', () => {
    const a = construirAgenda([
      ...conPlan,
      sinPlan({ vencimiento: '2026-04-10' }),            // tendría mes
      sinPlan({ vencimiento: '2026-01-10', dias: -59 }), // sería «atrasado»
      sinPlan(),                                          // sería «sin fecha»
      sinPlan({ activo_efectivo: false }),                // sería «inactivo»
    ], 2026, HOY)
    expect(a.sinPlan).toBe(4)
    expect(a.meses.flat().every((v) => !!v.plan_id)).toBe(true)
    expect(a.atrasados.map((f) => f.plan_id)).toEqual(['9001-03-01'])
    expect(a.sinFecha.map((f) => f.plan_id)).toEqual(['9001-04-01'])
    expect(a.inactivos).toBe(0)
    expect(a.vencidosConCita).toEqual([])
  })

  it('con plan no cambia nada: misma agenda con y sin la fila sin plan, y el mismo orden dentro del mes', () => {
    const solo = construirAgenda(conPlan, 2026, HOY)
    const mezclada = construirAgenda([sinPlan({ vencimiento: '2026-04-10' }), ...conPlan], 2026, HOY)
    expect(solo.sinPlan).toBe(0)
    expect({ ...mezclada, sinPlan: 0 }).toEqual(solo)
    expect(solo.meses[3].map((v) => v.plan_id)).toEqual(['9001-01-01', '9001-02-01'])
  })
})

import { textoFueraDePlazo } from './agendaPlanes'
describe('ciclo anclado (21/12/2026): fuera del margen y proyección por contrato', () => {
  it('con margen: avisa si la nueva fecha se aleja del vencimiento más que el margen (antes o después)', () => {
    const v = { vencimiento: '2027-06-15', margen: 90 }
    expect(pasaDelVencimiento(v, '2027-09-13')).toBe(false)   // 90 días después: aún dentro (antes avisaba «pasa del vencimiento»)
    expect(pasaDelVencimiento(v, '2027-09-14')).toBe(true)
    expect(pasaDelVencimiento(v, '2027-03-16')).toBe(true)    // 91 días antes también queda fuera
    expect(textoFueraDePlazo(v)).toBe('fuera del margen')
  })
  it('sin el ciclo en la base: como antes («pasa del vencimiento»)', () => {
    expect(pasaDelVencimiento({ vencimiento: '2027-06-15' }, '2027-06-16')).toBe(true)
    expect(textoFueraDePlazo({})).toBe('pasa del vencimiento')
  })
  it('el aviso del desglose usa el margen de la visita', () => {
    const a = construirAgenda([fila('9001-01-01', { vencimiento: '2026-06-15', fecha_programada: '2026-08-01', margen_dias: 90 })], 2026, HOY)
    expect(avisoPasaDelVencimiento(a.meses[7][0])).toBe(false)
    const b = construirAgenda([fila('9001-01-01', { vencimiento: '2026-06-15', fecha_programada: '2026-10-01', margen_dias: 90 })], 2026, HOY)
    expect(avisoPasaDelVencimiento(b.meses[9][0])).toBe(true)
  })
  it('las siguientes visitas siguen el calendario del contrato, no la visita adelantada', () => {
    // Trimestral, base 15/01/2026 y ciclo 2 pendiente (15/07/2026); visita adelantada al 01/06.
    const a = construirAgenda([fila('9001-02-01', { vencimiento: '2026-07-15', fecha_programada: '2026-06-01', periodicidad_aplicada: 3,
      periodicidad_origen: 'PLAN', ciclo_base: '2026-01-15', ciclo_numero: 2, margen_dias: 43 })], 2026, HOY)
    const fechas = a.meses.flat().map((v) => `${v.fecha} ${v.tipo}`)
    expect(fechas).toEqual(['2026-06-01 PROGRAMADA', '2026-10-15 PROYECCION'])
  })
})

import { previsionVisita, textoMoverFueraDelMargen } from './agendaPlanes'
// P1 de la revisión de 8e0de71: fuera del margen del próximo vencimiento NO asegura «ciclo por decidir». La base
// (fn_vencimientos) también da por buena una visita dentro del margen del último ciclo ya cubierto (MISMO).
describe('ciclo anclado: la agenda no anuncia decisiones que la base no pedirá', () => {
  // Anual: base 15/06/2026, ciclo 2 cubierto el 15/06/2027 (visita ese mismo día), próximo vencimiento 15/06/2028, margen 90.
  const plan = (fecha_programada: string, x: Partial<FilaAgenda> = {}) => construirAgenda([fila('9001-01-01', {
    vencimiento: '2028-06-15', fecha_programada, periodicidad_aplicada: 12, periodicidad_origen: 'PLAN',
    ciclo_base: '2026-06-15', ciclo_numero: 2, margen_dias: 90, ...x })], 2027, '2027-01-10').meses.flat()[0]

  it('ejemplo de la revisión: visita el 15/07/2027 → MISMO (ciclo cubierto), sin «quedará por decidir»', () => {
    const v = plan('2027-07-15')
    expect(pasaDelVencimiento(v, '2027-07-15')).toBe(true)   // sigue fuera del margen del 15/06/2028
    expect(previsionVisita(v, '2027-07-15')).toBe('MISMO')
    const t = textoMoverFueraDelMargen(v, '2027-07-15')
    expect(t).toContain('ciclo ya cubierto')
    expect(t).not.toMatch(/quedará por decidir/)
  })

  it('lejos del ciclo cubierto y del próximo vencimiento (15/12/2027) → quedará por decidir si se conoce la visita que lo cubrió', () => {
    const v = plan('2027-12-15')
    // Con la visita que cubrió el ciclo (15/06/2027, a 183 días): la regla de la base da DECIDIR.
    const conVisita = { ...v, visitaCubierta: '2027-06-15' }
    expect(previsionVisita(conVisita, '2027-12-15')).toBe('POR_DECIDIR')
    expect(textoMoverFueraDelMargen(conVisita, '2027-12-15')).toMatch(/el ciclo quedará por decidir\.$/)
    // Sin ella (la agenda hoy): aviso prudente.
    expect(previsionVisita(v, '2027-12-15')).toBe('PUEDE')
    expect(textoMoverFueraDelMargen(v, '2027-12-15')).toMatch(/puede quedar por decidir; lo confirmará el sistema/)
  })

  it('P1 de la revisión de 1e59fc9: visita anterior muy retrasada con decisión MANTENER → la agenda no afirma «quedará»', () => {
    // Cubierto 15/06/2027 por un mantenimiento del 15/01/2028 (MANTENER); próximo vencimiento 15/06/2028; nueva visita
    // 15/02/2028: a 245 días del cubierto (más de dos márgenes) pero a 31 de la visita anterior → la base da MISMO.
    const v = plan('2027-11-15')   // la visita del plan en la agenda; se prueba moverla al 15/02/2028
    expect(pasaDelVencimiento(v, '2028-02-15')).toBe(true)   // 121 días antes del 15/06/2028
    expect(previsionVisita(v, '2028-02-15')).toBe('PUEDE')
    const t = textoMoverFueraDelMargen(v, '2028-02-15')
    expect(t).toMatch(/puede quedar por decidir; lo confirmará el sistema/)
    expect(t).not.toMatch(/quedará por decidir/)
    // Si la pantalla conoce la visita efectiva, replica la proximidad del SQL: MISMO.
    expect(previsionVisita({ ...v, visitaCubierta: '2028-01-15' }, '2028-02-15')).toBe('MISMO')
    expect(previsionVisita({ ...v, visitaCubierta: '2028-01-15' }, '2027-10-17')).toBe('MISMO')       // 90 días antes: aún dentro
    expect(previsionVisita({ ...v, visitaCubierta: '2028-01-15' }, '2027-10-16')).toBe('POR_DECIDIR') // 91 antes de la visita
  })

  it('entre uno y dos márgenes del ciclo cubierto: la pantalla no lo sabe seguro → «puede quedar por decidir»', () => {
    // La visita que cubrió el ciclo pudo ser cualquier día a ± 90 del 15/06/2027; la base la mira y la pantalla no la tiene.
    const v = plan('2027-10-15')
    expect(previsionVisita(v, '2027-10-15')).toBe('PUEDE')
    expect(textoMoverFueraDelMargen(v, '2027-10-15')).toMatch(/puede quedar por decidir; lo confirmará el sistema/)
  })

  it('sin base o número del ciclo, o con número 1 (pudo cambiar la periodicidad): mensaje prudente, nunca «quedará»', () => {
    expect(previsionVisita(plan('2027-12-15', { ciclo_base: null, ciclo_numero: null }), '2027-12-15')).toBe('PUEDE')
    expect(previsionVisita(plan('2027-12-15', { ciclo_base: '2027-06-15', ciclo_numero: 1 }), '2027-12-15')).toBe('PUEDE')
    expect(textoMoverFueraDelMargen(plan('2027-12-15', { ciclo_numero: null }), '2027-12-15')).not.toMatch(/quedará por decidir/)
  })

  it('dentro del margen del próximo vencimiento: lo cubre; sin margen no se dice nada', () => {
    expect(previsionVisita(plan('2027-07-15'), '2028-04-01')).toBe('CUBRE')   // 75 días antes del 15/06/2028
    expect(previsionVisita({ vencimiento: '2028-06-15', margen: null }, '2027-12-15')).toBe('SIN_DATOS')
  })
})
