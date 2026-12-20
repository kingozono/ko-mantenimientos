// Tablero del taller: lo que hay en marcha, en columnas por situación (EN_CLIENTE → camino → taller → por entregar).
// Solo lee las filas que ya trae Equipos (v_equipos_situacion): no calcula nada de negocio.
// Cada tarjeta enseña las fechas que deciden su siguiente paso: recogida prevista, recogido, terminado y entrega prevista.
// Las previstas salen de las salidas activas (lib/fechasTrabajo): si no se pueden leer, no se enseñan.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from '../componentes/ui/Piezas'
import { hoyEnEspana } from '../lib/fechas'
import { nombreTipo } from '../lib/tiposTrabajo'
import { cuandoRelativo, diaCorto, diaValido, leerFechasTablero, type FechasTablero, type TrabajoTablero } from '../lib/fechasTrabajo'
import { terminadoEnTaller, type FilaEquipo } from '../lib/paneles'
import { TEXTO_SIN_PLAN, compararPlan } from '../lib/vencimientos'

export type Columna = 'previsto' | 'camino' | 'taller' | 'entregar'
export const COLUMNAS: { clave: Columna; titulo: string; ayuda: string }[] = [
  { clave: 'previsto', titulo: 'En el cliente', ayuda: 'Con trabajo abierto, aún sin recoger' },
  { clave: 'camino', titulo: 'Recogido, de camino', ayuda: 'Ha salido del centro y aún no llega al taller' },
  { clave: 'taller', titulo: 'En el taller, sin terminar', ayuda: 'En el taller, sin empezar o a medias' },
  { clave: 'entregar', titulo: 'En el taller, listos para entregar', ayuda: 'Terminado en el taller, falta llevarlo al cliente' },
]

export function columnaDe(f: Pick<FilaEquipo, 'situacion' | 'donde_se_hace' | 'custodia_taller'>): Columna | null {
  switch (f.situacion) {
    case 'EN_CLIENTE': return 'previsto'
    case 'RECOGIDO': return 'camino'
    case 'EN_TALLER': case 'PARCIAL': return 'taller'
    case 'TERMINADO': return terminadoEnTaller(f) ? 'entregar' : null   // BD-16: también del centro recibido en el taller
    default: return null
  }
}

export type Tarjeta = {
  clave: string; columna: Columna; trabajo_id: number; trabajo_tipo: FilaEquipo['trabajo_tipo']
  /** null: trabajo sin plan (#403). Sin plan, el cliente y el centro pueden venir vacíos (fila por cantidad). */
  plan_id: string | null
  cliente: string | null; centro: string | null; poblacion: string | null; zona: string | null; equipos: number; dias: number | null
  /** Día (AAAA-MM-DD) en que se terminó el último equipo de la tarjeta; null si no consta. */
  terminado: string | null
  /** Día desde el que están así los equipos de la tarjeta (el más reciente); null si no consta. */
  desde: string | null
}

/** El día más reciente de los dos; una fecha vacía o no válida no cuenta (nunca lanza). */
const mayor = (a: string | null, b: string | null | undefined) => { const d = diaValido(b); return d && (!a || d > a) ? d : a }

