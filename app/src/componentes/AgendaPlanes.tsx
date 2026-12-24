// Agenda Planes (#337): tarjetas por mes o por trimestre con sus indicadores y, al pulsar una, la lista de planes
// del periodo. Solo lectura. Usa las filas que ya muestra la pantalla con sus filtros, así los indicadores y la lista
// coinciden. #345: administración puede mover la próxima visita de un plan a otro día («Mover a…») y ve
// sugerencias para juntar salidas de una zona en meses seguidos. 23/12: en PC, administración también puede arrastrar
// con el ratón una visita del desglose a otra tarjeta de mes; al soltar sale un diálogo de confirmación que guarda con
// la misma función que «Mover a…» (useMover → moverVisita).
// 23/12 (18:58): por defecto los cambios van a un BORRADOR que autoriza administración («Añadir al borrador», también para
// oficina); «Mover ahora» guarda ese plan directamente y es solo de administración. Si la base aún no tiene los borradores,
// todo queda como antes. Repositorio público: sin datos.
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Fila } from '../lib/vencimientos'
import { fechaCorta } from '../lib/vencimientos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { esCambioAjeno } from '../lib/datosMaestros'
import { usePc } from '../lib/pantalla'
import { TEXTO_SIN_BORRADOR } from '../lib/borradorPlanes'
import { AlBorrador, rutaBorrador, type Borradores } from './borradores/AlBorrador'
import { avisosArrastre, fechaPropuesta, leerSituacionPlan, type SituacionPlan } from '../lib/arrastrePlanes'
import {
  NOMBRES_MES, TEXTO_TIPO, construirAgenda, indicadores, leerDatosAgenda, moverVisita, pasaDelVencimiento, avisoPasaDelVencimiento, textoMoverFueraDelMargen, sugerencias, textoFueraDePlazo,
  textoImporte, visitasTrimestre, type DatosPlanAgenda, type FilaAgenda, type Sugerencia, type Visita,
} from '../lib/agendaPlanes'

/** Quién puede mover visitas (#345): solo administración; sin esto, la agenda es de solo lectura. */
export type Mover = { usuarioId: string; alMover: () => void }

type Props = {
  cliente: SupabaseClient
  filas: Fila[]
  anio: number
  hoy: string
  vista: 'meses' | 'trimestres'
  periodo: number | null
  alElegir: (p: number | null) => void
  mover?: Mover
  /** 23/12: borradores de fechas (administración y oficina); null si no son para este perfil. */
  borradores?: Borradores | null
  /** «de la zona 48.01 · …» cuando el filtro de zona tiene una sola zona (maqueta del 20/12). */
  ambito?: string
  /** «18 planes en la agenda» / «1 de 6 planes en la agenda»: lo pone la pantalla (sabe cuántos hay sin filtros). */
  cuentaPlanes?: string
}

/** Abreviatura del mes en la tarjeta (la maqueta: «Ene», «Feb»…); el nombre entero va para el lector de pantalla. */
const corto = (mes: string) => mes.slice(0, 3)

