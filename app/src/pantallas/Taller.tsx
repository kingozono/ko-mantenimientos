// Pantalla del técnico: taller (#30). Trabajos con equipos en el taller, aunque la salida esté cerrada.
// Por cada fila: terminar (todo o parte de un bloque), dejar pendiente (parcial, con nota) o, si la
// terminó él, rectificar con motivo. Todo entra en la cola del móvil y funciona sin cobertura.
// Con equipos terminados, «Entregar» abre la pantalla de entrega del trabajo (#237).
import { useActualizarEnCabecera } from '../componentes/ActualizarCabecera'
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { IntervencionEquipo } from '../componentes/ConfiguracionEquipo'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion, type Operacion } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion, type Rol } from '../lib/sesion'
import { seCierraEnMovil } from '../lib/cerrarTipoNuevo'
import { EnlaceTerminar } from '../componentes/EnlaceTerminar'
import { hoyEnEspana } from '../lib/fechas'
import { TEXTO_SITUACION } from '../lib/recogida'
import { PiezasCambiadas } from '../componentes/PiezasCambiadas'
import { useTerminarConCheck, type EquipoATerminar } from '../componentes/TerminarConCheck'
import { DIAS_AVISO_TALLER, POR_HACER, cargarTaller, diasAbierto, nombreFila, resumenTaller, sinIdentificar, type FilaTaller, type TrabajoTaller } from '../lib/taller'
import { TEXTO_SIN_PLAN } from '../lib/vencimientos'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { usePc } from '../lib/pantalla'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { compararUrgencia, useUrgenciaDe } from '../lib/urgencia'
import { codigoDeTipo, nombreTipo } from '../lib/tiposTrabajo'
import { leerEquipos, type FilaEquipo } from '../lib/paneles'
import { COLUMNAS, TableroTaller, tarjetas } from './TableroTaller'
import { leerDiagnosticosFilas, seDiagnostica, TEXTO_DIAGNOSTICADO, type Lectura } from '../lib/diagnostico'
import type { EstadoNavegacion } from './Diagnostico'
import { DarEntradaRecogidos } from '../componentes/DarEntradaRecogidos'

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'ok'; trabajos: TrabajoTaller[] }
  | { tipo: 'sin_datos'; sinRed: boolean; mensaje: string }

const OPERACIONES: Operacion[] = ['trabajo_recibir', 'trabajo_equipo_terminar', 'trabajo_equipo_situacion', 'rectificar']
const TONO_SITUACION: Record<string, TonoInsignia> = { RECOGIDO: 'neutra', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok' }
const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar', REGISTRADA: 'estado-verde', CONFLICTO: 'estado-azul', RECHAZADA: 'estado-rojo',
}

/** Anotación del taller sobre una fila (terminar, situación o rectificar). */
function filaDe(a: Anotacion): number | null {
  if (!OPERACIONES.includes(a.operacion)) return null
  const id = a.operacion === 'rectificar' ? a.args.registro_id : a.args.trabajo_equipo_id
  return typeof id === 'number' ? id : null
}

