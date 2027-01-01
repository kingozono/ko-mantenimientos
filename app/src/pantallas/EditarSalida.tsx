// Oficina: preparar una salida (#26). Técnico por defecto, paradas añadidas desde los vencimientos, desde los
// trabajos con equipos por entregar, desde los pospuestos y desde los trabajos de mantenimiento abiertos (21/12);
// orden manual con ↑ ↓ o arrastrando, y confirmar.
// Confirmar solo cambia el estado de la salida: ningún trabajo queda «realizado».
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { esOficina, haceDeTecnico, useSesion } from '../lib/sesion'
import { leerPredeterminado } from '../lib/tecnicos'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  accionPropuesta, cargarSalida, hoyEnEspana, cargarTecnicos, cerrarSalida, confirmarSalida, guardarSalida, leerTecnicosDeParadas, avisosTecnicoParada, type TecnicosDeParadas, leerParadasSinRegistrar, paradasConRecogidos, mover, moverA, tecnicoPorDefecto, motivoTecnicoPorDefecto, ultimoTecnico,
  type Accion, type ParadaEdicion, type SalidaEdicion, type Tecnico,
} from '../lib/salidas'
import { cargarVencimientos, filtrar, ordenar, SIN_FILTROS, zonaNivel2, type Fila } from '../lib/vencimientos'
import {
  SALIDAS_PENDIENTES, leerPospuestos, leerTrabajosAbiertos, leerTrabajosDePlanes, sinTrabajoAbierto, textoSinTrabajo, trabajoEnSalida,
  type Pospuesto, type TrabajoAbierto, type TrabajoDePlan,
} from '../lib/salidaCandidatos'
import { textoEstado } from '../lib/ciclo'
import { TEXTO_ESTADO_SALIDA } from './Salidas'
import { sumarDias, textoFechaSalida } from '../lib/fechas'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { usePc } from '../lib/pantalla'
import { AvisoNoLaborable } from '../componentes/AvisoNoLaborable'
import { leerAvisosAbiertos, TEXTO_TIPO, type Aviso } from '../lib/avisos'
import { textoPedido, textoVisita, usePedidosHechos } from '../lib/pedidoParada'
import type { MotivoAplazamiento } from '../lib/posponer'
import { FinDeSalida } from '../componentes/FinDeSalida'
import { PedidosDeSalida } from '../componentes/PedidosDeSalida'
import { AvisoDeVisita, useVisitas } from '../componentes/avisar/VisitasPorAvisar'
import { useMovilAdmin } from '../lib/movilAdmin'
import { useOrdenarConDedo } from '../componentes/movilAdmin/useOrdenarConDedo'
import { abrirTrabajoRecogida, accionRecogida, enlazarParada } from '../lib/recogidaParada'

const ACCIONES: { valor: Accion; texto: string }[] = [
  { valor: 'RECOGIDA', texto: 'Recogida' },
  { valor: 'ENTREGA', texto: 'Entrega' },
  { valor: 'MANTENIMIENTO_CENTRO', texto: 'Mantenimiento en el centro' },
  { valor: 'REPARACION', texto: 'Reparación' },
  { valor: 'PRESUPUESTO', texto: 'Presupuesto' },
]

type Entrega = { trabajo_id: number; plan_id: string; pendientes_entrega: number }

const TEXTO_ACCION = Object.fromEntries(ACCIONES.map((a) => [a.valor, a.texto])) as Record<Accion, string>