export function AgendaPlanes({ cliente, filas, anio, hoy, vista, periodo, alElegir, mover, borradores, ambito, cuentaPlanes }: Props) {
  const [datos, setDatos] = useState<Map<string, DatosPlanAgenda> | { error: string } | null>(null)
  const [lectura, setLectura] = useState(0)
  const [noOperativos, setNoOperativos] = useState(false)   // #363: BAJA, CANAL y TRASPASADO, solo si se piden
  useEffect(() => {
    let vivo = true
    leerDatosAgenda(cliente).then((d) => { if (vivo) setDatos(d) }).catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, lectura])
  // Tras mover: se vuelven a leer las fechas programadas y la pantalla recarga los vencimientos.
  const movido = mover ? { ...mover, alMover: () => { setLectura((n) => n + 1); mover.alMover() } } : undefined
  // 23/12 · Arrastrar con el ratón: solo en PC, en la vista Meses y para quien puede mover (administración, no vista prestada).
  const pc = usePc()
  const alBorrador = borradores?.disponible ? borradores : undefined
  const acciones: Acciones | undefined = movido || alBorrador ? { mover: movido, borradores: alBorrador } : undefined
  const arrastre = !!acciones && pc && vista === 'meses'
  const [arrastrando, setArrastrando] = useState<{ visita: Visita; mes: number } | null>(null)
  const [destino, setDestino] = useState<number | null>(null)       // tarjeta sobre la que está el ratón (para resaltarla)
  const [soltado, setSoltado] = useState<{ visita: Visita; mes: number } | null>(null)

  const agenda = useMemo(() => {
    if (!(datos instanceof Map)) return null
    const conDatos: FilaAgenda[] = filas.map((f) => ({ ...f, ...(datos.get(f.plan_id) ?? { fecha_programada: null, cantidad_prevista: null }) }))
    return construirAgenda(conDatos, anio, hoy, { incluirNoOperativos: noOperativos })
  }, [datos, filas, anio, hoy, noOperativos])

  if (datos === null) return <p className="suave">Preparando la agenda…</p>
  if (!(datos instanceof Map)) return <p className="error" role="alert">No se ha podido preparar la agenda: {datos.error}</p>
  if (!agenda) return null

  const periodos = vista === 'meses'
    ? NOMBRES_MES.map((n, i) => ({ nombre: `${n} ${anio}`, titulo: `${n} de ${anio}`, largo: n, corto: corto(n), visitas: agenda.meses[i] }))
    : [0, 1, 2, 3].map((t) => ({ nombre: `T${t + 1} ${anio}`, titulo: `T${t + 1} de ${anio}`, largo: `T${t + 1}`, corto: `T${t + 1}`, visitas: visitasTrimestre(agenda, t) }))
  const elegido = periodo != null && periodo < periodos.length ? periodos[periodo] : null
  const visitasAnio = agenda.meses.reduce((n, m) => n + m.length, 0)

  return (
    <div className="agenda-planes">
      <p className="agenda-cuenta" aria-live="polite">
        <strong>{visitasAnio} {visitasAnio === 1 ? 'visita' : 'visitas'}</strong>{` ${ambito ? `${ambito} ` : ''}en ${anio}${cuentaPlanes ? ` · ${cuentaPlanes}` : ''}`}
      </p>
      {(agenda.atrasados.length > 0 || agenda.sinFecha.length > 0) && (
        <p className="aviso-linea" role="note">
          {agenda.atrasados.length > 0 && <>{agenda.atrasados.length} {agenda.atrasados.length === 1 ? 'plan vencido o con la fecha programada pasada' : 'planes vencidos o con la fecha programada pasada'} (no se pasan a un mes futuro: están en «Lista»). </>}
          {agenda.sinFecha.length > 0 && <>{agenda.sinFecha.length} sin fecha.</>}
        </p>
      )}
      {agenda.vencidosConCita.length > 0 && (
        <p className="aviso-linea" role="note" aria-label="Vencidos con visita programada">
          {agenda.vencidosConCita.length === 1 ? '1 plan vencido tiene' : `${agenda.vencidosConCita.length} planes vencidos tienen`} una visita
          programada más adelante: sigue{agenda.vencidosConCita.length === 1 ? '' : 'n'} vencido{agenda.vencidosConCita.length === 1 ? '' : 's'} hasta
          que se haga el servicio ({agenda.vencidosConCita.map((f) => f.plan_id).join(', ')}).
        </p>
      )}
      {(agenda.noOperativos > 0 || noOperativos) && (
        <label className="filtro-casilla">
          <input type="checkbox" checked={noOperativos} onChange={(e) => setNoOperativos(e.target.checked)} />{' '}
          Incluir planes activos en BAJA, CANAL o TRASPASADO{!noOperativos ? ` (${agenda.noOperativos} fuera de la previsión)` : ''}
        </label>
      )}
      {agenda.inactivos > 0 && (
        <p className="suave pequeno">
          {agenda.inactivos === 1 ? '1 plan inactivo' : `${agenda.inactivos} planes inactivos`} (plan, centro o cliente de baja) no
          entra{agenda.inactivos === 1 ? '' : 'n'} en la previsión; se consulta{agenda.inactivos === 1 ? '' : 'n'} en «Lista».
        </p>
      )}
      {/* #403: no debería haber filas sin plan (la vista da una por plan); si llega alguna, no se pierde en silencio. */}
      {agenda.sinPlan > 0 && (
        <p className="suave pequeno">
          {agenda.sinPlan === 1 ? '1 fila sin plan de mantenimiento no entra' : `${agenda.sinPlan} filas sin plan de mantenimiento no entran`} en
          la previsión.
        </p>
      )}
      <ul className={`agenda-tarjetas ${vista}`} aria-label={vista === 'meses' ? `Meses de ${anio}` : `Trimestres de ${anio}`}>
        {periodos.map((p, i) => {
          const ind = indicadores(p.visitas)
          // Destino de arrastre: cualquier mes distinto del de la visita arrastrada.
          const recibe = arrastre && arrastrando != null && arrastrando.mes !== i
          return (
            <li key={p.nombre}
              onDragOver={arrastre ? (e) => { if (!recibe) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (destino !== i) setDestino(i) } : undefined}
              onDragLeave={arrastre ? () => { if (destino === i) setDestino(null) } : undefined}
              onDrop={arrastre ? (e) => {
                e.preventDefault()
                setDestino(null)
                if (recibe && arrastrando) setSoltado({ visita: arrastrando.visita, mes: i })
                setArrastrando(null)
              } : undefined}>
              {/* Maqueta: el mes y su número de visitas; el detalle (centros, equipos, zonas, importe) va en los trimestres a la
                  vista y en los meses para el lector de pantalla y en el desglose al pulsar. La cifra lleva a sus planes (11.8). */}
              <button type="button" className={`agenda-tarjeta${periodo === i ? ' elegida' : ''}${ind.visitas === 0 ? ' cero' : ''}${recibe ? ' recibe' : ''}${recibe && destino === i ? ' encima' : ''}`} aria-expanded={periodo === i}
                aria-controls="agenda-desglose" onClick={() => alElegir(periodo === i ? null : i)}
                title={ind.visitas === 0 ? `${p.largo}: sin planes previstos` : `${p.largo}: ver sus ${ind.visitas} ${ind.visitas === 1 ? 'visita' : 'visitas'}`}>
                <span className="agenda-periodo">
                  {p.corto === p.largo ? p.largo : <><span aria-hidden="true">{p.corto}</span><span className="solo-lector">{p.largo}</span></>}
                </span>
                <span className="agenda-cifra" aria-hidden="true">{ind.visitas}</span>
                {ind.visitas === 0 ? <span className="agenda-indicadores suave">Sin planes previstos</span> : (
                  <dl className="agenda-indicadores">
                    <div className="agenda-ind-visitas"><dt>Visitas</dt><dd>{ind.visitas}</dd></div>
                    <div><dt>Centros</dt><dd>{ind.centros}</dd></div>
                    <div><dt>Equipos</dt><dd>{ind.equipos}{ind.equiposParcial ? ' (parcial)' : ''}</dd></div>
                    <div><dt>Zonas</dt><dd>{ind.zonas}{ind.centrosSinZona > 0 ? ` · ${ind.centrosSinZona} sin zona` : ''}</dd></div>
                    <div className="importe"><dt>Importe previsto</dt><dd>{textoImporte(ind)}</dd></div>
                  </dl>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {borradores?.disponible === false && (
        <p className="suave pequeno">{borradores.error ? `No se han podido leer los borradores de fechas (${borradores.error}): por ahora no se ofrecen.` : TEXTO_SIN_BORRADOR}</p>
      )}
      {elegido && <Desglose cliente={cliente} nombre={elegido.nombre} titulo={`${elegido.titulo}${ambito ? ` · ${ambito.replace(/^de la /, '')}` : ''}`}
        visitas={elegido.visitas} hoy={hoy} acciones={acciones} alCerrar={() => alElegir(null)}
        arrastrar={arrastre && periodo != null ? {
          empezar: (v) => setArrastrando({ visita: v, mes: periodo }),
          // Soltar fuera de un mes o pulsar Esc durante el arrastre: el navegador no suelta nada y aquí se olvida.
          terminar: () => { setArrastrando(null); setDestino(null) },
        } : undefined} />}
      {/* Primero los planes del mes que se ha pulsado; las sugerencias, detrás (antes los empujaban fuera de la vista). */}
      {acciones && vista === 'meses' && <Sugerencias cliente={cliente} agenda={agenda} hoy={hoy} acciones={acciones} />}
      {arrastre && soltado && acciones && (
        <DialogoArrastre cliente={cliente} visita={soltado.visita} anio={anio} mes={soltado.mes} hoy={hoy} acciones={acciones}
          alCerrar={() => setSoltado(null)} />
      )}
      {acciones && (
        <p className="suave pequeno agenda-pie">Nada se mueve solo: lo decide Administración, y queda anotado quién movió cada visita y cuándo. La regla del
          vencimiento no cambia.{alBorrador ? ' Los cambios se preparan en un borrador y ningún plan cambia hasta que Administración lo autoriza.' : ''}{arrastre ? ' En PC también puedes arrastrar con el ratón una visita del desglose a otro mes.' : ''}</p>
      )}
      <details className="agenda-explica">
        <summary>Cómo se calcula esta previsión</summary>
        <p>
          Previsión del trabajo recurrente (no es la agenda del técnico). Fecha: la programada o, si no hay, el vencimiento oficial;
          las siguientes visitas del año solo se proyectan si la periodicidad es conocida. <strong>Importe:</strong> sin IVA y no facturado;
          hoy no hay una tarifa fiable por servicio, por eso sale «Sin estimación» en vez de un precio inventado.
        </p>
      </details>
    </div>
  )
}

/** Qué se puede hacer con una visita: moverla ya (administración) y/o ponerla en un borrador (también oficina). */
type Acciones = { mover?: Mover; borradores?: Borradores }
const SIN_MOVER: Mover = { usuarioId: '', alMover: () => {} }   // para los hooks cuando no se puede mover: no se llega a usar
const paraBorrador = (visitas: Visita[], fecha: string, motivo?: string) => visitas.filter((v) => v.programada !== fecha)
  .map((v) => ({ plan_id: v.plan_id, antes: v.programada, fecha, ...(motivo ? { origen: 'PROPUESTA' as const, motivo } : {}) }))

type Arrastrar = { empezar: (v: Visita) => void; terminar: () => void }
type PropsDesglose = { cliente: SupabaseClient; nombre: string; titulo: string; visitas: Visita[]; hoy: string; acciones?: Acciones; alCerrar: () => void; arrastrar?: Arrastrar }

function Desglose({ cliente, nombre, titulo, visitas, hoy, acciones, alCerrar, arrastrar }: PropsDesglose) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const ind = indicadores(visitas)
  // En el móvil el desglose queda debajo de las 12 tarjetas: al abrirlo, se lleva a la vista.
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (typeof ref.current?.scrollIntoView === 'function') ref.current.scrollIntoView({ block: 'nearest' }) }, [nombre])
  return (
    <section ref={ref} id="agenda-desglose" className="fv-tarjeta agenda-desglose" aria-label={`Planes de ${nombre}`}>
      <div className="titulo-con-accion">
        <h2>{titulo} · {visitas.length} {visitas.length === 1 ? 'visita' : 'visitas'}</h2>
        <button type="button" className="secundario" onClick={alCerrar}>Cerrar</button>
      </div>
      {visitas.length === 0 ? <p>Sin planes previstos.</p> : (
        <>
          {arrastrar && visitas.some((v) => v.movible) && (
            <p className="suave pequeno agenda-arrastrar-ayuda">Arrastra una fila con el ratón hasta otro mes para moverla; {acciones?.borradores ? 'irá a un borrador' : 'antes de guardar te pedirá confirmación'}.</p>
          )}
          <p className="suave pequeno">
            {ind.centros} {ind.centros === 1 ? 'centro' : 'centros'} · {ind.zonas} {ind.zonas === 1 ? 'zona' : 'zonas'}{ind.centrosSinZona > 0 ? ` (${ind.centrosSinZona} sin zona)` : ''} ·
            equipos {ind.equipos}{ind.equiposParcial ? ' (previsión parcial: hay planes sin unidades)' : ''} · importe: {textoImporte(ind)}
          </p>
          <div className="agenda-marco-tabla">
          <table className={`lista agenda-desglose-tabla${acciones ? ' con-mover' : ''}`}>
            <thead><tr><th>Plan y cliente</th><th>Centro</th><th className="num">Equipos</th><th>Vence</th><th>Fecha prevista</th>{acciones && <th>Mover</th>}</tr></thead>
            <tbody>
              {visitas.map((v) => {
                // P1 de Codex (#573): las proyecciones copian el vencimiento de la próxima visita; solo esa se compara con él.
                const tarde = avisoPasaDelVencimiento(v)
                const enBorrador = v.movible ? acciones?.borradores?.enBorrador.get(v.plan_id) : undefined
                return (
                <tr key={`${v.plan_id}-${v.fecha}`}
                  {...(arrastrar && v.movible ? {
                    draggable: true, className: 'arrastrable', title: 'Arrastra a otro mes para moverla',
                    onDragStart: (e: DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', v.plan_id); arrastrar.empezar(v) },
                    onDragEnd: arrastrar.terminar,
                  } : {})}>
                  <td data-etiqueta="Plan y cliente"><span className="valor">
                    <Link className="mono agenda-plan" to={`/planes/${v.plan_id}`}>{v.plan_id}</Link>
                    <span className="agenda-cliente">{v.cliente || 'Cliente sin nombre'}</span>
                  </span></td>
                  <td data-etiqueta="Centro"><span className="valor">{v.centro || '—'}
                    <span className="ps-detalle agenda-zona">{v.poblacion ? `${v.poblacion} · ` : ''}{v.zona ? `Zona ${v.zona}${v.zonaNombre ? ` · ${v.zonaNombre}` : ''}` : 'Sin zona'}</span></span></td>
                  <td data-etiqueta="Equipos" className="num"><span className="valor">{v.equipos ?? '—'}</span></td>
                  <td data-etiqueta="Vence"><span className="valor">{tarde ? <span className="agenda-tarde">{fechaCorta(v.vencimiento)}</span> : fechaCorta(v.vencimiento)}</span></td>
                  <td data-etiqueta="Fecha prevista"><span className="valor">
                    {tarde ? <span className="agenda-tarde">{fechaCorta(v.fecha)} · {textoFueraDePlazo(v)}</span> : fechaCorta(v.fecha)}
                    <span className="ps-detalle agenda-tipo">{TEXTO_TIPO[v.tipo]}</span>
                    {enBorrador && <Link className="pequeno agenda-en-borrador" to={rutaBorrador(enBorrador.borrador_id)}>En borrador: {fechaCorta(enBorrador.fecha_propuesta)}</Link>}
                  </span></td>
                  {acciones && (
                    <td data-etiqueta="Mover">
                      <span className="valor">
                        {!v.movible ? <span className="suave pequeno">Va con la visita anterior</span>
                          : abierta === `${v.plan_id}-${v.fecha}` ? (
                            <MoverVisita cliente={cliente} visita={v} hoy={hoy} acciones={acciones} alTerminar={() => setAbierta(null)} />
                          ) : (
                            <button type="button" className="secundario" aria-label={`Mover ${v.plan_id} a otro día`}
                              onClick={() => setAbierta(`${v.plan_id}-${v.fecha}`)}>Mover a…</button>
                          )}
                      </span>
                    </td>
                  )}
                </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </>
      )}
    </section>
  )
}

/** Mover la próxima visita de un plan a otro día: guarda la fecha programada. Aviso en rojo si queda fuera del margen
 *  (ciclo anclado) o, sin el ciclo en la base, si pasa del vencimiento. */
function MoverVisita({ cliente, visita, hoy, acciones, alTerminar }: { cliente: SupabaseClient; visita: Visita; hoy: string; acciones: Acciones; alTerminar: () => void }) {
  const { mover, borradores } = acciones
  const [fecha, setFecha] = useState(visita.fecha)
  const { guardar, ocupado, error } = useMover(cliente, mover ?? SIN_MOVER)
  const tarde = pasaDelVencimiento(visita, fecha)
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy
  return (
    <span className="mover-visita" role="group" aria-label={`Mover ${visita.plan_id}`}>
      <label>Nueva fecha <input type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} /></label>
      {fecha < hoy && <span className="error pequeno">No puede ser anterior a hoy.</span>}
      {tarde && valida && (
        <span className="error pequeno" role="alert">{visita.margen != null
          ? textoMoverFueraDelMargen(visita, fecha)
          : `Pasa del vencimiento (${fechaCorta(visita.vencimiento!)}): el plan quedará fuera de plazo.`}</span>
      )}
      {borradores ? (
        <AlBorrador borradores={borradores} filas={valida ? paraBorrador([visita], fecha) : []} bloqueado={ocupado || !valida || fecha === visita.fecha} alTerminar={alTerminar}
          otras={<>
            {mover && <button type="button" className="secundario" disabled={ocupado || !valida || fecha === visita.fecha}
              onClick={async () => { if (await guardar([visita], fecha)) alTerminar() }}>{ocupado ? 'Moviendo…' : 'Mover ahora'}</button>}
            <button type="button" className="secundario" disabled={ocupado} onClick={alTerminar}>Cancelar</button>
          </>} />
      ) : (
      <span className="botones">
        <button type="button" disabled={ocupado || !valida || fecha === visita.fecha}
          onClick={async () => { if (await guardar([visita], fecha)) alTerminar() }}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alTerminar}>Cancelar</button>
      </span>
      )}
      {error && <span className="error pequeno" role="alert">{error}</span>}
    </span>
  )
}

/**
 * Diálogo al soltar una visita en otro mes (23/12): plan, centro, fecha actual → fecha nueva (editable) y avisos. Guarda
 * con `useMover`, lo mismo que «Mover a…»: sin confirmar no se mueve nada. Esc, «Cancelar» o pulsar fuera lo cierran.
 */
function DialogoArrastre({ cliente, visita, anio, mes, hoy, acciones, alCerrar }: {
  cliente: SupabaseClient; visita: Visita; anio: number; mes: number; hoy: string; acciones: Acciones; alCerrar: () => void
}) {
  const { mover, borradores } = acciones
  const [fecha, setFecha] = useState(() => fechaPropuesta(visita.fecha, anio, mes, hoy))
  const [situacion, setSituacion] = useState<SituacionPlan | null>(null)
  const { guardar, ocupado, error } = useMover(cliente, mover ?? SIN_MOVER)
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let vivo = true
    leerSituacionPlan(cliente, visita.plan_id)
      .then((s) => { if (vivo) setSituacion(s) })
      .catch((e: Error) => { if (vivo) setSituacion({ trabajos: [], paradas: [], error: e.message }) })
    return () => { vivo = false }
  }, [cliente, visita.plan_id])
  useEffect(() => { campo.current?.focus() }, [])
  const cerrar = () => { if (!ocupado) alCerrar() }
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cerrar() } }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  })
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy
  const avisos = avisosArrastre(situacion, visita.vencimiento, fecha)
  const tarde = valida && pasaDelVencimiento(visita, fecha)
  return (
    <div className="dialogo-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
      <div className="dialogo agenda-dialogo-arrastre" role="dialog" aria-modal="true" aria-labelledby="arrastre-titulo">
        <h2 id="arrastre-titulo">Mover {visita.plan_id} a {NOMBRES_MES[mes].toLowerCase()}</h2>
        <dl className="agenda-arrastre-datos">
          <div><dt>Plan</dt><dd className="mono">{visita.plan_id}{visita.cliente ? ` · ${visita.cliente}` : ''}</dd></div>
          <div><dt>Centro</dt><dd>{visita.centro || '—'}</dd></div>
          <div><dt>Fecha actual</dt><dd>{fechaCorta(visita.fecha)} <span className="suave pequeno">({TEXTO_TIPO[visita.tipo].toLowerCase()})</span></dd></div>
          <div><dt>Vence</dt><dd>{fechaCorta(visita.vencimiento)}</dd></div>
        </dl>
        <label className="campo">Fecha nueva
          <input ref={campo} type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <p className="pequeno">{fechaCorta(visita.fecha)} → <strong>{valida ? fechaCorta(fecha) : '—'}</strong></p>
        {fecha < hoy && <p className="error pequeno">No puede ser anterior a hoy.</p>}
        {situacion === null && <p className="suave pequeno" role="status">Comprobando trabajos y salidas del plan…</p>}
        {(avisos.length > 0 || tarde) && (
          <ul className="agenda-arrastre-avisos" aria-label="Avisos antes de mover">
            {tarde && <li className="error">Pasa del vencimiento ({fechaCorta(visita.vencimiento!)}): el plan quedará fuera de plazo.</li>}
            {avisos.map((a) => <li key={a.clave} className={a.clave === 'confirmada' || a.clave === 'lectura' ? 'error' : undefined}>{a.texto}</li>)}
          </ul>
        )}
        {error && <p className="error pequeno" role="alert">{error}</p>}
        {borradores ? <>
          <p className="suave pequeno">En el borrador, el plan no cambia de fecha hasta que Administración lo autorice.</p>
          <AlBorrador borradores={borradores} filas={valida ? paraBorrador([visita], fecha) : []} bloqueado={ocupado || !valida || fecha === visita.fecha} alTerminar={alCerrar}
            otras={<>
              {mover && <button type="button" className="secundario" disabled={ocupado || !valida || situacion === null || fecha === visita.fecha}
                onClick={async () => { if (await guardar([visita], fecha)) alCerrar() }}>{ocupado ? 'Moviendo…' : 'Mover ahora'}</button>}
              <button type="button" className="secundario" disabled={ocupado} onClick={cerrar}>Cancelar</button>
            </>} />
        </> : (
        <div className="botones">
          <button type="button" disabled={ocupado || !valida || situacion === null || fecha === visita.fecha}
            onClick={async () => { if (await guardar([visita], fecha)) alCerrar() }}>
            {ocupado ? 'Guardando…' : valida ? `Mover al ${fechaCorta(fecha)}` : 'Mover'}
          </button>
          <button type="button" className="secundario" disabled={ocupado} onClick={cerrar}>Cancelar</button>
        </div>
        )}
      </div>
    </div>
  )
}

