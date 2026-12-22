// Tablero del taller: lo que hay en marcha, en columnas por situación (EN_CLIENTE → camino → taller → por entregar).
// Solo lee las filas que ya trae Equipos (v_equipos_situacion): no calcula nada de negocio.
// Cada tarjeta enseña las fechas que deciden su siguiente paso: recogida prevista, recogido, terminado y entrega prevista.
// Las previstas salen de las salidas activas (lib/fechasTrabajo): si no se pueden leer, no se enseñan.
// Encargo 2, 2.4: la tarjeta se encabeza con el trabajo (T-xxxxx · Tipo) y el plan va debajo («Sin plan de mantenimiento» si
// no lo tiene); con `darEntrada`, cada tarjeta de «Recogido, de camino» da entrada en el taller sin salir de la pantalla,
// con la misma operación que ya existe (`trabajo_recibir`, por la cola).
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from '../componentes/ui/Piezas'
import { hoyEnEspana } from '../lib/fechas'
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { useCola } from '../lib/cola/ProveedorCola'
import { ORIGENES_ENTRADA_LECTURA, admiteRecepcionAmpliada, type OrigenEntradaLeido } from '../lib/recogida'
import { cuandoRelativo, diaCorto, diaValido, leerFechasTablero, type FechasTablero, type TrabajoTablero } from '../lib/fechasTrabajo'
import { terminadoEnTaller, type FilaEquipo } from '../lib/paneles'
import { TEXTO_SIN_PLAN, compararPlan } from '../lib/vencimientos'

/** Sin cliente (el tablero se puede montar sin él), el catálogo de tipos se queda con el de la app. */
const SIN_CLIENTE = { from: () => { throw new Error('sin cliente') } } as unknown as SupabaseClient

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

/** Un equipo (o bloque sin identificar) de la tarjeta: `fila_id` solo en los bloques; `equipo_id` en los identificados. */
export type EquipoTarjeta = { fila_id: number | null; equipo_id: number | null; cantidad: number; nombre: string }
const equipoTarjeta = (f: FilaEquipo): EquipoTarjeta => ({ fila_id: f.equipo_id == null ? f.fila_id : null, equipo_id: f.equipo_id, cantidad: f.cantidad,
  nombre: f.equipo_id != null ? `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}` : `${f.cantidad} sin identificar` })

