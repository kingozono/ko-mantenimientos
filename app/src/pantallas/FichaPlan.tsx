import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AvisoConflictos } from '../componentes/AvisoConflictos'
import { AvisosPlan } from '../componentes/AvisosPlan'
import { TecnicoHabitual } from '../componentes/Tecnicos'
import { textoModalidadSat } from '../lib/modalidadSat'
import { esOficina, haceDeTecnico, type Perfil } from '../lib/sesion'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { ServicioHistorico } from '../componentes/ServicioHistorico'
import { CicloPlan } from '../componentes/CicloPlan'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { claseEstado, fechaCorta } from '../lib/vencimientos'
import { admiteRecepcionAmpliada } from '../lib/recogida'
import { enlaceTelefono } from '../lib/ruta'
import { cargarFicha, ES_CAMBIO_EQUIPO, fechaHora, nombreEvento, textoCambioEquipo, situacionFisica, titularVencimiento, type Ficha } from '../lib/ficha'

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'no' } | { tipo: 'ok'; ficha: Ficha }

const TEXTO_DETALLE: Record<string, string> = {
  IDENTIFICADOS: 'Equipos identificados', CANTIDAD: 'Por cantidad', MIXTO: 'Mixto', SIN_CANTIDAD: 'Sin cantidad',
}

