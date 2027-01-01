// Trabajos abiertos (detalle de las cifras de trabajos del panel, #49). Solo oficina y administración.
// Se leen de `trabajos`: también salen los que no tienen equipos (sin cantidad) o comparten equipos
// con otro trabajo abierto, que la vista de equipos no muestra.
// Rediseño [C-PC]: cada trabajo se identifica por su propio código (T-00009, derivado de su id), no por su plan: el
// plan es solo una referencia (lleva a su ficha) y un trabajo puede no ser de mantenimiento. Se busca también por código.
// Encargo 2 (bloque 1) y maqueta «Trabajos» del 20/12: arriba, una tarjeta por tipo (del catálogo de la base) con sus abiertos
// y el botón de abrir uno de ese tipo; los tipos sin abiertos, atenuados y al final; debajo, «Todos». La lista dice cuánto
// lleva parado cada trabajo (días desde su último movimiento) y se ordena por eso: lo olvidado, arriba.
// 23/12 (18:29, administración): el diseño de la ficha nueva (letra Inter, cabecera con lo útil, filas claras). Una sola acción
// principal por fila; lo que falta para cerrar se lee en ámbar en vez de un botón apagado; «Anular», en rojo. Mismas funciones.
// Estilos: estilos/lista-trabajos.css (prefijo `tl-`), sobre los del diseño nuevo (`fv-`).
import { codigoDeTipo, nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { leerCatalogo, type CodigoTipo, type TipoTrabajo } from '../lib/nuevoTrabajo'
import { usePc } from '../lib/pantalla'
import { TableroTrabajos } from './TableroTrabajos'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CabeceraFicha, DatoFicha } from '../componentes/ficha/PiezasFicha'
import { Taller } from './Taller'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { compararUrgencia, useUrgenciaDe } from '../lib/urgencia'
import { Insignia } from '../componentes/ui/Piezas'
import { contarPorTipo, diasParado, filtrarTrabajos, leerTrabajosAbiertos, leerTrabajosCerrados, TOPE_CERRADOS, TOPE_CERRADOS_BUSCANDO, type TrabajoAbierto } from '../lib/paneles'
import { antiguedad, avanceDe, codigoTrabajo, coincideBusqueda } from '../lib/trabajoCodigo'
import { lineasDondeEstan, TEXTO_DONDE_SE_HACE } from '../lib/trabajoEquipos'
import { terminadosPorEntregar, textoFalta } from '../lib/pasoTrabajo'
import { faltaRecoger, useRecogidas } from '../lib/recogidaPrevista'
import { estadoCierre } from '../lib/cerrarTrabajo'
import { textoTipoServicio, useTiposServicio, type TipoServicio } from '../lib/tiposServicio'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { PasoTrabajo } from '../componentes/PasoTrabajo'
import { AnularTrabajo } from '../componentes/AnularTrabajo'
import { useAnularDisponible } from '../lib/anularTrabajo'
import { useSesion } from '../lib/sesion'
import { AsignarTecnico } from '../componentes/Tecnicos'
import { leerPredeterminado, leerTecnicosActivos, type Tecnico } from '../lib/tecnicos'
import { useMovilAdmin } from '../lib/movilAdmin'
import { TrabajosMovil } from './movilAdmin/TrabajosMovil'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

/** Qué lleva hecho el trabajo: «1 de 3 terminados», una barra y, si los hay, «2 por entregar». */
function Avance({ t }: { t: TrabajoAbierto }) {
  const a = avanceDe(t)
  if (a.tipo === 'sin_cantidad') return <span className="suave">Sin cantidad prevista</span>
  const pct = a.total > 0 ? Math.round((a.terminados / a.total) * 100) : 0
  return (
    <div className="trab-avance">
      <span className="trab-avance-texto">{a.completo ? 'Todo terminado' : `${a.terminados} de ${a.total} terminados`}</span>
      <div className="trab-barra" role="progressbar" aria-valuemin={0} aria-valuemax={a.total} aria-valuenow={a.terminados}
        aria-label={`Terminados del trabajo ${codigoTrabajo(t.id)}`}><span style={{ width: `${pct}%` }} /></div>
      {a.porEntregar > 0 && <span className="suave pequeno">{a.porEntregar} por entregar</span>}
    </div>
  )
}

