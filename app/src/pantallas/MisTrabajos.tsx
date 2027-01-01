// «Mis trabajos» (técnico, pestaña «Trabajos» de la barra del móvil; maqueta MovilTrabajos aprobada el 20/12/2026): resumen por tipo
// arriba (pulsar filtra), y sus trabajos abiertos en tarjetas plegables con «Desplegar todo». Cada tarjeta dice qué le toca y lleva
// a donde se hace, sin rehacer nada: los equipos se terminan en el Taller, se recogen o se revisan desde la parada de la Ruta, se
// entregan en su pantalla de entrega, y los tipos sin equipos (INC, DIA, REM, FAB, ALQ, INT) se cierran en el formulario de siempre.
// Incluye los trabajos sin técnico que la base le deja ver, marcados. Solo lee. [C-MÓVIL]
// Móvil V1.2 · 1B (diseño validado por administración el 23/12/2026; maqueta docs/propuestas/movil_v1_2/index.html#trabajos): en el
// móvil, «Nuevo trabajo» arriba, cifras por tipo que filtran, grupos «Míos» y «Sin técnico asignado» con lo urgente arriba, y tarjetas
// con «n de m hechos» y una acción principal. Mismos datos, pasos y destinos que antes. En el PC (≥ 1024 px) la pantalla no cambia.
import { AvisoFicharEntradaAqui } from '../componentes/AvisoFicharEntrada'
import { SalidaDeHoy } from '../componentes/movil/SalidaDeHoy'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useActualizarEnCabecera } from '../componentes/ActualizarCabecera'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { EnlaceTerminar } from '../componentes/EnlaceTerminar'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { esErrorDeRed, guardarListaMisTrabajos, leerListaMisTrabajos } from '../lib/cerrarTipoNuevo'
import { avance, cargarMisTrabajos, normalizarCopia, siguientePaso, vaPorElCentro, type Paso, type TrabajoTecnico } from '../lib/misTrabajos'
import { CATALOGO_TIPOS, type CodigoTipo } from '../lib/nuevoTrabajo'
import { TEXTO_SITUACION } from '../lib/recogida'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { useListosEntregar } from '../lib/listosEntregar'
import { codigoDeTipo, nombreTipo, useCatalogoTipos, type CatalogoNombres } from '../lib/tiposTrabajo'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../componentes/Urgencia'
import { compararUrgencia, seDestaca, tonoUrgencia, useUrgenciaDe, type MarcasUrgencia } from '../lib/urgencia'
import { usePc } from '../lib/pantalla'
import { AvanceMovil, AvisoMovil, CifraPulsable, CifrasPulsables, Pildora, TarjetaMovil, TituloSeccionMovil, type TonoMovil } from '../componentes/movil/PiezasMovil'

type Estado = { tipo: 'cargando' } | { tipo: 'ok'; trabajos: TrabajoTecnico[]; copia?: boolean } | { tipo: 'error'; sinRed: boolean; mensaje: string }

// Solo tonos que existen en el PC (Insignia) y en el móvil (Pildora).
const TONO_SITUACION: Partial<Record<string, TonoInsignia & TonoMovil>> = { RECOGIDO: 'neutra', EN_TALLER: 'info', PARCIAL: 'aviso', TERMINADO: 'ok', ENTREGADO: 'ok' }
/** Equipos que se ven en la tarjeta antes de «Ver los N que faltan». */
const EQUIPOS_A_LA_VISTA = 4
const ORDEN_TIPO = new Map(CATALOGO_TIPOS.map((t, i) => [t.codigo, i]))
const esCodigo = (c: string): c is CodigoTipo => ORDEN_TIPO.has(c as CodigoTipo)
const equipos = (n: number) => (n === 1 ? '1 equipo' : `${n} equipos`)

