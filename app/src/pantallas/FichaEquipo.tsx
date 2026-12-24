// Ficha del equipo con su historial (Encargo 2, 2.3; maqueta aprobada «Equipo», 20/12/2026). Solo lectura, salvo la
// baja del equipo con motivo (21/12/2026): «Dar de baja» para oficina y administración, y «Volver a dar de alta» para
// administración (componentes/BajaEquipo). Sin esa migración en la base, no sale.
// Dónde está ahora, de quién es, cuántos mantenimientos y reparaciones lleva, cuánto tiempo ha estado fuera del cliente,
// a quién sustituyó y quién le sustituyó, y la línea de tiempo de sus eventos. Lo que la base no da, se dice; no se inventa.
// Ficha única (23/12/2026, diseño aprobado por administración 12:20–12:27): es la única ficha del equipo.
//  · Cabecera: modelo, nº de serie y estado; «Ver último trabajo», «Editar datos» (oficina/administración) y «Dar de baja» (rojo).
//  · Primer bloque: de quién es · plan (tipo de SAT, vencimiento y días) · dónde está ahora. Luego las cuatro cifras.
//  · «Historial de trabajos»: una tarjeta plegable por trabajo con sus pasos, y «Del equipo» (alta, datos, configuración, baja).
//  · «Historial de planes» (plan_equipos y los mantenimientos del plan en ese periodo) y «Sustituciones» (solo si hay).
//  · Fotos y, al final, «Datos y configuración» (componentes/DatosEquipo, con la lógica de Datos → Equipos).
// Petición del 23/12/2026, 13:43: nº de serie y estado con letra grande; el cliente y el centro enlazan a sus fichas (oficina);
// debajo, los otros equipos del centro y del cliente (componentes/OtrosEquipos).
// El técnico la ve en el móvil sin editar, sin baja y sin enlaces a pantallas de la oficina; lo que RLS no le deja leer no
// sale (sin errores). /datos/equipos/:id redirige aquí.
// Repositorio público: sin datos reales.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ChecksHechos, hayChecks, useChecksHechos } from '../componentes/ChecksHechos'
import { BotonPeligro } from '../componentes/ui/BotonPeligro'
import { Insignia } from '../componentes/ui/Piezas'
import { FotosEquipo } from '../componentes/FotosEquipo'
import { hoyEnEspana } from '../lib/fechas'
import { usePc } from '../lib/pantalla'
import { fechaCorta } from '../lib/vencimientos'
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { SIN_DEFINIR, textoTipoServicio, useTiposServicio, type TipoServicio } from '../lib/tiposServicio'
import { desdeCuando, textoDonde } from '../lib/paneles'
import { esOficina, type Perfil } from '../lib/sesion'
import { DatosEquipo } from '../componentes/DatosEquipo'
import { OtrosEquipos } from '../componentes/OtrosEquipos'
import { EstadoDeBaja, FormularioBaja, useBajaEquipo } from '../componentes/BajaEquipo'
import { leerFichaEquipo, type EventoFicha, type FichaEquipo as Ficha, type PlanHistorial, type Sustitucion, type TrabajoHistorial } from '../lib/fichaEquipo'

const diaDe = (x: string) => fechaCorta(x.length > 10 ? hoyEnEspana(new Date(x)) : x)
const horaDe = (x: string) => (x.length > 10
  ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(new Date(x)) : null)

function Cifra({ valor, texto, nota }: { valor: number; texto: string; nota?: string | null }) {
  return (
    <div className="ficha-equipo-cifra">
      <div className="ficha-equipo-cifra-valor">{valor}</div>
      <div className="ficha-equipo-cifra-texto">{texto}</div>
      {nota && <div className="ficha-equipo-cifra-nota">{nota}</div>}
    </div>
  )
}

