// Tablero del taller: lo que hay en marcha, en columnas por situación (EN_CLIENTE → camino → taller → por entregar).
// Solo lee las filas que ya trae Equipos (v_equipos_situacion): no calcula nada de negocio.
import { Link } from 'react-router-dom'
import { Insignia } from '../componentes/ui/Piezas'
import type { FilaEquipo } from '../lib/paneles'
import { TEXTO_SIN_PLAN, compararPlan } from '../lib/vencimientos'

export type Columna = 'previsto' | 'camino' | 'taller' | 'entregar'
export const COLUMNAS: { clave: Columna; titulo: string; ayuda: string }[] = [
  { clave: 'previsto', titulo: 'En el cliente', ayuda: 'Con trabajo abierto, aún sin recoger' },
  { clave: 'camino', titulo: 'Recogido, de camino', ayuda: 'Ha salido del centro y aún no llega al taller' },
  { clave: 'taller', titulo: 'En el taller', ayuda: 'En el taller o a medias' },
  { clave: 'entregar', titulo: 'Por entregar', ayuda: 'Terminado en el taller, falta llevarlo al cliente' },
]

export function columnaDe(f: Pick<FilaEquipo, 'situacion' | 'donde_se_hace'>): Columna | null {
  switch (f.situacion) {
    case 'EN_CLIENTE': return 'previsto'
    case 'RECOGIDO': return 'camino'
    case 'EN_TALLER': case 'PARCIAL': return 'taller'
    case 'TERMINADO': return f.donde_se_hace === 'TALLER' ? 'entregar' : null
    default: return null
  }
}

export type Tarjeta = {
  clave: string; columna: Columna; trabajo_id: number; trabajo_tipo: FilaEquipo['trabajo_tipo']
  /** null: trabajo sin plan (#403). Sin plan, el cliente y el centro pueden venir vacíos (fila por cantidad). */
  plan_id: string | null
  cliente: string | null; centro: string | null; poblacion: string | null; zona: string | null; equipos: number; dias: number | null
}

/** Una tarjeta por trabajo y columna (un trabajo con equipos en dos situaciones sale en las dos). */
export function tarjetas(filas: FilaEquipo[]): Tarjeta[] {
  const mapa = new Map<string, Tarjeta>()
  for (const f of filas) {
    const c = columnaDe(f)
    if (!c || !f.trabajo_visible || f.trabajo_id == null) continue
    const k = `${f.trabajo_id}|${c}`
    const t = mapa.get(k)
    if (t) {
      t.equipos += f.cantidad
      if (f.dias_en_situacion != null) t.dias = Math.max(t.dias ?? 0, f.dias_en_situacion)
      // Sin plan, solo las filas de equipos identificados traen cliente y centro: la tarjeta se queda con los que haya.
      t.cliente ??= f.cliente || null; t.centro ??= f.centro; t.poblacion ??= f.poblacion; t.zona ??= f.zona_codigo
    } else {
      mapa.set(k, { clave: k, columna: c, trabajo_id: f.trabajo_id, trabajo_tipo: f.trabajo_tipo, plan_id: f.plan_id || null, cliente: f.cliente || null,
        centro: f.centro, poblacion: f.poblacion, zona: f.zona_codigo, equipos: f.cantidad, dias: f.dias_en_situacion })
    }
  }
  // Dentro de cada columna, primero lo que lleva más tiempo ahí.
  return [...mapa.values()].sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || compararPlan(a.plan_id, b.plan_id) || a.trabajo_id - b.trabajo_id)
}

/** `oficina`: ofrece «Entregar trabajo N» en «Por entregar» (la pantalla de entrega admite oficina y administración).
 *  `columna`: #374, enseña solo esa columna (p. ej. Taller → Por entregar). */
export function TableroTaller({ filas, zona, tecnico, oficina, columna }: { filas: FilaEquipo[]; zona: string; tecnico: boolean; oficina: boolean; columna?: Columna }) {
  const todas = tarjetas(filas).filter((t) => !zona || t.zona === zona)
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
                      {t.dias != null && col.clave !== 'previsto' ? ` · desde hace ${t.dias === 1 ? '1 día' : `${t.dias} días`}` : ''}
                      {t.zona ? <> · <Insignia tono="neutra">{t.zona}</Insignia></> : null}
                      {t.trabajo_tipo === 'REPARACION' ? <> · <Insignia tono="aviso">Reparación</Insignia></> : null}
                    </p>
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
