// Planes SAT · propuesta de fechas por zonas para el borrador (decisión de administración del 23/12/2026). Solo propone:
// el resultado se añade a un borrador, se edita y lo autoriza administración. Repositorio público: sin datos.
//
// LA REGLA (una frase): junta en el mismo día los planes de una misma zona, sin pasar nunca del vencimiento de ninguno y
// sin adelantar ninguno más de lo que permite su margen.
//   1. De cada zona se toma el plan que vence antes; su vencimiento (o el último día laborable anterior) es el día.
//   2. Van con él los demás de la zona que ese día ya están dentro de su margen, los que vencen antes primero, hasta el
//      máximo de visitas por día. Con lo que queda se repite.
//   3. Cada día es para una sola zona: si está ocupado, el día laborable anterior.
//   4. Un plan que se quedaría solo no se propone: no ahorra ninguna salida.
// No mira festivos ni distancias. El vencimiento y el margen son los de la base; aquí no se calcula ninguno.
import { diasEntre } from './ciclo'
import { fechaActual, type FilaNueva } from './borradorPlanes'
import { sumarDias } from './fechas'
import { fechaCorta, type Fila } from './vencimientos'

/** Valor de partida; se cambia en la pantalla cada vez (administración, 23/12/2026: 6 se quedaba justo). */
export const MAXIMO_POR_DIA = 8

export type OpcionesPropuesta = {
  hoy: string
  /** Meses 'aaaa-mm', incluidos: se miran los planes cuya visita cae ahí ahora. */
  desde: string; hasta: string
  /** Código de provincia (NN) o de zona (NN.NN); vacío, todas. */
  zona: string
  maximo: number
  /** Planes que no se tocan: con trabajo en marcha o ya en otro borrador. */
  fuera: ReadonlySet<string>
}

export type PlanPropuesto = { fila: Fila; actual: string; antes: string | null }
export type GrupoPropuesto = {
  clave: string; zona: string; zonaNombre: string; fecha: string
  planes: PlanPropuesto[]
  /** Las filas para el borrador: solo los que cambian de día, cada una con su porqué. */
  filas: FilaNueva[]
}
export type Propuesta = {
  grupos: GrupoPropuesto[]
  /** Por qué no entran los demás planes del periodo. */
  sinZona: string[]; vencidos: string[]; sinMargen: string[]; excluidos: string[]; solos: string[]
}

const finDeSemana = (f: string) => { const d = new Date(`${f}T00:00:00Z`).getUTCDay(); return d === 0 || d === 6 }

export function proponerPorZonas(filas: Fila[], o: OpcionesPropuesta): Propuesta {
  const r: Propuesta = { grupos: [], sinZona: [], vencidos: [], sinMargen: [], excluidos: [], solos: [] }
  const manana = sumarDias(o.hoy, 1)
  const porZona = new Map<string, { nombre: string; planes: (PlanPropuesto & { ini: string; fin: string })[] }>()
  for (const f of filas) {
    if (f.activo_efectivo === false || f.estado === '—') continue
    if (o.zona && f.zona !== o.zona && f.provincia !== o.zona) continue
    const actual = fechaActual(f, o.hoy)
    if (!actual) continue
    const mes = actual.slice(0, 7)
    const atrasado = f.vencimiento != null && f.vencimiento <= o.hoy
    if (mes > o.hasta || (mes < o.desde && !(atrasado && actual <= o.hoy))) continue
    if (o.fuera.has(f.plan_id)) { r.excluidos.push(f.plan_id); continue }
    if (atrasado || actual < o.hoy) { r.vencidos.push(f.plan_id); continue }
    if (!f.zona) { r.sinZona.push(f.plan_id); continue }
    if (!f.vencimiento || f.margen_dias == null) { r.sinMargen.push(f.plan_id); continue }
    const ini = sumarDias(f.vencimiento, -f.margen_dias)
    const z = porZona.get(f.zona) ?? { nombre: f.zonaNombre, planes: [] }
    z.planes.push({ fila: f, actual, antes: f.fecha_visita ?? null, ini: ini < manana ? manana : ini, fin: f.vencimiento })
    porZona.set(f.zona, z)
  }
  const ocupados = new Set<string>()
  const orden = [...porZona].map(([zona, z]) => ({ zona, nombre: z.nombre,
    planes: z.planes.sort((a, b) => a.fin.localeCompare(b.fin) || a.fila.plan_id.localeCompare(b.fila.plan_id)) }))
    .sort((a, b) => a.planes[0].fin.localeCompare(b.planes[0].fin) || a.zona.localeCompare(b.zona))
  for (const { zona, nombre, planes } of orden) {
    let quedan = planes
    while (quedan.length > 0) {
      const primero = quedan[0]
      let dia = primero.fin
      while (dia >= primero.ini && (finDeSemana(dia) || ocupados.has(dia))) dia = sumarDias(dia, -1)
      const grupo = dia < primero.ini ? [] : quedan.filter((p) => p.ini <= dia).slice(0, Math.max(2, o.maximo))
      if (grupo.length < 2) { r.solos.push(primero.fila.plan_id); quedan = quedan.slice(1); continue }
      quedan = quedan.filter((p) => !grupo.includes(p))
      ocupados.add(dia)
      const cambian = grupo.filter((p) => p.antes !== dia)
      if (cambian.length === 0) continue   // ya están juntos ese día
      const n = grupo.length - 1
      r.grupos.push({ clave: `${zona}|${dia}`, zona, zonaNombre: nombre, fecha: dia, planes: grupo,
        filas: cambian.map((p) => ({ plan_id: p.fila.plan_id, antes: p.antes, fecha: dia, origen: 'PROPUESTA',
          motivo: `Zona ${zona}: el ${fechaCorta(dia)} va con ${n === 1 ? 'otro plan' : `otros ${n} planes`} de la zona. ${textoMargen(dia, p.fila)}` })) })
    }
  }
  r.grupos.sort((a, b) => a.fecha.localeCompare(b.fecha))
  return r
}

function textoMargen(dia: string, f: Fila): string {
  const d = diasEntre(dia, f.vencimiento!)
  return d === 0 ? 'Es el día en que vence.' : `Faltan ${d} ${d === 1 ? 'día' : 'días'} para que venza (margen de ${f.margen_dias}).`
}