export function FichaPlan({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const campo = haceDeTecnico(perfil.rol)
  // La oficina recibe equipos en el taller (decisión 07/12/2026, #238), sin el resto del trabajo de campo.
  const [recepcion, setRecepcion] = useState<{ usuario: string; disponible: boolean } | null>(null)
  const soloRecibe = perfil.rol === 'oficina' && recepcion?.usuario === perfil.id && recepcion.disponible
  useEffect(() => {
    if (perfil.rol !== 'oficina') return
    let vivo = true
    admiteRecepcionAmpliada(cliente).then((disponible) => {
      if (vivo) setRecepcion({ usuario: perfil.id, disponible })
    })
    return () => { vivo = false }
  }, [cliente, perfil.id, perfil.rol])
  const oficina = esOficina(perfil.rol)
  const admin = perfil.rol === 'administracion'
  const { planId = '' } = useParams()
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })

  const leer = useCallback(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    cargarFicha(cliente, planId)
      .then((ficha) => vivo && setCarga(ficha ? { tipo: 'ok', ficha } : { tipo: 'no' }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    return () => { vivo = false }
  }, [cliente, planId])
  useEffect(leer, [leer])

  if (carga.tipo === 'cargando') return <p className="suave">Cargando…</p>
  if (carga.tipo === 'error') return <p className="error" role="alert">No se ha podido leer el plan: {carga.mensaje}</p>
  if (carga.tipo === 'no') return <section><h1>Plan {planId}</h1><p>No existe o no tienes permiso para verlo.</p></section>

  const { plan, venc, trabajos, equipos, servicios, eventos, conflictos, equiposMovidos, autoresMovidos, comentarioAdministracion } = carga.ficha
  const c = plan.centros
  // 21/12 (administración): el nombre del cliente lleva a su ficha y el del centro a la suya (también si están de baja).
  const nombreCliente = c?.clientes?.nombre ?? '—'
  const clienteId = c?.cliente_id
  const direccion = [c?.direccion, [c?.codigo_postal, c?.poblacion].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  return (
    <section className="ficha">
      <p className="suave"><Link to="/vencimientos">← Vencimientos</Link></p>
      <TituloSeccion etiqueta="Ficha del plan"
        titulo={<><span className="mono">{plan.id}</span> · {clienteId != null && c?.clientes
          ? <Link className="enlace-ficha" to={`/datos/clientes/${encodeURIComponent(String(clienteId))}`}>{nombreCliente}</Link> : nombreCliente}</>}
        sub={<>
          {c?.id != null && <Link className="enlace-ficha" to={`/datos/centros/${encodeURIComponent(String(c.id))}`}>{c.nombre || 'Centro sin nombre'}</Link>}
          {c?.id == null && c?.nombre}
          {(c?.id != null || c?.nombre) && direccion ? ' · ' : ''}
          {direccion || (c?.id != null || c?.nombre ? '' : 'Sin dirección')}
        </>} />
      {/* PC-J: nuevo trabajo con este plan ya elegido (Administración y Oficina). */}
      {oficina && <p><Link className="boton" to={`/trabajos/nuevo?plan=${encodeURIComponent(plan.id)}`}>Nuevo trabajo</Link></p>}

      <ContactoCentro telefono={c?.telefono ?? null} movil={c?.telefono_movil ?? null} contacto={c?.contacto ?? null} />
      {c?.ubicacion_equipos && <p className="ubicacion-equipos"><strong>Dónde están los equipos:</strong> {c.ubicacion_equipos}</p>}
      {c?.horario && <p className="horario-centro"><strong>Horario:</strong> {c.horario}</p>}
      {c?.comentario_tecnico && <p className="comentario-centro"><strong>Comentario para el técnico:</strong> {c.comentario_tecnico}</p>}
      {oficina && comentarioAdministracion && (
        <p className="comentario-centro"><strong>Comentario para administración:</strong> {comentarioAdministracion}</p>
      )}
      {admin && (
        <p><Link className="boton secundario" to={`/datos/planes/${encodeURIComponent(plan.id)}`}>Editar plan</Link></p>
      )}
      <AvisoConflictos conflictos={conflictos} cliente={cliente} alResolver={leer} />
      <AvisosPlan cliente={cliente} perfil={perfil} planId={plan.id} alCambiar={leer} />
      {oficina && <TecnicoHabitual cliente={cliente} perfil={perfil} planId={plan.id} />}

      <div className="resumen-plan">
        <div className="bloque">
          <h2>Vencimiento</h2>
          <p className="titular">
            <span className={`estado ${claseEstado(venc?.estado ?? '—')}`}>{titularVencimiento(venc, plan.situacion, plan.fecha_programada)}</span>
            {venc?.prioridad && <span className={`prioridad p${venc.prioridad.slice(1)}`}>{venc.prioridad}</span>}
            {(venc?.reclama ?? plan.reclama) && <span className="reclama">Reclama</span>}
          </p>
          {oficina && <CicloPlan cliente={cliente} perfil={perfil} planId={plan.id} vencimiento={venc?.vencimiento ?? null} alDecidir={leer} />}
          <ul className="datos">
            <li>Último servicio vigente: {fechaCorta(venc?.ultimo_servicio_vigente ?? null)}</li>
            <li>Periodicidad: {venc?.periodicidad_aplicada ? `${venc.periodicidad_aplicada} meses` : '—'}
              {venc?.periodicidad_origen ? ` (${venc.periodicidad_origen.toLowerCase()})` : ''} · {plan.nivel_periodicidad.toLowerCase()}</li>
            {plan.fecha_programada && <li>Visita: {fechaCorta(plan.fecha_programada)}</li>}
            <li>Situación del cliente: {plan.situacion}</li>
          </ul>
        </div>
        <div className="bloque">
          <h2>Equipos ahora</h2>
          <ul className="situacion-fisica">
            {situacionFisica(trabajos, equipos).map((f) => <li key={f}>{f}</li>)}
          </ul>
          <ul className="datos suave">
            <li>{TEXTO_DETALLE[plan.nivel_detalle] ?? plan.nivel_detalle}
              {plan.cantidad_prevista != null ? ` · ${plan.cantidad_prevista} previstos` : ''}
              {plan.descripcion_equipos ? ` · ${plan.descripcion_equipos}` : ''}</li>
            <li>Mantenimiento en {plan.donde_se_hace === 'CENTRO' ? 'el centro del cliente' : 'taller'}</li>
            {plan.modalidad_sat !== undefined && <li>Tipo de SAT: {textoModalidadSat(plan.modalidad_sat)}</li>}
          </ul>
        </div>
      </div>

      {trabajos.length > 0 && (
        <>
          <h2>Trabajos</h2>
          <table className="lista">
            <thead><tr><th>Trabajo</th><th>Tipo</th><th>Estado</th><th className="num">Alcance</th><th className="num">Terminados</th><th className="num">Pend. entrega</th><th className="num">Entregados</th>{(campo || soloRecibe) && <th><span className="solo-lector">Registrar</span></th>}{oficina && <th><span className="solo-lector">Cerrar</span></th>}</tr></thead>
            <tbody>
              {trabajos.map((t) => (
                <tr key={t.trabajo_id}>
                  <td data-etiqueta="Trabajo"><span className="valor mono">{t.trabajo_id}</span></td>
                  <td data-etiqueta="Tipo"><span className="valor">{t.tipo}</span></td>
                  <td data-etiqueta="Estado"><span className="valor">{t.estado}</span></td>
                  <td data-etiqueta="Alcance" className="num"><span className="valor">{t.alcance_vigente ?? 'sin cantidad'}</span></td>
                  <td data-etiqueta="Terminados" className="num"><span className="valor">{t.terminados}</span></td>
                  <td data-etiqueta="Pend. entrega" className="num"><span className="valor">{t.pendientes_entrega}</span></td>
                  <td data-etiqueta="Entregados" className="num"><span className="valor">{t.entregados}</span></td>
                  {soloRecibe && (
                    <td className="acciones-trabajo">
                      {t.estado === 'ABIERTO' && (
                        <span className="botones">
                          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/recogida`}>Dar entrada en el taller…</Link>
                        </span>
                      )}
                    </td>
                  )}
                  {campo && (
                    <td className="acciones-trabajo">
                      {/* Administración hace también el trabajo de campo (lo mismo que el técnico desde su ruta). */}
                      {t.estado === 'ABIERTO' && (
                        <span className="botones">
                          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/recogida`}>Recogida</Link>
                          <Link className="boton secundario" to="/taller">Taller</Link>
                          <Link className="boton secundario" to={`/trabajos/${t.trabajo_id}/entrega`}>Entrega y resultado</Link>
                        </span>
                      )}
                    </td>
                  )}
                  {oficina && (
                    <td className="acciones-trabajo">
                      <CerrarTrabajo cliente={cliente} usuarioId={perfil.id} trabajo={t} alCerrar={() => { leer() }} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2>Historial de servicios</h2>
      {servicios.length === 0 ? <p className="suave">Sin servicios.</p> : (
        <ul className="historial">
          {servicios.map((s) => (
            <li key={s.id} className={s.anulado ? 'anulado' : undefined}>
              <span className="mono">{fechaCorta(s.fecha)}</span> · {s.tipo} · {s.resultado}
              <span className="suave"> · {s.origen.toLowerCase()}{s.trabajo_id ? ` · trabajo ${s.trabajo_id}` : ''}</span>
              {s.anulado && <span className="etiqueta">Anulado</span>}
              {s.revisar && <span className="etiqueta">Revisar</span>}
              {s.notas && <div className="suave pequeno">{s.notas}</div>}
              {admin && !s.anulado && (
                <ServicioHistorico cliente={cliente} usuarioId={perfil.id} planId={plan.id} servicio={s} alGuardar={leer} />
              )}
            </li>
          ))}
        </ul>
      )}
      {admin && <ServicioHistorico cliente={cliente} usuarioId={perfil.id} planId={plan.id} alGuardar={leer} />}

      <h2>Eventos</h2>
      {eventos.length === 0 ? <p className="suave">Sin eventos.</p> : (
        <ul className="historial">
          {eventos.map((e) => (
            <li key={e.id}>
              <span className="mono">{fechaHora(e.ocurrido_en)}</span> · {nombreEvento(e.tipo)}
              <span className="suave"> · {e.origen === 'MOVIL' ? 'móvil' : e.origen.toLowerCase()}</span>
              {ES_CAMBIO_EQUIPO(e.tipo) && <div className="suave pequeno">{textoCambioEquipo(e, equiposMovidos, autoresMovidos)}</div>}
              {e.tipo === 'servicio_historico_guardar' && (
                <div className="suave pequeno">
                  {e.datos.fecha_anterior ? `${fechaCorta(String(e.datos.fecha_anterior))} → ` : ''}
                  {fechaCorta(String(e.datos.fecha_nueva))} · {String(e.datos.motivo)}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Teléfono, móvil (#170) y contacto del centro, con enlace para llamar. */
function ContactoCentro({ telefono, movil, contacto }: { telefono: string | null; movil: string | null; contacto: string | null }) {
  const partes = [
    telefono && { texto: `Tel. ${telefono}`, a: enlaceTelefono(telefono) },
    movil && { texto: `Móvil ${movil}`, a: enlaceTelefono(movil) },
  ].filter(Boolean) as { texto: string; a: string | null }[]
  if (!partes.length && !contacto) return null
  return (
    <p className="contacto-centro">
      {partes.map((p, i) => <span key={p.texto}>{i > 0 && ' · '}{p.a ? <a href={p.a}>{p.texto}</a> : p.texto}</span>)}
      {contacto && <span>{partes.length ? ' · ' : ''}Contacto: {contacto}</span>}
    </p>
  )
}
