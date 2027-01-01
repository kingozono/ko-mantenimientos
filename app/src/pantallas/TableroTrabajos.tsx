// Taller · Tablero de oficina y administración en el PC (01/01/2027, administración: «mejorar y completar la pantalla taller tablero»).
// Cinco columnas: las cuatro de siempre (dónde están los equipos) y «Falta cerrar»: lo ya entregado, o hecho en el centro, que sigue
// abierto. Antes desaparecía del tablero. En «Listos para entregar» va primero lo que nadie ha decidido cómo vuelve (decisión 16/12).
// Cada tarjeta lleva UN botón destacado, el que hace avanzar el trabajo (decisión 16/12, 11.7), y son los mismos de siempre:
// PasoTrabajo, CerrarTrabajo, DarEntrada y las pantallas de entrega y salidas. Aquí no hay reglas nuevas ni escrituras propias.
// El tablero de Equipos (TableroTaller), que también usa el técnico, no cambia. Repositorio público: sin datos.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, type useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { PasoTrabajo } from '../componentes/PasoTrabajo'
import { CabeceraFicha } from '../componentes/ficha/PiezasFicha'
import { Insignia } from '../componentes/ui/Piezas'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { cuandoRelativo, diaCorto, leerFechasTablero, type FechasTablero, type TrabajoTablero } from '../lib/fechasTrabajo'
import { diasParado, leerEquipos, leerTrabajosAbiertos, type FilaEquipo, type TrabajoAbierto } from '../lib/paneles'
import { terminadosPorEntregar } from '../lib/pasoTrabajo'
import { usePedidosHechos } from '../lib/pedidoParada'
import { admiteRecepcionAmpliada } from '../lib/recogida'
import { opcionesEnCliente, useRecogidas } from '../lib/recogidaPrevista'
import { DIAS_AVISO_TALLER } from '../lib/taller'
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { compararUrgencia, useUrgenciaDe } from '../lib/urgencia'
import { TEXTO_SIN_PLAN } from '../lib/vencimientos'
import { COLUMNAS, DarEntrada, tarjetas, type Columna, type Tarjeta } from './TableroTaller'

export type ColumnaTrabajo = Columna | 'cerrar'
export const COLUMNAS_TRABAJO: { clave: ColumnaTrabajo; titulo: string; ayuda: string }[] = [
  ...COLUMNAS,
  { clave: 'cerrar', titulo: 'Entregado o hecho, falta cerrar', ayuda: 'No queda ningún equipo por mover, pero el trabajo sigue abierto' },
]

/** ¿Solo queda cerrarlo (o registrar su resultado)? Ningún equipo por recoger, arreglar ni entregar. Sin equipos leídos, no se afirma. */
export function faltaCerrar(t: Pick<TrabajoAbierto, 'equipos' | 'donde_se_hace'>): boolean {
  const e = t.equipos
  if (!e || e.total + (e.trasladados ?? 0) === 0) return false
  return e.enCliente + e.recogidos + e.enTaller + e.aMedias === 0 && terminadosPorEntregar(e, t.donde_se_hace) === 0
}

/** Una tarjeta del tablero: las de siempre (por equipos) o, en «Falta cerrar», el trabajo entero. */
export type TarjetaTrabajo = Omit<Tarjeta, 'columna'> & { columna: ColumnaTrabajo; trabajo: TrabajoAbierto | null }

