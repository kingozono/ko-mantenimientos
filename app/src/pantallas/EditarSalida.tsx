// Oficina: preparar una salida (#26). Técnico por defecto, paradas añadidas desde los vencimientos o
// desde los trabajos con equipos por entregar, orden manual con ↑ ↓, y confirmar.
// Confirmar solo cambia el estado de la salida: ningún trabajo queda «realizado».
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { leerPredeterminado } from '../lib/tecnicos'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  accionPropuesta, cargarSalida, hoyEnEspana, cargarTecnicos, cerrarSalida, confirmarSalida, faltaEnParada, guardarSalida, leerTecnicosDeParadas, avisosTecnicoParada, type TecnicosDeParadas, leerParadasSinRegistrar, mover, tecnicoPorDefecto, motivoTecnicoPorDefecto, ultimoTecnico,
  type Accion, type ParadaEdicion, type SalidaEdicion, type Tecnico,
} from '../lib/salidas'
import { cargarVencimientos, filtrar, ordenar, SIN_FILTROS, type Fila } from '../lib/vencimientos'
import { TEXTO_ESTADO_SALIDA } from './Salidas'
import { sumarDias, textoFechaSalida } from '../lib/fechas'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { leerAvisos, TEXTO_TIPO, type Aviso } from '../lib/avisos'
import { textoPedido, textoVisita, usePedidosHechos } from '../lib/pedidoParada'
import { leerRecogidasSinTrabajo, motivoNoDecidir, sinTrabajoAbierto, useRecogidasSinTrabajo } from '../lib/recogidaSinTrabajo'
import { aplazar, type ParadaLlamada } from '../lib/llamadas'

const ACCIONES: { valor: Accion; texto: string }[] = [
  { valor: 'RECOGIDA', texto: 'Recogida' },
  { valor: 'ENTREGA', texto: 'Entrega' },
  { valor: 'MANTENIMIENTO_CENTRO', texto: 'Mantenimiento en el centro' },
  { valor: 'REPARACION', texto: 'Reparación' },
  { valor: 'PRESUPUESTO', texto: 'Presupuesto' },
]

type Entrega = { trabajo_id: number; plan_id: string; pendientes_entrega: number }

function manana(): string {
  const [a, m, d] = hoyEnEspana().split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1, d + 1))
  return f.toISOString().slice(0, 10)
}

/** Avisos que piden una visita: incidencia, reparación y presupuesto (el pedido de mantenimiento ya sale por vencimientos). */
const visitaDeAviso = (a: Aviso) => a.estado === 'ABIERTO' && (a.tipo === 'INCIDENCIA' || a.tipo === 'REPARACION' || a.tipo === 'PRESUPUESTO')

/** Acción y nota con que entra un aviso como parada. Reparación y presupuesto van como «Reparación» (no hay acción propia de presupuesto). */
export function paradaDeAviso(a: Aviso): { accion?: Accion; notas: string } {
  const texto = a.descripcion.trim().slice(0, 200)
  if (a.tipo === 'REPARACION') return { accion: 'REPARACION', notas: texto ? `Reparación: ${texto}` : 'Reparación' }
  if (a.tipo === 'PRESUPUESTO') return { accion: 'PRESUPUESTO', notas: texto ? `Presupuestar: ${texto}` : 'Presupuestar' }
  return { notas: texto ? `Incidencia: ${texto}` : 'Incidencia' }
}

