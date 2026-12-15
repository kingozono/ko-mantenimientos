// «Nuevo trabajo» en el PC (PC-J): Administración y Oficina. Selector de los 13 tipos del catálogo V1.2 (tarjetas en dos
// columnas por grupos, icono, código y check del elegido) y formulario según el tipo. Hoy abre MTO y REP con plan
// (fn_trabajo_abrir); los otros 11 se ven y se pueden elegir, pero no se guardan: «pendiente de la base de datos». [C-PC]
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { buscarDestinos, cargarDestinos, type Destino } from '../lib/avisos'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  CANALES_REMOTO, CATALOGO_TIPOS, GRUPOS_TIPOS, TEXTO_PENDIENTE_BD, abrirTrabajo, huellaNuevoTrabajo, leerEquiposPlan, leerPrevistoPlan, textoEquipoNuevo, esYaAbierto, textoYaAbierto, trabajoAbiertoDe, trabajoDeClave, muestraClienteCentro, muestraPlan, tipoDisponible, tipoPorCodigo,
  validarNuevoTrabajo, type CodigoTipo, type DatosNuevoTrabajo, type EquipoNuevo, type EquiposPlan, type PrevistoPlan,
} from '../lib/nuevoTrabajo'

const ACENTO: Record<string, string> = {
  'Mantenimiento': '#2876b8', 'Servicio técnico': '#c47b0b', 'Presupuestos y estudios': '#8554b2', 'Instalaciones': '#0b8179',
  'Producción y trabajos internos': '#596779',
}