/**
 * Guarda una o varias visitas en la misma fecha, una a una; para en el primer error. Si ya se movió alguna
 * (P1 de revisión sobre 4ee8e7d), la agenda se recarga, el aviso separa lo movido de lo pendiente y el
 * reintento salta lo ya movido (no se vuelve a mandar con su fecha anterior).
 */
function useMover(cliente: SupabaseClient, mover: Mover) {
  const claves = useRef(new Map<string, ClaveGuardado>())
  const hechas = useRef(new Set<string>())        // plan|fecha ya guardados por este control
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function guardar(visitas: Visita[], fecha: string): Promise<boolean> {
    setOcupado(true); setError(null)
    const movidas = visitas.filter((v) => hechas.current.has(`${v.plan_id}|${fecha}`) || v.programada === fecha).map((v) => v.plan_id)
    const parcial = (fallo: Visita, motivo: string) => {
      const pendientes = visitas.filter((v) => !movidas.includes(v.plan_id)).map((v) => v.plan_id)
      setError(movidas.length === 0 ? `${fallo.plan_id}: ${motivo}`
        : `Movidas: ${movidas.join(', ')}. Sin mover: ${pendientes.join(', ')}. ${fallo.plan_id}: ${motivo} Al volver a pulsar, solo se reintenta lo pendiente.`)
      if (movidas.length > 0) mover.alMover()   // la agenda refleja lo que sí se movió
    }
    try {
      for (const v of visitas) {
        if (movidas.includes(v.plan_id)) continue
        const clave = claves.current.get(v.plan_id) ?? new ClaveGuardado()
        claves.current.set(v.plan_id, clave)
        const r = await moverVisita(cliente, mover.usuarioId, clave.para(JSON.stringify([v.plan_id, fecha, v.programada])), v, fecha)
        if (!r.error) { clave.olvidar(); hechas.current.add(`${v.plan_id}|${fecha}`); movidas.push(v.plan_id); continue }
        if (esCambioAjeno(r)) {
          clave.olvidar()
          parcial(v, 'otra persona ha cambiado su fecha; se ha vuelto a cargar, revisa y vuelve a moverla')
          mover.alMover()
          return false
        }
        if (esRechazoDefinitivo(r)) clave.olvidar()
        parcial(v, textoError(r))
        return false
      }
      mover.alMover()
      return true
    } finally {
      setOcupado(false)
    }
  }
  return { guardar, ocupado, error }
}