/** Una tarjeta por trabajo y columna (un trabajo con equipos en dos situaciones sale en las dos). */
export function tarjetas(filas: FilaEquipo[]): Tarjeta[] {
  const mapa = new Map<string, Tarjeta>()
  for (const f of filas) {
    const c = columnaDe(f)
    if (!c || !f.trabajo_visible || f.trabajo_id == null) continue
    const k = `${f.trabajo_id}|${c}`
    const t = mapa.get(k)
    // Con una fecha no válida en la base, los días salen como «no es un número»: se tratan como desconocidos.
    const dias = typeof f.dias_en_situacion === 'number' && Number.isFinite(f.dias_en_situacion) ? f.dias_en_situacion : null
    if (t) {
      t.equipos += f.cantidad
      if (dias != null) t.dias = Math.max(t.dias ?? 0, dias)
      // Sin plan, solo las filas de equipos identificados traen cliente y centro: la tarjeta se queda con los que haya.
      t.cliente ??= f.cliente || null; t.centro ??= f.centro; t.poblacion ??= f.poblacion; t.zona ??= f.zona_codigo
      t.terminado = mayor(t.terminado, f.terminado_en); t.desde = mayor(t.desde, f.situacion_desde)
    } else {
      mapa.set(k, { clave: k, columna: c, trabajo_id: f.trabajo_id, trabajo_tipo: f.trabajo_tipo, plan_id: f.plan_id || null, cliente: f.cliente || null,
        centro: f.centro, poblacion: f.poblacion, zona: f.zona_codigo, equipos: f.cantidad, dias,
        terminado: mayor(null, f.terminado_en), desde: mayor(null, f.situacion_desde) })
    }
  }
  // Dentro de cada columna, primero lo que lleva más tiempo ahí.
  return [...mapa.values()].sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || compararPlan(a.plan_id, b.plan_id) || a.trabajo_id - b.trabajo_id)
}

/**
 * Las fechas que importan en cada columna (como mucho dos): lo ya hecho y lo previsto.
 * «Sin salida prevista» y «Sin entrega prevista» son una AUSENCIA: solo se afirman si quien mira ve todas las salidas
 * (`veTodo`: oficina y administración; el técnico solo ve las suyas) y no hay una parada de su plan sin asignar.
 * Si no hay ninguna fecha que enseñar, queda lo de antes: «desde hace N días».
 */
function Fechas({ t, fechas, hoy, veTodo }: { t: Tarjeta; fechas: FechasTablero | null; hoy: string; veTodo: boolean }) {
  const f = fechas?.porTrabajo.get(t.trabajo_id)
  const seSabe = (accion: 'recogida' | 'entrega') => veTodo && !!fechas?.previstas && !fechas.sinAsignar[accion].has(t.trabajo_id)
  const el = (texto: string, fecha: string) => <span>{texto} {diaCorto(fecha, hoy)} <span className="suave">({cuandoRelativo(fecha, hoy)})</span></span>
  const partes: ReactNode[] = []
  let hecho = false       // hay fecha de lo ya hecho (recogido o terminado)
  if (t.columna === 'previsto') {
    if (f?.recogidaPrevista) partes.push(el('Recogida prevista', f.recogidaPrevista))
    else if (seSabe('recogida')) partes.push(<span className="suave">Sin salida prevista</span>)
  } else if (t.columna === 'camino') {
    const d = f?.recogido ?? t.desde
    if (d) { partes.push(el('Recogido el', d)); hecho = true }
  } else if (t.columna === 'taller') {
    if (f?.recogido) { partes.push(el('Recogido el', f.recogido)); hecho = true }
  } else {
    if (t.terminado) { partes.push(el('Terminado el', t.terminado)); hecho = true }
    if (f?.entregaPrevista) partes.push(el('Entrega prevista', f.entregaPrevista))
    else if (seSabe('entrega')) partes.push(<Insignia tono="aviso">Sin entrega prevista</Insignia>)
  }
  // Sin fecha de lo ya hecho (p. ej. equipos que trajo el cliente, sin recogida registrada): la leyenda de siempre.
  if (!hecho && t.columna !== 'previsto' && t.dias != null) partes.unshift(<span>desde hace {t.dias === 1 ? '1 día' : `${t.dias} días`}</span>)
  if (partes.length === 0) return null
  return <p className="pequeno tarjeta-fechas">{partes.map((p, i) => <span key={i} className="tarjeta-fecha">{p}</span>)}</p>
}

/** `oficina`: ofrece «Entregar trabajo N» en «Por entregar» (la pantalla de entrega admite oficina y administración).
 *  `columna`: #374, enseña solo esa columna (p. ej. Taller → Por entregar). */