const ESTADO_TRABAJO: Record<string, { texto: string; tono: 'info' | 'neutra' | 'aviso' }> = {
  ABIERTO: { texto: 'Abierto', tono: 'info' }, CERRADO: { texto: 'Cerrado', tono: 'neutra' }, ANULADO: { texto: 'Anulado', tono: 'aviso' },
}
const RESULTADO: Record<string, string> = { REALIZADO: 'Realizado', PARCIAL: 'Parcial', 'NO REALIZADO': 'No realizado', REPROGRAMADO: 'Reprogramado' }
const fechaDe = (x: string | null) => (x ? diaDe(x) : null)

/** «T-00013» con enlace a su ficha si la ve este perfil (la ficha del trabajo es de la oficina). */
function CodigoTrabajo({ id, enlace }: { id: number; enlace: boolean }) {
  return enlace ? <Link className="mono" to={`/trabajos/${id}`}>{codigoTrabajo(id)}</Link> : <span className="mono">{codigoTrabajo(id)}</span>
}

/** Fechas del trabajo: apertura y cierre (o anulación). */
function fechasTrabajo(t: TrabajoHistorial): string {
  const abierto = fechaDe(t.abierto_en)
  const fin = t.estado === 'ANULADO' ? (fechaDe(t.anulado_en) ? `anulado el ${fechaDe(t.anulado_en)}` : 'anulado')
    : t.estado === 'CERRADO' ? (fechaDe(t.cerrado_en) ? `cerrado el ${fechaDe(t.cerrado_en)}` : 'cerrado') : 'sin cerrar'
  return [abierto ? `Abierto el ${abierto}` : 'Sin fecha de apertura', fin].join(' · ')
}
const textoResultado = (t: TrabajoHistorial) => (t.resultado
  ? `Resultado: ${RESULTADO[t.resultado] ?? t.resultado}${t.resultado_fecha ? ` (${fechaDe(t.resultado_fecha)})` : ''}` : 'Sin resultado registrado')

/** Bloque plegable (en el móvil, las piezas V1.2 piden bloques que se abren): botón con aria-expanded y su contenido. */
function Plegable({ titulo, detalle, children, abierto: inicial = false }: { titulo: ReactNode; detalle?: ReactNode; children: ReactNode; abierto?: boolean }) {
  const [abierto, setAbierto] = useState(inicial)
  const idPanel = useId()
  return (
    <div className={`ficha-equipo-plegable${abierto ? ' abierto' : ''}`}>
      <button type="button" className="ficha-equipo-plegable-boton" aria-expanded={abierto} aria-controls={idPanel} onClick={() => setAbierto((x) => !x)}>
        <span className="ficha-equipo-plegable-titulo">{titulo}</span>
        {detalle && <span className="suave pequeno">{detalle}</span>}
        <span className="ficha-equipo-plegable-flecha" aria-hidden="true">{abierto ? '▴' : '▾'}</span>
      </button>
      {abierto && <div id={idPanel} className="ficha-equipo-plegable-panel">{children}</div>}
    </div>
  )
}

/** Tarjeta de un trabajo: código, tipo, estado, fechas, situación del equipo, resultado y técnico; al abrirla, sus pasos. */
function TarjetaTrabajo({ t, tipo, enlace, pasos }: { t: TrabajoHistorial; tipo: string; enlace: boolean; pasos: EventoFicha[] }) {
  const estado = t.estado ? ESTADO_TRABAJO[t.estado] : null
  return (
    <li className="ficha-equipo-trabajo" aria-label={`${codigoTrabajo(t.trabajo_id)} · ${tipo}`}>
      <div className="ficha-equipo-trabajo-cabeza">
        <strong><CodigoTrabajo id={t.trabajo_id} enlace={enlace} /> · {tipo}</strong>
        {estado ? <Insignia tono={estado.tono}>{estado.texto}</Insignia> : t.estado ? <Insignia>{t.estado}</Insignia> : null}
      </div>
      <div className="suave pequeno">{fechasTrabajo(t)}</div>
      <div>{t.situacion}</div>
      <div className="suave pequeno">{[textoResultado(t), t.tecnico ? `Técnico: ${t.tecnico}` : 'Sin técnico asignado o no visible'].join(' · ')}</div>
      {pasos.length > 0 ? (
        <Plegable titulo={pasos.length === 1 ? 'Ver 1 paso' : `Ver ${pasos.length} pasos`}>
          <ul className="ficha-equipo-pasos" aria-label={`Pasos de ${codigoTrabajo(t.trabajo_id)}`}>
            {pasos.map((e) => <Evento key={e.clave} e={e} enlaces={false} conTrabajo={false} />)}
          </ul>
        </Plegable>
      ) : <div className="suave pequeno">Sin pasos anotados que puedas ver.</div>}
    </li>
  )
}