/** Sugerencias para juntar salidas de una zona en meses seguidos: administración decide; nada se mueve solo. */
function Sugerencias({ cliente, agenda, hoy, acciones }: { cliente: SupabaseClient; agenda: ReturnType<typeof construirAgenda>; hoy: string; acciones: Acciones }) {
  const lista = useMemo(() => sugerencias(agenda, hoy), [agenda, hoy])
  const [ignoradas, setIgnoradas] = useState<Set<string>>(new Set())
  const [todas, setTodas] = useState(false)
  const visibles = lista.filter((s) => !ignoradas.has(claveSugerencia(s)))
  if (visibles.length === 0) return null
  // Maqueta: la sugerencia, a la vista, en una franja azul con su acción principal. Si hay muchas, las 3 primeras y «Ver todas».
  const MAX = 3
  const enPantalla = todas ? visibles : visibles.slice(0, MAX)
  return (
    <section className="agenda-sugerencias" aria-labelledby="agenda-sugerencias-titulo">
      <p className="agenda-sugerencias-titulo" id="agenda-sugerencias-titulo">
        <strong>Sugerencias para juntar salidas por zona ({visibles.length})</strong>{' '}
        <span className="suave pequeno">Solo la próxima visita de cada plan se puede mover. {acciones.borradores ? 'Van a un borrador: nada se mueve sin autorizarlo.' : 'Nada se mueve sin pulsar «Mover».'}</span>
      </p>
      <ul className="lista-sugerencias" aria-label="Sugerencias por zona">
        {enPantalla.map((s) => (
          <FilaSugerencia key={claveSugerencia(s)} cliente={cliente} s={s} acciones={acciones}
            alIgnorar={() => setIgnoradas((x) => new Set(x).add(claveSugerencia(s)))} />
        ))}
      </ul>
      {visibles.length > MAX && (
        <button type="button" className="enlace agenda-sugerencias-todas" onClick={() => setTodas((x) => !x)} aria-expanded={todas}>
          {todas ? 'Ver solo las 3 primeras' : `Ver las ${visibles.length} sugerencias`}
        </button>
      )}
    </section>
  )
}