/** Textos de ayuda de los botones (21/12, administración): se ven al pasar el ratón (title). */
export const AYUDA = {
  guardarBorrador: 'Guarda la salida como borrador; se puede seguir cambiando',
  guardar: 'Guarda los cambios de la salida',
  decidida: 'Guarda y confirma la salida para el técnico; los trabajos no cambian hasta que el técnico registra cada parada',
  fin: 'Termina la salida: los equipos ya recogidos pasan al taller. No da por entregado nada; si queda algo sin hacer, te lo dice antes',
  hoy: 'Pone la salida para hoy',
  manana: 'Pone la salida para mañana',
  ruta: 'Orden propuesto por Google, con tiempo y km',
  rutaSinGuardar: 'La ruta usa las paradas guardadas: guarda antes los cambios',
  irAAnadir: 'Baja hasta lo que se puede añadir a la salida',
  ordenar: 'Deja la lista corta para cambiar el orden con el dedo',
  subir: 'Sube la parada un puesto',
  bajar: 'Baja la parada un puesto',
  arrastrar: 'Arrastra para cambiar el orden; con el teclado, flecha arriba o abajo',
  quitar: 'Quita la parada (aún no está guardada)',
  anadirPlan: 'Añade este plan como parada; la acción se propone según dónde se hace',
  anadirEntrega: 'Añade una parada de entrega enlazada a este trabajo',
  anadirAviso: 'Añade el plan del aviso como parada, con su acción y nota',
  anadirPospuesto: 'Vuelve a poner esta parada pospuesta, con la misma acción y su trabajo si sigue abierto',
  anadirTrabajo: 'Añade una parada enlazada a este trabajo, con la acción indicada',
  yaEsta: 'Ya está en esta salida',
  registrarRecogida: 'Registra la recogida de esta parada (como el técnico)',
  registrarEntrega: 'Registra la entrega de esta parada (como el técnico)',
  terminar: 'Termina la salida aunque queden paradas sin registrar',
  volver: 'Vuelve a la salida sin terminarla',
  decidirIgualmente: 'Confirma la salida aunque haya recogidas o entregas sin trabajo abierto',
  volverDecidir: 'Vuelve a la salida sin confirmarla',
  enlazarRecogida: 'Enlaza esta parada al trabajo abierto de su plan, para que el técnico pueda registrar la recogida',
  abrirRecogida: 'Abre el mantenimiento del plan (con sus equipos previstos) y lo enlaza a esta parada, para que el técnico pueda registrar la recogida',
} as const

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
  // Mejora 1 (21/12): «Abrir trabajo de recogida» solo para oficina y administración.
  const oficina = sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol)
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : null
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
  const [porConfirmar, setPorConfirmar] = useState<{ pendientes: ParadaEdicion[] | null; aMedias: Set<number> | null } | null>(null)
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
  // Desde «Terminados sin entrega asignada» (?entrega=<trabajo>): la entrega entra una sola vez, en una salida nueva o en esta.
  const entregaInicial = Number(params.get('entrega')) || 0
  const entregaAnadida = useRef(false)
  const [avisoEntrega, setAvisoEntrega] = useState<string | null>(null)
  const avisoAnadido = useRef(false)
  // 21/12: pospuestos y trabajos de mantenimiento abiertos. Son una ayuda: si no se pueden leer, sin bloque (null).
  const [pospuestos, setPospuestos] = useState<Pospuesto[] | null>(null)
  const [trabajosAbiertos, setTrabajosAbiertos] = useState<TrabajoAbierto[] | null>(null)
  // 21/12: trabajos de los planes de las paradas, para avisar de una recogida o entrega sin trabajo abierto.
  const [trabajosPlanes, setTrabajosPlanes] = useState<TrabajoDePlan[] | null>(null)
  // Aviso antes de «Salida decidida» si quedan recogidas o entregas sin trabajo abierto (aviso, no bloqueo).
  const [avisoDecidir, setAvisoDecidir] = useState<ParadaEdicion[] | null>(null)
  // «Abrir trabajo de recogida»: parada en curso (un solo envío a la vez; la clave estable por parada evita el duplicado en la base).
  const [abriendo, setAbriendo] = useState<number | null>(null)
  const abriendoRef = useRef<number | null>(null)
  // Arrastrar paradas: de dónde sale y sobre cuál está.
  const arrastrada = useRef<number | null>(null)
  const [destino, setDestino] = useState<number | null>(null)
  // 24/12: en el móvil de administración, las paradas se ordenan con el dedo (en una lista corta) y guardar va siempre abajo.
  const movilAdmin = useMovilAdmin()
  const pc = usePc()   // en el PC, las salidas están dentro de Rutas
  const [ordenando, setOrdenando] = useState(false)
  const conDedo = useOrdenarConDedo({ alPasar: setDestino, alSoltar: (desde, hasta) => actualizar((s) => ({ ...s, paradas: moverA(s.paradas, desde, hasta) })) })
  // En el PC, lo que hay que confirmar sale bajo la cabecera: si se ha bajado, se lleva a la vista.
  const confirmarRef = useRef<HTMLDivElement>(null)
  const candidatosRef = useRef<HTMLDivElement>(null)

  const hayQueConfirmar = avisoDecidir !== null || porConfirmar !== null
  useEffect(() => { if (hayQueConfirmar) confirmarRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }) }, [hayQueConfirmar])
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
      leerAvisosAbiertos(cliente).then((a) => vivo && setAvisos(a.filter(visitaDeAviso))).catch(() => undefined)
    })().catch((e: Error) => vivo && setError(e.message))
    return () => { vivo = false }
  }, [cliente, nueva, salidaId])

  useEffect(() => {
    let vivo = true
    const actual = nueva ? null : Number(salidaId)
    leerPospuestos(cliente).then((x) => vivo && setPospuestos(x)).catch(() => vivo && setPospuestos(null))
    leerTrabajosAbiertos(cliente, actual).then((x) => vivo && setTrabajosAbiertos(x)).catch(() => vivo && setTrabajosAbiertos(null))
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
  function anadirAviso(a: Aviso) {
    if (!a.plan_id) return
    void anadir(a.plan_id, [a.cliente, a.centro].filter(Boolean).join(' · '), null, paradaDeAviso(a))
  }
  // Desde Avisos («Preparar salida»): entra una sola vez al abrir una salida nueva.
  useEffect(() => {
    if (!avisoInicial || avisoAnadido.current || !salida || salida.id !== null) return
    const a = avisos.find((x) => x.id === avisoInicial)
    if (!a) return
    avisoAnadido.current = true
    anadirAviso(a)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avisos, salida, avisoInicial])

  useEffect(() => {
    if (!entregaInicial || entregaAnadida.current || !salida) return
    entregaAnadida.current = true
    if (salida.estado !== 'PREPARADA' && salida.estado !== 'CONFIRMADA') {
      setAvisoEntrega(`No se ha añadido la entrega del trabajo ${entregaInicial}: esta salida ya no se puede cambiar.`); return
    }
    if (salida.paradas.some((p) => p.trabajo_id === entregaInicial && p.accion === 'ENTREGA')) {
      setAvisoEntrega(`La entrega del trabajo ${entregaInicial} ya está en esta salida.`); return
    }
    const e = entregas.find((x) => x.trabajo_id === entregaInicial)
    if (!e) { setAvisoEntrega(`No se ha añadido la entrega del trabajo ${entregaInicial}: no tiene nada pendiente de entregar o no se puede ver.`); return }
    const c = candidatos.find((x) => x.plan_id === e.plan_id)
    void anadir(e.plan_id, c ? [c.cliente, c.centro].filter(Boolean).join(' · ') : '', e.trabajo_id, { accion: 'ENTREGA', notas: null })
    setAvisoEntrega(`Añadida la entrega del trabajo ${e.trabajo_id}. Revisa la salida y pulsa «Guardar».`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salida, entregas, entregaInicial])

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
  const clavesPlanes = [...new Set(salida?.paradas.map((p) => p.plan_id) ?? [])].sort().join(',')
  useEffect(() => {
    let vivo = true
    leerTrabajosDePlanes(cliente, clavesPlanes ? clavesPlanes.split(',') : [])
      .then((t) => { if (vivo) setTrabajosPlanes(t) }).catch(() => { if (vivo) setTrabajosPlanes(null) })
    return () => { vivo = false }
  }, [cliente, clavesPlanes])
  // 23/12: avisar al cliente de cada visita ya guardada, con el mismo registro que «Avisar y confirmar visitas».
  const visitas = useVisitas(cliente, salida?.id != null ? { salidaId: salida.id } : null, cambios)
  const nombreTecnico = (id: string) => tecnicos.find((t) => t.id === id)?.nombre ?? 'otro técnico (no activo)'

  // Planes que ya tienen alguna parada (con o sin trabajo): para no duplicar un aviso sobre un plan ya presente.
  const planesEnSalida = useMemo(() => new Set(salida?.paradas.map((p) => p.plan_id)), [salida])
  const porPlan = useMemo(() => new Map(candidatos.map((c) => [c.plan_id, c])), [candidatos])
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

  // Siempre sobre el estado más reciente (setter funcional): dos «Añadir» seguidos, o un cambio de
  // fecha mientras se espera una respuesta, no se pisan.
  const actualizar = (f: (s: SalidaEdicion) => SalidaEdicion) => {
    setSalida((s) => (s ? f(s) : s)); setCambios(true); setAviso(null); setPorConfirmar(null)
  }
  const cambiar = (c: Partial<SalidaEdicion>) => actualizar((s) => ({ ...s, ...c }))
  const cambiarParada = (i: number, p: Partial<ParadaEdicion>) =>
    actualizar((s) => ({ ...s, paradas: s.paradas.map((x, j) => (j === i ? { ...x, ...p } : x)) }))

  async function anadir(planId: string, etiqueta: string, trabajoId: number | null, deAviso?: { accion?: Accion; notas: string | null; origen?: number | null }) {
    // La parada entra YA en la lista (con la acción provisional) y después se ajusta su acción.
    const clave = crypto.randomUUID()
    const nuevaParada: ParadaEdicion = {
      clave, plan_id: planId, trabajo_id: trabajoId, accion: deAviso?.accion ?? accionPropuesta(undefined, trabajoId), cita_hora: null,
      notas: deAviso?.notas ?? null, accionManual: deAviso?.accion ? true : undefined, etiqueta,
      ...(deAviso?.origen != null ? { parada_origen_id: deAviso.origen } : {}),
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
    // P1 de Codex (#599): mientras se abre o enlaza un trabajo de recogida no se guarda (guardar escribe el trabajo_id de la pantalla).
    if (abriendoRef.current !== null) return null
    setOcupado(true)
    setError(null)
    try {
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

  /** Mejora 1 (21/12): abre el mantenimiento del plan de la parada (o, si ya hay uno, `enlazar`) y lo enlaza a ella, sin salir. */
  async function abrirRecogida(p: ParadaEdicion, enlazar?: number) {
    if (p.id === undefined || !usuarioId || abriendoRef.current !== null || ocupado) return
    if (!salida || !(SALIDAS_PENDIENTES as readonly string[]).includes(salida.estado)) return
    const paradaId = p.id
    abriendoRef.current = paradaId
    // P1 de Codex (#599): «ocupado» bloquea también guardar, decidir y terminar mientras dura la operación.
    setAbriendo(paradaId); setOcupado(true); setError(null); setAviso(null)
    try {
      const r = enlazar !== undefined
        ? { tipo: 'ok' as const, trabajoId: enlazar, enlazada: await enlazarParada(cliente, p, enlazar), yaAbierto: true, sinEquipos: false, movilPorPlan: false }
        : await abrirTrabajoRecogida(cliente, usuarioId, salida?.id ?? null, p)
      if (r.tipo === 'error') { setError(r.mensaje); return }
      if (r.enlazada) {
        setSalida((s) => s && { ...s, paradas: s.paradas.map((x) => (x.id === paradaId ? { ...x, trabajo_id: r.trabajoId } : x)) })
      }
      setTrabajosPlanes((t) => (t === null || t.some((x) => Number(x.id) === r.trabajoId) ? t
        : [...t, { id: r.trabajoId, plan_id: p.plan_id, estado: 'ABIERTO' }]))
      // Se vuelve a leer lo que dice la base de los trabajos del plan (el aviso «sin trabajo» sale de ahí).
      leerTrabajosDePlanes(cliente, [...new Set(salida?.paradas.map((x) => x.plan_id) ?? [p.plan_id])])
        .then((t) => setTrabajosPlanes(t)).catch(() => undefined)
      const que = enlazar !== undefined ? `Trabajo ${r.trabajoId}` : r.yaAbierto ? `El plan ya tenía abierto el trabajo ${r.trabajoId}` : `Trabajo ${r.trabajoId} abierto`
      if (r.enlazada) {
        setAviso(`${que}${enlazar !== undefined ? '' : ' y'} enlazado a la parada. El técnico ya puede registrar la recogida.${r.sinEquipos ? ' No se han podido leer los equipos del plan: se ha abierto por cantidad.' : ''}`)
      } else if (r.movilPorPlan) {
        setAviso(`${que}, pero no se ha podido enlazar a la parada: el móvil lo encuentra igualmente por el plan, así que el técnico ya puede registrar la recogida.`)
      } else {
        // La parada sigue apuntando a un trabajo cerrado: el móvil no busca por el plan. Queda «Enlazar trabajo N» para reintentar.
        setError(`${que}, pero no se ha podido enlazar a la parada: el técnico aún no puede registrar la recogida. Vuelve a pulsar «Enlazar trabajo ${r.trabajoId}».`)
      }
    } finally {
      abriendoRef.current = null
      setAbriendo(null)
      setOcupado(false)
    }
  }

  /** «Salida decidida»: si quedan recogidas o entregas sin trabajo abierto, primero se avisa (no se bloquea). */
  function pedirDecidir() {
    const sinTrabajo = salida!.paradas.filter((p) => sinTrabajoAbierto(p, trabajosPlanes))
    if (sinTrabajo.length > 0) { setAvisoDecidir(sinTrabajo); return }
    void confirmar()
  }

  async function confirmar() {
    setAvisoDecidir(null)
    const id = cambios || salida!.id === null ? await guardar() : salida!.id
    if (id === null) return
    setOcupado(true)
    try {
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

  /** Lo que queda sin registrar y, de eso, las recogidas a medias. */
  async function mirarPendientes(paradas: ParadaEdicion[]) {
    const pendientes = await leerParadasSinRegistrar(cliente, paradas).catch(() => null)
    const aMedias = pendientes?.length ? await paradasConRecogidos(cliente, pendientes).catch(() => null) : new Set<number>()
    return { pendientes, aMedias }
  }

  async function pedirCierre() {
    if (salida!.id === null || cambios) return
    setOcupado(true)
    setError(null)
    const { pendientes, aMedias } = await mirarPendientes(salida!.paradas)
    setOcupado(false)
    if (pendientes !== null && pendientes.length === 0 && salida!.fecha <= hoyEnEspana()) return cerrar()
    setPorConfirmar({ pendientes, aMedias })
  }

  /** Posponer una visita desde el fin de salida (30/12): la misma operación que en la ruta; después se vuelve a mirar qué queda. */
  async function posponerEnCierre(p: ParadaEdicion, motivo: MotivoAplazamiento, notas: string) {
    setOcupado(true); setError(null)
    try {
      // Puede haberse recogido algo mientras el aviso estaba abierto.
      if ((await paradasConRecogidos(cliente, [p])).size > 0) {
        setPorConfirmar(await mirarPendientes(salida!.paradas))
        throw new Error('ya constan equipos recogidos en esta visita')
      }
      const r = await cliente.rpc('fn_parada_posponer', { p_clave: crypto.randomUUID(), p_parada_id: p.id, p_motivo: motivo, p_notas: notas || null })
      // Si se perdió la respuesta de un intento anterior, ya está pospuesta.
      if (r.error && !r.error.message.includes('ya está aplazada')) throw new Error(r.error.message)
      const leida = await cargarSalida(cliente, salida!.id!)
      if (!leida) throw new Error('la salida ya no se puede leer')
      setSalida(leida)
      setPorConfirmar(await mirarPendientes(leida.paradas))
    } catch (e) { setError(`No se ha podido posponer la visita: ${(e as Error).message}`) } finally { setOcupado(false) }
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
    const c = porPlan.get(planId)
    return c ? [c.cliente, c.centro].filter(Boolean).join(' · ') : ''
  }
  /** Centro, cliente, población y zona de una parada: de la agenda (vencimientos) o, si no está, de la parada guardada. */
  const lugar = (p: ParadaEdicion) => {
    const c = porPlan.get(p.plan_id)
    const zona = c?.zona || zonaNivel2(p.zona ?? null)
    return {
      centro: c?.centro || p.centro || '', cliente: c?.cliente || p.cliente || '', poblacion: c?.poblacion || p.poblacion || '',
      zona, zonaNombre: c && c.zona === zona ? c.zonaNombre : '',
    }
  }
  const lugarPlan = (planId: string) => {
    const c = porPlan.get(planId)
    return c ? [c.poblacion, c.zona ? `zona ${c.zona}` : ''].filter(Boolean).join(' · ') : ''
  }
  const reordenar = (desde: number, hasta: number) => actualizar((s) => ({ ...s, paradas: moverA(s.paradas, desde, hasta) }))
  const pospuestosVisibles = (pospuestos ?? []).filter((x) => !planesEnSalida.has(x.plan_id))
  // Sin duplicar «Equipos por entregar»: un trabajo con equipos por entregar sale allí.
  const conEntrega = new Set(entregas.map((e) => e.trabajo_id))
  const trabajosVisibles = (trabajosAbiertos ?? []).filter((t) => !conEntrega.has(t.trabajo_id) && !trabajoEnSalida(t, salida.paradas))

  const mensajes = (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
    </>
  )
  const botones = editable && (
    <div className="botones">
      <button type="button" onClick={() => void guardar()} disabled={ocupado || !cambios || anadiendo > 0 || avisoDecidir !== null}
              title={nueva || salida.estado === 'PREPARADA' ? AYUDA.guardarBorrador : AYUDA.guardar}>
        {nueva || salida.estado === 'PREPARADA' ? 'Guardar borrador' : 'Guardar'}
      </button>
      {salida.estado === 'PREPARADA' && (
        <button type="button" className="secundario" onClick={pedirDecidir} title={AYUDA.decidida}
                disabled={ocupado || anadiendo > 0 || salida.paradas.length === 0 || !salida.tecnico_id || avisoDecidir !== null}>
          Salida decidida
        </button>
      )}
      {salida.estado === 'CONFIRMADA' && salida.id !== null && (
        <button type="button" className="secundario" onClick={() => void pedirCierre()} title={AYUDA.fin}
                disabled={ocupado || anadiendo > 0 || cambios || porConfirmar !== null}>
          {salida.paradas.some((p) => p.accion !== 'RECOGIDA') ? 'Fin de salida' : 'Fin de salida · los equipos recogidos entran al taller'}
        </button>
      )}
    </div>
  )
  const confirmaciones = (
    <>
      {avisoDecidir && (
        <div className="aviso-confirmar" role="alertdialog" aria-label="Confirmar salida decidida">
          <p>
            {avisoDecidir.length === 1 ? 'Hay 1 parada' : `Hay ${avisoDecidir.length} paradas`} de recogida o entrega sin trabajo abierto:
            el técnico no podrá registrarlas. Puedes decidir la salida igualmente.
          </p>
          <ul>
            {avisoDecidir.map((p) => (
              <li key={p.id ?? p.clave ?? p.plan_id}><span className="mono">{p.plan_id}</span> {p.etiqueta || etiquetaPlan(p.plan_id)} · {TEXTO_ACCION[p.accion]}</li>
            ))}
          </ul>
          <div className="botones">
            <button type="button" onClick={() => void confirmar()} disabled={ocupado} title={AYUDA.decidirIgualmente}>Decidir igualmente</button>
            <button type="button" className="secundario" onClick={() => setAvisoDecidir(null)} disabled={ocupado} title={AYUDA.volverDecidir}>Volver</button>
          </div>
        </div>
      )}

      {porConfirmar && (
        <FinDeSalida pendientes={porConfirmar.pendientes} aMedias={porConfirmar.aMedias} etiqueta={(p) => p.etiqueta || etiquetaPlan(p.plan_id)}
          futura={salida.fecha > hoyEnEspana() ? salida.fecha : null} ocupado={ocupado || cambios} ayuda={AYUDA}
          alPosponer={posponerEnCierre} alTerminar={() => void cerrar()} alVolver={() => setPorConfirmar(null)} />
      )}
    </>
  )

  return (
    <section className={`editar-salida${movilAdmin ? ' ma-salida' : ''}`}>
      <CabeceraPantalla volver={<Link to={pc ? '/ruta?vista=salidas' : '/salidas'}>← Rutas</Link>} titulo={nueva ? 'Preparar salida' : `Salida ${salida.id}`}
        insignias={<span className="etiqueta">{TEXTO_ESTADO_SALIDA[salida.estado]}</span>} acciones={!movilAdmin && botones}
        mensajes={!movilAdmin && mensajes} fija={!movilAdmin}>
      <div className="cp-tarjeta">
      <div className="fila-campos">
        <label className="campo">Fecha
          <input type="date" value={salida.fecha} disabled={!editable} onChange={(e) => cambiar({ fecha: e.target.value })} />
        </label>
        {/* #281: la fecha por defecto es mañana; se dice claro y se cambia con un toque. */}
        <div className="campo fecha-salida">
          <strong className="fecha-salida-texto" aria-live="polite">{textoFechaSalida(salida.fecha, hoyEnEspana())}</strong>
          {editable && (
            <span className="botones">
              <button type="button" className="secundario" aria-pressed={salida.fecha === hoyEnEspana()} title={AYUDA.hoy}
                      onClick={() => cambiar({ fecha: hoyEnEspana() })}>Hoy</button>
              <button type="button" className="secundario" aria-pressed={salida.fecha === sumarDias(hoyEnEspana(), 1)} title={AYUDA.manana}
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
        <AvisoNoLaborable cliente={cliente} fecha={salida.fecha} tecnicoId={salida.tecnico_id} tecnico={tecnicos.find((t) => t.id === salida.tecnico_id)?.nombre ?? null}
          alCambiar={editable ? (fecha) => cambiar({ fecha }) : undefined} />
        {motivoTecnico && motivoTecnico.tecnico === salida.tecnico_id && (
          <p id="motivo-tecnico" className="suave pequeno motivo-tecnico">{motivoTecnico.texto}</p>
        )}
        <label className="campo crece">Notas
          <input value={salida.notas ?? ''} disabled={!editable} onChange={(e) => cambiar({ notas: e.target.value })} />
        </label>
      </div>

      {editable && salida.estado === 'PREPARADA' && (
        <p className="orden-uso pequeno" aria-label="Orden de uso">
          Orden de uso: <strong>Guardar borrador</strong> → <Link to="/llamadas" title="Avisar a los clientes y anotar si confirman cada visita">Confirmar visitas</Link> → <strong>Salida decidida</strong>.
        </p>
      )}

      </div>
      </CabeceraPantalla>
      {!movilAdmin && (avisoDecidir || porConfirmar) && <div ref={confirmarRef} className="cp-confirmar">{confirmaciones}</div>}
      <div className="titulo-con-accion">
        <h2>Paradas ({salida.paradas.length})</h2>
        {!nueva && salida.id != null && salida.paradas.some((p) => p.id !== undefined) && (
          <span className="botones">
            <Link className="boton secundario" to={`/salidas/${salida.id}/ruta`} title={cambios ? AYUDA.rutaSinGuardar : AYUDA.ruta}>
              Ruta con Google
            </Link>
            <PedidosDeSalida hechos={pedidos} paradas={salida.paradas.filter((p) => p.id !== undefined)} />
          </span>
        )}
      </div>
      {movilAdmin && editable && (
        <div className="botones">
          <button type="button" className="secundario" title={AYUDA.irAAnadir} onClick={() => candidatosRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>Añadir paradas</button>
          {salida.paradas.length > 1 && (
            <button type="button" className="secundario" aria-pressed={ordenando} title={AYUDA.ordenar} onClick={() => setOrdenando((x) => !x)}>{ordenando ? 'Terminar de ordenar' : 'Ordenar paradas'}</button>
          )}
        </div>
      )}
      {movilAdmin ? editable && ordenando && <p className="suave pequeno">Coge la parada por ⠿ y llévala a su sitio, o usa ↑ ↓. Después, guarda.</p>
        : editable && salida.paradas.length > 1 && <p className="suave pequeno">Para cambiar el orden, arrastra la parada por ⠿ o usa ↑ ↓.</p>}
      {salida.paradas.length === 0 ? <p className="suave">Añade paradas desde la lista de abajo.</p> : (
        <ol className={`paradas-edicion${movilAdmin && ordenando && editable ? ' ordenando' : ''}`}>
          {salida.paradas.map((p, i) => {
            const l = lugar(p)
            const visita = visitas.leidas?.salidas.flatMap((x) => x.paradas).find((x) => x.id === p.id)
            const sinTrabajo = salida.estado !== 'CERRADA' && sinTrabajoAbierto(p, trabajosPlanes)
            return (
            <li key={p.id ?? p.clave ?? `nueva-${i}-${p.plan_id}`} aria-label={`Parada ${i + 1}`}
                className={destino === i ? 'destino-arrastre' : undefined}
                onDragOver={editable ? (e) => { if (arrastrada.current === null) return; e.preventDefault(); if (destino !== i) setDestino(i) } : undefined}
                onDragLeave={editable ? () => setDestino((d) => (d === i ? null : d)) : undefined}
                onDrop={editable ? (e) => {
                  e.preventDefault()
                  const desde = arrastrada.current
                  arrastrada.current = null; setDestino(null)
                  if (desde !== null && desde !== i) reordenar(desde, i)
                } : undefined}>
              <span className="parada-num" aria-hidden="true">{i + 1}</span>
              <div className="parada-datos">
                <div>
                  {l.centro
                    ? <><strong className="parada-centro">{l.centro}</strong>{l.cliente && <span className="parada-cliente"> · {l.cliente}</span>}</>
                    : <span>{p.etiqueta || etiquetaPlan(p.plan_id)}</span>}
                  {' '}<span className="mono suave">{p.plan_id}</span>
                  {p.trabajo_id && <span className="suave"> · trabajo {p.trabajo_id}</span>}
                  {p.id !== undefined && <>{' '}<span className={`estado ${textoVisita(visita?.confirmacion ?? p.confirmacion).clase}`}>{textoVisita(visita?.confirmacion ?? p.confirmacion).texto}</span></>}
                  {(() => { const m = textoPedido(pedidos, p); return m && <>{' '}<span className={`estado ${m.clase}`}>{m.texto}</span></> })()}
                  {/* Administración registra también lo del técnico (como «Registrar …» en su ruta). */}
                  {campo && p.id !== undefined && p.trabajo_id != null && p.confirmacion !== 'APLAZADA' && (p.accion === 'RECOGIDA' || p.accion === 'ENTREGA') && (
                    <>{' '}<Link className="enlace-registrar" to={`/trabajos/${p.trabajo_id}/${p.accion === 'RECOGIDA' ? 'recogida' : 'entrega'}`}
                                 title={p.accion === 'RECOGIDA' ? AYUDA.registrarRecogida : AYUDA.registrarEntrega}>
                      {p.accion === 'RECOGIDA' ? 'Registrar recogida' : 'Registrar entrega'}
                    </Link></>
                  )}
                  {salida.estado !== 'CERRADA' && avisosTecnicoParada(p, salida.tecnico_id, tecnicosParadas, nombreTecnico).map((a) => (
                    <p key={a} className="aviso-tecnico pequeno" role="note">{a}. No se cambia nada: decide si mantener la salida así.</p>
                  ))}
                  {sinTrabajo && <p className="aviso-sin-trabajo pequeno">{textoSinTrabajo(p.accion)}.</p>}
                  {(() => {
                    // Solo en salidas pendientes (preparada, confirmada o en curso): una salida cerrada o anulada no se toca (P1 de Codex, #599).
                    const a = oficina && sinTrabajo && (SALIDAS_PENDIENTES as readonly string[]).includes(salida.estado) ? accionRecogida(p, trabajosPlanes) : null
                    if (a === null) return null
                    const enlazar = a === 'abrir' ? undefined : a.enlazar
                    return (
                      <p className="pequeno">
                        <button type="button" className="secundario" title={enlazar === undefined ? AYUDA.abrirRecogida : AYUDA.enlazarRecogida}
                                disabled={abriendo !== null || ocupado} aria-busy={abriendo === p.id}
                                onClick={() => void abrirRecogida(p, enlazar)}>
                          {abriendo === p.id ? 'Un momento…' : enlazar === undefined ? 'Abrir trabajo de recogida' : `Enlazar trabajo ${enlazar}`}
                        </button>
                      </p>
                    )
                  })()}
                  {oficina && sinTrabajo && p.id === undefined && p.accion === 'RECOGIDA' && (
                    <p className="suave pequeno">Guarda la salida para poder abrir aquí el trabajo de recogida.</p>
                  )}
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
              </div>
              <div className="parada-orden">
                {(l.poblacion || l.zona) && (
                  <div className="parada-lugar">
                    {l.poblacion && <span className="parada-poblacion">{l.poblacion}</span>}
                    {l.zona && <span className="parada-zona" title={l.zonaNombre || undefined}>Zona {l.zona}</span>}
                  </div>
                )}
                {editable && (
                  <div className="parada-mover">
                    <button type="button" className="secundario asa-arrastre" draggable={!movilAdmin} {...(movilAdmin ? conDedo(i) : {})} title={AYUDA.arrastrar}
                            aria-label={`Mover parada ${i + 1}`}
                            onDragStart={(e) => { arrastrada.current = i; e.dataTransfer?.setData('text/plain', String(i)); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move' }}
                            onDragEnd={() => { arrastrada.current = null; setDestino(null) }}
                            onKeyDown={(e) => {
                              const paso = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
                              if (!paso || i + paso < 0 || i + paso >= salida.paradas.length) return
                              e.preventDefault()
                              reordenar(i, i + paso)
                              // El foco sigue a la parada movida.
                              requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[aria-label="Mover parada ${i + 1 + paso}"]`)?.focus())
                            }}>⠿</button>
                    <button type="button" className="secundario" aria-label="Subir" title={AYUDA.subir} disabled={i === 0} onClick={() => actualizar((s) => ({ ...s, paradas: mover(s.paradas, i, -1) }))}>↑</button>
                    <button type="button" className="secundario" aria-label="Bajar" title={AYUDA.bajar} disabled={i === salida.paradas.length - 1} onClick={() => actualizar((s) => ({ ...s, paradas: mover(s.paradas, i, 1) }))}>↓</button>
                    {p.id === undefined && (
                      <button type="button" className="secundario" aria-label="Quitar" title={AYUDA.quitar} onClick={() => actualizar((s) => ({ ...s, paradas: s.paradas.filter((_, j) => j !== i) }))}>✕</button>
                    )}
                  </div>
                )}
              </div>
              {visita && (
                <AvisoDeVisita cliente={cliente} visitas={visitas} visita={visita} conRespuesta={false}
                  bloqueado={cambios ? 'Guarda la salida antes de avisar: el aviso lleva la fecha y la hora guardadas.' : null} />
              )}
            </li>
            )
          })}
        </ol>
      )}

      {avisoEntrega && <p className="aviso-linea" role="status">{avisoEntrega}</p>}
      {noEncontrados.length > 0 && (
        <p className="error" role="alert">
          No se han añadido {noEncontrados.length === 1 ? 'este plan' : 'estos planes'} (no está{noEncontrados.length === 1 ? '' : 'n'} en
          los vencimientos que puedes ver): {noEncontrados.join(', ')}.
        </p>
      )}

      {editable && (
        <>
          <div ref={candidatosRef} className="ma-ancla" />
          {entregas.length > 0 && (
            <section className="cp-lista">
              <h2>Equipos por entregar</h2>
              <ul className="historial">
                {entregas.map((t) => (
                  <li key={t.trabajo_id} className="candidato">
                    <span><strong className="mono">{t.plan_id}</strong> {etiquetaPlan(t.plan_id)} · trabajo {t.trabajo_id} · {t.pendientes_entrega} por entregar</span>
                    <button type="button" className="secundario" disabled={enSalida.has(`${t.plan_id}|${t.trabajo_id}`)}
                            title={enSalida.has(`${t.plan_id}|${t.trabajo_id}`) ? AYUDA.yaEsta : AYUDA.anadirEntrega}
                            onClick={() => void anadir(t.plan_id, etiquetaPlan(t.plan_id), t.trabajo_id)}>
                      {enSalida.has(`${t.plan_id}|${t.trabajo_id}`) ? 'Ya está' : 'Añadir entrega'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {pospuestosVisibles.length > 0 && (
            <section className="cp-lista" aria-label="Pospuestos">
              <h2>Pospuestos</h2>
              <p className="suave pequeno">Paradas aplazadas en una salida anterior que aún no están en ninguna salida posterior.</p>
              <ul className="historial">
                {pospuestosVisibles.map((x) => (
                  <li key={x.parada_id} className="candidato pospuesto">
                    <span>
                      <strong className="mono">{x.plan_id}</strong> {etiquetaPlan(x.plan_id)}
                      <span className="suave"> · {TEXTO_ACCION[x.accion]}{x.trabajo_id != null ? ` · trabajo ${x.trabajo_id}` : ''} · aplazada en la salida {x.salida_id} ({x.fecha})
                        {lugarPlan(x.plan_id) ? ` · ${lugarPlan(x.plan_id)}` : ''}</span>
                    </span>
                    <button type="button" className="secundario" title={AYUDA.anadirPospuesto}
                            onClick={() => void anadir(x.plan_id, etiquetaPlan(x.plan_id), x.trabajo_id, { accion: x.accion, notas: x.notas, origen: x.origen })}>
                      Añadir
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {trabajosVisibles.length > 0 && (
            <section className="cp-lista" aria-label="Trabajos de mantenimiento abiertos">
              <h2>Trabajos de mantenimiento abiertos</h2>
              <p className="suave pequeno">Trabajos abiertos que no están en ninguna salida pendiente. Se añaden enlazados a su trabajo.</p>
              <ul className="historial">
                {trabajosVisibles.map((t) => (
                  <li key={t.trabajo_id} className="candidato trabajo-abierto">
                    <span>
                      <strong className="mono">{t.plan_id}</strong> {etiquetaPlan(t.plan_id)}
                      <span className="suave"> · trabajo {t.trabajo_id} · {t.motivo}{lugarPlan(t.plan_id) ? ` · ${lugarPlan(t.plan_id)}` : ''}</span>
                    </span>
                    <button type="button" className="secundario" title={AYUDA.anadirTrabajo}
                            onClick={() => void anadir(t.plan_id, etiquetaPlan(t.plan_id), t.trabajo_id, { accion: t.accion, notas: null })}>
                      Añadir · {TEXTO_ACCION[t.accion]}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {avisos.length > 0 && (
            <section className="cp-lista">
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
                    <button type="button" className="secundario" disabled={!a.plan_id || planesEnSalida.has(a.plan_id)} onClick={() => anadirAviso(a)}
                            title={!a.plan_id ? 'El aviso no tiene plan: no se puede añadir' : planesEnSalida.has(a.plan_id) ? AYUDA.yaEsta : AYUDA.anadirAviso}>
                      {!a.plan_id ? 'Sin plan' : planesEnSalida.has(a.plan_id) ? 'Ya está' : 'Añadir'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="cp-lista" aria-label="Añadir planes">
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
                        <span className="suave"> · {textoEstado(c)}{c.poblacion ? ` · ${c.poblacion}` : ''}</span>
                      </span>
                      <button type="button" className="secundario" disabled={enSalida.has(`${c.plan_id}|`)}
                              title={enSalida.has(`${c.plan_id}|`) ? AYUDA.yaEsta : AYUDA.anadirPlan}
                              onClick={() => void anadir(c.plan_id, [c.cliente, c.centro].filter(Boolean).join(' · '), null)}>
                        {enSalida.has(`${c.plan_id}|`) ? 'Ya está' : 'Añadir'}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          </section>
        </>
      )}
      {/* En el móvil de administración, los mensajes, las confirmaciones y guardar van juntos abajo, siempre a la vista. */}
      {movilAdmin && (editable || error || aviso || porConfirmar) && (
        <div className="ma-guardar" role="group" aria-label="Guardar la salida">{mensajes}{botones}{confirmaciones}</div>
      )}
    </section>
  )
}