/** Lo que le toca, en una línea por paso (se ve con la tarjeta plegada). */
function textoPaso(p: Paso): string {
  switch (p.tipo) {
    case 'cerrar': return 'Se termina con una nota de cierre.'
    case 'centro': return `${equipos(p.cuantos)} por hacer en el centro.`
    case 'taller': return `${equipos(p.cuantos)} por terminar en el taller.`
    case 'entregar': return `${equipos(p.cuantos)} ${p.cuantos === 1 ? 'terminado' : 'terminados'}, por entregar.`
    case 'ruta': return `${equipos(p.cuantos)} en el cliente: se recogen desde su parada.`
    case 'recibir': return p.cuantos === 1 ? 'Si el equipo ya ha llegado al taller, falta darle entrada.'
      : `Si los ${p.cuantos} equipos ya han llegado al taller, falta darles entrada.`
    case 'resultado': return p.comprobado ? 'Falta registrar el resultado del servicio.' : 'No se ha podido comprobar si el resultado está registrado.'
    case 'oficina': return 'Equipos terminados o entregados: el trabajo lo cierra la oficina.'
  }
}

/** 23/12 (administración): arriba, el aviso «No has fichado la entrada» (solo al técnico que ficha y aún no ha entrado) y, debajo,
 *  en el móvil, la tarjeta «Salida de hoy» si tiene salida hoy. */
export function MisTrabajos(props: Parameters<typeof MisTrabajosContenido>[0]) {
  return <><AvisoFicharEntradaAqui cliente={props.cliente} /><SalidaDeHoy cliente={props.cliente} usuarioId={props.usuarioId} /><MisTrabajosContenido {...props} /></>
}