export type Tarjeta = {
  clave: string; columna: Columna; trabajo_id: number; trabajo_tipo: FilaEquipo['trabajo_tipo']
  /** Los equipos que enseña la tarjeta (con los filtros puestos): solo estos se reciben desde ella. */
  equiposTarjeta?: EquipoTarjeta[]
  /** Dónde se hace el trabajo: solo los de taller se reciben en el taller (la base rechaza los del centro). */
  donde_se_hace?: FilaEquipo['donde_se_hace']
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
      t.equiposTarjeta = [...(t.equiposTarjeta ?? []), equipoTarjeta(f)]
      if (dias != null) t.dias = Math.max(t.dias ?? 0, dias)
      // Sin plan, solo las filas de equipos identificados traen cliente y centro: la tarjeta se queda con los que haya.
      t.cliente ??= f.cliente || null; t.centro ??= f.centro; t.poblacion ??= f.poblacion; t.zona ??= f.zona_codigo
      t.terminado = mayor(t.terminado, f.terminado_en); t.desde = mayor(t.desde, f.situacion_desde)
    } else {
      mapa.set(k, { clave: k, columna: c, trabajo_id: f.trabajo_id, trabajo_tipo: f.trabajo_tipo, donde_se_hace: f.donde_se_hace, equiposTarjeta: [equipoTarjeta(f)], plan_id: f.plan_id || null, cliente: f.cliente || null,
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

/**
 * «Dar entrada en el taller» (2.4 b) en una tarjeta de «Recogido, de camino». Es la misma operación que ya usa la pantalla
 * del trabajo (`trabajo_recibir`, #238), por la cola: una anotación por cada fila del trabajo que sigue de camino, entera.
 * Las filas se leen en el momento de confirmar (la tarjeta suma equipos y bloques); si la lectura falla, se dice.
 * Si la base aún no admite la recepción ampliada, se lleva a la pantalla del trabajo, que conserva el paso anterior.
 * Procedencias: las de la recepción más «Lo trae el técnico» (TECNICO, migración 20261215180000, aplicada desde el 15/12),
 * con el mismo texto que el historial «Recibidos». fn_trabajo_recibir no pide qué técnico: queda como autor de la anotación.
 */
function DarEntrada({ cliente, t, ampliada }: { cliente: SupabaseClient; t: Tarjeta; ampliada: boolean | null }) {
  const { anotar, anotaciones } = useCola()
  const id = useId()
  const [abierto, setAbierto] = useState(false)
  const [origen, setOrigen] = useState<OrigenEntradaLeido | ''>('')
  const [notas, setNotas] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nombre = codigoTrabajo(t.trabajo_id)
  // Una entrada de este trabajo ya anotada y sin aplicar todavía: no se ofrece otra (sin cobertura no se duplica).
  const enCamino = anotaciones.filter((a) => a.operacion === 'trabajo_recibir' && Number(a.args.trabajo_id) === t.trabajo_id)
  const pendiente = enCamino.find((a) => a.estado === 'PENDIENTE' || a.estado === 'CONFLICTO')
  const rechazada = enCamino.find((a) => a.estado === 'RECHAZADA')
  if (ampliada === null) return null
  if (!ampliada) {
    return <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/recogida`} aria-label={`Dar entrada en el taller ${nombre}`}>Dar entrada en el taller…</Link>
  }
  if (pendiente) return <p className="pequeno" role="status">Entrada en el taller anotada: se envía sola en cuanto haya conexión.</p>
  const falta = !origen ? 'Elige cómo ha llegado.' : origen === 'OTRO' && !notas.trim() ? 'Con «Otro» hay que escribir una nota.' : null
  const confirmar = async () => {
    if (falta || !origen) return
    setOcupado(true); setError(null)
    try {
      const r = await cliente.from('trabajo_equipos').select('id, equipo_id, cantidad, situacion')
        .eq('trabajo_id', t.trabajo_id).eq('situacion', 'RECOGIDO').eq('anulado', false).order('id')
      if (r.error) throw new Error(`No se han podido leer los equipos del trabajo: ${r.error.message}`)
      // Solo los equipos que enseña la tarjeta (dictamen de Codex sobre b4da7c3): con una búsqueda puesta, los demás
      // equipos de camino del trabajo no se ven ni se confirman, así que no se reciben.
      const vistos = t.equiposTarjeta ?? []
      const filas = ((r.data ?? []) as { id: number; equipo_id: number | null; cantidad: number }[])
        .filter((f) => vistos.some((v) => (v.equipo_id != null ? v.equipo_id === f.equipo_id : v.fila_id === f.id)))
      if (!filas.length) throw new Error('Los equipos de esta tarjeta ya no están de camino. Pulsa «Actualizar».')
      for (const f of filas) {
        await anotar('trabajo_recibir', { trabajo_id: t.trabajo_id, trabajo_equipo_id: f.id, cantidad: null, origen_entrada: origen, notas: notas.trim() || null },
          `Recibido en taller · ${f.equipo_id != null ? 'equipo' : `${f.cantidad} sin identificar`} · ${nombre}`)
      }
      setAbierto(false)
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  return (
    <div className="dar-entrada">
      {rechazada && !abierto && <p className="error pequeno" role="alert">No se aplicó la entrada en el taller: {rechazada.ultimo_error ?? 'rechazada'}</p>}
      {!abierto ? (
        <button type="button" className="secundario" onClick={() => setAbierto(true)} aria-label={`Dar entrada en el taller ${nombre}`}>Dar entrada en el taller</button>
      ) : (
        <form className="form-recibir" aria-label={`Dar entrada en el taller ${nombre}`} onSubmit={(e) => { e.preventDefault(); void confirmar() }}>
          <fieldset className="campo">
            <legend>¿Cómo ha llegado?</legend>
            {ORIGENES_ENTRADA_LECTURA.map((o) => (
              <label key={o.valor}><input type="radio" name={id} checked={origen === o.valor} onChange={() => setOrigen(o.valor)} /> {o.texto}</label>
            ))}
          </fieldset>
          <label className="campo">Notas{origen === 'OTRO' ? ' (obligatorias)' : ' (opcional)'}
            <input value={notas} onChange={(e) => setNotas(e.target.value)} />
          </label>
          <div className="pequeno">
            <p>{t.equipos === 1 ? 'Entra este equipo:' : `Entran estos ${t.equipos} equipos:`}</p>
            <ul className="dar-entrada-lista">{(t.equiposTarjeta ?? []).map((e, i) => <li key={i}>{e.nombre}</li>)}</ul>
            <p className="suave">Solo los de esta tarjeta; si has filtrado, los demás del trabajo no se tocan.</p>
          </div>
          {origen && falta && <p className="suave pequeno" role="status">{falta}</p>}
          <div className="botones">
            <button type="submit" disabled={ocupado || !!falta}>Confirmar la entrada</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setAbierto(false)}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </div>
  )
}

/** `oficina`: ofrece «Entregar trabajo N» en «Por entregar» (la pantalla de entrega admite oficina y administración).
 *  `columna`: #374, enseña solo esa columna (p. ej. Taller → Por entregar). */
export function TableroTaller({ filas, zona, tecnico, oficina, columna, cliente, veTodasLasSalidas = oficina, darEntrada = false }: {
  filas: FilaEquipo[]; zona: string; tecnico: boolean; oficina: boolean; columna?: Columna
  /** 2.4 b): «Dar entrada en el taller» en las tarjetas de «Recogido, de camino» (necesita `cliente`) y, para lo que llega sin
   *  recogida, un enlace a la pantalla del trabajo en las de «En el cliente» de los trabajos de taller. */
  darEntrada?: boolean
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
  // ¿La base admite la recepción ampliada (origen de la entrada)? Solo se pregunta si hay botón que enseñar.
  const conEntrada = darEntrada && !!cliente && completas.some((t) => t.columna === 'camino')
  const [ampliada, setAmpliada] = useState<boolean | null>(null)
  useEffect(() => {
    if (!conEntrada || !cliente) return
    let vivo = true
    admiteRecepcionAmpliada(cliente).then((x) => { if (vivo) setAmpliada(x) })
    return () => { vivo = false }
  }, [cliente, conEntrada])
  const catalogo = useCatalogoTipos(cliente ?? SIN_CLIENTE)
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
                    {/* 2.4 a): encabezada por el trabajo; el plan, debajo, como referencia (#403: sin plan, se dice). */}
                    <p className="tarjeta-trabajo">
                      {!tecnico ? <Link to={`/trabajos/${t.trabajo_id}`}>{codigoTrabajo(t.trabajo_id)}</Link> : <span>{codigoTrabajo(t.trabajo_id)}</span>}
                      {' · '}{nombreTipo(t.trabajo_tipo, catalogo)}
                    </p>
                    <p className="pequeno">
                      {!t.plan_id ? <span className="suave">{TEXTO_SIN_PLAN}</span>
                        : tecnico ? <span className="mono">{t.plan_id}</span> : <Link className="mono" to={`/planes/${t.plan_id}`}>{t.plan_id}</Link>}
                      {t.cliente ? <>{' · '}{t.cliente}</> : null}
                    </p>
                    <p className="suave pequeno">{[t.centro, t.poblacion].filter(Boolean).join(' · ')}</p>
                    <p className="pequeno">
                      {t.equipos} {t.equipos === 1 ? 'equipo' : 'equipos'}
                      {t.zona ? <> · <Insignia tono="neutra">{t.zona}</Insignia></> : null}
                    </p>
                    <Fechas t={t} fechas={fechas} hoy={hoy} veTodo={veTodasLasSalidas} />
                    {oficina && col.clave === 'entregar' && <Link to={`/trabajos/${t.trabajo_id}/entrega`}>Entregar trabajo {t.trabajo_id}</Link>}
                    {conEntrada && cliente && col.clave === 'camino' && t.donde_se_hace === 'TALLER' && <DarEntrada cliente={cliente} t={t} ampliada={ampliada} />}
                    {/* 21/12: lo que llega al taller sin recogida (mensajería del cliente, lo trae él…) sigue «En el cliente»: la entrada se da
                        en la pantalla del trabajo, que pide cuántos llegan de cada bloque. */}
                    {darEntrada && col.clave === 'previsto' && t.donde_se_hace === 'TALLER' && (
                      <p className="dar-entrada-llegado"><Link to={`/trabajos/${t.trabajo_id}/recogida`}
                        aria-label={`Ha llegado al taller: dar entrada ${codigoTrabajo(t.trabajo_id)}`}>¿Ha llegado al taller? Dar entrada</Link></p>
                    )}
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