export function TableroTaller({ filas, zona, tecnico, oficina, columna, cliente, veTodasLasSalidas = oficina }: {
  filas: FilaEquipo[]; zona: string; tecnico: boolean; oficina: boolean; columna?: Columna
  /** Con él, el tablero lee las fechas previstas y la de recogida; sin él, solo las que ya traen las filas. */
  cliente?: SupabaseClient
  /** Quien mira ve todas las salidas (oficina y administración): solo entonces se dice «sin salida/entrega prevista».
   *  El técnico solo ve sus salidas: que él no vea ninguna no significa que no la haya. */
  veTodasLasSalidas?: boolean
}) {
  const hoy = hoyEnEspana()
  const completas = tarjetas(filas)
  // Un trabajo puede salir en dos columnas: de cada uno, su plan y si tiene equipos por recoger o listos para entregar.
  // La lectura se repite solo si cambia eso.
  const porTrabajo = new Map<number, TrabajoTablero>()
  for (const t of completas) {
    const x = porTrabajo.get(t.trabajo_id) ?? { trabajo_id: t.trabajo_id, plan_id: t.plan_id || null, porRecoger: false, porEntregar: false }
    if (t.columna === 'previsto') x.porRecoger = true
    if (t.columna === 'entregar') x.porEntregar = true
    porTrabajo.set(t.trabajo_id, x)
  }
  const clave = JSON.stringify([...porTrabajo.values()].sort((a, b) => a.trabajo_id - b.trabajo_id))
  const [fechas, setFechas] = useState<FechasTablero | null>(null)
  useEffect(() => {
    const trabajos = JSON.parse(clave) as TrabajoTablero[]
    if (!cliente || trabajos.length === 0) { setFechas(null); return }
    let vivo = true
    leerFechasTablero(cliente, trabajos).then((f) => { if (vivo) setFechas(f) }).catch(() => { if (vivo) setFechas(null) })
    return () => { vivo = false }
  }, [cliente, clave])
  const todas = completas.filter((t) => !zona || t.zona === zona)
  if (todas.length === 0) return <p>No hay trabajos en marcha con esos filtros.</p>
  return (
    <div className={`tablero-taller${columna ? ' una-columna' : ''}`} role="group" aria-label="Tablero del taller">
      {COLUMNAS.filter((col) => !columna || col.clave === columna).map((col) => {
        const lista = todas.filter((t) => t.columna === col.clave)
        return (
          <section key={col.clave} className="columna-tablero" aria-label={col.titulo}>
            <h2 title={col.ayuda}>{col.titulo} <Insignia tono="neutra">{lista.length}</Insignia></h2>
            {lista.length === 0 ? <p className="suave pequeno">—</p> : (
              <ul>
                {lista.map((t) => (
                  <li key={t.clave} className="tarjeta-tablero">
                    <p>
                      {/* #403: sin plan no hay ficha de plan a la que ir; se dice, y el trabajo se reconoce por su número. */}
                      {!t.plan_id ? <span className="suave">{TEXTO_SIN_PLAN} · trabajo {t.trabajo_id}</span>
                        : tecnico ? <span className="mono">{t.plan_id}</span> : <Link className="mono" to={`/planes/${t.plan_id}`}>{t.plan_id}</Link>}
                      {t.cliente ? <>{' '}{t.cliente}</> : null}
                    </p>
                    <p className="suave pequeno">{[t.centro, t.poblacion].filter(Boolean).join(' · ')}</p>
                    <p className="pequeno">
                      {t.equipos} {t.equipos === 1 ? 'equipo' : 'equipos'}
                      {t.zona ? <> · <Insignia tono="neutra">{t.zona}</Insignia></> : null}
                      {t.trabajo_tipo && t.trabajo_tipo !== 'MANTENIMIENTO' ? <> · <Insignia tono="aviso">{nombreTipo(t.trabajo_tipo)}</Insignia></> : null}
                    </p>
                    <Fechas t={t} fechas={fechas} hoy={hoy} veTodo={veTodasLasSalidas} />
                    {oficina && col.clave === 'entregar' && <Link to={`/trabajos/${t.trabajo_id}/entrega`}>Entregar trabajo {t.trabajo_id}</Link>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