/** Tipo de SAT del plan (mismo texto que Trabajos): en negrita; «Sin definir» sin negrita; nada si no se ha podido leer. */
function TipoSat({ modalidad, tipos }: { modalidad: string | null | undefined; tipos: TipoServicio[] }) {
  if (modalidad === undefined) return null
  const texto = textoTipoServicio(tipos, modalidad)
  return !modalidad ? <span className="ficha-equipo-sat suave">{SIN_DEFINIR}</span> : <strong className="ficha-equipo-sat">{texto}</strong>
}

const TONO_PLAN: Record<string, 'ok' | 'aviso' | 'error' | 'neutra'> = { 'AL DÍA': 'ok', 'PRÓXIMO': 'aviso', VENCIDO: 'error' }
function EstadoPlan({ estado }: { estado: string }) { return <Insignia tono={TONO_PLAN[estado] ?? 'neutra'}>{estado}</Insignia> }
const textoDias = (d: number) => (d < 0 ? `vencido hace ${-d} ${d === -1 ? 'día' : 'días'}` : d === 0 ? 'vence hoy' : `quedan ${d} ${d === 1 ? 'día' : 'días'}`)

/** Tarjeta de un plan en el que ha estado el equipo, con los mantenimientos del plan en ese periodo. */
function TarjetaPlan({ p, enlace, tipos }: { p: PlanHistorial; enlace: boolean; tipos: TipoServicio[] }) {
  return (
    <li className="ficha-equipo-plan" aria-label={`Plan ${p.plan_id}`}>
      <div className="ficha-equipo-trabajo-cabeza">
        <strong>{enlace ? <Link className="mono" to={`/planes/${p.plan_id}`}>{p.plan_id}</Link> : <span className="mono">{p.plan_id}</span>}</strong>
        <TipoSat modalidad={p.modalidad_sat} tipos={tipos} />
        {p.hasta == null ? <Insignia tono="info">Actual</Insignia> : <Insignia>Anterior</Insignia>}
      </div>
      <div className="suave pequeno">{[p.cliente, p.centro].filter(Boolean).join(' · ') || 'Cliente y centro no indicados'}</div>
      <div>En el plan desde el {fechaCorta(p.desde)} {p.hasta ? `hasta el ${fechaCorta(p.hasta)}` : 'hasta hoy'}</div>
      <div className="suave pequeno">
        {[p.periodicidad ? `Cada ${p.periodicidad} ${p.periodicidad === 1 ? 'mes' : 'meses'}` : 'Sin periodicidad',
          p.vencimiento ? `vence el ${fechaCorta(p.vencimiento)}` : null].filter(Boolean).join(' · ')}
        {p.estado && <> · <EstadoPlan estado={p.estado} /></>}
      </div>
      {p.mantenimientos.length === 0 ? <div className="suave pequeno">Sin mantenimientos anotados en ese periodo.</div> : (
        <Plegable titulo={p.mantenimientos.length === 1 ? '1 mantenimiento' : `${p.mantenimientos.length} mantenimientos`} abierto={p.hasta == null}>
          <ul className="ficha-equipo-mantenimientos" aria-label={`Mantenimientos del plan ${p.plan_id}`}>
            {p.mantenimientos.map((m) => (
              <li key={m.id}>
                <span>{fechaCorta(m.fecha)}</span>
                <span>{RESULTADO[m.resultado] ?? m.resultado}</span>
                <span className="suave">{m.importado ? 'Importado del Excel' : m.trabajo_id != null ? <CodigoTrabajo id={m.trabajo_id} enlace={enlace} /> : 'Sin trabajo'}</span>
              </li>
            ))}
          </ul>
        </Plegable>
      )}
    </li>
  )
}