// Sin la lista de planes: tras un guardado parcial la sugerencia se recalcula con lo pendiente y conserva su aviso.
const claveSugerencia = (s: Sugerencia) => `${s.zona}|${s.desde}|${s.a}`

function FilaSugerencia({ cliente, s, acciones, alIgnorar }: { cliente: SupabaseClient; s: Sugerencia; acciones: Acciones; alIgnorar: () => void }) {
  const { mover, borradores } = acciones
  const { guardar, ocupado, error } = useMover(cliente, mover ?? SIN_MOVER)
  const [abierta, setAbierta] = useState(false)
  const tarde = s.visitas.filter((v) => pasaDelVencimiento(v, s.fecha))
  const n = s.visitas.length
  return (
    <li className="agenda-sugerencia">
      <p className="agenda-sugerencia-texto">
        <strong>Zona {s.zona}{s.zonaNombre ? ` · ${s.zonaNombre}` : ''}:</strong>{' '}
        mover {n} {n === 1 ? 'visita' : 'visitas'} de {NOMBRES_MES[s.desde].toLowerCase()} a {NOMBRES_MES[s.a].toLowerCase()} (allí ya hay {s.enDestino}),
        el {fechaCorta(s.fecha)}. Planes: {s.visitas.map((v) => v.plan_id).join(', ')}.
      </p>
      {tarde.length > 0 && (
        <p className="error pequeno" role="alert">{tarde.some((v) => v.margen != null) ? 'Fuera del margen' : 'Pasa del vencimiento'}: {tarde.map((v) => `${v.plan_id} (${fechaCorta(v.vencimiento!)})`).join(', ')}.</p>
      )}
      {borradores && abierta ? (
        <AlBorrador borradores={borradores} filas={paraBorrador(s.visitas, s.fecha, `Zona ${s.zona}: en ${NOMBRES_MES[s.a].toLowerCase()} ya hay ${s.enDestino} ${s.enDestino === 1 ? 'visita' : 'visitas'} de la zona; se junta con ${s.enDestino === 1 ? 'ella' : 'ellas'} el ${fechaCorta(s.fecha)}.`)}
          bloqueado={ocupado} alTerminar={alIgnorar} otras={<>
            {mover && <button type="button" className="secundario" disabled={ocupado} onClick={() => void guardar(s.visitas, s.fecha)}>{ocupado ? 'Moviendo…' : 'Mover ahora'}</button>}
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setAbierta(false)}>Cancelar</button>
          </>} />
      ) : (
      <span className="botones">
        {borradores ? <button type="button" className="secundario agenda-mover" onClick={() => setAbierta(true)}>Al borrador…</button>
          : <button type="button" className="secundario agenda-mover" disabled={ocupado} onClick={() => void guardar(s.visitas, s.fecha)}>{ocupado ? 'Moviendo…' : 'Mover'}</button>}
        <button type="button" className="enlace" disabled={ocupado} onClick={alIgnorar}>Descartar</button>
      </span>
      )}
      {error && <p className="error pequeno" role="alert">{error}</p>}
    </li>
  )
}