export function EditarSalida({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const campo = sesion.tipo === 'dentro' && haceDeTecnico(sesion.perfil.rol)
  const { salidaId } = useParams()
  const navegar = useNavigate()
  const nueva = salidaId === undefined || salidaId === 'nueva'
  const [salida, setSalida] = useState<SalidaEdicion | null>(null)
  const [tecnicos, setTecnicos] = useState<Tecnico[]>([])
  // #306: por qué se propone el técnico de una salida nueva (predeterminado o la regla de siempre).
  const [motivoTecnico, setMotivoTecnico] = useState<{ texto: string; tecnico: string | null } | null>(null)
  const [candidatos, setCandidatos] = useState<Fila[]>([])
  const [entregas, setEntregas] = useState<Entrega[]>([])
  const [buscar, setBuscar] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // #279: antes de terminar la salida, si quedan recogidas o entregas sin registrar, se pide confirmación.
  const [porConfirmar, setPorConfirmar] = useState<{ pendientes: ParadaEdicion[] | null } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [cambios, setCambios] = useState(false)
  // «Añadir» consulta el plan para proponer la acción: mientras haya alguna consulta en curso no se
  // puede guardar ni confirmar (lo que se guarda tiene que incluir lo añadido).
  const [anadiendo, setAnadiendo] = useState(0)
  // Desde Vencimientos («Preparar salida (N)»): los planes elegidos entran como paradas al abrir una
  // salida nueva, una sola vez; la oficina revisa y guarda.
  const [params] = useSearchParams()
  const planesIniciales = nueva ? (params.get('planes') ?? '') : ''
  const iniciales = useRef<string | null>(null)
  const [noEncontrados, setNoEncontrados] = useState<string[]>([])
  // Avisos abiertos que piden una visita (#209): incidencia, reparación y presupuesto.
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const avisoInicial = nueva ? Number(params.get('aviso')) || 0 : 0
  const avisoAnadido = useRef(false)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const [ts, ultimo, venc, progreso, pred] = await Promise.all([
        cargarTecnicos(cliente),
        ultimoTecnico(cliente),
        cargarVencimientos(cliente),
        cliente.from('v_trabajos_progreso').select('trabajo_id, plan_id, pendientes_entrega').eq('estado', 'ABIERTO')
          .then((r) => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as Entrega[] }),
        // #306: predeterminado de la empresa (si la base aún no lo tiene, o falla, la regla de siempre).
        nueva ? leerPredeterminado(cliente).catch(() => undefined) : Promise.resolve(undefined),
      ])
      const s = nueva
        ? { id: null, fecha: manana(), tecnico_id: tecnicoPorDefecto(ts, ultimo, pred ?? null), estado: 'PREPARADA' as const, notas: null, paradas: [] }
        : await cargarSalida(cliente, Number(salidaId))
      if (!vivo) return
      if (!s) { setError('Esa salida no existe o no tienes permiso para verla.'); return }
      setTecnicos(ts)
      if (nueva) setMotivoTecnico({ texto: motivoTecnicoPorDefecto(ts, ultimo, pred), tecnico: s.tecnico_id })
      setCandidatos(ordenar(venc))
      setEntregas(progreso.filter((p) => p.pendientes_entrega > 0))
      setSalida(s)
      // Los avisos son una ayuda: si no se pueden leer, la pantalla sigue sin ellos.
      leerAvisos(cliente, 'ABIERTO').then((a) => vivo && setAvisos(a.filter(visitaDeAviso))).catch(() => undefined)
    })().catch((e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [cliente, nueva, salidaId])

  useEffect(() => {
    if (!salida || salida.id !== null || !planesIniciales || iniciales.current === planesIniciales) return
    iniciales.current = planesIniciales
    const ids = [...new Set(planesIniciales.split(',').map((x) => x.trim()).filter(Boolean))]
    const porPlan = new Map(candidatos.map((c) => [c.plan_id, c]))
    const faltan: string[] = []
    for (const id of ids) {
      const c = porPlan.get(id)
      if (c) void anadir(c.plan_id, [c.cliente, c.centro].filter(Boolean).join(' · '), null)
      else faltan.push(id)
    }
    setNoEncontrados(faltan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salida, candidatos, planesIniciales])

  // Marcas «pedido hecho / sin pedido» (#204): solo informan, no bloquean.
  const pedidos = usePedidosHechos(cliente, salida?.paradas ?? [])
  // 16/12: recogidas sin trabajo abierto. Estas SÍ bloquean «Salida decidida» (guardar sí se puede).
  const [vezRecogidas, setVezRecogidas] = useState(0)
  const recogidas = useRecogidasSinTrabajo(cliente, salida?.paradas ?? [], vezRecogidas)
  function anadirAviso(a: Aviso) {
    if (!a.plan_id) return
    void anadir(a.plan_id, [a.cliente, a.centro].filter(Boolean).join(' · '), null, paradaDeAviso(a))
  }
  // Desde Avisos («Preparar salida con este aviso»): entra una sola vez al abrir una salida nueva.
  useEffect(() => {
    if (!avisoInicial || avisoAnadido.current || !salida || salida.id !== null) return
    const a = avisos.find((x) => x.id === avisoInicial)
    if (!a) return
    avisoAnadido.current = true
    anadirAviso(a)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avisos, salida, avisoInicial])

  // #306: técnico habitual y técnico del trabajo de cada parada, para avisar si no es el de la salida (sin reasignar).
  const [tecnicosParadas, setTecnicosParadas] = useState<TecnicosDeParadas>({ habitual: {}, delTrabajo: {} })
  const clavesParadas = salida?.paradas.map((p) => `${p.plan_id}:${p.trabajo_id ?? ''}`).join(',') ?? ''
  useEffect(() => {
    if (!salida || !salida.paradas.length) { setTecnicosParadas({ habitual: {}, delTrabajo: {} }); return }
    let vivo = true
    leerTecnicosDeParadas(cliente, salida.paradas).then((d) => { if (vivo) setTecnicosParadas(d) }).catch(() => { /* solo aviso: sin datos, sin aviso */ })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, clavesParadas])
  const nombreTecnico = (id: string) => tecnicos.find((t) => t.id === id)?.nombre ?? 'otro técnico (no activo)'

  // Planes que ya tienen alguna parada (con o sin trabajo): para no duplicar un aviso sobre un plan ya presente.
  const planesEnSalida = useMemo(() => new Set(salida?.paradas.map((p) => p.plan_id)), [salida])
  const enSalida = useMemo(() => new Set(salida?.paradas.map((p) => `${p.plan_id}|${p.trabajo_id ?? ''}`)), [salida])
  const zonasSalida = useMemo(() => {
    const zonaPorPlan = new Map(candidatos.map((c) => [c.plan_id, c.zona]))
    return new Set((salida?.paradas ?? []).map((p) => zonaPorPlan.get(p.plan_id) ?? '').filter(Boolean))
  }, [salida, candidatos])
  const gruposVisibles = useMemo(() => {
    const filtrados = filtrar(candidatos, { ...SIN_FILTROS, texto: buscar })
    const grupo = (c: Fila) => c.zona && zonasSalida.has(c.zona) ? 0 : c.prioridad === 'P1' ? 1 : 2
    const ordenados = filtrados.map((plan, indice) => ({ plan, indice }))
      .sort((a, b) => grupo(a.plan) - grupo(b.plan) || a.indice - b.indice)
      .slice(0, 30).map(({ plan }) => plan)
    return [
      { titulo: 'Misma zona', planes: ordenados.filter((c) => grupo(c) === 0) },
      { titulo: 'Prioridad P1', planes: ordenados.filter((c) => grupo(c) === 1) },
      { titulo: 'Otros planes', planes: ordenados.filter((c) => grupo(c) === 2) },
    ].filter((g) => g.planes.length > 0)
  }, [candidatos, buscar, zonasSalida])

  if (error && !salida) return <p className="error" role="alert">{error}</p>
  if (!salida) return <p className="suave">Cargando…</p>
  // Mientras se guarda no se puede tocar nada: lo que se ve es lo que se está guardando.
  // Mientras se confirma el fin de salida no se edita nada (#279): lo confirmado es lo guardado.
  const editable = (salida.estado === 'PREPARADA' || salida.estado === 'CONFIRMADA') && !ocupado && porConfirmar === null
  const noDecidir = motivoNoDecidir(recogidas, salida.paradas)

  // Siempre sobre el estado más reciente (setter funcional): dos «Añadir» seguidos, o un cambio de
  // fecha mientras se espera una respuesta, no se pisan.
  const actualizar = (f: (s: SalidaEdicion) => SalidaEdicion) => {
    setSalida((s) => (s ? f(s) : s)); setCambios(true); setAviso(null); setPorConfirmar(null)
  }
  const cambiar = (c: Partial<SalidaEdicion>) => actualizar((s) => ({ ...s, ...c }))
  const cambiarParada = (i: number, p: Partial<ParadaEdicion>) =>
    actualizar((s) => ({ ...s, paradas: s.paradas.map((x, j) => (j === i ? { ...x, ...p } : x)) }))

  async function anadir(planId: string, etiqueta: string, trabajoId: number | null, deAviso?: { accion?: Accion; notas: string }) {
    // La parada entra YA en la lista (con la acción provisional) y después se ajusta su acción.
    const clave = crypto.randomUUID()
    const nuevaParada: ParadaEdicion = {
      clave, plan_id: planId, trabajo_id: trabajoId, accion: deAviso?.accion ?? accionPropuesta(undefined, trabajoId), cita_hora: null,
      notas: deAviso?.notas ?? null, accionManual: deAviso?.accion ? true : undefined, etiqueta,
    }
    actualizar((s) => ({ ...s, paradas: [...s.paradas, nuevaParada] }))
    setAnadiendo((n) => n + 1)
    try {
      const r = await cliente.from('planes').select('donde_se_hace').eq('id', planId).maybeSingle()
      const donde = r.error ? undefined : (r.data as { donde_se_hace?: string } | null)?.donde_se_hace
      const accion = accionPropuesta(donde, trabajoId)
      // Solo si la oficina no ha elegido otra acción mientras tanto.
      setSalida((s) => s && { ...s, paradas: s.paradas.map((p) => (p.clave === clave && !p.id && !p.accionManual ? { ...p, accion } : p)) })
    } finally {
      setAnadiendo((n) => n - 1)
    }
  }

  async function guardar(): Promise<number | null> {
    setOcupado(true)
    setError(null)
    try {
      // 16/12: una salida ya decidida le llega al técnico al guardar: no se le manda una recogida imposible.
      if (salida!.estado === 'CONFIRMADA') {
        const sin = await leerRecogidasSinTrabajo(cliente, salida!.paradas)
        if (sin.size > 0) {
          setVezRecogidas((v) => v + 1)
          setError(`No se guarda: la salida ya está decidida y ${sin.size === 1 ? 'hay 1 recogida' : `hay ${sin.size} recogidas`} sin trabajo abierto. Quítala o aplázala antes.`)
          return null
        }
      }
      // Lo que vaya quedando guardado (id de la salida y de cada parada) pasa a la pantalla al
      // momento: si algo falla a mitad, el reintento no vuelve a crearlo.
      const id = await guardarSalida(cliente, salida!, (parcial) => setSalida(parcial))
      const leida = await cargarSalida(cliente, id)
      if (leida) setSalida(leida)
      setCambios(false)
      setAviso('Salida guardada.')
      if (nueva) navegar(`/salidas/${id}`, { replace: true })
      return id
    } catch (e) {
      setError(`No se ha podido guardar: ${(e as Error).message}`)
      return null
    } finally {
      setOcupado(false)
    }
  }

  async function confirmar() {
    const id = cambios || salida!.id === null ? await guardar() : salida!.id
    if (id === null) return
    setOcupado(true)
    try {
      // 16/12: se comprueba otra vez al decidir, con lo guardado (no con lo que se leyó al abrir la pantalla).
      const sin = await leerRecogidasSinTrabajo(cliente, (await cargarSalida(cliente, id))?.paradas ?? salida!.paradas)
        .catch(() => null)
      if (sin === null || sin.size > 0) {
        setVezRecogidas((v) => v + 1)
        setError(sin === null
          ? 'No se ha podido comprobar si las recogidas tienen trabajo abierto: la salida queda guardada, sin decidir.'
          : `La salida queda guardada, sin decidir: ${sin.size === 1 ? 'hay 1 recogida' : `hay ${sin.size} recogidas`} sin trabajo abierto.`)
        return
      }
      await confirmarSalida(cliente, id)
      const leida = await cargarSalida(cliente, id)
      if (leida) setSalida(leida)
      setAviso('Salida decidida. Los trabajos no cambian: se registran cuando el técnico los hace.')
    } catch (e) {
      setError(`No se ha podido dejar decidida la salida: ${(e as Error).message}`)
    } finally {
      setOcupado(false)
    }
  }

  async function pedirCierre() {
    if (salida!.id === null || cambios) return
    setOcupado(true)
    setError(null)
    const pendientes = await leerParadasSinRegistrar(cliente, salida!.paradas).catch(() => null)
    setOcupado(false)
    if (pendientes !== null && pendientes.length === 0) return cerrar()
    setPorConfirmar({ pendientes })
  }

  async function cerrar() {
    if (salida!.id === null) return
    setPorConfirmar(null)
    // Nunca se termina una salida con cambios sin guardar: lo que llega al servidor sería otra salida.
    if (cambios) { setError('Guarda antes los cambios de la salida.'); return }
    setOcupado(true)
    setError(null)
    try {
      const n = await cerrarSalida(cliente, salida!.id)
      const leida = await cargarSalida(cliente, salida!.id)
      if (leida) setSalida(leida)
      setAviso(n > 0
        ? `Fin de salida. ${n === 1 ? 'Ha llegado 1 equipo' : `Han llegado ${n} equipos`} al taller.`
        : 'Fin de salida. No había equipos recogidos que llegaran al taller.')
    } catch (e) {
      setError(`No se ha podido terminar la salida: ${(e as Error).message}`)
    } finally {
      setOcupado(false)
    }
  }

  const etiquetaPlan = (planId: string) => {
    const c = candidatos.find((x) => x.plan_id === planId)
    return c ? [c.cliente, c.centro].filter(Boolean).join(' · ') : ''
  }

  return (
    <section className="editar-salida">
      <p className="suave"><Link to="/salidas">← Salidas</Link></p>
      <TituloSeccion etiqueta="Preparar salida"
        titulo={<>{nueva ? 'Nueva salida' : `Salida ${salida.id}`} <span className="etiqueta">{TEXTO_ESTADO_SALIDA[salida.estado]}</span></>} />

      <div className="fila-campos">
        <label className="campo">Fecha
          <input type="date" value={salida.fecha} disabled={!editable} onChange={(e) => cambiar({ fecha: e.target.value })} />
        </label>
        {/* #281: la fecha por defecto es mañana; se dice claro y se cambia con un toque. */}
        <div className="campo fecha-salida">
          <strong className="fecha-salida-texto" aria-live="polite">{textoFechaSalida(salida.fecha, hoyEnEspana())}</strong>
          {editable && (
            <span className="botones">
              <button type="button" className="secundario" aria-pressed={salida.fecha === hoyEnEspana()}
                      onClick={() => cambiar({ fecha: hoyEnEspana() })}>Hoy</button>
              <button type="button" className="secundario" aria-pressed={salida.fecha === sumarDias(hoyEnEspana(), 1)}
                      onClick={() => cambiar({ fecha: sumarDias(hoyEnEspana(), 1) })}>Mañana</button>
            </span>
          )}
        </div>
        <label className="campo">Técnico
          <select value={salida.tecnico_id ?? ''} disabled={!editable} onChange={(e) => cambiar({ tecnico_id: e.target.value || null })}
                  aria-describedby={motivoTecnico && motivoTecnico.tecnico === salida.tecnico_id ? 'motivo-tecnico' : undefined}>
            <option value="">Sin técnico</option>
            {tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
        {motivoTecnico && motivoTecnico.tecnico === salida.tecnico_id && (
          <p id="motivo-tecnico" className="suave pequeno motivo-tecnico">{motivoTecnico.texto}</p>
        )}
        <label className="campo crece">Notas
          <input value={salida.notas ?? ''} disabled={!editable} onChange={(e) => cambiar({ notas: e.target.value })} />
        </label>
      </div>

      <div className="titulo-con-accion">
        <h2>Paradas ({salida.paradas.length})</h2>
        {!nueva && salida.id != null && salida.paradas.some((p) => p.id !== undefined) && (
          <span className="botones">
            <Link className="boton secundario" to={`/salidas/${salida.id}/ruta`}
                  title={cambios ? 'La ruta usa las paradas guardadas: guarda antes los cambios' : 'Orden propuesto por Google, con tiempo y km'}>
              Ruta con Google
            </Link>
            <Link className="boton secundario"
                  to={`/pedidos/preparar?planes=${encodeURIComponent([...new Set(salida.paradas.map((p) => p.plan_id))].join(','))}`}>
              Preparar pedidos
            </Link>
          </span>
        )}
      </div>
      {salida.paradas.length === 0 ? <p className="suave">Añade paradas desde la lista de abajo.</p> : (
        <ol className="paradas-edicion">
          {salida.paradas.map((p, i) => (
            <li key={p.id ?? p.clave ?? `nueva-${i}-${p.plan_id}`} aria-label={`Parada ${i + 1}`}>
              <span className="parada-num" aria-hidden="true">{i + 1}</span>
              <div className="parada-datos">
                <div>
                  <strong className="mono">{p.plan_id}</strong> {p.etiqueta || etiquetaPlan(p.plan_id)}
                  {p.trabajo_id && <span className="suave"> · trabajo {p.trabajo_id}</span>}
                  {p.id !== undefined && <>{' '}<span className={`estado ${textoVisita(p.confirmacion).clase}`}>{textoVisita(p.confirmacion).texto}</span></>}
                  {(() => { const m = textoPedido(pedidos, p); return m && <>{' '}<span className={`estado ${m.clase}`}>{m.texto}</span></> })()}
                  {sinTrabajoAbierto(recogidas, p) && <>{' '}<span className="estado estado-ambar">Sin trabajo abierto</span></>}
                  {/* Administración registra también lo del técnico (como «Registrar …» en su ruta). */}
                  {campo && p.id !== undefined && p.trabajo_id != null && p.confirmacion !== 'APLAZADA' && (p.accion === 'RECOGIDA' || p.accion === 'ENTREGA') && (
                    <>{' '}<Link className="enlace-registrar" to={`/trabajos/${p.trabajo_id}/${p.accion === 'RECOGIDA' ? 'recogida' : 'entrega'}`}>
                      {p.accion === 'RECOGIDA' ? 'Registrar recogida' : 'Registrar entrega'}
                    </Link></>
                  )}
                  {salida.estado !== 'CERRADA' && avisosTecnicoParada(p, salida.tecnico_id, tecnicosParadas, nombreTecnico).map((a) => (
                    <p key={a} className="aviso-tecnico pequeno" role="note">{a}. No se cambia nada: decide si mantener la salida así.</p>
                  ))}
                </div>
                <div className="fila-campos">
                  <select aria-label="Acción" value={p.accion} disabled={!editable} onChange={(e) => cambiarParada(i, { accion: e.target.value as Accion, accionManual: true })}>
                    {ACCIONES.map((a) => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
                  </select>
                  <input aria-label="Hora" type="time" value={p.cita_hora ?? ''} disabled={!editable}
                         onChange={(e) => cambiarParada(i, { cita_hora: e.target.value || null })} />
                  <input aria-label="Notas de la parada" placeholder="Notas" value={p.notas ?? ''} disabled={!editable}
                         onChange={(e) => cambiarParada(i, { notas: e.target.value })} />
                </div>
                {editable && p.id !== undefined && sinTrabajoAbierto(recogidas, p) && salida.id !== null && (
                  <AplazarBloqueada cliente={cliente} parada={{ ...p, id: p.id, salida_id: salida.id }} tecnicoId={salida.tecnico_id}
                    hayCambios={cambios} hoy={hoyEnEspana()}
                    alAplazar={async (fecha) => {
                      const leida = await cargarSalida(cliente, salida.id!)
                      if (leida) setSalida(leida)
                      setVezRecogidas((v) => v + 1)
                      setAviso(`Recogida de ${p.plan_id} aplazada al ${fecha}. El resto de la salida sigue igual.`)
                    }} />
                )}
              </div>
              {editable && (
                <div className="parada-mover">
                  <button className="secundario" aria-label="Subir" disabled={i === 0} onClick={() => actualizar((s) => ({ ...s, paradas: mover(s.paradas, i, -1) }))}>↑</button>
                  <button className="secundario" aria-label="Bajar" disabled={i === salida.paradas.length - 1} onClick={() => actualizar((s) => ({ ...s, paradas: mover(s.paradas, i, 1) }))}>↓</button>
                  {p.id === undefined && (
                    <button className="secundario" aria-label="Quitar" onClick={() => actualizar((s) => ({ ...s, paradas: s.paradas.filter((_, j) => j !== i) }))}>✕</button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {noEncontrados.length > 0 && (
        <p className="error" role="alert">
          No se han añadido {noEncontrados.length === 1 ? 'este plan' : 'estos planes'} (no está{noEncontrados.length === 1 ? '' : 'n'} en
          los vencimientos que puedes ver): {noEncontrados.join(', ')}.
        </p>
      )}
      {editable && noDecidir && (
        <p id="motivo-no-decidir" className={recogidas !== null ? 'aviso-tecnico' : 'suave'} role={recogidas !== null ? 'alert' : undefined}>
          {salida.estado === 'CONFIRMADA' && recogidas !== null && 'sinTrabajo' in recogidas
            ? `Esta salida ya está decidida y tiene ${recogidas.sinTrabajo.size === 1 ? '1 recogida' : `${recogidas.sinTrabajo.size} recogidas`} sin trabajo abierto: aplázala antes de que salga el técnico.`
            : noDecidir}
          {recogidas !== null && 'error' in recogidas && <>{' '}<button type="button" className="secundario" onClick={() => setVezRecogidas((v) => v + 1)}>Reintentar</button></>}
        </p>
      )}
      {editable && (
        <div className="botones">
          <button onClick={() => void guardar()} disabled={ocupado || !cambios || anadiendo > 0}>
            {nueva || salida.estado === 'PREPARADA' ? 'Preparar salida' : 'Guardar'}
          </button>
          {salida.estado === 'PREPARADA' && (
            <button className="secundario" onClick={() => void confirmar()}
                    aria-describedby={noDecidir ? 'motivo-no-decidir' : undefined}
                    disabled={ocupado || anadiendo > 0 || salida.paradas.length === 0 || !salida.tecnico_id || noDecidir !== null}>
              Salida decidida
            </button>
          )}
          {salida.estado === 'CONFIRMADA' && salida.id !== null && (
            <button className="secundario" onClick={() => void pedirCierre()} disabled={ocupado || anadiendo > 0 || cambios || porConfirmar !== null}
                    title="Termina la salida: los equipos recogidos pasan al taller">
              Fin de salida · regreso al taller
            </button>
          )}
        </div>
      )}

      {porConfirmar && (
        <div className="aviso-confirmar" role="alertdialog" aria-label="Confirmar fin de salida">
          {porConfirmar.pendientes === null
            ? <p>No se ha podido comprobar si quedan paradas sin registrar. ¿Terminar la salida igualmente?</p>
            : (
              <>
                <p>{porConfirmar.pendientes.length === 1 ? 'Queda 1 parada sin registrar' : `Quedan ${porConfirmar.pendientes.length} paradas sin registrar`}. Si terminas la salida, solo llegan al taller los equipos ya recogidos; lo que falte se registra después.</p>
                <ul>
                  {porConfirmar.pendientes.map((p) => (
                    <li key={p.id}><span className="mono">{p.plan_id}</span> {p.etiqueta || etiquetaPlan(p.plan_id)} · {faltaEnParada(p)}</li>
                  ))}
                </ul>
              </>
            )}
          <div className="botones">
            <button onClick={() => void cerrar()} disabled={ocupado || cambios}>Terminar igualmente</button>
            <button className="secundario" onClick={() => setPorConfirmar(null)} disabled={ocupado}>Volver</button>
          </div>
        </div>
      )}

      {editable && (
        <>
          {entregas.length > 0 && (
            <>
              <h2>Equipos por entregar</h2>
              <ul className="historial">
                {entregas.map((t) => (
                  <li key={t.trabajo_id} className="candidato">
                    <span><strong className="mono">{t.plan_id}</strong> {etiquetaPlan(t.plan_id)} · trabajo {t.trabajo_id} · {t.pendientes_entrega} por entregar</span>
                    <button className="secundario" disabled={enSalida.has(`${t.plan_id}|${t.trabajo_id}`)}
                            onClick={() => void anadir(t.plan_id, etiquetaPlan(t.plan_id), t.trabajo_id)}>
                      {enSalida.has(`${t.plan_id}|${t.trabajo_id}`) ? 'Ya está' : 'Añadir entrega'}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {avisos.length > 0 && (
            <>
              <h2>Avisos abiertos</h2>
              <ul className="historial">
                {avisos.map((a) => (
                  <li key={a.id} className="candidato">
                    <span>
                      <strong>{TEXTO_TIPO[a.tipo]}</strong>{' '}
                      {a.plan_id ? <span className="mono">{a.plan_id}</span> : <span className="suave">Sin plan</span>}{' '}
                      {[a.cliente, a.centro].filter(Boolean).join(' · ')}
                      {a.descripcion && <span className="suave"> · {a.descripcion.slice(0, 80)}</span>}
                    </span>
                    <button className="secundario" disabled={!a.plan_id || planesEnSalida.has(a.plan_id)} onClick={() => anadirAviso(a)}>
                      {!a.plan_id ? 'Sin plan' : planesEnSalida.has(a.plan_id) ? 'Ya está' : 'Añadir'}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h2>Añadir planes</h2>
          <label className="campo">Buscar
            <input type="search" placeholder="Plan, cliente, centro o población" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
          </label>
          <div className="grupos-candidatos">
            {gruposVisibles.map((grupo) => (
              <section key={grupo.titulo} className="grupo-candidatos" aria-label={grupo.titulo}>
                <h3>{grupo.titulo}</h3>
                <ul className="historial">
                  {grupo.planes.map((c) => (
                    <li key={c.plan_id} className="candidato">
                      <span>
                        {c.prioridad && <span className={`prioridad p${c.prioridad.slice(1)}`}>{c.prioridad}</span>}{' '}
                        <strong className="mono">{c.plan_id}</strong> {c.cliente}{c.centro ? ` · ${c.centro}` : ''}
                        <span className="suave"> · {c.estado}{c.poblacion ? ` · ${c.poblacion}` : ''}</span>
                      </span>
                      <button className="secundario" disabled={enSalida.has(`${c.plan_id}|`)}
                              onClick={() => void anadir(c.plan_id, [c.cliente, c.centro].filter(Boolean).join(' · '), null)}>
                        {enSalida.has(`${c.plan_id}|`) ? 'Ya está' : 'Añadir'}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/** 16/12: aplazar a otra fecha una recogida guardada que no tiene trabajo abierto (la reprogramación enlazada de
 *  Llamadas, la misma de siempre). Una parada guardada no se borra (nada se borra); la nueva visita va a la salida del
 *  mismo técnico en esa fecha y allí vuelve a salir marcada hasta que el plan tenga trabajo abierto. */
function AplazarBloqueada({ cliente, parada, tecnicoId, hayCambios, hoy, alAplazar }: {
  cliente: SupabaseClient
  parada: ParadaEdicion & { id: number; salida_id: number }
  tecnicoId: string | null; hayCambios: boolean; hoy: string
  alAplazar: (fecha: string) => Promise<void>
}) {
  const [fecha, setFecha] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  async function enviar() {
    if (!fecha) { setFallo('Elige la nueva fecha.'); return }
    setEnviando(true); setFallo(null)
    try {
      const original = {
        id: parada.id, salida_id: parada.salida_id, plan_id: parada.plan_id, trabajo_id: parada.trabajo_id, accion: parada.accion,
        confirmacion: (parada.confirmacion ?? 'PENDIENTE') as ParadaLlamada['confirmacion'], aplazada_a: null,
      } as ParadaLlamada
      await aplazar(cliente, original, tecnicoId, { fecha, cita_hora: null, notas: 'Aplazada al preparar: sin trabajo abierto' })
      await alAplazar(fecha)
    } catch (e) {
      setFallo(`No se ha podido aplazar: ${(e as Error).message}`)
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className="fila-campos aplazar-bloqueada" role="group" aria-label={`Aplazar la recogida de ${parada.plan_id}`}>
      <label className="campo">Aplazar a
        <input type="date" min={sumarDias(hoy, 1)} value={fecha} disabled={enviando || hayCambios} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <button type="button" className="secundario" onClick={() => void enviar()} disabled={enviando || hayCambios || !fecha}
              title={hayCambios ? 'Guarda antes los cambios de la salida' : undefined}>
        Aplazar esta parada
      </button>
      {hayCambios && <span className="suave pequeno">Guarda antes los cambios para poder aplazarla.</span>}
      {fallo && <span className="error" role="alert">{fallo}</span>}
    </div>
  )
}