/** El plan es una referencia, no la identidad del trabajo: va con su tipo de SAT (SAT Ruta Taller, SAT Taller…) si la base ya lo da. */
function Plan({ t, tipos }: { t: TrabajoAbierto; tipos: TipoServicio[] }) {
  if (!t.plan_id) return <span className="suave pequeno">Sin plan de mantenimiento</span>
  return (
    <span className="suave pequeno">
      {t.tipo === 'MANTENIMIENTO' ? 'Plan' : 'Plan asociado'} <Link to={`/planes/${t.plan_id}`} className="mono">{t.plan_id}</Link>
      {'modalidad_sat' in t && <> · <span className="trab-sat">{textoTipoServicio(tipos, t.modalidad_sat)}</span></>}
    </span>
  )
}

/** Dónde están los equipos. Lo que toca hacer con ellos va en la columna de acciones (PasoTrabajo). */
function Equipos({ t }: { t: TrabajoAbierto }) {
  if (!t.equipos) return <span className="suave">No se ha podido leer dónde están</span>
  if (t.equipos.total === 0 && !t.equipos.trasladados) return <span className="suave">Sin equipos contados</span>
  return <ul className="tl-donde">{lineasDondeEstan(t.equipos).map((l) => <li key={l}>{l}</li>)}</ul>
}

/** Lo que falta para poder cerrarlo, dicho por la base: en ámbar, en vez de un botón apagado. */
function FaltaParaCerrar({ t }: { t: TrabajoAbierto }) {
  const c = estadoCierre({ estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable })
  if (c.tipo !== 'no') return null
  return <p className="tl-falta"><strong>Para cerrar</strong> · {textoFalta(c.motivo)}</p>
}

/** Las tarjetas de la cabecera: solo cuentan lo que la lista ya ha leído. Sin leer, «—»; nunca un cero inventado. */
function Resumen({ lista, a }: { lista: TrabajoAbierto[] | null; a: (k: 'listos' | 'sin_tecnico') => string }) {
  if (!lista) return <><DatoFicha etiqueta="Abiertos" valor="—" /><DatoFicha etiqueta="Listos para cerrar" valor="—" />
    <DatoFicha etiqueta="Equipos por entregar" valor="—" /><DatoFicha etiqueta="Trabajos sin técnico" valor="—" /></>
  const dias = lista.map((t) => diasParado(t)).filter((n): n is number => n !== null)
  const mayor = dias.length ? Math.max(...dias) : null
  const conCierre = lista.some((t) => t.se_puede_cerrar !== undefined)
  const listos = lista.filter((t) => t.se_puede_cerrar === true).length
  const sinTecnico = lista.filter((t) => t.tecnico_id == null).length
  const equiposLeidos = lista.every((t) => t.equipos)
  const porEntregar = lista.map((t) => (t.equipos ? terminadosPorEntregar(t.equipos, t.donde_se_hace) : 0))
  const enTrabajos = porEntregar.filter((n) => n > 0).length
  return (
    <>
      <DatoFicha etiqueta="Abiertos" valor={lista.length}>
        {mayor === null ? null : mayor === 0 ? 'Todos se han movido hoy' : `El más parado, ${mayor === 1 ? '1 día' : `${mayor} días`}`}</DatoFicha>
      <DatoFicha etiqueta="Listos para cerrar" valor={!conCierre ? '—' : listos === 0 ? 0
        : <Link to={a('listos')} aria-label={`Ver los listos para cerrar: ${listos}`}>{listos}</Link>}>{!conCierre ? 'Sin leer' : listos === 0 ? 'Ninguno por ahora' : 'Ya no les falta nada'}</DatoFicha>
      <DatoFicha etiqueta="Equipos por entregar" valor={equiposLeidos ? porEntregar.reduce((n, x) => n + x, 0) : '—'}>
        {!equiposLeidos ? 'Sin leer' : enTrabajos === 0 ? 'Ninguno terminado sin entregar' : enTrabajos === 1 ? 'En 1 trabajo' : `En ${enTrabajos} trabajos`}</DatoFicha>
      <DatoFicha etiqueta="Trabajos sin técnico" valor={sinTecnico === 0 ? 0
        : <Link to={a('sin_tecnico')} aria-label={`Ver los trabajos que no tienen técnico: ${sinTecnico}`}>{sinTecnico}</Link>}>{sinTecnico === 0 ? 'Todos asignados' : 'Por asignar'}</DatoFicha>
    </>
  )
}

