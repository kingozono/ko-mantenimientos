// «Trabajos en marcha»: el tablero de oficina y administración en el PC, pestaña «Tablero» de Trabajos (01/01/2027, administración: «mejorar y completar la pantalla taller tablero»).
// Cinco columnas: las cuatro de siempre (dónde están los equipos) y «Falta cerrar»: lo ya entregado, o hecho en el centro, que sigue
// abierto. Antes desaparecía del tablero. En «Listos para entregar» va primero lo que nadie ha decidido cómo vuelve (decisión 16/12).
// Vista de conjunto (administración, 01/01/2027, 12:23): cada trabajo sale resumido (código, tipo, centro y lo que le pasa) y al pulsarlo se
// abre su detalle con el botón que toca. «Detalle» los abre todos; una columna sola, también.
// Cada tarjeta lleva UN botón destacado, el que hace avanzar el trabajo (decisión 16/12, 11.7), y son los mismos de siempre:
// PasoTrabajo, CerrarTrabajo, DarEntrada y las pantallas de entrega y salidas. Aquí no hay reglas nuevas ni escrituras propias.
// El tablero de Equipos (TableroTaller), que también usa el técnico, no cambia. Repositorio público: sin datos.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, type useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { PasoTrabajo } from '../componentes/PasoTrabajo'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { useCola } from '../lib/cola/ProveedorCola'
import { hoyEnEspana } from '../lib/fechas'
import { cuandoRelativo, diaCorto, leerFechasTablero, type FechasTablero, type TrabajoTablero } from '../lib/fechasTrabajo'
import { diasParado, leerEquipos, leerTrabajosAbiertos, type FilaEquipo, type TrabajoAbierto } from '../lib/paneles'
import { faltaResultado, terminadosPorEntregar } from '../lib/pasoTrabajo'
import { usePedidosHechos } from '../lib/pedidoParada'
import { admiteRecepcionAmpliada } from '../lib/recogida'
import { opcionesEnCliente, useRecogidas } from '../lib/recogidaPrevista'
import { DIAS_AVISO_TALLER } from '../lib/taller'
import { codigoDeTipo, nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { usePorConfirmar } from '../lib/porConfirmar'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { compararUrgencia, useUrgenciaDe } from '../lib/urgencia'
import { TEXTO_SIN_PLAN } from '../lib/vencimientos'
import { COLUMNAS, DarEntrada, tarjetas, type Columna, type Tarjeta } from './TableroTaller'

export type ColumnaTrabajo = Columna | 'cerrar'
/** `corto`: el rótulo de la cabecera; `titulo`, el de siempre, para lectores de pantalla y la ayuda. */
const CORTO: Record<ColumnaTrabajo, string> = { previsto: 'En el cliente', camino: 'De camino', taller: 'En el taller', entregar: 'Por entregar', cerrar: 'Falta cerrar' }
export const COLUMNAS_TRABAJO: { clave: ColumnaTrabajo; titulo: string; ayuda: string; corto: string }[] = [
  ...COLUMNAS.map((c) => ({ ...c, corto: CORTO[c.clave] })),
  { clave: 'cerrar', titulo: 'Entregado o hecho, falta cerrar', ayuda: 'No queda ningún equipo por mover, pero el trabajo sigue abierto', corto: CORTO.cerrar },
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

type Aviso = 'por_confirmar' | 'sin_salida' | 'sin_pedido' | 'urgentes' | 'viejos'
/** Una columna sola (se pulsa su cabecera) o un aviso. Va en la dirección: `columna=entregar` ya existía. */
type Ver = '' | ColumnaTrabajo | Aviso
const AVISOS: { v: Aviso; texto: string }[] = [
  { v: 'urgentes', texto: 'Urgentes' }, { v: 'por_confirmar', texto: 'Por confirmar' }, { v: 'sin_salida', texto: 'Sin salida puesta' },
  { v: 'sin_pedido', texto: 'Sin pedido' }, { v: 'viejos', texto: `Más de ${DIAS_AVISO_TALLER} días parados` },
]
const esColumna = (v: string): v is ColumnaTrabajo => COLUMNAS_TRABAJO.some((c) => c.clave === v)
const esVer = (v: string): v is Ver => v === '' || esColumna(v) || AVISOS.some((a) => a.v === v)

/** Resumen o detalle: lo que eligió esta persona en este navegador. Sin almacenamiento, resumen. */
const CLAVE_MODO = 'taller-tablero-detalle'
const leerModo = () => { try { return localStorage.getItem(CLAVE_MODO) === '1' } catch { return false } }
const guardarModo = (x: boolean) => { try { localStorage.setItem(CLAVE_MODO, x ? '1' : '0') } catch { /* sin almacenamiento: vale hasta salir */ } }
/** Al volver a la ventana, el tablero se relee si lo que enseña tiene más de este tiempo. */
const CADUCA_MS = 60_000
const SIN_TECNICO = '-'
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function TableroTrabajos({ cliente, usuarioId, rol, params, setParams, pestanas }: {
  cliente: SupabaseClient; usuarioId: string; rol: 'oficina' | 'administracion'
  params: URLSearchParams; setParams: ReturnType<typeof useSearchParams>[1]
  /** Las pestañas de Trabajos; por /taller (enlaces antiguos) no vienen y se ofrece volver a Trabajos. */
  pestanas?: ReactNode
}) {
  const hoy = hoyEnEspana()
  const [filas, setFilas] = useState<FilaEquipo[] | { error: string } | null>(null)
  const [abiertos, setAbiertos] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [vez, setVez] = useState(0)
  const [leyendo, setLeyendo] = useState(true)
  const [leido, setLeido] = useState<Date | null>(null)
  const releer = () => setVez((n) => n + 1)
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible' && leido && Date.now() - leido.getTime() > CADUCA_MS) setVez((n) => n + 1) }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [leido])
  useEffect(() => {
    let vivo = true
    setLeyendo(true)
    // Al releer se queda lo que había hasta que llega lo nuevo: el tablero no parpadea al cerrar un trabajo.
    Promise.all([
      leerEquipos(cliente).catch((e: Error) => ({ error: e.message })),
      leerTrabajosAbiertos(cliente).catch((e: Error) => ({ error: e.message })),
    ]).then(([f, t]) => { if (vivo) { setFilas(f); setAbiertos(t); setLeyendo(false); setLeido(new Date()) } })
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
  // 01/01/2027: los que abrió el técnico y la oficina aún no ha confirmado.
  const confirmables = usePorConfirmar(cliente, vez)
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
  const enDireccion = params.get('columna') ?? ''
  const ver: Ver = esVer(enDireccion) ? enDireccion : ''
  const sinPedido = (t: TarjetaTrabajo) => !!pedidos && !!t.plan_id && (t.columna === 'entregar' || t.columna === 'cerrar') && !pedidos.trabajos.has(t.trabajo_id)
  const destacado = (t: TarjetaTrabajo) => !!claseUrgencia(urg?.de(t.trabajo_id) ?? null, urg?.catalogo ?? null)
  const poner = (cambios: Record<string, string>) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) if (v) n.set(k, v); else n.delete(k)
    setParams(n, { replace: true })
  }
  const filtradas = todas.filter((t) => coincideTarjeta(t, busca) && (!tipo || t.trabajo_tipo === tipo)
    && (!tecnico || (tecnico === SIN_TECNICO ? !!t.trabajo && !t.trabajo.tecnico_id : t.trabajo?.tecnico_id === tecnico)))
  const sinConfirmar = (t: TarjetaTrabajo) => confirmables?.has(t.trabajo_id) ?? false
  const pasa: Record<Aviso, (t: TarjetaTrabajo) => boolean> = { por_confirmar: sinConfirmar, sin_salida: sinSalida, sin_pedido: sinPedido, urgentes: destacado, viejos: viejo }
  const pasaVer = (t: TarjetaTrabajo) => (ver === '' ? true : esColumna(ver) ? t.columna === ver : pasa[ver](t))
  const cuantos = (f: (t: TarjetaTrabajo) => boolean) => new Set(filtradas.filter(f).map((t) => t.trabajo_id)).size
  const visibles = filtradas.filter(pasaVer).sort((a, b) =>
    // En «Listos para entregar», lo que nadie ha decidido cómo vuelve va primero. Después, urgencia y tiempo parado.
    (a.columna === 'entregar' && b.columna === 'entregar' ? Number(sinSalida(b)) - Number(sinSalida(a)) : 0)
    || compararUrgencia(urg?.de(a.trabajo_id) ?? null, urg?.de(b.trabajo_id) ?? null) || (parado(b) ?? -1) - (parado(a) ?? -1) || a.trabajo_id - b.trabajo_id)
  const columnas = COLUMNAS_TRABAJO.filter((c) => !esColumna(ver) || c.clave === ver)
  const tecnicos = [...new Map((lista ?? []).filter((t) => t.tecnico_id).map((t) => [t.tecnico_id!, t.tecnico ?? 'Técnico asignado'])).entries()]
  const tipos = [...new Set(todas.map((t) => t.trabajo_tipo).filter((x): x is NonNullable<typeof x> => !!x))]
  const conFiltros = !!(busca || tecnico || tipo || ver)

  // Abiertas: en «Detalle» o con una columna sola, todas; en «Resumen», la que se pulsa (una a la vez, para no perder el conjunto).
  const [detalle, setDetalle] = useState(leerModo)
  const todasAbiertas = detalle || columnas.length === 1
  const [pulsadas, setPulsadas] = useState<Record<string, boolean>>({})
  useEffect(() => { setPulsadas({}) }, [todasAbiertas])
  const abierta = (t: TarjetaTrabajo) => pulsadas[t.clave] ?? todasAbiertas
  const pulsar = (t: TarjetaTrabajo) => setPulsadas((p) => (todasAbiertas ? { ...p, [t.clave]: !abierta(t) } : { [t.clave]: !abierta(t) }))
  const cambiarModo = (x: boolean) => { setDetalle(x); guardarModo(x) }
  const ancho = (c: ColumnaTrabajo) => {
    const suyas = visibles.filter((t) => t.columna === c)
    return suyas.length === 0 ? 'minmax(104px, 0.6fr)' : !todasAbiertas && suyas.some(abierta) ? 'minmax(0, 1.9fr)' : 'minmax(0, 1fr)'
  }
  const avisos = AVISOS.map((a) => ({ ...a, n: cuantos(pasa[a.v]) })).filter((a) => a.n > 0 || ver === a.v)
  const trabajos = cuantos(() => true)
  const totalEquipos = filtradas.reduce((n, t) => n + t.equipos, 0)

  return (
    <section className="fv tt">
      <header className="tt-cab">
        <div className="tt-cab-texto">
          <h1>Trabajos en marcha</h1>
          {Array.isArray(filas) && <p>{plural(trabajos, 'trabajo', 'trabajos')} y {plural(totalEquipos, 'equipo', 'equipos')}, del cliente al cierre.</p>}
        </div>
        <div className="tt-acciones-cab">
          {leido && <span className="suave pequeno">A las {leido.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })}</span>}
          <button type="button" className="secundario" onClick={releer} disabled={leyendo}>{leyendo ? 'Actualizando…' : 'Actualizar'}</button>
          <Link className="boton" to="/trabajos/nuevo">Nuevo trabajo</Link>
        </div>
      </header>
      {pestanas ?? <p><Link to="/trabajos">Ir a Trabajos</Link></p>}
      <form className="tt-filtros" aria-label="Filtros del tablero" onSubmit={(e) => e.preventDefault()}>
        <input type="search" aria-label="Buscar" value={busca} placeholder="Buscar cliente, centro, plan, nº de serie o código T" onChange={(e) => poner({ buscar: e.target.value })} />
        <select aria-label="Técnico" value={tecnico} onChange={(e) => poner({ tecnico: e.target.value })}>
          <option value="">Todos los técnicos</option>{tecnicos.map(([id, n]) => <option key={id} value={id}>{n}</option>)}<option value={SIN_TECNICO}>Sin técnico</option>
        </select>
        <select aria-label="Tipo" value={tipo} onChange={(e) => poner({ tipo_trabajo: e.target.value })}>
          <option value="">Todos los tipos</option>{tipos.map((t) => <option key={t} value={t}>{nombreTipo(t, catalogo)}</option>)}
        </select>
        <div className="tt-modo" role="group" aria-label="Cómo se ven los trabajos">
          <button type="button" aria-pressed={!detalle} onClick={() => cambiarModo(false)}>Resumen</button>
          <button type="button" aria-pressed={detalle} onClick={() => cambiarModo(true)}>Detalle</button>
        </div>
      </form>
      {(avisos.length > 0 || conFiltros) && (
        <div className="tt-ver" role="group" aria-label="Avisos">
          {avisos.map((a) => (
            <button key={a.v} type="button" className={`tt-chip${a.v === 'urgentes' || a.v === 'viejos' ? ' rojo' : ''}`} aria-pressed={ver === a.v}
              onClick={() => poner({ columna: ver === a.v ? '' : a.v })}>{a.texto} ({a.n})</button>
          ))}
          {conFiltros && <button type="button" className="tt-quitar" onClick={() => poner({ buscar: '', tecnico: '', tipo_trabajo: '', columna: '' })}>Quitar filtros</button>}
        </div>
      )}
      <AvisoUrgencia aviso={avisoUrg} />
      {abiertos && 'error' in abiertos && (
        <p className="error" role="alert">No se han podido leer los trabajos abiertos: {abiertos.error}. Falta la columna de los que están por cerrar.</p>
      )}
      {filas === null ? <p className="suave">Cargando los trabajos…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se han podido leer los equipos: {filas.error}</p>
        : todas.length === 0 ? <p className="tt-nada">No hay ningún trabajo en marcha.</p>
        : (
          <div className={`tt-tablero${columnas.length === 1 ? ' una' : ''}`} role="group" aria-label="Trabajos en marcha"
            style={columnas.length === 1 ? undefined : { ['--tt-columnas' as string]: columnas.map((c) => ancho(c.clave)).join(' ') }}>
            {columnas.map((col) => {
              const suyas = visibles.filter((t) => t.columna === col.clave)
              return (
                <section key={col.clave} className={`tt-columna tt-${col.clave}${suyas.length ? '' : ' vacia'}`} aria-label={col.titulo}>
                  <h2><button type="button" className="tt-etapa" title={`${col.titulo}. ${col.ayuda}`} aria-pressed={ver === col.clave}
                    aria-label={`${col.corto} (${suyas.length})`} onClick={() => poner({ columna: ver === col.clave ? '' : col.clave })}>
                    <span className="tt-etapa-icono"><IconoEtapa etapa={col.clave} /></span>
                    <span className="tt-etapa-n">{suyas.length}</span>
                    <span className="tt-etapa-texto">{col.corto}</span>
                  </button></h2>
                  {suyas.length === 0 ? <p className="tt-nadie">Nada</p> : <ul>{suyas.map(ficha)}</ul>}
                </section>
              )
            })}
          </div>
        )}
      <p className="suave pequeno">{columnas.length === 1 ? 'Pulsa otra vez la cabecera para volver al tablero entero. ' : 'Pulsa un trabajo para abrirlo, o la cabecera de una columna para verla sola. '}
        Los equipos, uno a uno, en <Link to="/equipos">Equipos</Link>.</p>
    </section>
  )

  /** La tarjeta: resumen siempre a la vista (todo él es el botón) y, abierta, el detalle con lo que toca hacer.
   *  Función de pintado y no componente: un componente declarado aquí dentro perdería lo escrito en sus formularios al releer. */
  function ficha(t: TarjetaTrabajo) {
    const nivel = urg?.de(t.trabajo_id) ?? null, dias = parado(t), ab = abierta(t), id = `tt-${t.clave.replace('|', '-')}`
    const senal = senalDe(t, fechas, hoy, sinSalida(t))
    const tipoNombre = nombreTipo(t.trabajo_tipo, catalogo)
    const e = t.trabajo?.equipos
    return (
      <li key={t.clave} className={`tt-tarjeta${claseUrgencia(nivel, urg?.catalogo ?? null)}${ab ? ' abierta' : ''}`}>
        <button type="button" className="tt-resumen" aria-expanded={ab} aria-controls={id} onClick={() => pulsar(t)}>
          <span className="tt-linea1">
            <span className="tt-tipo" aria-hidden="true"><IconoTipoTrabajo codigo={codigoDeTipo(t.trabajo_tipo) as Parameters<typeof IconoTipoTrabajo>[0]['codigo']} /></span>
            <span className="tt-codigo mono">{codigoTrabajo(t.trabajo_id)}</span>
            {!!dias && <span className={`tt-dias${viejo(t) ? ' viejo' : ''}`} title={`${plural(dias, 'día', 'días')} sin moverse`}>{dias} d</span>}
          </span>
          <span className="tt-centro" title={t.centro || t.cliente || undefined}>{t.centro || t.cliente || 'Sin centro'}</span>
          <span className="tt-nombre-tipo">{tipoNombre} · {plural(t.equipos, 'equipo', 'equipos')}</span>
          <span className="tt-senales">
            <MarcaUrgencia nivel={nivel} catalogo={urg?.catalogo ?? null} hasta={urg?.guardada(t.trabajo_id)?.urgencia_hasta} />
            {sinConfirmar(t) && <Insignia tono="aviso">Por confirmar</Insignia>}
            {senal && <Insignia tono={senal.tono}>{senal.texto}</Insignia>}
            {sinPedido(t) && <Insignia tono="aviso">Sin pedido</Insignia>}
            {t.trabajo && !t.trabajo.tecnico_id && <Insignia tono="aviso">Sin técnico</Insignia>}
          </span>
          {t.columna === 'taller' && e && e.total > 0 && (
            <span className="tt-avance"><progress value={e.terminados + e.entregados} max={e.total} aria-label={`Terminados de ${codigoTrabajo(t.trabajo_id)}`} />{e.terminados + e.entregados} de {e.total}</span>
          )}
        </button>
        {ab && (
          <div className="tt-detalle" id={id}>
            <div className="tt-hacer">{accion(t)}</div>
            <dl>
              {t.cliente && <div><dt>Cliente</dt><dd className="tt-una-linea" title={t.cliente}>{t.cliente}</dd></div>}
              {t.poblacion && <div><dt>Localidad</dt><dd className="tt-una-linea" title={t.poblacion}>{t.poblacion}</dd></div>}
              <div><dt>Plan</dt><dd>{t.plan_id ? <Link className="mono" to={`/planes/${t.plan_id}`}>{t.plan_id}</Link> : TEXTO_SIN_PLAN}{t.zona && <span className="suave"> · zona {t.zona}</span>}</dd></div>
              {t.trabajo && <div><dt>Técnico</dt><dd className="tt-una-linea" title={t.trabajo.tecnico ?? undefined}>{t.trabajo.tecnico ?? 'Sin técnico'}</dd></div>}
              {fechasDe(t, fechas, hoy).map(([que, cuando]) => <div key={que}><dt>{que}</dt><dd>{cuando}</dd></div>)}
              {(t.equiposTarjeta ?? []).length > 0 && <div><dt>{t.equipos === 1 ? 'Equipo' : 'Equipos'}</dt><dd><ul className="tt-equipos">{t.equiposTarjeta!.map((n, i) => <li key={i}>{n.nombre}</li>)}</ul></dd></div>}
              {/* Siempre la misma fila, hecho o sin hacer: las tarjetas quedan iguales (administración, 01/01/2027). */}
              {pedidos && t.plan_id && (t.columna === 'entregar' || t.columna === 'cerrar') && <div><dt>Pedido</dt><dd>{!sinPedido(t) ? 'Hecho' : <>Sin hacer. <Link to={`/pedidos/borradores/${t.trabajo_id}`}>Preparar pedido</Link></>}</dd></div>}
            </dl>
            <Link className="tt-abrir" to={`/trabajos/${t.trabajo_id}`}>Abrir {codigoTrabajo(t.trabajo_id)}</Link>
          </div>
        )}
      </li>
    )
  }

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

/** Lo que hay que saber de un vistazo, según la columna. */
function senalDe(t: TarjetaTrabajo, fechas: FechasTablero | null, hoy: string, sinSalida: boolean): { texto: string; tono: TonoInsignia } | null {
  const f = fechas?.porTrabajo.get(t.trabajo_id)
  const cuando = (d: string) => { const r = cuandoRelativo(d, hoy); return r === 'hoy' || r === 'mañana' || r === 'ayer' ? r : diaCorto(d, hoy) }
  const puesta = (que: string, d: string) => (d < hoy ? { texto: `${que} del ${diaCorto(d, hoy)} sin hacer`, tono: 'aviso' as const } : { texto: `${que} ${cuando(d)}`, tono: 'info' as const })
  if (t.columna === 'previsto') {
    if (t.donde_se_hace === 'CENTRO') return { texto: 'Se hace allí', tono: 'neutra' }
    return f?.recogidaPrevista ? puesta('Recogida', f.recogidaPrevista) : sinSalida ? { texto: 'Sin salida', tono: 'aviso' } : null
  }
  if (t.columna === 'camino') return { texto: 'Falta darle entrada', tono: 'aviso' }
  if (t.columna === 'taller') return null
  if (t.columna === 'entregar') return f?.entregaPrevista ? puesta('Entrega', f.entregaPrevista) : sinSalida ? { texto: 'Sin salida', tono: 'aviso' } : null
  return t.trabajo?.se_puede_cerrar === true ? { texto: 'Listo para cerrar', tono: 'ok' } : faltaResultado(t.trabajo?.motivo_no_cerrable) ? { texto: 'Falta el resultado', tono: 'aviso' } : null
}

/** Las fechas que constan, con cuánto hace o cuánto falta. */
function fechasDe(t: TarjetaTrabajo, fechas: FechasTablero | null, hoy: string): [string, string][] {
  const f = fechas?.porTrabajo.get(t.trabajo_id)
  const l: [string, string | null | undefined][] = []
  if (t.columna === 'previsto') l.push(['Recogida', f?.recogidaPrevista])
  if (t.columna === 'camino') l.push(['Recogido', f?.recogido ?? t.desde])
  if (t.columna === 'taller') l.push(['Recogido', f?.recogido])
  if (t.columna === 'entregar') l.push(['Terminado', t.terminado], ['Entrega', f?.entregaPrevista])
  return l.filter((x): x is [string, string] => !!x[1]).map(([que, d]) => [que, `${diaCorto(d, hoy)} (${cuandoRelativo(d, hoy)})`])
}

/** El recorrido del equipo: el cliente, la furgoneta, la herramienta, la caja lista y el visto. */
function IconoEtapa({ etapa }: { etapa: ColumnaTrabajo }) {
  const trazo: Record<ColumnaTrabajo, ReactNode> = {
    previsto: <path d="M4 10v10h16V10M3 10l2-6h14l2 6zM9 20v-6h6v6" />,
    camino: <><path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z" /><circle cx="7" cy="18" r="2" /><circle cx="17.5" cy="18" r="2" /></>,
    taller: <path d="M15 4a5 5 0 0 0-5 6.5L3.5 17 7 20.5l6.500-6.500A5 5 0 0 0 20 8l-3 2.500-3-1-1-3z" />,
    entregar: <path d="M3 8l9-4 9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9" />,
    cerrar: <><circle cx="12" cy="12" r="9" /><path d="M8 12.500l3 3 5-6" /></>,
  }
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{trazo[etapa]}</svg>
}