export function Taller({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const [params, setParams] = useSearchParams()
  const pc = usePc()
  if (sesion.tipo !== 'dentro') return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  const rol: Rol = sesion.perfil.rol
  // #374 (PC B-2): la oficina ve el tablero del taller (el mismo de Equipos, solo lectura) y entrega desde «Por entregar».
  if (rol === 'oficina' && pc) return <TallerTablero cliente={cliente} rol={rol} params={params} setParams={setParams} />
  if (!haceDeTecnico(rol)) {
    return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  }
  // #374: administración en el PC elige entre su trabajo en el taller (como siempre) y el tablero. El técnico y el
  // móvil, sin cambios.
  if (rol === 'administracion' && pc && params.get('vista') === 'tablero') {
    return <TallerTablero cliente={cliente} rol={rol} params={params} setParams={setParams} />
  }
  // Una pantalla por usuario: al cambiar de cuenta se monta otra (sin borradores ni datos de la anterior).
  return <PantallaTaller key={sesion.perfil.id} cliente={cliente} usuarioId={sesion.perfil.id}
    vistas={rol === 'administracion' && pc ? <VistasTaller tablero={false} /> : undefined} />
}

/** #374: «Trabajo / Tablero» de administración en el PC. */
function VistasTaller({ tablero }: { tablero: boolean }) {
  return (
    <span className="acciones-titulo" role="group" aria-label="Vista del taller">
      <Link className={`boton${tablero ? ' secundario' : ''}`} aria-current={!tablero ? 'page' : undefined} to="/taller">Trabajo</Link>
      {' '}<Link className={`boton${tablero ? '' : ' secundario'}`} aria-current={tablero ? 'page' : undefined} to="/taller?vista=tablero">Tablero</Link>
    </span>
  )
}

/** #374 (PC B-2): tablero del taller para oficina y administración (lee lo mismo que Equipos: v_equipos_situacion).
 *  «Por entregar» deja solo esa columna; desde cada trabajo se abre su entrega (la misma pantalla de siempre). */
function TallerTablero({ cliente, rol, params, setParams }: {
  cliente: SupabaseClient; rol: Rol; params: URLSearchParams; setParams: ReturnType<typeof useSearchParams>[1]
}) {
  const [filas, setFilas] = useState<FilaEquipo[] | { error: string } | null>(null)
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    let vivo = true
    setFilas(null)
    leerEquipos(cliente).then((f) => { if (vivo) setFilas(f) }).catch((e: Error) => { if (vivo) setFilas({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, intento])
  const porEntregar = params.get('columna') === 'entregar'
  const poner = (v: boolean) => { const n = new URLSearchParams(params); if (v) n.set('columna', 'entregar'); else n.delete('columna'); setParams(n, { replace: true }) }
  const cuantos = Array.isArray(filas) ? tarjetas(filas).filter((t) => t.columna === 'entregar').length : null
  return (
    <section className="taller-tablero">
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Trabajos" titulo="Taller"
          sub="Dónde está cada trabajo: en el cliente, de camino, en el taller o terminado y por entregar." />
        {rol === 'administracion' ? <VistasTaller tablero /> : null}
      </div>
      <div className="segmentado" role="group" aria-label="Qué ver">
        <button type="button" className={porEntregar ? 'secundario' : ''} aria-pressed={!porEntregar} onClick={() => poner(false)}>Todo</button>
        <button type="button" className={porEntregar ? '' : 'secundario'} aria-pressed={porEntregar} onClick={() => poner(true)}>
          Por entregar{cuantos != null ? ` (${cuantos})` : ''}
        </button>
        <button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={filas === null}>Actualizar</button>
      </div>
      {filas === null ? <p className="suave">Cargando el taller…</p>
        : !Array.isArray(filas) ? <p className="error" role="alert">No se ha podido leer el taller: {filas.error}</p>
        : porEntregar && cuantos === 0 ? <p>No hay nada terminado por entregar.</p>
        : <TableroTaller filas={filas} zona="" tecnico={false} oficina columna={porEntregar ? 'entregar' : undefined} cliente={cliente} />}
      <p className="suave pequeno">
        {porEntregar ? `${COLUMNAS.find((c) => c.clave === 'entregar')!.ayuda}. ` : ''}Para ver cada equipo, <Link to="/equipos">Equipos</Link>.
      </p>
    </section>
  )
}

type FiltroPc = 'todos' | 'por_terminar' | 'sin_identificar' | 'por_entregar' | 'viejos'

function PantallaTaller({ cliente, usuarioId, vistas }: { cliente: SupabaseClient; usuarioId: string; vistas?: ReactNode }) {
  const { anotaciones } = useCola()
  const pc = usePc()
  const [params, setParams] = useSearchParams()
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  // PC: qué trabajos están desplegados (lo que el usuario ha elegido; sin elegir, plegados) y qué filtro hay.
  const [manual, setManual] = useState<Record<number, boolean>>({})
  const [filtro, setFiltro] = useState<FiltroPc>('todos')
  const [busca, setBusca] = useState('')
  const [tecnicoPc, setTecnicoPc] = useState('')
  const [tipoPc, setTipoPc] = useState('')
  // Móvil: filtro por tipo de trabajo (código de la base; '' = todos). Solo se ofrece si hay más de un tipo.
  const [filtroTipo, setFiltroTipo] = useState('')
  const anotacionesRef = useRef(anotaciones)
  anotacionesRef.current = anotaciones
  // Anotaciones del taller ya confirmadas cuando se leyó: esas ya están en los datos leídos.
  const [reflejadas, setReflejadas] = useState<ReadonlySet<string>>(new Set())
  // 24/12: el check de cada equipo por terminar. Se lee al abrir y se guarda en el móvil para contestarlo sin conexión.
  const conCheck = useTerminarConCheck(cliente, usuarioId, estado.tipo === 'ok' ? estado.trabajos.flatMap((t) => t.filas.filter((f) => POR_HACER.includes(f.situacion)).map((f) => f.id)) : [])

  const leer = useCallback((silencioso = false) => {
    let vivo = true
    const vistas = new Set(anotacionesRef.current.filter((a) => filaDe(a) != null && a.estado === 'REGISTRADA').map((a) => a.clave))
    if (!silencioso) setEstado({ tipo: 'cargando' })
    cargarTaller(cliente)
      .then((trabajos) => { if (vivo) { setReflejadas(vistas); setEstado({ tipo: 'ok', trabajos }) } })
      .catch((e: Error) => {
        if (!vivo || silencioso) return
        const m = String(e?.message ?? e)
        setEstado({ tipo: 'sin_datos', sinRed: /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine, mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente])
  useEffect(() => leer(), [leer])
  // 21/12 (encargo 3A): en el móvil del técnico, «Actualizar» va arriba a la derecha (cabecera común); aquí solo fuera de ella.
  const enCabecera = useActualizarEnCabecera(() => { leer() }, estado.tipo === 'cargando')

  // Confirmada por el servidor después de leer: se vuelve a leer (sin «Cargando…»).
  const nuevas = anotaciones.filter((a) => filaDe(a) != null && a.estado === 'REGISTRADA' && !reflejadas.has(a.clave))
    .map((a) => a.clave).join(',')
  const hayDatos = estado.tipo === 'ok'
  useEffect(() => { if (nuevas && hayDatos) return leer(true) }, [nuevas, hayDatos, leer])

  /** Anotación aún no reflejada en los datos para esa fila (pendiente o confirmada después de leer). */
  const enCurso = (filaId: number) => anotaciones.find((a) => filaDe(a) === filaId
    && (a.estado === 'PENDIENTE' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave))))
  const rechazada = (filaId: number) => anotaciones.find((a) => filaDe(a) === filaId && a.estado === 'RECHAZADA')
  // #540: urgencia de cada trabajo; lo urgente va primero para saber qué terminar antes. Sin esta parte en la base de
  // datos, el orden y el aspecto son los de siempre; si no se ha podido leer, se avisa (no se da a entender que nada es urgente).
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, estado.tipo === 'ok' ? estado.trabajos.map((t) => t.trabajo_id) : [], estado.tipo === 'ok' ? estado.trabajos : null)
  const porUrgencia = <T extends { trabajo_id: number }>(l: T[]) => (urg ? [...l].sort((a, b) => compararUrgencia(urg.de(a.trabajo_id), urg.de(b.trabajo_id))) : l)
  const marca = (id: number) => (urg ? <MarcaUrgencia nivel={urg.de(id)} catalogo={urg.catalogo} /> : null)
  const conUrgencia = (id: number) => (urg ? claseUrgencia(urg.de(id), urg.catalogo) : '')
  // Encargo 3 (móvil V1.2): diagnósticos vigentes de los equipos de reparaciones y diagnósticos, para el estado
  // «Diagnosticado · presupuesto en oficina». Si la base aún no los tiene o no se pueden leer, no se marca nada (no se inventa).
  const filasDiag = estado.tipo === 'ok' ? estado.trabajos.filter((t) => seDiagnostica(t.tipo)).flatMap((t) => t.filas.map((f) => f.id)) : []
  const claveDiag = filasDiag.join(',')
  const confirmadasDiag = anotaciones.filter((a) => a.operacion === 'trabajo_equipo_diagnosticar' && a.estado === 'REGISTRADA').length
  const [diagnosticos, setDiagnosticos] = useState<Lectura | undefined>(undefined)
  useEffect(() => {
    if (!claveDiag) { setDiagnosticos(undefined); return }
    let vivo = true
    leerDiagnosticosFilas(cliente, claveDiag.split(',').map(Number))
      .then((l) => { if (vivo) setDiagnosticos(l) }).catch(() => { if (vivo) setDiagnosticos(undefined) })
    return () => { vivo = false }
  }, [cliente, claveDiag, confirmadasDiag])

  return (
    <section className="taller">
      {conCheck.dialogo}
      <div className="titulo-con-accion">
        <TituloSeccion etiqueta="Trabajo en el taller" titulo="Taller" />
        {vistas}
        {!enCabecera && <button className="secundario" onClick={() => { leer() }} disabled={estado.tipo === 'cargando'}>Actualizar</button>}
      </div>
      <p className="suave"><Link to="/anotaciones">Ver anotaciones</Link></p>

      {estado.tipo === 'cargando' && <p className="suave">Cargando los trabajos del taller…</p>}
      {estado.tipo === 'sin_datos' && (
        <p className="aviso-linea" role="status">
          {estado.sinRed ? 'Sin conexión no se pueden leer los trabajos del taller.' : `No se han podido leer los trabajos (${estado.mensaje}).`}
          {' '}Lo que ya anotaste se envía solo en cuanto haya cobertura.
          {' '}<button className="secundario" onClick={() => { leer() }}>Reintentar</button>
        </p>
      )}
      {estado.tipo === 'ok' && estado.trabajos.length === 0 && <p>No tienes trabajos con equipos en el taller.</p>}
      {estado.tipo === 'ok' && <AvisoUrgencia aviso={avisoUrg} />}
      {estado.tipo === 'ok' && pc && estado.trabajos.length > 0 && (() => {
        // Encargo 2 · entrega 1 (aprobado el 20/12): cuatro cifras que filtran, buscador, técnico y tipo; orden por urgencia
        // y días abierto; cada trabajo con su avance, días y técnico, y sus equipos al desplegar.
        const r = resumenTaller(estado.trabajos)
        const dias = (t: TrabajoTaller) => diasAbierto(t)
        const pasa = (t: TrabajoTaller, f: FiltroPc) => f === 'todos' || (f === 'por_terminar' ? t.porHacer > 0
          : f === 'sin_identificar' ? sinIdentificar(t) > 0 : f === 'por_entregar' ? t.terminados > 0 : (dias(t) ?? 0) > DIAS_AVISO_TALLER)
        const q = busca.trim().toLowerCase()
        const texto = (t: TrabajoTaller) => [codigoTrabajo(t.trabajo_id), String(t.trabajo_id), t.plan_id ?? '', t.cliente, t.centro,
          ...t.filas.map((f) => `${f.modelo ?? ''} ${f.numero_serie ?? ''}`)].join(' ').toLowerCase()
        const tecnicos = [...new Map(estado.trabajos.filter((t) => t.tecnico_id).map((t) => [t.tecnico_id!, t.tecnico ?? 'Técnico'])).entries()]
        const tipos = [...new Set(estado.trabajos.map((t) => codigoDeTipo(t.tipo)).filter(Boolean))]
        const visibles = estado.trabajos.filter((t) => pasa(t, filtro) && (!q || texto(t).includes(q))
          && (!tecnicoPc || (tecnicoPc === 'SIN' ? !t.tecnico_id : t.tecnico_id === tecnicoPc))
          && (!tipoPc || codigoDeTipo(t.tipo) === tipoPc))
          .sort((a, b) => (dias(b) ?? -1) - (dias(a) ?? -1))
        const abierto = (t: TrabajoTaller) => manual[t.trabajo_id] ?? (estado.trabajos.length === 1 || sinAplicar(t, anotaciones).rechazadas > 0)
        const todosAbiertos = visibles.length > 0 && visibles.every(abierto)
        const viejos = estado.trabajos.filter((t) => (dias(t) ?? 0) > DIAS_AVISO_TALLER).length
        const cifra = (clave: FiltroPc, valor: number, txt: string, rojo = false) => (
          <button type="button" className={`cifra-filtro${filtro === clave ? ' activa' : ''}${rojo && valor > 0 ? ' alerta' : ''}`} aria-pressed={filtro === clave}
            onClick={() => setFiltro(filtro === clave ? 'todos' : clave)}>
            <span className="valor">{valor}</span><span className="texto">{txt}</span>
          </button>
        )
        return (
          <>
            <div className="cifras-filtro" role="group" aria-label="Filtrar el taller">
              {cifra('por_terminar', r.porTerminar, r.porTerminar === 1 ? 'Equipo por terminar' : 'Equipos por terminar')}
              {cifra('sin_identificar', estado.trabajos.reduce((n, t) => n + sinIdentificar(t), 0), 'Sin identificar')}
              {cifra('por_entregar', r.terminados, 'Listos para entregar')}
              {cifra('viejos', viejos, `Más de ${DIAS_AVISO_TALLER} días`, true)}
            </div>
            {r.deCamino > 0 && (
              <p className="suave pequeno ayuda-cifras">
                {r.deCamino === 1 ? '1 equipo por terminar viene de camino y aún no está' : `${r.deCamino} equipos por terminar vienen de camino y aún no están`} en el taller.
              </p>
            )}
            <div className="barra-taller">
              <label className="campo buscar-taller"><span>Buscar en el taller</span>
                <input type="search" value={busca} placeholder="Buscar cliente, equipo, serie o trabajo" onChange={(e) => setBusca(e.target.value)} />
              </label>
              {tecnicos.length > 0 && (
                <label className="campo"><span>Técnico</span>
                  <select value={tecnicoPc} onChange={(e) => setTecnicoPc(e.target.value)} aria-label="Técnico">
                    <option value="">Todos</option>
                    {tecnicos.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    {estado.trabajos.some((t) => !t.tecnico_id) && <option value="SIN">Sin técnico</option>}
                  </select>
                </label>
              )}
              {tipos.length > 1 && (
                <label className="campo"><span>Tipo</span>
                  <select value={tipoPc} onChange={(e) => setTipoPc(e.target.value)} aria-label="Tipo de trabajo">
                    <option value="">Todos</option>
                    {tipos.map((c) => <option key={c} value={c}>{nombreTipo(c)}</option>)}
                  </select>
                </label>
              )}
              <button type="button" className="secundario" disabled={visibles.length === 0}
                      onClick={() => setManual((m) => ({ ...m, ...Object.fromEntries(visibles.map((t) => [t.trabajo_id, !todosAbiertos])) }))}>
                {todosAbiertos ? 'Plegar todo' : 'Desplegar todo'}
              </button>
            </div>
            <p className="suave pequeno" aria-live="polite">
              {filtro !== 'todos' || q || tecnicoPc || tipoPc
                ? <>{visibles.length} de {estado.trabajos.length} trabajos. <button type="button" className="enlace" onClick={() => { setFiltro('todos'); setBusca(''); setTecnicoPc(''); setTipoPc('') }}>Ver todos</button></>
                : `${estado.trabajos.length} trabajos, ordenados por ${urg ? 'urgencia y ' : ''}días abiertos.`}
            </p>
            {visibles.length === 0 && <p>No hay trabajos con este filtro.</p>}
            {porUrgencia(visibles).map((t) => {
              const sa = sinAplicar(t, anotaciones)
              const abre = abierto(t)
              const d = dias(t)
              const tipo = t.tipo ? nombreTipo(t.tipo) : ''
              const total = t.porHacer + t.terminados
              return (
                <TrabajoPlegable key={t.trabajo_id} t={t} abre={abre} alAlternar={() => setManual((m) => ({ ...m, [t.trabajo_id]: !abre }))}
                  clase={`trabajo-taller-pc${conUrgencia(t.trabajo_id)}`} cliente={cliente} usuarioId={usuarioId} enCurso={enCurso} rechazada={rechazada} diagnosticos={diagnosticos} conCheck={conCheck.terminar}
                  cabecera={<><span className="codigo-trabajo">{codigoTrabajo(t.trabajo_id)}</span>{tipo && <Insignia tono={t.tipo === 'MANTENIMIENTO' ? 'info' : 'neutra'}>{tipo}</Insignia>}{marca(t.trabajo_id)}</>}
                  linea={<>{[t.cliente, t.centro].filter(Boolean).join(' · ') || TEXTO_SIN_PLAN}{t.plan_id ? <> · <span className="mono">{t.plan_id}</span></>
                    : (t.cliente || t.centro) ? <> · <span className="suave">{TEXTO_SIN_PLAN}</span></> : null}</>}
                  lateral={<div className="datos-trabajo-taller">
                    <div className="avance" aria-label={`${t.terminados} de ${total} terminados`}>
                      <span><strong>{t.terminados} de {total}</strong> terminados</span>
                      <span className="barra"><span style={{ width: `${total ? Math.round((100 * t.terminados) / total) : 0}%` }} className={t.porHacer === 0 ? 'completa' : undefined} /></span>
                    </div>
                    <div className="dato"><span className="suave pequeno">Abierto hace</span><strong className={d != null && d > DIAS_AVISO_TALLER ? 'alerta' : undefined}>{d == null ? '—' : d === 1 ? '1 día' : `${d} días`}</strong></div>
                    <div className="dato"><span className="suave pequeno">Técnico</span><span>{t.tecnico ?? (t.tecnico_id ? 'Técnico' : 'Sin técnico')}</span></div>
                  </div>}
                  extra={sa.pendientes + sa.rechazadas > 0
                    ? <Insignia tono="aviso">{sa.rechazadas > 0 ? 'Hay una anotación sin aplicar' : sa.pendientes === 1 ? '1 anotación sin enviar' : `${sa.pendientes} anotaciones sin enviar`}</Insignia> : null} />
              )
            })}
          </>
        )
      })()}
      {estado.tipo === 'ok' && !pc && estado.trabajos.length > 0 && (() => {
        // Móvil (decisión del 16/12): una línea por trabajo «T-xxxxx · Tipo», cliente · centro, plegada; al pulsar se ven sus equipos.
        const tipos = [...new Set(estado.trabajos.map((t) => codigoDeTipo(t.tipo)))]
        const hayVarios = tipos.length > 1
        const elegido = hayVarios && tipos.includes(filtroTipo) ? filtroTipo : ''
        // «Seguir en el taller» desde Equipos: se abre ese trabajo, no la lista entera.
        const solo = estado.trabajos.find((t) => String(t.trabajo_id) === params.get('trabajo'))
        const visibles = solo ? [solo] : estado.trabajos.filter((t) => !elegido || codigoDeTipo(t.tipo) === elegido)
        const deCamino = (t: TrabajoTaller) => t.filas.every((f) => f.situacion === 'RECOGIDO')
        const cuentaTipo = (c: string) => estado.trabajos.filter((t) => !c || codigoDeTipo(t.tipo) === c).length
        return (
          <>
            {solo && estado.trabajos.length > 1 && <button type="button" className="secundario taller-todos" onClick={() => setParams({}, { replace: true })}>Ver todo el taller ({estado.trabajos.length} trabajos)</button>}
            {hayVarios && !solo && (
              <div className="segmentado taller-filtros" role="group" aria-label="Tipo de trabajo">
                {[['', 'Todos'] as const, ...tipos.map((c) => [c, c ? nombreTipo(c) : 'Sin tipo'] as const)].map(([c, texto]) => (
                  <button key={c || 'todos'} type="button" className={elegido === c ? '' : 'secundario'} aria-pressed={elegido === c}
                          onClick={() => setFiltroTipo(c)}>{texto} ({cuentaTipo(c)})</button>
                ))}
              </div>
            )}
            {([['En el taller', visibles.filter((t) => !deCamino(t))], ['Falta darles entrada en el taller', visibles.filter(deCamino)]] as const).map(([titulo, lista], _i, todas) => lista.length > 0 && (
              <Fragment key={titulo}>
              {todas.every(([, l]) => l.length > 0) && <h2 className="taller-apartado">{titulo} <span className="suave">({lista.length})</span></h2>}
              {porUrgencia([...lista]).map((t) => {
              const abre = manual[t.trabajo_id] ?? (!!solo || estado.trabajos.length === 1 || sinAplicar(t, anotaciones).rechazadas > 0)
              const tipo = t.tipo ? nombreTipo(t.tipo) : ''
              return (
                <TrabajoPlegable key={t.trabajo_id} t={t} abre={abre} alAlternar={() => setManual((m) => ({ ...m, [t.trabajo_id]: !abre }))}
                  clase={`trabajo-taller-movil${conUrgencia(t.trabajo_id)}`} cliente={cliente} usuarioId={usuarioId} enCurso={enCurso} rechazada={rechazada} diagnosticos={diagnosticos} conCheck={conCheck.terminar}
                  cabecera={<span className="taller-titulo"><span className="mono">{codigoTrabajo(t.trabajo_id)}</span>{tipo ? ` · ${tipo}` : ''}</span>}
                  /* #403: un trabajo puede no tener plan; entonces se dice, y no se deja un hueco ni una línea vacía. */
                  linea={<>{t.cliente || t.centro ? <span className="taller-lugar">{[t.cliente, t.centro].filter(Boolean).join(' · ')}</span> : null}
                    <span className="taller-plan">{t.plan_id ? <span className="mono">{t.plan_id}</span> : TEXTO_SIN_PLAN}</span></>}
                  extra={(() => { const sa = sinAplicar(t, anotaciones)
                    return <>{marca(t.trabajo_id)}{sa.pendientes + sa.rechazadas > 0
                      ? <Insignia tono="aviso">{sa.rechazadas > 0 ? 'Hay una anotación sin aplicar' : sa.pendientes === 1 ? '1 anotación sin enviar' : `${sa.pendientes} anotaciones sin enviar`}</Insignia> : null}</> })()} />
              )
              })}
              </Fragment>
            ))}
          </>
        )
      })()}
    </section>
  )
}

/** Un trabajo del taller como acordeón: cabecera pulsable (chevron, aria-expanded), resumen y botones siempre a la vista,
 *  y los equipos solo desplegados. Lo usan el PC y el móvil. */
function TrabajoPlegable({ t, abre, alAlternar, clase, cabecera, linea, lateral, extra, cliente, usuarioId, enCurso, rechazada, diagnosticos, conCheck }: {
  t: TrabajoTaller; abre: boolean; alAlternar: () => void; clase: string; cabecera: ReactNode; linea?: ReactNode; lateral?: ReactNode; extra: ReactNode
  cliente: SupabaseClient; usuarioId: string; enCurso: (id: number) => Anotacion | undefined; rechazada: (id: number) => Anotacion | undefined
  diagnosticos?: Lectura; conCheck: ConCheck
}) {
  return (
    <article className={`bloque trabajo-taller ${clase}${abre ? ' abierto' : ''}`} aria-label={`Trabajo ${t.trabajo_id}`}>
      <div className={lateral ? 'cabeza-trabajo-taller' : undefined}>
        <div className="titulo-trabajo-taller">
          <h2>
            <button type="button" className="cabecera-trabajo" aria-expanded={abre} aria-controls={`equipos-trabajo-${t.trabajo_id}`} onClick={alAlternar}>
              <span className="chevron" aria-hidden="true">{abre ? '▾' : '▸'}</span>
              {cabecera}
            </button>
          </h2>
          {linea ? <p className="suave">{linea}</p> : (t.cliente || t.centro) && <p className="suave">{t.cliente}{t.centro ? ` · ${t.centro}` : ''}</p>}
        </div>
        {lateral}
      </div>
      <ResumenYBotones cliente={cliente} t={t} extra={extra} movil={clase.includes('movil')} />
      {clase.includes('movil') && seCierraEnMovil(t.tipo) && (
        <p className="pequeno"><EnlaceTerminar usuarioId={usuarioId} trabajo={{ id: t.trabajo_id, tipo: t.tipo, cliente: t.cliente, centro: t.centro, plan_id: t.plan_id }} /></p>
      )}
      {abre && (
        <ul className="filas-taller" id={`equipos-trabajo-${t.trabajo_id}`}>
          {t.filas.map((f) => (
            <FilaTallerItem key={f.id} cliente={cliente} fila={f} trabajo={t} usuarioId={usuarioId}
              enCurso={enCurso(f.id)} rechazada={rechazada(f.id)} diagnosticos={diagnosticos} conCheck={conCheck} />
          ))}
        </ul>
      )}
    </article>
  )
}

/** Resumen del trabajo (por terminar / terminados / avisos) y sus botones (identificar, recibir, entregar): igual en
 *  PC y en el móvil. `extra`: avisos de la cola, solo en PC (donde el detalle puede estar plegado). */
function ResumenYBotones({ cliente, t, extra = null, movil = false }: { cliente: SupabaseClient; t: TrabajoTaller; extra?: ReactNode; movil?: boolean }) {
  const porEntrar = t.filas.filter((f) => f.situacion === 'RECOGIDO').reduce((n, f) => n + f.cantidad, 0)
  return (
    <>
    <p className="resumen-taller">
      {t.enCentro && <Insignia tono="info">Trabajo «en el centro»: estos equipos están en el taller</Insignia>}
      {t.porHacer > 0 ? <Insignia tono="aviso">{t.porHacer} por terminar</Insignia> : <Insignia tono="ok">Todo terminado</Insignia>}
      {t.terminados > 0 && <Insignia tono="neutra">{t.terminados === 1 ? "1 terminado" : `${t.terminados} terminados`}, por entregar</Insignia>}
      {extra}
      {t.sinSalida && t.filas.some((f) => f.situacion === 'RECOGIDO') && (
        <Insignia tono="aviso">
          {t.sinSalida === 'TRAS_CIERRE' ? 'Recogido después de cerrar la salida: confirma que ha llegado' : 'Recogido sin salida: confirma que ha llegado'}
        </Insignia>
      )}
    </p>
    {/* #237: entrega fuera de una salida (el cliente recoge, entrega suelta). Reutiliza la pantalla de
        entrega, con su entrega parcial por casillas y su cola; aquí no se anota nada. */}
    {(t.terminados > 0 || t.filas.some((f) => f.situacion === 'RECOGIDO') || t.filas.some((f) => f.equipo_id == null)) && (
      <div className="botones">
        {/* 30/12: lo pendiente, destacado. Los recogidos entran todos de una pulsación (antes, enlace a la pantalla del trabajo, #238). */}
        {porEntrar > 0 && <DarEntradaRecogidos cliente={cliente} trabajoId={t.trabajo_id} unidades={porEntrar} clase="boton-pendiente" />}
        {/* #248: con equipos sin identificar, identificarlos en la pantalla del trabajo (misma lógica, sin duplicar). */}
        {t.filas.some((f) => f.equipo_id == null) && (
          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/recogida`}
                aria-label={`Identificar equipos trabajo ${t.trabajo_id}`}>Identificar equipos</Link>
        )}
        {t.terminados > 0 && (
          // Móvil (regla 11.7): mientras queden equipos por terminar, lo destacado es «Terminado» en cada equipo; «Entregar»
          // pasa a segundo plano. Con todo terminado, «Entregar» es la acción principal del trabajo. En PC, como siempre.
          <Link className={`boton${movil && t.porHacer > 0 ? ' secundario' : ''}`} to={`/trabajos/${t.trabajo_id}/entrega`}
                aria-label={`Entregar trabajo ${t.trabajo_id}`}>Entregar</Link>
        )}
      </div>
    )}
    </>
  )
}

/** Anotaciones de la cola de las filas de este trabajo que aún no se han aplicado: sin enviar o rechazadas. */
function sinAplicar(t: TrabajoTaller, anotaciones: Anotacion[]) {
  const ids = new Set(t.filas.map((f) => f.id))
  const suyas = anotaciones.filter((a) => { const id = filaDe(a); return id != null && ids.has(id) })
  return { pendientes: suyas.filter((a) => a.estado === 'PENDIENTE').length, rechazadas: suyas.filter((a) => a.estado === 'RECHAZADA').length }
}

const fechaCorta = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Madrid' })

/** #349: ayuda fija (no es un estado de desconexión): estas dos cosas no van por la cola del móvil. */
export const AYUDA_CONEXION = 'Guardar mediciones y anotar ajustes requiere conexión.'

type ConCheck = (equipos: EquipoATerminar[]) => Promise<number>

function FilaTallerItem({ cliente, fila: f, trabajo: t, usuarioId, enCurso, rechazada, diagnosticos, conCheck }: {
  cliente: SupabaseClient; fila: FilaTaller; trabajo: TrabajoTaller; usuarioId: string; enCurso?: Anotacion; rechazada?: Anotacion
  diagnosticos?: Lectura; conCheck: ConCheck
}) {
  const { anotar, anotaciones } = useCola()
  const [modo, setModo] = useState<'terminar' | 'parcial' | 'rectificar' | null>(null)
  const [cantidad, setCantidad] = useState(String(f.cantidad))
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [medicionesAbiertas, setMedicionesAbiertas] = useState(false)
  const pc = usePc()
  const nombre = nombreFila(f)
  const etiqueta = `${nombre} · ${t.plan_id ?? TEXTO_SIN_PLAN} · trabajo ${t.trabajo_id}`
  const esBloque = f.equipo_id == null && f.cantidad > 1
  const porHacer = POR_HACER.includes(f.situacion)

  async function hacer(op: Operacion, args: Record<string, unknown>, desc: string) {
    setOcupado(true)
    setError(null)
    try {
      await anotar(op, args, desc)
      setModo(null)
      setTexto('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const terminar = (ev?: FormEvent) => {
    ev?.preventDefault()
    const n = esBloque ? Number(cantidad) : f.cantidad
    if (!Number.isInteger(n) || n < 1 || n > f.cantidad) { setError(`Indica cuántos, de 1 a ${f.cantidad}.`); return }
    const args: Record<string, unknown> = { trabajo_equipo_id: f.id, fecha: hoyEnEspana() }
    if (esBloque && n < f.cantidad) args.cantidad = n
    setOcupado(true); setError(null)
    conCheck([{ id: f.id, nombre, enviar: (check) => anotar('trabajo_equipo_terminar', { ...args, ...(check && { check }) },
      `Terminado${esBloque ? ` (${n} de ${f.cantidad})` : ''} · ${etiqueta}`) }])
      .then((hechos) => { if (hechos > 0) { setModo(null); setTexto('') } }, (e: Error) => setError(e.message))
      .finally(() => setOcupado(false))
  }
  const parcial = (ev: FormEvent) => {
    ev.preventDefault()
    void hacer('trabajo_equipo_situacion', { trabajo_equipo_id: f.id, situacion: 'PARCIAL', nota: texto.trim() || null },
      `Pendiente (parcial) · ${etiqueta}`)
  }
  const rectificar = (ev: FormEvent) => {
    ev.preventDefault()
    if (!texto.trim()) return
    void hacer('rectificar', { tabla: 'trabajo_equipos', registro_id: f.id, motivo: texto.trim(), situacion: 'EN_TALLER' },
      `Rectificado · ${etiqueta}`)
  }

  // Formularios que se abren desde los botones: iguales en PC y en el móvil.
  const formularios = (
    <>
      {modo === 'terminar' && (
        <form onSubmit={terminar} aria-label="Terminar parte del bloque" className="form-taller">
          <label className="campo">Cuántos terminas (de {f.cantidad})
            <input type="number" inputMode="numeric" min={1} max={f.cantidad} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado}>{`Terminar ${cantidad || '0'} ${Number(cantidad) === 1 ? 'equipo' : 'equipos'}`}</button>
            <button type="button" className="secundario" onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {modo === 'parcial' && (
        <form onSubmit={parcial} aria-label="Dejar pendiente" className="form-taller">
          <label className="campo">Qué falta (opcional)
            <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Por ejemplo, espera una pieza" />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado}>Dejar pendiente</button>
            <button type="button" className="secundario" onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {modo === 'rectificar' && (
        <form onSubmit={rectificar} aria-label="Rectificar" className="form-taller">
          <label className="campo">Motivo (obligatorio)
            <input value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          <p className="suave pequeno">Vuelve a «en taller» y queda constancia del motivo.</p>
          <div className="botones">
            <button type="submit" disabled={ocupado || !texto.trim()}>Rectificar</button>
            <button type="button" className="secundario" onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
  const enCursoTexto = enCurso && (
    <p className="pequeno">{enCurso.descripcion.split(' · ')[0]} <span className={`estado ${CLASE[enCurso.estado]}`}>{TEXTO_ESTADO[enCurso.estado]}</span></p>
  )
  const rechazadaTexto = rechazada && <p className="error pequeno">No se aplicó «{rechazada.descripcion.split(' · ')[0]}»: {rechazada.ultimo_error}</p>

  // Encargo 3 (móvil V1.2): en reparaciones y diagnósticos, «Diagnóstico» por equipo. En un DIA es la acción principal.
  const conDiagnostico = seDiagnostica(t.tipo) && f.situacion !== 'ENTREGADO'
  const esDia = t.tipo === 'DIA'
  const diagPendiente = anotaciones.some((a) => a.operacion === 'trabajo_equipo_diagnosticar' && Number(a.args.trabajo_equipo_id) === f.id && a.estado === 'PENDIENTE')
  const diagnosticado = !!diagnosticos?.get(f.id)
  const navDiag: EstadoNavegacion = { nombre, tipo: t.tipo, cliente: t.cliente, centro: t.centro, plan_id: t.plan_id }
  const botonDiagnostico = conDiagnostico && (
    <Link className={`boton${esDia ? ' boton-grande' : ' secundario'}`} to={`/trabajos/${t.trabajo_id}/diagnostico/${f.id}`} state={navDiag}
      aria-label={`Diagnóstico de ${nombre}`}>{diagnosticado || diagPendiente ? 'Ver o corregir diagnóstico' : 'Diagnóstico'}</Link>
  )

  if (!pc) {
    // Móvil del técnico (y pantallas estrechas): exactamente como antes de #349 (P1 de revisión sobre d70a730).
    return (
      <li className="fila-taller" aria-label={nombre}>
        <div className="fila-taller-cabeza">
          <span>{nombre}</span>
          <Insignia tono={TONO_SITUACION[f.situacion] ?? 'neutra'}>{TEXTO_SITUACION[f.situacion]}</Insignia>
        </div>
        {conDiagnostico && (diagPendiente
          ? <p className="pequeno"><Insignia tono="aviso">Diagnóstico pendiente de enviar</Insignia></p>
          : diagnosticado ? <p className="pequeno"><Insignia tono="info">{TEXTO_DIAGNOSTICADO}</Insignia></p> : null)}
        {enCurso ? enCursoTexto : (
          <>
            {rechazadaTexto}
            {modo === null && (
              <div className="botones">
                {botonDiagnostico}
                {porHacer && <button className={(esDia && conDiagnostico) || f.situacion === 'RECOGIDO' ? 'secundario' : 'boton-grande'} disabled={ocupado} onClick={() => (esBloque ? setModo('terminar') : terminar())}>Terminado</button>}
                {porHacer && f.situacion !== 'PARCIAL' && <button className="secundario" disabled={ocupado} onClick={() => setModo('parcial')}>Dejar pendiente</button>}
                {f.situacion === 'TERMINADO' && f.actualizado_por === usuarioId &&
                  <button className="secundario" disabled={ocupado} onClick={() => setModo('rectificar')}>Rectificar</button>}
              </div>
            )}
            {formularios}
          </>
        )}
        {f.equipo_id != null && <IntervencionEquipo cliente={cliente} equipoId={f.equipo_id} trabajoEquipoId={f.id} nombre={nombre} />}
        {/* #545 (P1 del dictamen del 20/12): también en el móvil. */}
        {f.equipo_id != null && <PiezasCambiadas cliente={cliente} usuarioId={usuarioId} trabajoEquipoId={f.id} nombreEquipo={nombre} puede />}
      </li>
    )
  }

  // #349 · PC (≥1024 px): modelo y serie en negrita; una sola fila de acciones (Mediciones a la izquierda, Dejar
  // pendiente y Terminado a la derecha), con las mismas condiciones para cada botón; orden de tabulación = visual.
  return (
    <li className="fila-taller fila-taller-pc" aria-label={nombre}>
      <div className="fila-taller-cabeza">
        <strong className="nombre-equipo">{nombre}</strong>
        <span className="estado-fila-taller">
          <Insignia tono={TONO_SITUACION[f.situacion] ?? 'neutra'}>{TEXTO_SITUACION[f.situacion]}</Insignia>
          {f.situacion === 'TERMINADO' && f.terminado_en ? <span className="suave pequeno">el {fechaCorta(f.terminado_en)}</span>
            : f.actualizado_en ? <span className="suave pequeno">sin cambios desde el {fechaCorta(f.actualizado_en)}</span> : null}
        </span>
      </div>
      {enCursoTexto}
      {!enCurso && rechazadaTexto}
      {conDiagnostico && (diagPendiente ? <p className="pequeno"><Insignia tono="aviso">Diagnóstico pendiente de enviar</Insignia></p>
        : diagnosticado ? <p className="pequeno"><Insignia tono="info">{TEXTO_DIAGNOSTICADO}</Insignia></p> : null)}
      {(f.equipo_id != null || conDiagnostico || (!enCurso && modo === null)) && (
        <div className="botones acciones-fila-taller">
          {f.equipo_id != null && (
            <button type="button" className="secundario" aria-expanded={medicionesAbiertas} aria-label={`Mediciones y ajustes de ${nombre}`}
              onClick={() => setMedicionesAbiertas((x) => !x)}>Mediciones y ajustes</button>
          )}
          {botonDiagnostico}
          <span className="separador-acciones" aria-hidden="true" />
          {!enCurso && modo === null && (
            <>
              {porHacer && f.situacion !== 'PARCIAL' && <button className="secundario" disabled={ocupado} onClick={() => setModo('parcial')}>Dejar pendiente</button>}
              {porHacer && <button className="boton-grande" disabled={ocupado} onClick={() => (esBloque ? setModo('terminar') : terminar())}>Terminado</button>}
              {f.situacion === 'TERMINADO' && f.actualizado_por === usuarioId &&
                <button className="secundario" disabled={ocupado} onClick={() => setModo('rectificar')}>Rectificar</button>}
            </>
          )}
        </div>
      )}
      {!enCurso && formularios}
      {f.equipo_id != null && (
        <IntervencionEquipo cliente={cliente} equipoId={f.equipo_id} trabajoEquipoId={f.id} nombre={nombre}
          control={{ abierto: medicionesAbiertas, alCambiar: setMedicionesAbiertas, ayudaConexion: AYUDA_CONEXION }} />
      )}
      {/* #545: piezas cambiadas de este equipo (solo si su modelo tiene escandallo y la base ya lo admite). */}
      {f.equipo_id != null && (
        <PiezasCambiadas cliente={cliente} usuarioId={usuarioId} trabajoEquipoId={f.id} nombreEquipo={nombre} puede />
      )}
    </li>
  )
}