const ES_CODIGO = /^[A-Z]{3}$/

/** Una tarjeta de la rejilla: un tipo de trabajo con sus abiertos. */
type TarjetaTipo = { valor: string; nombre: string; codigo: CodigoTipo | null; abiertos: number | null; crear: boolean }

/**
 * Tarjetas de la rejilla, del catálogo de la base (R6: ninguna lista de tipos escrita aquí). Con abiertos, primero y en el orden
 * del catálogo; sin abiertos, al final (atenuadas). Un tipo deshabilitado sin abiertos no sale; un tipo que no está en el catálogo
 * pero tiene trabajos abiertos, sí (con el nombre que se conozca), para no esconder trabajos.
 */
function tarjetasTipos(catalogo: TipoTrabajo[] | null, cuenta: Map<string, number> | null, nombres: ReturnType<typeof useCatalogoTipos>): TarjetaTipo[] {
  const vistos = new Set<string>()
  const tarjetas: TarjetaTipo[] = []
  for (const t of catalogo ?? []) {
    vistos.add(t.tipo_valor)
    const n = cuenta ? cuenta.get(t.tipo_valor) ?? 0 : null
    if (!t.activo && !n) continue
    tarjetas.push({ valor: t.tipo_valor, nombre: t.nombre, codigo: t.codigo, abiertos: n, crear: t.activo })
  }
  for (const [valor, n] of cuenta ?? []) {
    if (vistos.has(valor)) continue
    const c = codigoDeTipo(valor)
    tarjetas.push({ valor, nombre: nombreTipo(valor, nombres), codigo: ES_CODIGO.test(c) ? (c as CodigoTipo) : null, abiertos: n, crear: false })
  }
  const con = tarjetas.filter((t) => t.abiertos !== 0), sin = tarjetas.filter((t) => t.abiertos === 0)
  return [...con, ...sin]
}

/** Tarjeta de un tipo: lleva a sus trabajos y, aparte, a abrir uno nuevo de ese tipo. Sin abiertos, más pequeña y atenuada. */
function Tarjeta({ t, elegido, a }: { t: TarjetaTipo; elegido: boolean; a: string }) {
  return (
    <li className={`trab-tipo${elegido ? ' elegido' : ''}${t.abiertos === 0 ? ' sin-abiertos' : ''}`}>
      <Link className="trab-tipo-ver" to={a} aria-current={elegido ? 'true' : undefined}
        aria-label={`${t.nombre}: ${t.abiertos === null ? 'abiertos sin leer' : t.abiertos === 1 ? '1 abierto' : `${t.abiertos} abiertos`}`}>
        <span className="trab-tipo-cabeza">
          <span className="trab-tipo-icono">{t.codigo && <IconoTipoTrabajo codigo={t.codigo} />}</span>
          <span className="trab-tipo-cifra">{t.abiertos ?? '—'}</span>
        </span>
        <strong>{t.nombre}</strong>
      </Link>
      {t.crear && t.codigo && (
        <Link className="trab-tipo-nuevo" to={`/trabajos/nuevo?tipo=${t.codigo}`} aria-label={`Nuevo trabajo de ${t.nombre}`} title={`Nuevo trabajo de ${t.nombre}`}>
          <span aria-hidden="true">+</span>
        </Link>
      )}
    </li>
  )
}

