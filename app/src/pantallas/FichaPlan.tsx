// Ficha del plan (#25). Diseño nuevo del 23/12/2026: arriba, el vencimiento, dónde están los equipos y qué toca ahora; debajo, los
// trabajos, los avisos y los historiales, con el contacto y los datos del plan a la derecha. Repositorio público: sin datos.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AvisoConflictos } from '../componentes/AvisoConflictos'
import { AvisosPlan } from '../componentes/AvisosPlan'
import { CabeceraFicha, DatoFicha, FichaV2, FilaFicha, TarjetaFicha } from '../componentes/ficha/PiezasFicha'
import { CronologiaPlan, ServiciosPlan } from '../componentes/plan/HistorialPlan'
import { AhoraPlan, TrabajosPlan } from '../componentes/plan/TrabajosPlan'
import { TecnicoHabitual } from '../componentes/Tecnicos'
import { textoTipoServicio, useTiposServicio } from '../lib/tiposServicio'
import { esOficina, haceDeTecnico, type Perfil } from '../lib/sesion'
import { CicloPlan } from '../componentes/CicloPlan'
import { claseEstado, fechaCorta } from '../lib/vencimientos'
import { admiteRecepcionAmpliada } from '../lib/recogida'
import { enlaceTelefono } from '../lib/ruta'
import { trabajoDelPlan, useRecogidasDelPlan } from '../lib/pasoPlan'
import { useCatalogoTipos } from '../lib/tiposTrabajo'
import { cargarFicha, situacionFisica, titularVencimiento, type Ficha } from '../lib/ficha'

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
  const catalogo = useCatalogoTipos(cliente)
  const tiposServicio = useTiposServicio(cliente)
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

  // Los trabajos abiertos con sus equipos y, si los hay aún en el cliente, sus recogidas previstas (la misma lógica que Trabajos).
  const abiertos = useMemo(() => (carga.tipo === 'ok'
    ? carga.ficha.trabajos.filter((t) => t.estado === 'ABIERTO').map((t) => trabajoDelPlan(t, carga.ficha.equipos)) : []), [carga])
  const { lectura: recogidas, aperturas } = useRecogidasDelPlan(cliente, abiertos, 0)

  const volver = <Link to="/vencimientos">← Vencimientos</Link>
  if (carga.tipo === 'cargando') return <FichaV2><p className="fv-volver">{volver}</p><p className="suave">Cargando…</p></FichaV2>
  if (carga.tipo === 'error') return <FichaV2><p className="fv-volver">{volver}</p><FilaFicha tono="error" rol="alert">No se ha podido leer el plan: {carga.mensaje}</FilaFicha></FichaV2>
  if (carga.tipo === 'no') return <FichaV2><p className="fv-volver">{volver}</p><h1>Plan {planId}</h1><p>No existe o no tienes permiso para verlo.</p></FichaV2>

  const { plan, venc, trabajos, equipos, servicios, eventos, conflictos, equiposMovidos, autoresMovidos, comentarioAdministracion } = carga.ficha
  const c = plan.centros
  // 21/12 (administración): el nombre del cliente lleva a su ficha y el del centro a la suya (también si están de baja).
  const nombreCliente = c?.clientes?.nombre ?? '—'
  const clienteId = c?.cliente_id
  const direccion = [c?.direccion, [c?.codigo_postal, c?.poblacion].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  return (
    <FichaV2>
      <CabeceraFicha volver={volver} etiqueta="Ficha del plan" titulo={plan.id}
        insignias={<>
          <span className={`estado ${claseEstado(venc?.estado ?? '—')}`}>{titularVencimiento(venc, plan.situacion, plan.fecha_programada)}</span>
          {venc?.prioridad && <span className={`prioridad p${venc.prioridad.slice(1)}`}>{venc.prioridad}</span>}
          {(venc?.reclama ?? plan.reclama) && <span className="reclama">Reclama</span>}
        </>}
        principal={clienteId != null && c?.clientes
          ? <Link className="enlace-ficha" to={`/datos/clientes/${encodeURIComponent(String(clienteId))}`}>{nombreCliente}</Link> : nombreCliente}
        secundaria={<>
          {c?.id != null && <Link className="enlace-ficha" to={`/datos/centros/${encodeURIComponent(String(c.id))}`}>{c.nombre || 'Centro sin nombre'}</Link>}
          {c?.id == null && c?.nombre}
          {(c?.id != null || c?.nombre) && direccion ? ' · ' : ''}
          {direccion || (c?.id != null || c?.nombre ? '' : 'Sin dirección')}
        </>}
        accion={oficina ? <AhoraPlan cliente={cliente} perfil={perfil} planId={plan.id} abiertos={abiertos} catalogo={catalogo}
          recogidas={recogidas} aperturas={aperturas} alHacer={leer} /> : undefined}
        datos={<>
          <DatoFicha etiqueta="Vence" valor={venc?.vencimiento ? fechaCorta(venc.vencimiento) : '—'}>{venc?.vencimiento ? textoDias(venc.dias) : 'Sin fecha de vencimiento'}</DatoFicha>
          <DatoFicha etiqueta="Equipos ahora" valor={<ul className="fp-equipos">{situacionFisica(trabajos, equipos).map((f) => <li key={f}>{f}</li>)}</ul>} largo />
          {plan.modalidad_sat !== undefined && (
            <DatoFicha etiqueta="Tipo de SAT" valor={textoTipoServicio(tiposServicio, plan.modalidad_sat)} largo>Mantenimiento en {plan.donde_se_hace === 'CENTRO' ? 'el centro del cliente' : 'taller'}</DatoFicha>
          )}
          <DatoFicha etiqueta="Periodicidad" valor={venc?.periodicidad_aplicada ? `${venc.periodicidad_aplicada} meses` : '—'}>
            {venc?.periodicidad_origen ? `Del ${venc.periodicidad_origen.toLowerCase()} · ` : ''}{plan.nivel_periodicidad.toLowerCase()}
          </DatoFicha>
        </>} />

      <AvisoConflictos conflictos={conflictos} cliente={cliente} alResolver={leer} />

      <div className="fv-columnas fp-columnas">
        <div className="fv-columna">
          <TrabajosPlan planId={plan.id} trabajos={trabajos} catalogo={catalogo} campo={campo} recibe={soloRecibe} oficina={oficina} />
          <AvisosPlan cliente={cliente} perfil={perfil} planId={plan.id} alCambiar={leer} />
          <ServiciosPlan servicios={servicios} catalogo={catalogo} cliente={cliente} usuarioId={perfil.id} planId={plan.id} admin={admin} alGuardar={leer} />
        </div>

        <div className="fv-columna fv-lado">
          <TarjetaFicha titulo="Vencimiento">
            {oficina && <CicloPlan cliente={cliente} perfil={perfil} planId={plan.id} vencimiento={venc?.vencimiento ?? null} alDecidir={leer} />}
            <ul className="datos">
              <li>Último servicio vigente: <strong>{fechaCorta(venc?.ultimo_servicio_vigente ?? null)}</strong></li>
              {plan.fecha_programada && <li>Visita: <strong>{fechaCorta(plan.fecha_programada)}</strong></li>}
              <li>Situación del cliente: <strong>{plan.situacion}</strong></li>
            </ul>
          </TarjetaFicha>
          <TarjetaFicha titulo="Equipos del plan">
            <ul className="datos">
              <li>{TEXTO_DETALLE[plan.nivel_detalle] ?? plan.nivel_detalle}
                {plan.cantidad_prevista != null ? ` · ${plan.cantidad_prevista} previstos` : ''}
                {plan.descripcion_equipos ? ` · ${plan.descripcion_equipos}` : ''}</li>
              {plan.modalidad_sat === undefined && <li>Mantenimiento en {plan.donde_se_hace === 'CENTRO' ? 'el centro del cliente' : 'taller'}</li>}
              {c?.ubicacion_equipos && <li className="ubicacion-equipos"><strong>Dónde están los equipos:</strong> <span>{c.ubicacion_equipos}</span></li>}
            </ul>
          </TarjetaFicha>
          <TarjetaFicha titulo="Contacto y visita">
            <ContactoCentro telefono={c?.telefono ?? null} movil={c?.telefono_movil ?? null} contacto={c?.contacto ?? null} />
            {c?.horario && <p className="horario-centro"><strong>Horario:</strong> <span>{c.horario}</span></p>}
            {c?.comentario_tecnico && <p className="comentario-centro"><strong>Comentario para el técnico:</strong> <span>{c.comentario_tecnico}</span></p>}
            {oficina && comentarioAdministracion && (
              <p className="comentario-centro"><strong>Comentario para administración:</strong> <span>{comentarioAdministracion}</span></p>
            )}
            {!c?.telefono && !c?.telefono_movil && !c?.contacto && !c?.horario && !c?.comentario_tecnico && !(oficina && comentarioAdministracion)
              && <p className="suave">Sin contacto ni horario anotados.</p>}
          </TarjetaFicha>
          {oficina && <TecnicoHabitual cliente={cliente} perfil={perfil} planId={plan.id} />}
          {admin && <Link className="boton secundario" to={`/datos/planes/${encodeURIComponent(plan.id)}`}>Editar plan</Link>}
        </div>

        <CronologiaPlan eventos={eventos} equipos={equiposMovidos} autores={autoresMovidos} />
      </div>
    </FichaV2>
  )
}

const textoDias = (d: number | null) => (d == null ? '' : d < 0 ? `Venció hace ${-d} ${d === -1 ? 'día' : 'días'}` : d === 0 ? 'Vence hoy' : `Quedan ${d} ${d === 1 ? 'día' : 'días'}`)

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