function MisTrabajosContenido({ cliente, usuarioId }: { cliente: SupabaseClient; usuarioId: string }) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  const [filtro, setFiltro] = useState<string | null>(null)
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set())
  const catalogo = useCatalogoTipos(cliente)
  // 21/12 (encargo 3A): en el móvil, «Actualizar» va arriba a la derecha (cabecera común); aquí solo fuera de ella.
  const enCabecera = useActualizarEnCabecera(() => setIntento((n) => n + 1), estado.tipo === 'cargando')
  useEffect(() => {
    let vivo = true
    setEstado({ tipo: 'cargando' })
    cargarMisTrabajos(cliente, usuarioId)
      .then((trabajos) => { if (vivo) { guardarListaMisTrabajos(usuarioId, trabajos); setEstado({ tipo: 'ok', trabajos }) } })
      .catch((e: Error) => {
        if (!vivo) return
        const m = String(e?.message ?? e); const sinRed = esErrorDeRed(m)
        // Sin cobertura: la última lista vista con cobertura (de este usuario y este entorno), dicho claramente.
        const copia = sinRed ? leerListaMisTrabajos(usuarioId) : null
        setEstado(copia ? { tipo: 'ok', trabajos: normalizarCopia(copia), copia: true } : { tipo: 'error', sinRed, mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente, usuarioId, intento])

  const trabajos = estado.tipo === 'ok' ? estado.trabajos : []
  // Resumen por tipo: uno por cada tipo que tiene abierto, en el orden del catálogo.
  const tipos = useMemo(() => {
    const n = new Map<string, number>()
    for (const t of trabajos) n.set(t.tipo, (n.get(t.tipo) ?? 0) + 1)
    const peso = (tipo: string) => ORDEN_TIPO.get(codigoDeTipo(tipo) as CodigoTipo) ?? 99
    return [...n].sort(([a], [b]) => peso(a) - peso(b) || a.localeCompare(b))
  }, [trabajos])
  // #540 en el móvil (puesta al día del 22/12): la urgencia que marca la oficina se ve en cada tarjeta, y lo urgente va
  // primero dentro de cada grupo (los suyos y luego los sin técnico, como siempre: P1-1 del 20/12).
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, trabajos.map((t) => t.id), estado)
  const ordenados = useMemo(() => (urg ? trabajos.map((t, i) => ({ t, i })).sort((a, b) =>
    Number(a.t.sinTecnico) - Number(b.t.sinTecnico) || compararUrgencia(urg.de(a.t.id), urg.de(b.t.id)) || a.i - b.i).map((x) => x.t) : trabajos), [trabajos, urg])
  const filtroVigente = filtro != null && tipos.some(([t]) => t === filtro) ? filtro : null
  const vistos = filtroVigente ? ordenados.filter((t) => t.tipo === filtroVigente) : ordenados
  const todosAbiertos = vistos.length > 0 && vistos.every((t) => abiertos.has(t.id))
  const alternar = (id: number) => setAbiertos((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pc = usePc()

  if (!pc) return (
    <VistaMovil cliente={cliente} usuarioId={usuarioId} estado={estado} trabajos={trabajos} tipos={tipos} vistos={vistos} catalogo={catalogo}
      urg={urg} avisoUrg={avisoUrg} filtro={filtroVigente} setFiltro={setFiltro} abiertos={abiertos} alternar={alternar}
      todosAbiertos={todosAbiertos} plegarTodo={() => setAbiertos(todosAbiertos ? new Set() : new Set(vistos.map((t) => t.id)))}
      enCabecera={enCabecera} actualizar={() => setIntento((n) => n + 1)} recarga={intento} />
  )

  return (
    <section className="mis-trabajos">
      <div className="mt-cabecera">
        <h1>Mis trabajos</h1>
        <span className="mt-acciones">
          {/* 21/12 (encargo 3A): abrir un trabajo nuevo desde el móvil. Hoy solo enseña los tipos: aún no crea nada. */}
          <Link to="/mis-trabajos/nuevo" className="boton mt-nuevo">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
              aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
            Nuevo trabajo
          </Link>
          {!enCabecera && <button className="secundario" onClick={() => setIntento((n) => n + 1)} disabled={estado.tipo === 'cargando'}>Actualizar</button>}
        </span>
      </div>
      <BloqueEntregar cliente={cliente} recarga={intento} catalogo={catalogo} />
      {estado.tipo === 'cargando' && <p className="suave">Cargando tus trabajos…</p>}
      {estado.tipo === 'error' && (
        <p className="error" role="alert">
          {estado.sinRed ? 'Sin cobertura: no se puede leer la lista. Si ya abriste un trabajo con cobertura, puedes terminarlo igualmente desde su enlace.' : `No se ha podido leer la lista: ${estado.mensaje}`}
        </p>
      )}
      {estado.tipo === 'ok' && estado.copia && <p className="suave pequeno" role="status">Sin cobertura: esta es la última lista guardada en este móvil; puede no estar al día.</p>}
      {estado.tipo === 'ok' && trabajos.length === 0 && <p>No tienes trabajos abiertos.</p>}
      {/* Sin cobertura (lista guardada) ya se avisa de que puede no estar al día: no se repite con la urgencia. */}
      {estado.tipo === 'ok' && !estado.copia && trabajos.length > 0 && <AvisoUrgencia aviso={avisoUrg} />}
      {estado.tipo === 'ok' && trabajos.length > 0 && (
        <>
          <div className="mt-resumen" role="group" aria-label="Trabajos por tipo">
            <button type="button" className="mt-cifra" aria-pressed={filtroVigente == null} onClick={() => setFiltro(null)}>
              <span className="mt-cifra-valor">{trabajos.length}</span><span className="mt-cifra-texto">Todos</span>
            </button>
            {tipos.map(([tipo, n]) => (
              <button key={tipo} type="button" className="mt-cifra" aria-pressed={filtroVigente === tipo}
                onClick={() => setFiltro(filtroVigente === tipo ? null : tipo)}>
                <span className="mt-cifra-valor">{n}</span><span className="mt-cifra-texto">{nombreTipo(tipo, catalogo)}</span>
              </button>
            ))}
          </div>
          <p className="mt-herramientas">
            <button type="button" className="enlace" onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(vistos.map((t) => t.id)))}>
              {todosAbiertos ? 'Plegar todo' : 'Desplegar todo'}
            </button>
          </p>
          <ul className="lista-limpia mt-lista">
            {vistos.map((t) => <TarjetaTrabajo key={t.id} t={t} usuarioId={usuarioId} nombre={nombreTipo(t.tipo, catalogo)} urg={urg}
              abierta={abiertos.has(t.id)} alternar={() => alternar(t.id)} />)}
          </ul>
        </>
      )}
    </section>
  )
}

function TarjetaTrabajo({ t, usuarioId, nombre, urg, abierta, alternar }: {
  t: TrabajoTecnico; usuarioId: string; nombre: string; urg: MarcasUrgencia | null; abierta: boolean; alternar: () => void
}) {
  const [todos, setTodos] = useState(false)
  const sig = siguientePaso(t)
  const pasos = sig.tipo === 'pasos' ? sig.pasos : []
  const lineas = sig.tipo === 'desconocido' ? ['No se han podido leer sus equipos.']
    : pasos.length === 0 ? ['Desde el móvil no hay nada pendiente en este trabajo.'] : pasos.map(textoPaso)
  const av = avance(t)
  const codigo = codigoDeTipo(t.tipo)
  const idCuerpo = `mt-cuerpo-${t.id}`
  const lista = todos ? t.equipos : t.equipos.slice(0, EQUIPOS_A_LA_VISTA)
  const faltan = t.equipos.length - lista.length
  return (
    <li className={`mt-tarjeta${abierta ? ' abierta' : ''}${urg ? claseUrgencia(urg.de(t.id), urg.catalogo) : ''}`} aria-label={`Trabajo ${codigoTrabajo(t.id)}`}>
      <button type="button" className="mt-cabeza" aria-expanded={abierta} aria-controls={idCuerpo} onClick={alternar}>
        <span className="mt-icono">{esCodigo(codigo) && <IconoTipoTrabajo codigo={codigo} />}</span>
        <span className="mt-titulo">
          <strong>{codigoTrabajo(t.id)} · {nombre}</strong>
          {urg && <MarcaUrgencia nivel={urg.de(t.id)} catalogo={urg.catalogo} hasta={urg.guardada(t.id)?.urgencia_hasta} />}
          {(t.centro || t.cliente) && <span className="mt-sub">{t.centro || t.cliente}</span>}   {/* 21/12: al técnico le sirve el centro; sin centro, el cliente */}
          {lineas.map((l) => <span key={l} className={`mt-paso${sig.tipo === 'desconocido' ? ' mt-paso-error' : ''}`}>{l}</span>)}
          {(av || t.sinTecnico) && (
            <span className="mt-insignias">
              {av && <Insignia tono="info">{av.hechos} de {av.total} hechos</Insignia>}
              {t.sinTecnico && <Insignia tono="neutra">Sin técnico asignado</Insignia>}
            </span>
          )}
        </span>
        <svg className="mt-flecha" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.75}
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {/* Montado aunque esté plegado: «Terminar trabajo» guarda al pintarse la copia para abrir el cierre sin cobertura. */}
      <div className="mt-cuerpo" id={idCuerpo} hidden={!abierta}>
        {t.equipos.length > 0 && (
          <ul className="lista-limpia mt-equipos" aria-label="Equipos">
            {lista.map((e) => (
              <li key={e.id}>
                <span className="mt-equipo">{e.nombre}</span>
                {e.baja ? <Insignia tono="neutra">De baja, sin reparar</Insignia>
                  : <Insignia tono={TONO_SITUACION[e.situacion] ?? 'neutra'}>{TEXTO_SITUACION[e.situacion] ?? e.situacion}</Insignia>}
              </li>
            ))}
          </ul>
        )}
        {faltan > 0 && <button type="button" className="enlace mt-ver" onClick={() => setTodos(true)}>Ver {faltan === 1 ? 'el que falta' : `los ${faltan} que faltan`}</button>}
        {sig.tipo === 'desconocido' && <p className="error">No se han podido leer los equipos de este trabajo. Pulsa «Actualizar» con cobertura.</p>}
        {/* Una sola acción principal; si quedan otras cosas (p. ej. equipos en el centro y otros por entregar), en segundo plano. */}
        {pasos.length > 0 && <Accion t={t} paso={pasos[0]} usuarioId={usuarioId} principal />}
        {pasos.length > 1 && (
          <p className="mt-otras">{pasos.slice(1).map((p) => <Accion key={p.tipo} t={t} paso={p} usuarioId={usuarioId} />)}</p>
        )}
      </div>
    </li>
  )
}

/** Una acción de la tarjeta: lleva a la pantalla donde se hace (no se rehace aquí). La principal, como botón grande. */
function Accion({ t, paso, usuarioId, principal = false, movil = false }: {
  t: TrabajoTecnico; paso: Paso; usuarioId: string; principal?: boolean; movil?: boolean
}) {
  const clase = principal ? (movil ? 'mv-boton mt-accion' : 'boton mt-accion') : 'mt-accion-otra'
  // El resultado se registra donde se hizo el trabajo: en el mantenimiento en el centro o en la entrega (como desde la Ruta).
  const pantalla = vaPorElCentro(t) ? `/trabajos/${t.id}/centro` : `/trabajos/${t.id}/entrega`
  switch (paso.tipo) {
    case 'cerrar': return <EnlaceTerminar className={clase} usuarioId={usuarioId} trabajo={t} />
    // Móvil V1.2: los textos cortos de la maqueta validada («Abrir visita», «Dar entrada»); mismos destinos que en el PC.
    case 'centro': return <Link className={clase} to={`/trabajos/${t.id}/centro`}>{movil ? 'Abrir visita' : 'Seguir el mantenimiento en el centro'}</Link>
    case 'taller': return <Link className={clase} to="/taller">Seguir en el taller</Link>
    case 'entregar': return <Link className={clase} to={`/trabajos/${t.id}/entrega`}>Entregar</Link>
    case 'ruta': return <Link className={clase} to="/ruta">Ir a la ruta del día</Link>
    case 'recibir': return <Link className={clase} to={`/trabajos/${t.id}/recogida`}>{movil ? 'Dar entrada' : 'Ha llegado al taller: dar entrada'}</Link>
    case 'resultado': return <Link className={clase} to={pantalla}>Registrar el resultado</Link>
    case 'oficina': return null   // ninguna operación del móvil: la base no registra resultado de este tipo
  }
}

/**
 * Bloque «Entregar» (administración, 21/12): arriba de la pestaña Trabajos, lo mismo que la Ruta enseña en «Listos para entregar»
 * (misma lectura, `useListosEntregar`): trabajos con todos sus equipos terminados y alguno por entregar. Sin ninguno, no sale; si no
 * se puede leer, lo dice en una línea.
 */
function BloqueEntregar({ cliente, recarga, catalogo }: { cliente: SupabaseClient; recarga: number; catalogo: CatalogoNombres }) {
  const listos = useListosEntregar(cliente, recarga)
  if (listos === null) return null
  if (listos === 'error') return <p className="suave pequeno">No se ha podido comprobar si hay equipos terminados por entregar.</p>
  if (listos.length === 0) return null
  return (
    <section className="mt-entregar" aria-labelledby="mt-entregar-titulo">
      <h2 id="mt-entregar-titulo">Entregar <span className="mt-entregar-cuenta">({listos.length})</span></h2>
      <ul className="lista-limpia">
        {listos.map((l) => {
          const n = l.porEntregar || l.terminados
          return (
            <li key={l.trabajo_id} className="mt-entregar-fila" aria-label={`Entregar ${codigoTrabajo(l.trabajo_id)}`}>
              <span className="mt-entregar-datos">
                <strong>{codigoTrabajo(l.trabajo_id)} · {nombreTipo(l.tipo, catalogo)}</strong>
                <span className="mt-entregar-lugar">{l.centro || l.cliente || l.plan_id || 'Sin plan'}</span>
                <span className="mt-sub">{equipos(n)} {n === 1 ? 'terminado' : 'terminados'}, por entregar</span>
              </span>
              <Link className="boton secundario mt-entregar-accion" to={`/trabajos/${l.trabajo_id}/entrega`}>Entregar</Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Móvil V1.2 · 1B (23/12/2026). Solo presentación: los datos, el orden (P1-1 del 20/12: los suyos primero, sin técnico al final, lo
// urgente arriba dentro de cada grupo), los pasos y los destinos son los de siempre.

type PropsVistaMovil = {
  cliente: SupabaseClient; usuarioId: string; estado: Estado; trabajos: TrabajoTecnico[]; tipos: [string, number][]; vistos: TrabajoTecnico[]
  catalogo: CatalogoNombres; urg: MarcasUrgencia | null; avisoUrg: string | null; filtro: string | null; setFiltro: (f: string | null) => void
  abiertos: Set<number>; alternar: (id: number) => void; todosAbiertos: boolean; plegarTodo: () => void
  enCabecera: boolean; actualizar: () => void; recarga: number
}

function VistaMovil(p: PropsVistaMovil) {
  const { estado, trabajos, vistos, catalogo, urg, filtro } = p
  const mios = vistos.filter((t) => !t.sinTecnico)
  const libres = vistos.filter((t) => t.sinTecnico)
  const n = trabajos.length
  const grupo = (titulo: string, lista: TrabajoTecnico[], tono: 'info' | 'neutra') => lista.length > 0 && (
    <section className="mt-grupo" aria-label={titulo}>
      <TituloSeccionMovil derecha={<Pildora tono={tono}>{lista.length}</Pildora>}>{titulo}</TituloSeccionMovil>
      <ul className="lista-limpia mt-lista">
        {lista.map((t) => <TarjetaTrabajoMovil key={t.id} t={t} usuarioId={p.usuarioId} nombre={nombreTipo(t.tipo, catalogo)} urg={urg}
          abierta={p.abiertos.has(t.id)} alternar={() => p.alternar(t.id)} />)}
      </ul>
    </section>
  )
  return (
    <section className="mis-trabajos mt-v12">
      <div className="mt-v12-cabecera">
        <h1>Mis trabajos</h1>
        {estado.tipo === 'ok' && n > 0 && <p className="mt-v12-resumen">{n === 1 ? '1 trabajo abierto' : `${n} trabajos abiertos`}</p>}
        {/* 21/12 (encargo 3A): abrir un trabajo nuevo desde el móvil (pantalla de Nuevo trabajo de siempre). */}
        <Link to="/mis-trabajos/nuevo" className="mv-boton mt-nuevo">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"
            aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
          Nuevo trabajo
        </Link>
      </div>
      {!p.enCabecera && <button className="mv-boton secundario" onClick={p.actualizar} disabled={estado.tipo === 'cargando'}>Actualizar</button>}
      <BloqueEntregar cliente={p.cliente} recarga={p.recarga} catalogo={catalogo} />
      {estado.tipo === 'cargando' && <p className="suave">Cargando tus trabajos…</p>}
      {estado.tipo === 'error' && (
        <AvisoMovil tono="alerta">
          {estado.sinRed ? 'Sin cobertura: no se puede leer la lista. Si ya abriste un trabajo con cobertura, puedes terminarlo igualmente desde su enlace.' : `No se ha podido leer la lista: ${estado.mensaje}`}
        </AvisoMovil>
      )}
      {estado.tipo === 'ok' && estado.copia && (
        <div className="mv-aviso mv-aviso-aviso" role="status">Sin cobertura: esta es la última lista guardada en este móvil; puede no estar al día.</div>
      )}
      {estado.tipo === 'ok' && n === 0 && <TarjetaMovil className="mt-vacio">No tienes trabajos abiertos.</TarjetaMovil>}
      {/* Sin cobertura (lista guardada) ya se avisa de que puede no estar al día: no se repite con la urgencia. */}
      {estado.tipo === 'ok' && !estado.copia && n > 0 && <AvisoUrgencia aviso={p.avisoUrg} />}
      {estado.tipo === 'ok' && n > 0 && (
        <>
          <CifrasPulsables etiqueta="Trabajos por tipo">
            {p.tipos.map(([tipo, cuantos]) => {
              const codigo = codigoDeTipo(tipo)
              return (
                <CifraPulsable key={tipo} valor={cuantos} texto={nombreTipo(tipo, catalogo)} elegida={filtro === tipo}
                  icono={esCodigo(codigo) ? <IconoTipoTrabajo codigo={codigo} /> : undefined}
                  alPulsar={() => p.setFiltro(filtro === tipo ? null : tipo)} />
              )
            })}
          </CifrasPulsables>
          <p className="mt-herramientas mt-v12-herramientas">
            <button type="button" className="enlace" onClick={() => p.setFiltro(null)} aria-pressed={filtro == null}>Todos los tipos</button>
            <button type="button" className="enlace" onClick={p.plegarTodo}>{p.todosAbiertos ? 'Plegar todo' : 'Desplegar todo'}</button>
          </p>
          {grupo('Míos', mios, 'info')}
          {grupo('Sin técnico asignado', libres, 'neutra')}
        </>
      )}
    </section>
  )
}

function TarjetaTrabajoMovil({ t, usuarioId, nombre, urg, abierta, alternar }: {
  t: TrabajoTecnico; usuarioId: string; nombre: string; urg: MarcasUrgencia | null; abierta: boolean; alternar: () => void
}) {
  const [todos, setTodos] = useState(false)
  const sig = siguientePaso(t)
  const pasos = sig.tipo === 'pasos' ? sig.pasos : []
  const lineas = sig.tipo === 'desconocido' ? ['No se han podido leer sus equipos.']
    : pasos.length === 0 ? ['Desde el móvil no hay nada pendiente en este trabajo.'] : pasos.map(textoPaso)
  const av = avance(t)
  const idCuerpo = `mt-cuerpo-${t.id}`
  const lista = todos ? t.equipos : t.equipos.slice(0, EQUIPOS_A_LA_VISTA)
  const faltan = t.equipos.length - lista.length
  // Barra lateral: roja si es Urgente, ámbar si es Alta (la marca con su palabra va debajo del título: no solo color).
  const nivel = urg ? urg.de(t.id) : null
  const tono = urg && urg.catalogo && seDestaca(nivel, urg.catalogo) ? (tonoUrgencia(nivel) ?? 'alta') : null
  const donde = [t.cliente, t.centro].filter(Boolean).join(' · ')
  return (
    <li className={`mt-tarjeta${abierta ? ' abierta' : ''}`} aria-label={`Trabajo ${codigoTrabajo(t.id)}`}>
      <TarjetaMovil ajustada urgente={tono === 'urgente'} className={tono === 'alta' ? 'mt-urgente-alta' : ''}>
        <button type="button" className="mt-cabeza" aria-expanded={abierta} aria-controls={idCuerpo} onClick={alternar}>
          <span className="mt-titulo">
            <strong>{codigoTrabajo(t.id)} · {nombre}</strong>
            {urg && <MarcaUrgencia nivel={nivel} catalogo={urg.catalogo} hasta={urg.guardada(t.id)?.urgencia_hasta} />}
            {donde && <span className="mt-sub">{donde}</span>}
            {lineas.map((l) => <span key={l} className={`mt-paso${sig.tipo === 'desconocido' ? ' mt-paso-error' : ''}`}>{l}</span>)}
          </span>
          <svg className="mt-flecha" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.75}
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {av && <AvanceMovil hechos={av.hechos} total={av.total} />}
        {/* Montado aunque esté plegado: «Terminar trabajo» guarda al pintarse la copia para abrir el cierre sin cobertura. */}
        <div className="mt-cuerpo" id={idCuerpo} hidden={!abierta}>
          {t.equipos.length > 0 && (
            <ul className="lista-limpia mt-equipos" aria-label="Equipos">
              {lista.map((e) => (
                <li key={e.id}>
                  <span className="mt-equipo">{e.nombre}</span>
                  {e.baja ? <Pildora tono="neutra">De baja, sin reparar</Pildora>
                  : <Pildora tono={TONO_SITUACION[e.situacion] ?? 'neutra'}>{TEXTO_SITUACION[e.situacion] ?? e.situacion}</Pildora>}
                </li>
              ))}
            </ul>
          )}
          {faltan > 0 && <button type="button" className="enlace mt-ver" onClick={() => setTodos(true)}>Ver {faltan === 1 ? 'el que falta' : `los ${faltan} que faltan`}</button>}
          {sig.tipo === 'desconocido' && <p className="error">No se han podido leer los equipos de este trabajo. Pulsa «Actualizar» con cobertura.</p>}
          {/* Una sola acción principal; si quedan otras cosas (p. ej. equipos en el centro y otros por entregar), en segundo plano. */}
          {pasos.length > 0 && <Accion t={t} paso={pasos[0]} usuarioId={usuarioId} principal movil />}
          {pasos.length > 1 && (
            <p className="mt-otras">{pasos.slice(1).map((p) => <Accion key={p.tipo} t={t} paso={p} usuarioId={usuarioId} movil />)}</p>
          )}
        </div>
      </TarjetaMovil>
    </li>
  )
}