/** Cuánto lleva parado: «12 días», en días y no en fecha (Encargo 2, 1.3). */
function Parado({ t }: { t: TrabajoAbierto }) {
  const n = diasParado(t)
  if (n === null) return <span className="suave">No se sabe</span>
  return (
    <div className="trab-parado">
      <strong>{n === 0 ? 'Hoy' : n === 1 ? '1 día' : `${n} días`}</strong>
      <span className="suave pequeno">desde {fecha(t.ultimo_movimiento!)}</span>
    </div>
  )
}

/** Cliente y centro: los del trabajo (los suyos propios si no tiene plan). Sin centro, no se inventa ninguno (AUD-10). */
function ClienteCentro({ t }: { t: TrabajoAbierto }) {
  const sinCentro = t.centro_id === null && !t.plan_id
  return (
    <>
      <strong className="trab-cliente">{t.cliente || (sinCentro ? 'Sin cliente ni centro' : 'Cliente sin nombre')}</strong>
      {t.centro && <div>{t.centro}</div>}
      {sinCentro && <div className="suave pequeno">Trabajo de la empresa</div>}
    </>
  )
}

/** 23/12: administración, en el móvil, lleva la lista en tarjetas (pantallas/movilAdmin); en lo demás, la de siempre. */
export function Trabajos({ cliente }: { cliente: SupabaseClient }) {
  return useMovilAdmin() ? <TrabajosMovil cliente={cliente} /> : <TrabajosLista cliente={cliente} />
}