function LineaSustitucion({ s, hacia }: { s: Sustitucion; hacia: 'le' | 'a' }) {
  return (
    <li>
      {s.otro_id != null ? <Link to={`/equipos/${s.otro_id}`}>{s.otro}</Link> : <span>{s.otro}</span>}
      {' · '}{s.tipo === 'sustitucion' ? (hacia === 'le' ? 'por avería' : 'mientras se reparaba') : 'intercambio'} · desde el {fechaCorta(s.dia)}
      {s.trabajo_id != null && <span className="suave"> · {codigoTrabajo(s.trabajo_id)}</span>}
    </li>
  )
}

/** `conTrabajo`: false dentro de la tarjeta de su trabajo (ya se sabe de qué trabajo es). */
function Evento({ e, enlaces, conTrabajo = true }: { e: EventoFicha; enlaces: boolean; conTrabajo?: boolean }) {
  const hora = horaDe(e.cuando)
  return (
    <li className="ficha-equipo-evento">
      <span className={`punto tono-${e.tono}`} aria-hidden="true" />
      <span className="cuando">{diaDe(e.cuando)}{hora ? <span className="suave pequeno"><br />{hora}</span> : null}</span>
      <span className="que">
        <strong>{e.titulo}</strong>
        <span className="suave pequeno">
          {[
            e.trabajo_id != null && conTrabajo ? (enlaces ? <Link key="t" to={`/trabajos/${e.trabajo_id}`}>{e.trabajo_texto || codigoTrabajo(e.trabajo_id)}</Link>
              : <span key="t">{e.trabajo_texto || codigoTrabajo(e.trabajo_id)}</span>) : null,
            e.detalle || null,
            e.autor ? `anotado por ${e.autor}` : 'sin autor registrado',
          ].filter((x) => x != null).map((x, i) => <span key={i}>{i > 0 ? ' · ' : ''}{x}</span>)}
        </span>
      </span>
    </li>
  )
}