export function tarjetasDeTrabajos(filas: FilaEquipo[], abiertos: TrabajoAbierto[] | null): TarjetaTrabajo[] {
  const porId = new Map((abiertos ?? []).map((t) => [Number(t.id), t]))
  const cerrar = (abiertos ?? []).filter(faltaCerrar).map((t): TarjetaTrabajo => ({
    clave: `${t.id}|cerrar`, columna: 'cerrar', trabajo: t, trabajo_id: Number(t.id), trabajo_tipo: t.tipo, donde_se_hace: t.donde_se_hace,
    plan_id: t.plan_id, cliente: t.cliente || null, centro: t.centro || null, poblacion: null, zona: null,
    equipos: t.equipos!.total, dias: diasParado(t), terminado: null, desde: null,
  }))
  return [...tarjetas(filas).map((t): TarjetaTrabajo => ({ ...t, trabajo: porId.get(Number(t.trabajo_id)) ?? null })), ...cerrar]
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Cliente, centro, población, plan, técnico, código T-00000 y modelo o número de serie de sus equipos. */
export function coincideTarjeta(t: TarjetaTrabajo, texto: string): boolean {
  const q = normalizar(texto.trim())
  if (!q) return true
  return normalizar([codigoTrabajo(t.trabajo_id), t.plan_id, t.cliente, t.centro, t.poblacion, t.trabajo?.tecnico,
    ...(t.equiposTarjeta ?? []).map((e) => e.nombre)].filter(Boolean).join(' ')).includes(q)
}

type Ver = '' | 'sin_salida' | 'entregar' | 'cerrar' | 'viejos'
const VER: Ver[] = ['', 'sin_salida', 'entregar', 'cerrar', 'viejos']
const SIN_TECNICO = '-'
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function TableroTrabajos({ cliente, usuarioId, rol, params, setParams, vistas }: {
  cliente: SupabaseClient; usuarioId: string; rol: 'oficina' | 'administracion'
  params: URLSearchParams; setParams: ReturnType<typeof useSearchParams>[1]
  /** «Trabajo / Tablero» (solo administración). */
  vistas?: ReactNode
}) {
  const hoy = hoyEnEspana()
  const dentroDeTrabajos = useLocation().pathname.startsWith('/trabajos')
  const [filas, setFilas] = useState<FilaEquipo[] | { error: string } | null>(null)
  const [abiertos, setAbiertos] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [vez, setVez] = useState(0)
  const [leyendo, setLeyendo] = useState(true)
  const releer = () => setVez((n) => n + 1)
  useEffect(() => {
    let vivo = true
    setLeyendo(true)
    // Al releer se queda lo que había hasta que llega lo nuevo: el tablero no parpadea al cerrar un trabajo.
    Promise.all([
      leerEquipos(cliente).catch((e: Error) => ({ error: e.message })),
      leerTrabajosAbiertos(cliente).catch((e: Error) => ({ error: e.message })),
    ]).then(([f, t]) => { if (vivo) { setFilas(f); setAbiertos(t); setLeyendo(false) } })
    return () => { vivo = false }
  }, [cliente, vez])
  // «Dar entrada» va por la cola: cuando deja de estar pendiente, el tablero se relee solo.
  const { anotaciones } = useCola()
  const porEnviar = anotaciones.filter((a) => a.operacion === 'trabajo_recibir' && a.estado === 'PENDIENTE').length
  const antes = useRef(porEnviar)
  useEffect(() => { if (porEnviar < antes.current) releer(); antes.current = porEnviar }, [porEnviar])

  const lista = Array.isArray(abiertos) ? abiertos : null
  const todas = useMemo(() => (Array.isArray(filas) ? tarjetasDeTrabajos(filas, lista) : []), [filas, lista])

  // Fechas de las salidas: para cuándo está puesta cada recogida o entrega.
  const clave = useMemo(() => {
    const m = new Map<number, TrabajoTablero>()
    for (const t of todas) {
      if (t.columna === 'cerrar') continue
      const x = m.get(t.trabajo_id) ?? { trabajo_id: t.trabajo_id, plan_id: t.plan_id, porRecoger: false, porEntregar: false }
      if (t.columna === 'previsto') x.porRecoger = true
      if (t.columna === 'entregar') x.porEntregar = true
      m.set(t.trabajo_id, x)
    }
    return JSON.stringify([...m.values()].sort((a, b) => a.trabajo_id - b.trabajo_id))
  }, [todas])
  const [fechas, setFechas] = useState<FechasTablero | null>(null)
  useEffect(() => {
    const trabajos = JSON.parse(clave) as TrabajoTablero[]
    if (trabajos.length === 0) { setFechas(null); return }
    let vivo = true
    leerFechasTablero(cliente, trabajos).then((f) => { if (vivo) setFechas(f) }).catch(() => { if (vivo) setFechas(null) })
    return () => { vivo = false }
  }, [cliente, clave, vez])

  const enCliente = useMemo(() => todas.filter((t) => t.columna === 'previsto' && t.donde_se_hace === 'TALLER' && t.trabajo)
    .map((t) => ({ id: t.trabajo_id, plan_id: t.plan_id, abierto_en: t.trabajo!.abierto_en })), [todas])
  const recogidas = useRecogidas(cliente, enCliente, vez)
  const conPedido = useMemo(() => todas.filter((t) => (t.columna === 'entregar' || t.columna === 'cerrar') && t.plan_id)
    .map((t) => ({ plan_id: t.plan_id!, trabajo_id: t.trabajo_id })), [todas])
  const pedidos = usePedidosHechos(cliente, conPedido, vez)
  const ids = useMemo(() => [...new Set(todas.map((t) => t.trabajo_id))], [todas])
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, ids, todas)
  const catalogo = useCatalogoTipos(cliente)
  const hayCamino = todas.some((t) => t.columna === 'camino')
  const [ampliada, setAmpliada] = useState<boolean | null>(null)
  useEffect(() => {
    if (!hayCamino) return
    let vivo = true
    admiteRecepcionAmpliada(cliente).then((x) => { if (vivo) setAmpliada(x) })
    return () => { vivo = false }
  }, [cliente, hayCamino])

  /** «Sin salida puesta» es una ausencia: solo se afirma si se han leído las salidas y ninguna parada de su plan queda en duda. */
  const sinSalida = (t: TarjetaTrabajo) => {
    // Lo que se hace en el centro no se recoge: no le falta ninguna recogida.
    if (t.columna !== 'entregar' && !(t.columna === 'previsto' && t.donde_se_hace === 'TALLER')) return false
    const que = t.columna === 'previsto' ? 'recogida' as const : 'entrega' as const
    const f = fechas?.porTrabajo.get(t.trabajo_id)
    return !!fechas?.previstas && !fechas.sinAsignar[que].has(t.trabajo_id) && !(que === 'recogida' ? f?.recogidaPrevista : f?.entregaPrevista)
  }
  const parado = (t: TarjetaTrabajo) => (t.trabajo ? diasParado(t.trabajo) : t.dias)
  const viejo = (t: TarjetaTrabajo) => (parado(t) ?? 0) > DIAS_AVISO_TALLER

  const busca = params.get('buscar') ?? '', tecnico = params.get('tecnico') ?? '', tipo = params.get('tipo_trabajo') ?? ''
  const pedido = (params.get('columna') ?? '') as Ver
  const ver: Ver = VER.includes(pedido) ? pedido : ''
  const poner = (cambios: Record<string, string>) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) if (v) n.set(k, v); else n.delete(k)
    setParams(n, { replace: true })
  }
  const filtradas = todas.filter((t) => coincideTarjeta(t, busca) && (!tipo || t.trabajo_tipo === tipo)
    && (!tecnico || (tecnico === SIN_TECNICO ? !!t.trabajo && !t.trabajo.tecnico_id : t.trabajo?.tecnico_id === tecnico)))
  const pasa: Record<Ver, (t: TarjetaTrabajo) => boolean> = {
    '': () => true, sin_salida: (t) => t.columna === 'previsto' && sinSalida(t), entregar: (t) => t.columna === 'entregar',
    cerrar: (t) => t.columna === 'cerrar', viejos: viejo,
  }
  const cuantos = (v: Ver) => new Set(filtradas.filter(pasa[v]).map((t) => t.trabajo_id)).size
  const visibles = filtradas.filter(pasa[ver]).sort((a, b) =>
    // En «Listos para entregar», lo que nadie ha decidido cómo vuelve va primero. Después, urgencia y tiempo parado.
    (a.columna === 'entregar' && b.columna === 'entregar' ? Number(sinSalida(b)) - Number(sinSalida(a)) : 0)
    || compararUrgencia(urg?.de(a.trabajo_id) ?? null, urg?.de(b.trabajo_id) ?? null) || (parado(b) ?? -1) - (parado(a) ?? -1) || a.trabajo_id - b.trabajo_id)
  const columnas = COLUMNAS_TRABAJO.filter((c) => (ver === 'sin_salida' ? c.clave === 'previsto' : ver === 'entregar' || ver === 'cerrar' ? c.clave === ver : true))
  const tecnicos = [...new Map((lista ?? []).filter((t) => t.tecnico_id).map((t) => [t.tecnico_id!, t.tecnico ?? 'Técnico asignado'])).entries()]
  const tipos = [...new Set(todas.map((t) => t.trabajo_tipo).filter((x): x is NonNullable<typeof x> => !!x))]
  const conFiltros = !!(busca || tecnico || tipo || ver)

  const botones: { v: Ver; texto: string; aviso?: boolean }[] = [
    { v: '', texto: 'Todo' }, { v: 'sin_salida', texto: 'Por recoger sin salida', aviso: true }, { v: 'entregar', texto: 'Por entregar' },
    { v: 'cerrar', texto: 'Falta cerrar', aviso: true }, { v: 'viejos', texto: `Más de ${DIAS_AVISO_TALLER} días parados`, aviso: true },
  ]
  const actualizar = <button type="button" className="secundario" onClick={releer} disabled={leyendo}>{leyendo ? 'Actualizando…' : 'Actualizar'}</button>
  const sub = 'Dónde está cada trabajo y qué le falta para terminar.'

  return (
    <section className="fv tt">
      {dentroDeTrabajos
        ? <div className="tt-titulo"><div><h1>Taller</h1><p className="suave">{sub}</p></div><div className="tt-acciones-cab">{vistas}{actualizar}</div></div>
        : <CabeceraFicha etiqueta="Trabajos" titulo="Taller" secundaria={sub} accion={<div className="tt-acciones-cab">{vistas}{actualizar}</div>} />}
      <div className="tt-ver" role="group" aria-label="Qué ver">
        {botones.map(({ v, texto, aviso }) => {
          const n = Array.isArray(filas) ? cuantos(v) : null
          return (
            <button key={v} type="button" className={`tt-chip${aviso && n ? ' pendiente' : ''}`} aria-pressed={ver === v}
              onClick={() => poner({ columna: ver === v ? '' : v })}>{texto}{n != null ? ` (${n})` : ''}</button>
          )
        })}
      </div>
      <form className="tt-filtros" aria-label="Filtros del tablero" onSubmit={(e) => e.preventDefault()}>
        <label className="tt-buscar">Buscar
          <input type="search" value={busca} placeholder="Cliente, centro, plan, nº de serie o código T" onChange={(e) => poner({ buscar: e.target.value })} />
        </label>
        <label>Técnico
          <select value={tecnico} onChange={(e) => poner({ tecnico: e.target.value })}>
            <option value="">Todos</option>{tecnicos.map(([id, n]) => <option key={id} value={id}>{n}</option>)}<option value={SIN_TECNICO}>Sin técnico</option>
          </select>
        </label>
        <label>Tipo
          <select value={tipo} onChange={(e) => poner({ tipo_trabajo: e.target.value })}>
            <option value="">Todos</option>{tipos.map((t) => <option key={t} value={t}>{nombreTipo(t, catalogo)}</option>)}
          </select>
        </label>
        {conFiltros && <button type="button" className="secundario" onClick={() => poner({ buscar: '', tecnico: '', tipo_trabajo: '', columna: '' })}>Quitar filtros</button>}
      </form>
      <AvisoUrgencia aviso={avisoUrg} />
      {abiertos && 'error' in abiertos && (
        <p className="error" role="alert">No se han podido leer los trabajos abiertos: {abiertos.error}. Falta la columna de los que están por cerrar.</p>
      )}
      {filas === null ? <p className="suave">Cargando el taller…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se ha podido leer el taller: {filas.error}</p>
        : visibles.length === 0 ? (
          <p className="tt-nada">{todas.length === 0 ? 'No hay ningún trabajo en marcha.' : ver === 'entregar' && !busca && !tecnico && !tipo ? 'No hay nada terminado por entregar.'
            : ver === 'cerrar' && !busca && !tecnico && !tipo ? 'No queda ningún trabajo por cerrar.' : 'Ningún trabajo cumple esos filtros.'}</p>
        ) : (
          <div className={`tt-tablero${columnas.length === 1 ? ' una' : ''}`} role="group" aria-label="Tablero del taller"
            style={columnas.length === 1 ? undefined : { ['--tt-columnas' as string]: columnas.map((c) => (visibles.some((t) => t.columna === c.clave) ? 'minmax(0, 1.5fr)' : 'minmax(0, 1fr)')).join(' ') }}>
            {columnas.map((col) => {
              const suyas = visibles.filter((t) => t.columna === col.clave)
              const equipos = suyas.reduce((n, t) => n + t.equipos, 0)
              return (
                <section key={col.clave} className={`tt-columna tt-${col.clave}`} aria-label={col.titulo}>
                  <div className="tt-columna-cab">
                    <h2>{col.titulo} <span className="tt-n">{suyas.length}</span></h2>
                    <p>{suyas.length ? plural(equipos, 'equipo', 'equipos') : 'Nada aquí'}</p>
                  </div>
                  {suyas.length > 0 && <ul>{suyas.map((t) => (
                    <li key={t.clave} className={`tt-tarjeta${claseUrgencia(urg?.de(t.trabajo_id) ?? null, urg?.catalogo ?? null)}`}>
                      <div className="tt-tarjeta-cab">
                        <Link className="tt-codigo mono" to={`/trabajos/${t.trabajo_id}`}>{codigoTrabajo(t.trabajo_id)}</Link>
                        <span className="suave">{nombreTipo(t.trabajo_tipo, catalogo)}</span>
                        <MarcaUrgencia nivel={urg?.de(t.trabajo_id) ?? null} catalogo={urg?.catalogo ?? null} hasta={urg?.guardada(t.trabajo_id)?.urgencia_hasta} />
                      </div>
                      {t.cliente && <p className="tt-cliente">{t.cliente}</p>}
                      <p className="suave pequeno">{[t.centro, t.poblacion].filter(Boolean).join(' · ')}</p>
                      <p className="pequeno tt-plan">{t.plan_id ? <Link className="mono" to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : <span className="suave">{TEXTO_SIN_PLAN}</span>}
                        {t.zona && <span className="suave">zona {t.zona}</span>}</p>
                      <Equipos t={t} />
                      <Linea t={t} fechas={fechas} hoy={hoy} sinSalida={sinSalida(t)} />
                      <p className="pequeno tt-pie">
                        {t.trabajo && (t.trabajo.tecnico ? <span>{t.trabajo.tecnico}</span> : <Insignia tono="aviso">Sin técnico</Insignia>)}
                        {parado(t) != null && <span className={viejo(t) ? 'tt-viejo' : 'suave'}>{parado(t) === 0 ? 'Movido hoy' : `${plural(parado(t)!, 'día', 'días')} parado`}</span>}
                      </p>
                      {pedidos && t.plan_id && (t.columna === 'entregar' || t.columna === 'cerrar') && !pedidos.trabajos.has(t.trabajo_id) && (
                        <p className="tt-pedido pequeno">Sin pedido. <Link to={`/pedidos/borradores/${t.trabajo_id}`}>Preparar pedido</Link></p>
                      )}
                      <div className="tt-hacer">{accion(t)}</div>
                    </li>
                  ))}</ul>}
                </section>
              )
            })}
          </div>
        )}
      <p className="suave pequeno">Para ver los equipos uno a uno, <Link to="/equipos">Equipos</Link>.</p>
    </section>
  )

  /** El botón que hace avanzar el trabajo en su columna y, en segundo plano, la otra salida posible. */
  function accion(t: TarjetaTrabajo): ReactNode {
    const nombre = codigoTrabajo(t.trabajo_id)
    const verTrabajo = <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}`} aria-label={`Ver el trabajo ${nombre}`}>Ver el trabajo</Link>
    if (t.columna === 'previsto') {
      if (t.donde_se_hace !== 'TALLER' || !t.trabajo) return verTrabajo
      const o = opcionesEnCliente({ id: t.trabajo_id, plan_id: t.plan_id, abierto_en: t.trabajo.abierto_en }, rol, recogidas)
      return <>
        {o.principal && <Link className="boton" to={o.principal.a} aria-label={`${o.principal.texto} · ${nombre}`}>{o.principal.texto}</Link>}
        {o.secundaria && <Link className="boton secundario" to={o.secundaria.a} aria-label={`${o.secundaria.texto} · ${nombre}`}>{o.secundaria.texto}</Link>}
        {o.notas.filter((n) => n.aviso).map((n) => <p key={n.texto} className="paso-nota ambar">{n.texto}</p>)}
      </>
    }
    if (t.columna === 'camino') return t.donde_se_hace === 'TALLER' ? <DarEntrada cliente={cliente} t={t as Tarjeta} ampliada={ampliada} destacado /> : verTrabajo
    if (t.columna === 'taller') {
      return rol === 'administracion'
        ? <Link className="boton" to={`/taller?trabajo=${t.trabajo_id}`} aria-label={`Seguir en el taller ${nombre}`}>Seguir en el taller</Link> : verTrabajo
    }
    if (t.columna === 'entregar') {
      const entregar = (clase: string) => <Link className={clase} to={`/trabajos/${t.trabajo_id}/entrega`} aria-label={`Entregar trabajo ${t.trabajo_id}`}>Entregar</Link>
      // Sin plan, una salida no lo puede llevar (la parada necesita plan): se entrega directamente, como en «Terminados sin entrega».
      return sinSalida(t) && t.plan_id
        ? <><Link className="boton" to={`/salidas/nueva?entrega=${t.trabajo_id}`} aria-label={`Preparar la entrega de ${nombre}`}>Preparar entrega</Link>{entregar('boton secundario')}</>
        : entregar('boton')
    }
    const x = t.trabajo!
    return <>
      <PasoTrabajo cliente={cliente} usuarioId={usuarioId} rol={rol} recogidas={recogidas} alHacer={releer}
        trabajo={{ id: x.id, tipo: x.tipo, estado: 'ABIERTO', donde_se_hace: x.donde_se_hace, equipos: x.equipos, plan_id: x.plan_id, abierto_en: x.abierto_en,
          se_puede_cerrar: x.se_puede_cerrar, motivo_no_cerrable: x.motivo_no_cerrable, alcance_vigente: x.alcance_vigente, pendientes: x.pendientes,
          completo: x.completo, fecha_ultimo_terminado: x.fecha_ultimo_terminado }} />
      {x.se_puede_cerrar === true && <div className="tt-cerrar-boton"><CerrarTrabajo cliente={cliente} usuarioId={usuarioId} alCerrar={releer}
        trabajo={{ trabajo_id: x.id, estado: 'ABIERTO', se_puede_cerrar: x.se_puede_cerrar, motivo_no_cerrable: x.motivo_no_cerrable }} /></div>}
    </>
  }
}

/** Cuántos y cuáles: se despliega para ver los números de serie. Con parte ya terminada, la barra de avance. */
function Equipos({ t }: { t: TarjetaTrabajo }) {
  const e = t.trabajo?.equipos
  const total = e?.total ?? 0, hechos = e ? e.terminados + e.entregados : 0
  const nombres = t.equiposTarjeta ?? []
  return (
    <>
      {nombres.length === 0 ? <p className="pequeno">{plural(t.equipos, 'equipo', 'equipos')}</p> : (
        <details className="tt-equipos"><summary>{plural(t.equipos, 'equipo', 'equipos')}{total > t.equipos ? ` de ${total}` : ''}</summary>
          <ul>{nombres.map((n, i) => <li key={i}>{n.nombre}</li>)}</ul></details>
      )}
      {t.columna === 'taller' && total > 0 && (
        <div className="tt-avance"><progress value={hechos} max={total} aria-label={`Terminados de ${codigoTrabajo(t.trabajo_id)}`} /><span className="suave pequeno">{hechos} de {total} terminados</span></div>
      )}
    </>
  )
}

/** La fecha que importa en cada columna. */
function Linea({ t, fechas, hoy, sinSalida }: { t: TarjetaTrabajo; fechas: FechasTablero | null; hoy: string; sinSalida: boolean }) {
  const f = fechas?.porTrabajo.get(t.trabajo_id)
  const el = (texto: string, d: string) => <span>{texto} {diaCorto(d, hoy)} <span className="suave">({cuandoRelativo(d, hoy)})</span></span>
  const partes: ReactNode[] = []
  if (t.columna === 'previsto') {
    if (t.donde_se_hace === 'CENTRO') partes.push(<span>Se hace en el centro</span>)
    else if (f?.recogidaPrevista) partes.push(el('Recogida prevista', f.recogidaPrevista))
    else if (sinSalida) partes.push(<Insignia tono="aviso">Sin salida prevista</Insignia>)
  } else if (t.columna === 'camino') {
    const d = f?.recogido ?? t.desde; if (d) partes.push(el('Recogido el', d))
  } else if (t.columna === 'taller') {
    if (f?.recogido) partes.push(el('Recogido el', f.recogido))
  } else if (t.columna === 'entregar') {
    if (t.terminado) partes.push(el('Terminado el', t.terminado))
    if (f?.entregaPrevista) partes.push(el('Entrega prevista', f.entregaPrevista))
    else if (sinSalida) partes.push(<Insignia tono="aviso">Sin entrega prevista</Insignia>)
  } else {
    const e = t.trabajo?.equipos
    partes.push(<span>{e && e.entregados > 0 ? 'Todo entregado' : t.donde_se_hace === 'CENTRO' ? 'Hecho en el centro' : 'Sin equipos por mover'}</span>)
  }
  return partes.length ? <p className="pequeno tt-fechas">{partes.map((p, i) => <span key={i}>{p}</span>)}</p> : null
}