function TrabajosLista({ cliente }: { cliente: SupabaseClient }) {
  const nombres = useCatalogoTipos(cliente)
  const tiposServicio = useTiposServicio(cliente)
  const [params, setParams] = useSearchParams()
  const { estado: sesion } = useSesion()
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const rol = sesion.tipo === 'dentro' ? sesion.perfil.rol : ''
  // 23/12: «Anular trabajo» junto a «Cerrar trabajo», solo administración y con la función ya en la base.
  const anularDisponible = useAnularDisponible(cliente, rol)
  const verCerrados = params.get('estado') === 'cerrados'
  // Encargo 1 de la estructura: «Taller» deja de ser entrada del menú del PC y pasa a ser una pestaña de Trabajos
  // que monta la pantalla de siempre (sin tocarla). /taller sigue respondiendo.
  // 01/01/2027 (administración): el tablero deja de estar dentro de Taller y es «Trabajos en marcha», pestaña «Tablero» (solo PC).
  // Los enlaces de antes (`estado=taller&vista=tablero` y, en la oficina, `estado=taller`) llevan a él.
  const pc = usePc()
  const estadoVista = params.get('estado')
  const verTablero = pc && (rol === 'oficina' || rol === 'administracion')
    && (estadoVista === 'tablero' || (estadoVista === 'taller' && (rol === 'oficina' || params.get('vista') === 'tablero')))
  const verTaller = estadoVista === 'taller' && !verTablero
  const filtro = { tipo: params.get('tipo') ?? '', sinTecnico: params.get('sin_tecnico') === '1', texto: params.get('buscar') ?? '', listos: params.get('listos') === '1' }
  const poner = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    setParams(p, { replace: true })
  }
  /** Dirección de la misma pantalla con otro tipo elegido (o ninguno), conservando la pestaña y los demás filtros. */
  const conTipo = (v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set('tipo', v); else p.delete('tipo')
    if (p.get('estado') === 'taller') p.delete('estado')
    const q = p.toString()
    return q ? `?${q}` : '?'
  }
  /** Los abiertos con un filtro puesto, desde las tarjetas de la cabecera. */
  const conFiltro = (k: 'listos' | 'sin_tecnico') => `?${k}=1`
  /** Cambiar de pestaña suelta «listos para cerrar»: ningún trabajo cerrado lo está, y el filtro
   *  arrastrado dejaba la lista vacía aunque hubiera trabajos que enseñar. */
  const verPestana = (v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set('estado', v); else p.delete('estado')
    for (const k of ['listos', 'vista', 'columna', 'tecnico', 'tipo_trabajo']) p.delete(k)
    setParams(p, { replace: true })
  }
  // Los abiertos se leen siempre: dan las cifras de las tarjetas aunque se miren los cerrados.
  const [abiertos, setAbiertos] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [cerrados, setCerrados] = useState<TrabajoAbierto[] | { error: string } | null>(null)
  const [recarga, setRecarga] = useState(0)
  // Con búsqueda se leen más cerrados: el buscador filtra sobre lo leído, y lo que se busca suele ser
  // antiguo. Depende de si hay texto o no, no del texto, para no releer con cada tecla.
  const buscando = filtro.texto.trim().length > 0
  const tope = buscando ? TOPE_CERRADOS_BUSCANDO : TOPE_CERRADOS
  useEffect(() => {
    let vivo = true
    setAbiertos(null)
    leerTrabajosAbiertos(cliente).then((l) => vivo && setAbiertos(l)).catch((e: Error) => vivo && setAbiertos({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, recarga])
  useEffect(() => {
    if (!verCerrados) return
    let vivo = true
    setCerrados(null)
    leerTrabajosCerrados(cliente, tope).then((l) => vivo && setCerrados(l)).catch((e: Error) => vivo && setCerrados({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, recarga, verCerrados, tope])
  // El catálogo de tipos (trabajo_tipos), con su código e icono. Si no se puede leer, se dice.
  const [catalogo, setCatalogo] = useState<TipoTrabajo[] | { error: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerCatalogo(cliente).then((c) => vivo && setCatalogo(c)).catch((e: Error) => vivo && setCatalogo({ error: e.message }))
    return () => { vivo = false }
  }, [cliente])
  // #306: asignar trabajos abiertos sin técnico (solo si la base ya lo admite).
  const [tecnicos, setTecnicos] = useState<Tecnico[] | null>(null)
  useEffect(() => {
    let vivo = true
    Promise.all([leerPredeterminado(cliente), leerTecnicosActivos(cliente)])
      .then(([pred, ts]) => { if (vivo && pred !== undefined) setTecnicos(ts) }).catch(() => undefined)
    return () => { vivo = false }
  }, [cliente])
  const estado = verCerrados ? cerrados : abiertos
  const lista = useMemo(() => (Array.isArray(estado) ? estado : []), [estado])
  const listaAbiertos = Array.isArray(abiertos) ? abiertos : null
  const cuenta = useMemo(() => (listaAbiertos ? contarPorTipo(listaAbiertos) : null), [listaAbiertos])
  const tarjetas = useMemo(() => tarjetasTipos(Array.isArray(catalogo) ? catalogo : null, cuenta, nombres), [catalogo, cuenta, nombres])
  // El texto se aplica aquí (código, plan, cliente, centro o técnico); el resto de filtros, los de siempre.
  // #540: urgencia vigente de cada abierto (con la fecha pasada, Normal). Lo urgente, primero; a igual urgencia, por lo
  // que llevan parados (lo olvidado, arriba). Los cerrados, como llegan (los últimos primero). Si la urgencia no se ha
  // podido leer, se avisa encima de la lista.
  const idsAbiertos = useMemo(() => (Array.isArray(abiertos) ? abiertos.map((t) => t.id) : []), [abiertos])
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, idsAbiertos, abiertos)
  const urgenciaDe = (t: TrabajoAbierto) => (urg ? urg.de(t.id) : null)
  const visibles = useMemo(() => {
    const l = filtrarTrabajos(lista, { ...filtro, texto: '', listos: filtro.listos && !verCerrados }).filter((t) => coincideBusqueda(t, filtro.texto))
    return verCerrados ? l : [...l].sort((a, b) => compararUrgencia(urgenciaDe(a), urgenciaDe(b)) || (diasParado(b) ?? -1) - (diasParado(a) ?? -1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, filtro.tipo, filtro.sinTecnico, filtro.texto, filtro.listos, verCerrados, urg])
  // Equipos aún en el cliente: si hay una recogida prevista. Una lectura para todos los trabajos, no una por fila.
  const porRecoger = useMemo(() => (listaAbiertos ?? []).filter((t) => faltaRecoger({ ...t, estado: 'ABIERTO' })), [listaAbiertos])
  const recogidas = useRecogidas(cliente, porRecoger, recarga)
  // El cierre se ofrece solo cuando la base de datos ya da el dato (#151).
  const hayCierre = lista.some((t) => t.se_puede_cerrar !== undefined)
  // La lista se ha leído entera hasta el tope: puede haber más cerrados antiguos que no están aquí.
  const topada = verCerrados && lista.length >= tope
  const nombreElegido = filtro.tipo ? nombreTipo(filtro.tipo, nombres) : ''
  const queLista = verCerrados ? 'trabajos cerrados' : 'trabajos abiertos'

  const pestanas = (
        <div className="trab-pestanas" role="tablist" aria-label="Qué trabajos se ven">
          {pc && (rol === 'oficina' || rol === 'administracion') && <button type="button" role="tab" aria-selected={verTablero} onClick={() => verPestana('tablero')}>Tablero</button>}
          <button type="button" role="tab" aria-selected={!verCerrados && !verTaller && !verTablero} onClick={() => verPestana('')}>
            Abiertos{listaAbiertos ? ` · ${filtro.tipo ? (cuenta?.get(filtro.tipo) ?? 0) : listaAbiertos.length}` : ''}
          </button>
          <button type="button" role="tab" aria-selected={verCerrados} onClick={() => verPestana('cerrados')}>Cerrados</button>
          {/* La oficina no trabaja en el banco: en el PC, su pestaña es el tablero. */}
          {!(pc && rol === 'oficina') && <button type="button" role="tab" aria-selected={verTaller} onClick={() => verPestana('taller')}>Taller</button>}
        </div>
  )
  if (verTablero) {
    return <TableroTrabajos cliente={cliente} usuarioId={usuarioId} rol={rol as 'oficina' | 'administracion'} params={params} setParams={setParams}
      pestanas={<div className="tl">{pestanas}</div>} />
  }
  return (
    <div className="tl-pantalla">
    <section className="fv trabajos-abiertos tl">
      <CabeceraFicha etiqueta="Seguir" titulo="Trabajos" secundaria="Qué trabajos hay y en qué punto está cada uno."
        accion={<Link className="boton tl-nuevo" to="/trabajos/nuevo">Nuevo trabajo</Link>}
        datos={<Resumen lista={listaAbiertos} a={conFiltro} />} />

      {catalogo !== null && 'error' in catalogo && (
        <p className="error" role="alert">No se ha podido leer el catálogo de tipos de trabajo: {catalogo.error}. Las tarjetas enseñan solo los tipos con trabajos abiertos.</p>
      )}
      <nav className="trab-tipos" aria-label="Tipos de trabajo">
        <ul className="trab-tipos-con">
          {tarjetas.filter((t) => t.abiertos !== 0).map((t) => <Tarjeta key={t.valor} t={t} elegido={filtro.tipo === t.valor} a={conTipo(filtro.tipo === t.valor ? '' : t.valor)} />)}
        </ul>
        <div className="trab-tipos-pie">
          <Link className={`trab-todos${filtro.tipo ? '' : ' elegido'}`} to={conTipo('')} aria-current={filtro.tipo ? undefined : 'true'}>
            Todos los tipos{listaAbiertos ? ` · ${listaAbiertos.length} abiertos` : ''}
          </Link>
          {tarjetas.some((t) => t.abiertos === 0) && <>
            <span className="suave pequeno trab-tipos-sin-titulo" id="trab-sin-abiertos">Sin abiertos:</span>
            <ul className="trab-tipos-sin" aria-labelledby="trab-sin-abiertos">
              {tarjetas.filter((t) => t.abiertos === 0).map((t) => <Tarjeta key={t.valor} t={t} elegido={filtro.tipo === t.valor} a={conTipo(filtro.tipo === t.valor ? '' : t.valor)} />)}
            </ul>
          </>}
        </div>
      </nav>

      <div className="trab-barra-vista">
        {pestanas}
        {!verTaller && <span className="suave">{verCerrados ? 'Los últimos cerrados, los más recientes primero.' : urg ? 'Lo urgente, primero; después, por tiempo parado: lo olvidado, arriba.' : 'Ordenado por tiempo parado: lo olvidado, arriba.'}</span>}
      </div>

      {!verTaller && <>
      <form className="filtros tl-filtros" onSubmit={(e) => e.preventDefault()} aria-label="Filtros">
        <label className="filtro-casilla">
          <input type="checkbox" checked={filtro.sinTecnico} onChange={(e) => poner('sin_tecnico', e.target.checked ? '1' : '')} />
          Solo sin técnico
        </label>
        {hayCierre && !verCerrados && (
          <label className="filtro-casilla">
            <input type="checkbox" checked={filtro.listos} onChange={(e) => poner('listos', e.target.checked ? '1' : '')} />
            Listos para cerrar ({lista.filter((t) => t.se_puede_cerrar === true).length})
          </label>
        )}
        <label className="buscar">Buscar
          <input type="search" value={filtro.texto} placeholder="Código (T-00009), cliente, centro, plan o técnico" onChange={(e) => poner('buscar', e.target.value)} />
        </label>
      </form>
      {estado === null ? <p className="suave">Cargando…</p>
        : 'error' in estado ? <p className="error" role="alert">No se han podido leer los trabajos: {estado.error}</p>
        : (
          <>
            <p className="suave" aria-live="polite">{visibles.length === lista.length
              ? `${lista.length} ${queLista}`
              : `${visibles.length} de ${lista.length} ${queLista}`}{nombreElegido && ` · ${nombreElegido}`}</p>
            {!verCerrados && <AvisoUrgencia aviso={avisoUrg} />}
            {topada && (
              <p className="aviso-linea" role="status">
                Solo se han leído los {tope} cerrados más recientes{buscando ? '' : '; al buscar se leen más'}. Puede haber otros
                más antiguos que no salen aquí ni en la búsqueda.
              </p>
            )}
            {visibles.length === 0 ? <p>{lista.length === 0
              ? (verCerrados ? 'Todavía no hay ningún trabajo cerrado.' : 'No hay trabajos abiertos.')
              : filtro.tipo && !filtro.texto && !filtro.sinTecnico && !filtro.listos
                ? `No hay ${queLista} de ${nombreElegido}.`
                : 'Ningún trabajo cumple los filtros.'}</p> : (
              <div className="tl-marco">
              <table className="tl-lista">
                <thead><tr><th className="tl-trabajo">Trabajo</th><th>Cliente, centro y plan</th><th className="tl-equipos">Equipos y avance</th><th className="tl-tecnico">Técnico</th>
                  <th className="tl-parado">{verCerrados ? 'Cerrado' : 'Parado'}</th>{!verCerrados && <th className="acciones-trabajo">Qué toca ahora</th>}</tr></thead>
                <tbody>
                  {visibles.map((t) => (
                    <tr key={t.id} className={verCerrados ? undefined : claseUrgencia(urgenciaDe(t), urg?.catalogo ?? null).trim() || undefined}>
                      <td className="tl-trabajo">
                        <Link className="tl-codigo mono" to={`/trabajos/${t.id}`} aria-label={`Abrir el trabajo ${codigoTrabajo(t.id)}`}>{codigoTrabajo(t.id)}</Link>
                        <div className="tl-etiquetas">
                          <Insignia tono={t.tipo === 'MANTENIMIENTO' ? 'info' : 'neutra'}>{nombreTipo(t.tipo, nombres)}</Insignia>
                          {!verCerrados && <MarcaUrgencia nivel={urgenciaDe(t)} catalogo={urg?.catalogo ?? null} hasta={urg?.guardada(t.id)?.urgencia_hasta} />}
                        </div>
                        <div className="suave pequeno">{TEXTO_DONDE_SE_HACE[t.donde_se_hace]}</div>
                      </td>
                      <td className="tl-cliente">
                        <ClienteCentro t={t} />
                        <Plan t={t} tipos={tiposServicio} />
                      </td>
                      <td className="tl-equipos">
                        <Equipos t={t} />
                        <Avance t={t} />
                        {!verCerrados && <FaltaParaCerrar t={t} />}
                      </td>
                      <td className="tl-tecnico" data-etiqueta="Técnico">{t.tecnico ?? <>
                        <Insignia tono="aviso">Sin técnico</Insignia>
                        {!verCerrados && tecnicos && tecnicos.length > 0 && usuarioId && (
                          <AsignarTecnico cliente={cliente} usuarioId={usuarioId} trabajoId={t.id} tecnicos={tecnicos} alAsignar={() => setRecarga((n) => n + 1)} />
                        )}
                      </>}</td>
                      <td className="tl-parado" data-etiqueta={verCerrados ? 'Cerrado' : 'Parado'}>
                        {verCerrados
                          ? (!t.cerrado_en ? <span className="suave">—</span> : <>
                            {fecha(t.cerrado_en)}
                            <div className="suave pequeno">{antiguedad(t.cerrado_en)}</div>
                          </>)
                          : <Parado t={t} />}
                      </td>
                      {!verCerrados && (
                        <td className="acciones-trabajo"><div className="tl-acciones">
                          <PasoTrabajo cliente={cliente} usuarioId={usuarioId} rol={rol} recogidas={recogidas}
                            trabajo={{ id: t.id, tipo: t.tipo, estado: 'ABIERTO', donde_se_hace: t.donde_se_hace, equipos: t.equipos,
                              plan_id: t.plan_id, abierto_en: t.abierto_en,
                              se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable,
                              alcance_vigente: t.alcance_vigente, pendientes: t.pendientes, completo: t.completo, fecha_ultimo_terminado: t.fecha_ultimo_terminado }}
                            alHacer={() => setRecarga((n) => n + 1)} />
                          {/* «Cerrar trabajo» sale solo cuando ya se puede: entonces es la acción principal. */}
                          {t.se_puede_cerrar === true && (
                            <CerrarTrabajo cliente={cliente} usuarioId={usuarioId}
                              trabajo={{ trabajo_id: t.id, estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable }}
                              alCerrar={() => setRecarga((n) => n + 1)} />
                          )}
                          <AnularTrabajo cliente={cliente} usuarioId={usuarioId} trabajoId={t.id} disponible={anularDisponible}
                            alAnular={() => setRecarga((n) => n + 1)} />
                        </div></td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </>
        )}
      </>}
    </section>
    {/* El Taller es la pantalla de siempre: va fuera del diseño nuevo para no cambiarle los botones. */}
    {verTaller && <Taller cliente={cliente} />}
    </div>
  )
}