export function NuevoTrabajo({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params] = useSearchParams()
  const planInicial = params.get('plan')
  const ir = useNavigate()
  // Un alta sin confirmar (respuesta perdida) conserva su clave: el reintento no abre dos trabajos (como en Avisos).
  const [clave] = useState(() => new ClaveGuardado<DatosNuevoTrabajo>(`ko-mto-trabajo-nuevo:${perfil.id}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  const [destinos, setDestinos] = useState<Destino[] | { error: string } | null>(null)
  const [busca, setBusca] = useState(planInicial ?? '')
  const [plan, setPlan] = useState<Destino | null>(null)
  const [codigo, setCodigo] = useState<CodigoTipo | null>(pendiente?.codigo ?? null)
  const [cantidad, setCantidad] = useState(String(pendiente?.cantidad ?? 1))
  const [descripcion, setDescripcion] = useState(pendiente?.descripcion ?? '')
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** PC-M: el trabajo abierto que impide abrir otro igual (para enlazarlo). */
  const [yaAbierto, setYaAbierto] = useState<number | null>(null)
  /** R-038: cambio de tipo que descartaría el plan elegido, a la espera de confirmación. */
  const [cambioPendiente, setCambioPendiente] = useState<CodigoTipo | null>(null)
  /** Lo que el plan elegido tiene previsto (solo en Mantenimiento). */
  const [previsto, setPrevisto] = useState<PrevistoPlan | null>(null)
  /** Decisión del 15/12: equipos del plan (marcados al empezar) y otros del centro (sin marcar). Solo Mantenimiento. */
  const [equiposPlan, setEquiposPlan] = useState<EquiposPlan | null>(null)
  /** Administración 15/12 (18:39): si no se pueden leer los equipos, se avisa de que se abre solo por cantidad. */
  const [equiposIlegibles, setEquiposIlegibles] = useState(false)
  const [marcados, setMarcados] = useState<number[]>(pendiente?.equipos ?? [])
  /** Aviso cuando la cantidad sube para no quedar por debajo de los equipos marcados. */
  const [avisoCantidad, setAvisoCantidad] = useState<string | null>(null)
  /** (De #480) No se abre un Mantenimiento mientras se leen sus equipos: se enviaría sin ellos. */
  const [cargandoEquipos, setCargandoEquipos] = useState(false)
  /** La cantidad escrita a mano no se pisa con la del plan. */
  const cantidadTocada = useRef(false)
  const tipo = tipoPorCodigo(codigo)
  const disponible = tipoDisponible(codigo)
  /** R-044 P1-1/P1-2: un envío en curso (síncrono, antes de que React pinte «ocupado») o sin confirmar bloquea todo cambio. */
  const enCurso = useRef(false)
  /** R-044 P2: descarta la lectura tardía del enlace de un intento anterior. */
  const intento = useRef(0)
  const bloqueado = () => enCurso.current || ocupado || sinConfirmar
  const confirmarCambio = useRef<HTMLButtonElement>(null)
  /** R-045 P1-1: tras salir de la pantalla no se navega ni se toca el estado. */
  const montado = useRef(true)
  useEffect(() => { montado.current = true; return () => { montado.current = false } }, [])

  // El aviso de cambio de tipo no se mantiene si ya no aplica (empieza un envío o queda uno sin confirmar).
  useEffect(() => { if (ocupado || sinConfirmar) setCambioPendiente(null) }, [ocupado, sinConfirmar])
  useEffect(() => { if (cambioPendiente) confirmarCambio.current?.focus() }, [cambioPendiente])

  useEffect(() => {
    let vivo = true
    cargarDestinos(cliente).then((d) => {
      if (!vivo) return
      setDestinos(d)
      // El envío pendiente se repite tal cual; ?plan= solo preselecciona un plan sin baja efectiva (R-044 P2).
      if (pendiente?.plan_id) setPlan(d.find((x) => x.plan_id === pendiente.plan_id) ?? null)
      else if (planInicial) setPlan(d.find((x) => x.plan_id === planInicial && x.activo !== false) ?? null)
    }).catch((e: Error) => { if (vivo) setDestinos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, planInicial])

  // Decisión del 15/12: al abrir un mantenimiento se parte de lo que el plan tiene previsto. La cantidad del plan se
  // propone sola mientras nadie la haya escrito a mano; en los demás tipos (y sin plan) se vuelve a 1.
  // Decisión del 15/12 (#475): los equipos identificados del plan salen marcados (no puede esperarse menos que los
  // marcados: si hace falta, la cantidad sube) y los demás del centro, aparte y sin marcar.
  const planId = plan?.plan_id ?? null
  const centroId = plan?.centro_id ?? null
  useEffect(() => {
    const repetir = pendiente != null   // un envío sin confirmar se repite tal cual: solo se leen los equipos para verlos
    setEquiposPlan(null); setAvisoCantidad(null); setEquiposIlegibles(false)
    if (!repetir) {
      setPrevisto(null); setMarcados([])
      if (!cantidadTocada.current) setCantidad('1')
    }
    setCargandoEquipos(false)
    if (!planId || codigo !== 'MTO') return
    let vivo = true
    if (!repetir) setCargandoEquipos(true)
    void Promise.all([
      repetir ? Promise.resolve(null) : leerPrevistoPlan(cliente, planId),
      centroId != null ? leerEquiposPlan(cliente, planId, centroId) : Promise.resolve(null),
    ]).then(([p, eq]) => {
      if (!vivo || !montado.current) return
      // Administración 15/12 (18:39): también sin equipos en el plan se enseñan los del centro, sin marcar.
      if (eq && (eq.delPlan.length || eq.otros.length)) setEquiposPlan(eq)
      if (eq === null && centroId != null) setEquiposIlegibles(true)
      if (repetir) return
      if (p) setPrevisto(p)
      let n = cantidadTocada.current ? Number(cantidad) : (p?.cantidad ?? 1)
      const todos = eq?.delPlan.map((e) => e.id) ?? []
      if (todos.length) {
        setMarcados(todos)
        if (!(n >= todos.length)) {
          setAvisoCantidad(avisoSube(todos.length))
          n = todos.length
        }
      }
      setCantidad(String(n))
    }).catch(() => { if (vivo && montado.current) setEquiposIlegibles(true) })
      .finally(() => { if (vivo && montado.current) setCargandoEquipos(false) })
    return () => { vivo = false }
  }, [cliente, planId, centroId, codigo])

  function avisoSube(n: number) {
    return `Hay ${n} equipos marcados: los equipos que se esperan suben a ${n} (no pueden ser menos que los marcados).`
  }

  function marcar(id: number, si: boolean) {
    if (bloqueado()) return
    const lista = si ? [...new Set([...marcados, id])] : marcados.filter((x) => x !== id)
    setMarcados(lista)
    if (lista.length > Number(cantidad) || !Number.isFinite(Number(cantidad))) {
      setCantidad(String(lista.length)); setAvisoCantidad(avisoSube(lista.length))
    } else if (!si) setAvisoCantidad(null)
  }

  const encontrados = useMemo(() => (Array.isArray(destinos) ? buscarDestinos(destinos.filter((d) => d.plan_id && d.activo !== false), busca) : []), [destinos, busca])

  function elegir(c: CodigoTipo, confirmado = false) {
    if (bloqueado()) { setCambioPendiente(null); return }
    const t = tipoPorCodigo(c)!
    // X13: un dato que el tipo nuevo prohíbe no se arrastra; R-038: antes de descartarlo, se pregunta.
    if (!confirmado && plan && !muestraPlan(t) && codigo !== c) { setCambioPendiente(c); return }
    setCambioPendiente(null)
    setCodigo(c); setError(null); setYaAbierto(null)
    if (!muestraPlan(t)) setPlan(null)
  }

  /** Salida para un envío pendiente que ya no tiene sentido (p. ej. guardado antes de este arreglo): se olvida la clave. */
  function descartarPendiente() {
    if (enCurso.current || ocupado) return   // R-044 P1-1: nunca mientras se reenvía
    clave.olvidar(); setSinConfirmar(false); setError(null); setYaAbierto(null)
  }

  function cambiarPlan() {
    if (bloqueado()) return
    // P2 de Claude personal (R-044 13:14): el mensaje y el enlace del intento anterior no se quedan con otro plan,
    // y una lectura tardía de ese intento ya no puede volver a ponerlos.
    intento.current++
    setPlan(null); setYaAbierto(null); setError(null)
  }

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (enCurso.current) return
    setError(null); setYaAbierto(null); setCambioPendiente(null)
    const datos: Partial<DatosNuevoTrabajo> = sinConfirmar && pendiente ? pendiente
      : { codigo: codigo ?? undefined, plan_id: plan?.plan_id ?? undefined, cantidad: Number(cantidad), descripcion,
          ...(codigo === 'MTO' && equiposPlan && marcados.length ? { equipos: [...marcados].sort((a, b) => a - b) } : {}) }
    if (cargandoEquipos && !(sinConfirmar && pendiente)) return
    const mal = validarNuevoTrabajo(datos)
    if (mal) { setError(mal); return }
    const d = datos as DatosNuevoTrabajo
    let k: string
    try {
      k = clave.para(huellaNuevoTrabajo(d), d)
    } catch (e) {
      if (e instanceof GuardadoPendiente) { setSinConfirmar(true); setError(e.message); return }
      throw e
    }
    const este = ++intento.current
    const vigente = () => montado.current && este === intento.current
    // R-045 P1-1: el bloqueo dura TODO el envío, incluida la conciliación (evento de la clave y trabajo abierto);
    // se libera solo en el finally.
    enCurso.current = true
    setOcupado(true)
    try {
      const r = await abrirTrabajo(cliente, perfil.id, k, d)
      if (!montado.current) return
      if (!r.error) {
        clave.olvidar()
        const id = Number(r.data)
        ir(Number.isFinite(id) && id > 0 ? `/trabajos/${id}` : '/trabajos')
        return
      }
      if (esYaAbierto(r)) {
        // PC-M (P1 de R-039): rechazo definitivo en esta pantalla, salvo que el trabajo abierto lo creara ESTA clave
        // (R-044 P1-3: dos peticiones iguales chocando sin el cerrojo 20261215130000): entonces se abrió bien.
        const mio = await trabajoDeClave(cliente, k, perfil.id)
        if (!vigente()) return
        if (mio.estado === 'ENCONTRADO') { clave.olvidar(); setSinConfirmar(false); ir(`/trabajos/${mio.id}`); return }
        if (mio.estado === 'INDETERMINADO') {
          // R-045 P1-2: no se sabe si esta clave abrió el trabajo: se conserva y se puede volver a comprobar.
          setSinConfirmar(true)
          setError('No se ha podido comprobar si este envío llegó a abrir el trabajo. Pulsa «Comprobar y abrir» para volver a comprobarlo.')
          return
        }
        clave.olvidar(); setSinConfirmar(false)
        setError(textoYaAbierto(d.codigo))
        const otro = await trabajoAbiertoDe(cliente, d.plan_id, d.codigo)
        if (vigente()) setYaAbierto(otro)
        return
      }
      if (esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
      setError(textoError(r))
    } finally {
      enCurso.current = false
      if (montado.current) setOcupado(false)
    }
  }

  return (
    <section className="nuevo-trabajo">
      <TituloSeccion etiqueta="Trabajos" titulo="Nuevo trabajo" sub="Elige el tipo de trabajo. Hoy se pueden abrir Mantenimiento y Reparación con plan; el resto está pendiente de la base de datos." />
      {sinConfirmar && (
        <p className="aviso-linea" role="status">
          Hay un trabajo sin confirmar con estos datos (no llegó la respuesta). Pulsa «Comprobar y abrir»: si ya se abrió, no se repetirá.
          {' '}Si ya no lo quieres, <button type="button" className="enlace" disabled={ocupado} onClick={descartarPendiente}>descarta ese envío</button>
          {' '}(si llegó a abrirse, lo verás en Trabajos abiertos).
        </p>
      )}
      {cambioPendiente && (
        <div className="aviso-linea" role="alertdialog" aria-label="Cambiar de tipo">
          <p>{tipoPorCodigo(cambioPendiente)!.nombre} no lleva plan: se descartará el plan elegido{plan?.plan_id ? ` ${plan.plan_id}` : ''}. ¿Cambiar de tipo?</p>
          <div className="botones">
            <button type="button" ref={confirmarCambio} disabled={ocupado || sinConfirmar} onClick={() => elegir(cambioPendiente, true)}>Cambiar y descartar el plan</button>
            <button type="button" className="secundario" onClick={() => setCambioPendiente(null)}>Seguir con {tipo?.nombre}</button>
          </div>
        </div>
      )}
      <div className="tipos-trabajo" aria-label="Tipo de trabajo">
        {GRUPOS_TIPOS.map((g) => (
          <section key={g} className="grupo-tipos" role="group" aria-label={g}>
            <h2>{g}</h2>
            <div className="tarjetas-tipo">
              {CATALOGO_TIPOS.filter((t) => t.grupo === g).map((t) => (
                <button key={t.codigo} type="button" className={`tarjeta-tipo${tipoDisponible(t.codigo) ? '' : ' pendiente'}`}
                  aria-pressed={codigo === t.codigo} data-codigo={t.codigo} style={{ ['--acento' as string]: ACENTO[g] }}
                  disabled={sinConfirmar || ocupado} onClick={() => elegir(t.codigo)}>
                  <span className="marco-icono"><IconoTipoTrabajo codigo={t.codigo} /></span>
                  <strong>{t.nombre}</strong>
                  <small className="codigo-tipo">{t.codigo}</small>
                  {!tipoDisponible(t.codigo) && <small className="nota-pendiente">{TEXTO_PENDIENTE_BD}</small>}
                  <span className="check-tipo" aria-hidden="true">✓</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {tipo && (
        <form onSubmit={(ev) => void guardar(ev)} aria-label="Nuevo trabajo" className="bloque form-nuevo-trabajo">
          <h2>{tipo.codigo} · {tipo.nombre}</h2>
          <p>{tipo.descripcion}</p>
          <p className="suave pequeno">Cliente/centro: {tipo.clienteCentro} · Plan: {tipo.plan}</p>
          {!disponible && (
            <p className="aviso-linea" role="status">Este tipo aún no se puede abrir: {TEXTO_PENDIENTE_BD}. Los campos se muestran para revisarlos; no se guarda nada.</p>
          )}
          <fieldset className="sin-marco" disabled={!disponible || sinConfirmar || ocupado}>
            {muestraPlan(tipo) && (disponible ? (plan ? (
              <p className="destino-elegido">
                <span><strong>Plan:</strong> {plan.texto}</span>
                <button type="button" className="secundario" onClick={cambiarPlan}>Cambiar</button>
              </p>
            ) : (
              <fieldset className="campo">
                <legend>Plan (obligatorio{tipo.plan !== 'Obligatorio' ? `; sin plan: ${TEXTO_PENDIENTE_BD}` : ''})</legend>
                <input type="search" aria-label="Buscar plan" value={busca} placeholder="ID del plan, cliente, centro o población"
                  onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
                {destinos === null ? <p className="suave pequeno">Cargando planes…</p>
                  : 'error' in destinos ? <p className="error">No se han podido leer los planes: {destinos.error}</p>
                  : busca.trim() && encontrados.length === 0 ? <p className="suave pequeno">Ninguno coincide.</p>
                  : (
                    <ul className="destinos">
                      {encontrados.map((d) => (
                        <li key={d.plan_id!}><button type="button" className="secundario" onClick={() => setPlan(d)}>{d.texto}</button></li>
                      ))}
                    </ul>
                  )}
              </fieldset>
            )) : (
              <label className="campo">Plan ({tipo.plan.toLowerCase()})<input placeholder="ID del plan" /></label>
            ))}
            {muestraClienteCentro(tipo) && !disponible && (
              <label className="campo">Cliente o centro ({tipo.clienteCentro.toLowerCase()})<input placeholder="Cliente, centro o población" /></label>
            )}
            {tipo.codigo === 'REM' && (
              <div className="fila-campos campos-remoto">
                <label className="campo">Canal
                  <select>{CANALES_REMOTO.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label className="campo">Minutos (estimados o reales)<input type="number" min={0} step={1} /></label>
                <label className="campo">Resultado
                  <select><option>Pendiente</option><option>Resuelto</option><option>Requiere intervención presencial</option></select></label>
                <label className="campo">Tratamiento económico
                  <select><option value="">Seleccionar</option><option>Con cargo</option><option>Sin cargo</option><option>Pendiente de determinar</option></select></label>
              </div>
            )}
            {tipo.codigo === 'MTO' && equiposPlan && (
              <>
                {equiposPlan.delPlan.length > 0 && (
                  <fieldset className="campo equipos-plan">
                    <legend>Equipos del plan</legend>
                    <ListaEquipos equipos={equiposPlan.delPlan} marcados={marcados} marcar={marcar} />
                  </fieldset>
                )}
                {equiposPlan.otros.length > 0 && (
                  <fieldset className="campo equipos-otros">
                    <legend>Otros equipos del centro</legend>
                    <p className="suave pequeno">No están en el plan. Márcalos si este mantenimiento también los incluye.</p>
                    <ListaEquipos equipos={equiposPlan.otros} marcados={marcados} marcar={marcar} />
                  </fieldset>
                )}
              </>
            )}
            {tipo.codigo === 'MTO' && equiposIlegibles && (
              <p className="aviso-linea" role="status">No se han podido leer los equipos del plan: se abre solo por cantidad.</p>
            )}
            <label className="campo">Equipos que se esperan
              <input type="number" min={1} step={1} value={cantidad} aria-describedby={previsto?.cantidad != null ? 'previsto-plan' : undefined}
                onChange={(e) => { cantidadTocada.current = true; setAvisoCantidad(null); setCantidad(e.target.value) }} />
            </label>
            {avisoCantidad && <p className="aviso-linea" role="status">{avisoCantidad}</p>}
            {tipo.codigo === 'MTO' && equiposPlan && (
              <p className="suave pequeno">
                {marcados.length === 0 ? 'Ningún equipo marcado: se abre por cantidad.'
                  : Number(cantidad) > marcados.length ? `${marcados.length} marcados y ${Number(cantidad) - marcados.length} sin identificar.`
                  : `${marcados.length} ${marcados.length === 1 ? 'equipo marcado' : 'equipos marcados'}.`}
              </p>
            )}
            {previsto?.cantidad != null && (
              <p id="previsto-plan" className="suave pequeno">
                El plan tiene previstos {previsto.cantidad} {previsto.cantidad === 1 ? 'equipo' : 'equipos'}{previsto.descripcion ? `: ${previsto.descripcion}` : ''}.
                {Number(cantidad) !== previsto.cantidad && <> Has puesto {cantidad || '0'}.</>}
              </p>
            )}
            <label className="campo">Descripción
              <textarea rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
            </label>
          </fieldset>
          {error && (
            <p className="error" role="alert">{error}
              {yaAbierto != null && <> Ábrelo: <Link to={`/trabajos/${yaAbierto}`}>{codigoTrabajo(yaAbierto)}</Link>.</>}
            </p>
          )}
          <div className="botones">
            <button type="submit" disabled={ocupado || !disponible || cargandoEquipos}>{ocupado ? 'Guardando…' : cargandoEquipos ? 'Leyendo los equipos…' : sinConfirmar ? 'Comprobar y abrir' : 'Abrir trabajo'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => ir(-1)}>Cancelar</button>
          </div>
        </form>
      )}
    </section>
  )
}

function ListaEquipos({ equipos, marcados, marcar }: { equipos: EquipoNuevo[]; marcados: number[]; marcar: (id: number, si: boolean) => void }) {
  return (
    <ul className="equipos-marcables">
      {equipos.map((e) => (
        <li key={e.id}>
          <label><input type="checkbox" checked={marcados.includes(e.id)} onChange={(ev) => marcar(e.id, ev.target.checked)} /> {textoEquipoNuevo(e)}</label>
        </li>
      ))}
    </ul>
  )
}