export function FichaEquipo({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const { equipoId } = useParams()
  const id = Number(equipoId)
  const catalogo = useCatalogoTipos(cliente)
  const tiposServicio = useTiposServicio(cliente)
  const [ficha, setFicha] = useState<Ficha | null | { error: string } | 'cargando'>('cargando')
  const [intento, setIntento] = useState(0)
  const admin = perfil.rol === 'administracion'
  const oficina = esOficina(perfil.rol)
  const puedeBaja = oficina
  // Diseño nuevo (23/12/2026) en el PC y para la oficina; el técnico, en el móvil, conserva su diseño V1.2.
  const pc = usePc()
  const nuevo = pc || perfil.rol !== 'tecnico'
  // «Editar datos» (administración) o «Ver datos» (oficina): abre «Datos y configuración». Plegado por defecto.
  const [datosAbiertos, setDatosAbiertos] = useState(false)
  // Tras guardar datos o una referencia, la ficha se relee sin pasar por «Cargando…» (no se cierra lo abierto).
  const [refresco, setRefresco] = useState(0)
  const silencioso = useRef(false)
  const releer = () => { silencioso.current = true; setRefresco((n) => n + 1) }
  const { estado: baja, error: errorBaja } = useBajaEquipo(cliente, id, intento)
  const checks = useChecksHechos(cliente, Number.isInteger(id) && id > 0 ? { equipoId: id } : null, intento)
  const [formBaja, setFormBaja] = useState(false)
  const [avisoBaja, setAvisoBaja] = useState<string | null>(null)
  const trasBaja = (texto: string) => { setFormBaja(false); setAvisoBaja(texto); setIntento((n) => n + 1) }

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) { setFicha(null); return }
    let vivo = true
    const callado = silencioso.current
    silencioso.current = false
    if (!callado) setFicha('cargando')
    leerFichaEquipo(cliente, id, (t) => nombreTipo(t, catalogo))
      .then((f) => { if (vivo) setFicha(f) })
      .catch((e: Error) => { if (vivo && !callado) setFicha({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, id, catalogo, intento, refresco])

  if (ficha === 'cargando') return <section className={nuevo ? 'ficha-equipo fv' : 'ficha-equipo'}><h1>Equipo</h1><p className="suave">Cargando la ficha del equipo…</p></section>
  if (ficha === null) {
    return (
      <section className={nuevo ? 'ficha-equipo fv' : 'ficha-equipo'}>
        <h1>Equipo no encontrado</h1>
        <p>No existe un equipo con ese número o no lo puedes ver. <Link to="/equipos">Volver a Equipos</Link></p>
      </section>
    )
  }
  if ('error' in ficha) {
    return (
      <section className={nuevo ? 'ficha-equipo fv' : 'ficha-equipo'}>
        <h1>Equipo</h1>
        <p className="error" role="alert">No se ha podido leer el equipo: {ficha.error}</p>
        <button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Volver a intentarlo</button>
      </section>
    )
  }

  const { equipo, situacion: s, cuenta, fuera, sustituciones, eventos, avisos, historialTrabajos, historialPlanes, modalidadPlan } = ficha
  const ultimo = historialTrabajos[0] ?? null
  const hoy = hoyEnEspana()
  const trabajo = s?.trabajo_visible && s.trabajo_id != null ? s.trabajo_id : null
  const desde = s && s.trabajo_visible && s.situacion !== 'EN_CLIENTE' ? desdeCuando(s, hoy) : null
  // La única acción principal: lo que toca hacer con el equipo según dónde está (lo hace la pantalla que ya existe).
  // La ficha del trabajo y las pantallas de recogida y entrega son de la oficina: el técnico no ve esos enlaces.
  const principal = trabajo == null || !s ? null
    : !oficina ? null
    : s.situacion === 'RECOGIDO' && s.donde_se_hace === 'TALLER' ? { a: `/trabajos/${trabajo}/recogida`, texto: 'Dar entrada al taller' }
    : s.situacion === 'TERMINADO' && s.donde_se_hace === 'TALLER' ? { a: `/trabajos/${trabajo}/entrega`, texto: 'Entregar' }
    : null
  const plan = s?.plan_id ?? null
  // Puesta al día del móvil (22/12): el motivo de la baja también arriba, junto al nombre (el detalle sigue en «Baja»).
  const motivoBaja = baja?.baja.baja_motivo ? baja.motivos.find((m) => m.codigo === baja.baja.baja_motivo)?.nombre ?? null : null
  const sinTrabajo = eventos.filter((e) => e.trabajo_id == null || !historialTrabajos.some((t) => t.trabajo_id === e.trabajo_id))
  const haySustituciones = sustituciones.leSustituyo.length + sustituciones.haSustituidoA.length > 0
  const abrirDatos = () => {
    setDatosAbiertos((a) => !a)
    // El bloque va al final: al abrirlo, se lleva la vista hasta él.
    if (!datosAbiertos) setTimeout(() => document.getElementById('ficha-equipo-datos')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 0)
  }

  // Diseño aprobado (23/12): de quién es · plan · dónde está ahora (en el móvil, apilados en este orden).
  const situacion = (
    <section className="ficha-equipo-bloque ficha-equipo-ahora" aria-label="Situación del equipo">
      <div role="group" aria-label="De quién es">
        <p className="ficha-equipo-rotulo">De quién es</p>
        {/* 23/12, 13:43: el cliente y el centro llevan a sus fichas (las de Datos, como en la ficha del plan); el técnico no
            tiene esas fichas: texto sin enlace. Sin el número del cliente o del centro, tampoco se inventa el enlace. */}
        <strong className="ficha-equipo-cliente">
          {oficina && equipo.cliente_id != null && (equipo.cliente || s?.cliente)
            ? <Link className="enlace-ficha" to={`/datos/clientes/${encodeURIComponent(String(equipo.cliente_id))}`}>{equipo.cliente || s?.cliente}</Link>
            : equipo.cliente || s?.cliente || 'Cliente no indicado'}
        </strong>
        <p className="suave">
          {oficina && equipo.centro_id != null && (equipo.centro || s?.centro)
            ? <Link className="enlace-ficha" to={`/datos/centros/${encodeURIComponent(String(equipo.centro_id))}`}>{equipo.centro || s?.centro}</Link>
            : equipo.centro || s?.centro || 'Centro no indicado'}
        </p>
      </div>
      <div role="group" aria-label="Plan">
        <p className="ficha-equipo-rotulo">Plan</p>
        {plan ? (
          <>
            <p className="ficha-equipo-plan-titulo">
              <strong className="ficha-equipo-cliente">{oficina ? <Link className="mono" to={`/planes/${plan}`}>{plan}</Link> : <span className="mono">{plan}</span>}</strong>
              {modalidadPlan !== undefined && <> · <TipoSat modalidad={modalidadPlan} tipos={tiposServicio} /></>}
            </p>
            <p className="suave">{s?.vencimiento ? <>Vence el {fechaCorta(s.vencimiento)}{s.estado_plan ? <> · <EstadoPlan estado={s.estado_plan} /></> : null}</> : 'Sin fecha de vencimiento'}</p>
            {s?.dias_vencimiento != null && <p className="suave">{textoDias(s.dias_vencimiento)}</p>}
          </>
        ) : <p className="suave">Sin plan de mantenimiento</p>}
      </div>
      <div role="group" aria-label="Dónde está ahora">
        <p className="ficha-equipo-rotulo">Dónde está ahora</p>
        {s ? (
          <>
            <p className="ficha-equipo-donde">
              <span>{textoDonde(s)}</span>
              {desde && <Insignia tono="aviso">{desde.dias === 1 ? '1 día' : `${desde.dias} días`}</Insignia>}
            </p>
            <p className="suave">
              {desde?.fecha ? `Desde el ${fechaCorta(desde.fecha)}` : s.situacion === 'EN_CLIENTE' ? 'En su centro' : 'Sin fecha de cuándo llegó aquí'}
              {trabajo != null ? ` · ${codigoTrabajo(trabajo)} · ${nombreTipo(s.trabajo_tipo, catalogo)}` : ''}
            </p>
          </>
        ) : <p className="suave">No consta su situación.</p>}
      </div>
    </section>
  )

  return (
    <section className={nuevo ? 'ficha-equipo fv' : 'ficha-equipo'}>
      <header className={nuevo ? 'fv-cabecera fe-cabecera' : undefined}>
      <div className="ficha-equipo-cabecera">
        <div>
          <p className="seccion-etiqueta"><Link to="/equipos">{oficina ? 'Seguir · Equipos' : 'Equipos'}</Link></p>
          <h1>{equipo.modelo ?? 'Equipo sin modelo'}</h1>
          {/* 23/12, 13:43: el nº de serie y el estado, con letra grande (que se lea bien, también en el móvil). */}
          <p className="ficha-equipo-serie">{equipo.numero_serie ? <><span className="fe-serie-rotulo">Nº de serie</span> <span className="mono">{equipo.numero_serie}</span></> : 'Sin número de serie'}
            <span className="fe-punto">{' · '}</span>{equipo.activo === false ? <Insignia tono="aviso">{motivoBaja ? `De baja · ${motivoBaja}` : 'De baja'}</Insignia>
              : <Insignia tono="ok">De alta</Insignia>}</p>
        </div>
        <div className="ficha-equipo-acciones">
          {oficina && ultimo && <Link className="boton secundario" to={`/trabajos/${ultimo.trabajo_id}`}>Ver último trabajo {codigoTrabajo(ultimo.trabajo_id)}</Link>}
          {principal && <Link className="boton" to={principal.a}>{principal.texto}</Link>}
          {oficina && (
            <button type="button" className="secundario" aria-expanded={datosAbiertos} aria-controls="ficha-equipo-datos" onClick={abrirDatos}>
              {datosAbiertos ? 'Cerrar datos' : admin ? 'Editar datos' : 'Ver datos'}
            </button>
          )}
          {puedeBaja && baja?.baja.activo && !formBaja && (
            <BotonPeligro onClick={() => { setFormBaja(true); setAvisoBaja(null) }}>Dar de baja</BotonPeligro>
          )}
        </div>
      </div>
      {nuevo && situacion}
      </header>

      {avisoBaja && <p className="ok" role="status">{avisoBaja}</p>}
      {errorBaja && (
        <p className="error" role="alert">No se ha podido leer si el equipo está de baja: {errorBaja}.
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></p>
      )}
      {puedeBaja && baja && baja.baja.activo && formBaja && (
        <FormularioBaja cliente={cliente} usuarioId={perfil.id} equipoId={equipo.id} motivos={baja.motivos} completar={false}
          alTerminar={trasBaja} alCancelar={() => setFormBaja(false)} />
      )}
      {baja && !baja.baja.activo && (
        <EstadoDeBaja cliente={cliente} usuarioId={perfil.id} equipoId={equipo.id} estado={baja} admin={admin} oficina={puedeBaja}
          alCambiar={trasBaja} />
      )}

      {avisos.length > 0 && (
        <p className="error" role="alert">No se ha podido leer todo: falta {avisos.join('; ')}. Lo demás se ve abajo.
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Volver a intentarlo</button></p>
      )}

      {!nuevo && situacion}

      <div className="ficha-equipo-cifras" role="group" aria-label="Resumen del equipo">
        <Cifra valor={cuenta.mantenimientos} texto={cuenta.mantenimientos === 1 ? 'Mantenimiento' : 'Mantenimientos'} />
        <Cifra valor={cuenta.reparaciones} texto={cuenta.reparaciones === 1 ? 'Reparación' : 'Reparaciones'}
          nota={cuenta.otros ? `y ${cuenta.otros} ${cuenta.otros === 1 ? 'trabajo' : 'trabajos'} de otro tipo` : null} />
        <Cifra valor={fuera.dias} texto={fuera.dias === 1 ? 'Día fuera del cliente' : 'Días fuera del cliente'}
          nota={fuera.sinFecha ? `sin contar ${fuera.sinFecha} ${fuera.sinFecha === 1 ? 'salida' : 'salidas'} sin fecha de recogida` : null} />
        <Cifra valor={sustituciones.leSustituyo.length} texto={sustituciones.leSustituyo.length === 1 ? 'Vez sustituido' : 'Veces sustituido'} />
      </div>

      <div className="ficha-equipo-columnas">
        {/* Un solo historial: una tarjeta por trabajo (plegable, con sus pasos) y lo que es del propio equipo aparte. */}
        <section className="ficha-equipo-bloque ficha-equipo-historial" aria-label="Historial de trabajos">
          <h2>Historial de trabajos</h2>
          {historialTrabajos.length === 0 ? <p className="suave">No ha estado en ningún trabajo{oficina ? '' : ' que puedas ver'}.</p> : (
            <ul className="ficha-equipo-trabajos" aria-label="Trabajos del equipo">
              {historialTrabajos.map((t) => (
                <TarjetaTrabajo key={t.trabajo_id} t={t} tipo={nombreTipo(t.tipo, catalogo)} enlace={oficina}
                  pasos={eventos.filter((e) => e.trabajo_id === t.trabajo_id)} />
              ))}
            </ul>
          )}
          {sinTrabajo.length > 0 && (
            <Plegable titulo="Del equipo" detalle={`${sinTrabajo.length} ${sinTrabajo.length === 1 ? 'anotación' : 'anotaciones'}: alta, datos, configuración, baja…`}>
              <ul className="ficha-equipo-pasos">{sinTrabajo.map((e) => <Evento key={e.clave} e={e} enlaces={oficina} />)}</ul>
            </Plegable>
          )}
          {!oficina && <p className="suave pequeno">Ves lo que has anotado tú en este equipo (los permisos no dejan ver lo de otras personas).</p>}
        </section>

        <div className="ficha-equipo-lateral">
          {hayChecks(checks) && (
            <section className="ficha-equipo-bloque" aria-label="Check del técnico">
              <h2>Check del técnico</h2>
              <ChecksHechos estado={checks} por="equipo" />
            </section>
          )}
          {(oficina || historialPlanes.length > 0) && (
            <section className="ficha-equipo-bloque ficha-equipo-planes" aria-label="Historial de planes">
              <h2>Historial de planes</h2>
              {historialPlanes.length === 0 ? <p className="suave">No ha estado en ningún plan.</p> : (
                <ul aria-label="Planes del equipo">
                  {historialPlanes.map((p) => <TarjetaPlan key={p.fila_id} p={p} enlace={oficina} tipos={tiposServicio} />)}
                </ul>
              )}
              <p className="suave pequeno">Los mantenimientos se anotan por plan: salen los del plan mientras el equipo estaba en él (también los importados del Excel).</p>
            </section>
          )}

          {haySustituciones && (
            <section className="ficha-equipo-bloque" aria-label="Sustituciones">
              <h2>Sustituciones</h2>
              {sustituciones.leSustituyo.length > 0 && (
                <><p className="ficha-equipo-rotulo-suave">Le sustituyó</p>
                  <ul className="ficha-equipo-sust">{sustituciones.leSustituyo.map((x, i) => <LineaSustitucion key={i} s={x} hacia="le" />)}</ul></>
              )}
              {sustituciones.haSustituidoA.length > 0 && (
                <><p className="ficha-equipo-rotulo-suave">Ha sustituido a</p>
                  <ul className="ficha-equipo-sust">{sustituciones.haSustituidoA.map((x, i) => <LineaSustitucion key={i} s={x} hacia="a" />)}</ul></>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Las fotos del equipo (dónde está instalado y en qué estado), una sola vez: las de la ficha y las de sus trabajos. */}
      <section className="ficha-equipo-bloque ficha-equipo-fotos" aria-label="Fotos del equipo">
        <FotosEquipo cliente={cliente} equipoId={equipo.id} variante="equipo" className="fotos-equipo" />
        {!oficina && <p className="suave pequeno">Solo salen las fotos que has hecho tú.</p>}
      </section>

      {/* 23/12, 13:43: los demás equipos del mismo centro y del mismo cliente (lo que RLS deje ver; si nada, no sale). */}
      <OtrosEquipos cliente={cliente} equipoId={equipo.id} centroId={equipo.centro_id} clienteId={equipo.cliente_id} />

      {oficina && datosAbiertos && (
        <div id="ficha-equipo-datos">
          <DatosEquipo cliente={cliente} perfil={perfil} equipoId={equipo.id} alGuardar={releer} />
        </div>
      )}
    </section>
  )
}
