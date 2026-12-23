// Baja de un equipo con motivo, desde su ficha (petición de administración del 21/12/2026).
// · Oficina y Administración: «Dar de baja» → motivo (del catálogo), nota (obligatoria con «Otro») y confirmación con
//   los planes de los que sale. Si tiene trabajo pendiente, se dice cuál y no se deja (la regla es de la base).
// · Equipo de baja: «De baja: motivo, fecha y quién». Administración puede «Volver a dar de alta», con motivo.
// · Sin la migración en la base, no sale nada (AUD-06): la ficha queda como estaba.
// Llamada directa con clave de operación (no va por la cola: fn_movil_enviar no conoce esta operación). Sin datos reales.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BotonPeligro } from './ui/BotonPeligro'
import { Insignia } from './ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { fechaCorta } from '../lib/vencimientos'
import { hoyEnEspana } from '../lib/fechas'
import {
  comprobarBaja, darDeAltaDeNuevo, darDeBaja, leerBajaEquipo, leerMotivosBaja,
  type BajaDelEquipo, type Comprobacion, type MotivoBaja,
} from '../lib/bajaEquipos'

const SITUACION: Record<string, string> = {
  EN_CLIENTE: 'en el cliente', RECOGIDO: 'recogido', EN_TALLER: 'en el taller', PARCIAL: 'a medias', TERMINADO: 'terminado, sin entregar',
}

export type EstadoBaja = { motivos: MotivoBaja[]; baja: BajaDelEquipo } | null
/** null mientras carga o si la base aún no tiene la baja con motivo (no se enseña nada); `error` si la lectura falló. */
export type LecturaBaja = { estado: EstadoBaja; error: string | null }

/**
 * Motivos y datos de la baja del equipo. AUD-06: solo la falta de la migración (tabla, columna o función que no existe)
 * esconde el módulo; cualquier otro fallo de lectura se devuelve en `error` para decirlo y poder reintentar.
 */
export function useBajaEquipo(cliente: SupabaseClient, equipoId: number, intento: number): LecturaBaja {
  const [lectura, setLectura] = useState<LecturaBaja>({ estado: null, error: null })
  useEffect(() => {
    let vivo = true
    Promise.all([leerMotivosBaja(cliente), leerBajaEquipo(cliente, equipoId)])
      .then(([motivos, baja]) => { if (vivo) setLectura({ estado: motivos && motivos.length > 0 && baja ? { motivos, baja } : null, error: null }) })
      .catch((e: Error) => { if (vivo) setLectura({ estado: null, error: e.message }) })
    return () => { vivo = false }
  }, [cliente, equipoId, intento])
  return lectura
}

const nombreMotivo = (motivos: MotivoBaja[], codigo: string | null) => (codigo ? motivos.find((m) => m.codigo === codigo)?.nombre ?? codigo : null)

/** Formulario de la baja (también para poner el motivo a una baja anterior que no lo tiene). */
export function FormularioBaja({ cliente, usuarioId, equipoId, motivos, completar, alTerminar, alCancelar }: {
  cliente: SupabaseClient; usuarioId: string; equipoId: number; motivos: MotivoBaja[]
  /** El equipo ya está inactivo sin motivo: solo se anota el motivo (y sale de los planes que le queden). */
  completar: boolean
  alTerminar: (texto: string) => void; alCancelar: () => void
}) {
  const [previa, setPrevia] = useState<Comprobacion | 'cargando' | { error: string }>('cargando')
  const [motivo, setMotivo] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)
  const clave = useRef(new ClaveGuardado())

  useEffect(() => {
    let vivo = true
    setPrevia('cargando')
    comprobarBaja(cliente, equipoId)
      .then((c) => { if (vivo) setPrevia(c ?? { error: 'La base de datos aún no permite dar de baja con motivo.' }) })
      .catch((e: Error) => { if (vivo) setPrevia({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, equipoId, intento])

  const elegido = motivos.find((m) => m.codigo === motivo) ?? null
  const faltaNota = !!elegido?.exige_nota && nota.trim() === ''
  const lista = previa !== 'cargando' && !('error' in previa) ? previa : null
  const bloqueado = !!lista && lista.bloqueos.length > 0

  async function confirmar() {
    if (!elegido) { setError('Elige el motivo de la baja.'); return }
    if (faltaNota) { setError(`Con el motivo «${elegido.nombre}» hay que escribir una nota.`); return }
    setOcupado(true); setError(null)
    const n = nota.trim() || null
    const r = await darDeBaja(cliente, usuarioId, clave.current.para(JSON.stringify([equipoId, elegido.codigo, n])), equipoId, elegido.codigo, n)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      alTerminar(completar ? 'Motivo de la baja anotado.' : 'Equipo dado de baja.')
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <section className="ficha-equipo-bloque baja-equipo-formulario" aria-label={completar ? 'Motivo de la baja' : 'Dar de baja el equipo'}>
      <h2>{completar ? 'Indicar el motivo de la baja' : 'Dar de baja el equipo'}</h2>
      {previa === 'cargando' ? <p className="suave">Comprobando sus planes y sus trabajos…</p>
        : 'error' in previa ? (
          <p className="error" role="alert">No se ha podido comprobar si se puede dar de baja: {previa.error}
            {' '}<button type="button" className="secundario" onClick={() => setIntento((i) => i + 1)}>Volver a intentarlo</button></p>
        ) : bloqueado ? (
          <div className="baja-equipo-bloqueo" role="alert">
            <p><strong>No se puede dar de baja todavía.</strong></p>
            <ul>
              {previa.bloqueos.map((b) => (
                <li key={b.trabajo_id}>
                  {b.codigo_tipo === 'DES'
                    ? <>Sigue instalado según la desinstalación <Link to={`/trabajos/${b.trabajo_id}`}>{codigoTrabajo(b.trabajo_id)}</Link>: termínala (lo da de baja) y después indica aquí el motivo.</>
                    : <>Tiene trabajo pendiente en <Link to={`/trabajos/${b.trabajo_id}`}>{codigoTrabajo(b.trabajo_id)}</Link> ({SITUACION[b.situacion] ?? b.situacion}): ciérralo o entrégalo antes.</>}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <fieldset className="baja-equipo-motivos">
              <legend>Motivo</legend>
              {motivos.map((m) => (
                <label key={m.codigo} className={`baja-equipo-motivo${motivo === m.codigo ? ' elegido' : ''}`}>
                  <input type="radio" name="motivo-baja" value={m.codigo} checked={motivo === m.codigo} disabled={ocupado}
                    onChange={() => { setMotivo(m.codigo); setError(null) }} />
                  <span>{m.nombre}{m.exige_nota ? <span className="suave pequeno"> · con nota</span> : null}</span>
                </label>
              ))}
            </fieldset>
            <label className="campo baja-equipo-nota">Nota{elegido?.exige_nota ? ' (obligatoria)' : ' (opcional)'}
              <textarea rows={2} value={nota} disabled={ocupado} onChange={(e) => setNota(e.target.value)}
                placeholder={elegido?.exige_nota ? 'Explica el motivo' : 'Por ejemplo, de qué desinstalación viene'} />
            </label>
            <div className="baja-equipo-planes" role="note">
              {previa.planes.length === 0 ? <p>No está en ningún plan.</p> : (
                <>
                  <p><strong>{previa.planes.length === 1 ? 'Sale de este plan:' : `Sale de estos ${previa.planes.length} planes:`}</strong></p>
                  <ul>{previa.planes.map((p) => <li key={p.plan_id}><Link className="mono" to={`/planes/${p.plan_id}`}>{p.plan_id}</Link></li>)}</ul>
                </>
              )}
              <p className="suave pequeno">Fecha de la baja: {fechaCorta(hoyEnEspana())}. Solo administración puede deshacerla, y no lo vuelve a meter en los planes.</p>
            </div>
          </>
        )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="baja-equipo-botones">
        {!bloqueado && lista && (
          <BotonPeligro confirma disabled={ocupado || !elegido || faltaNota} onClick={() => void confirmar()}>
            {ocupado ? 'Guardando…' : completar ? 'Guardar el motivo' : 'Confirmar la baja'}
          </BotonPeligro>
        )}
        <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>{bloqueado ? 'Cerrar' : 'Cancelar'}</button>
      </div>
    </section>
  )
}

/** Equipo de baja: motivo, fecha y quién. Administración puede volver a darlo de alta (con motivo). */
export function EstadoDeBaja({ cliente, usuarioId, equipoId, estado, admin, oficina, alCambiar }: {
  cliente: SupabaseClient; usuarioId: string; equipoId: number; estado: NonNullable<EstadoBaja>; admin: boolean; oficina: boolean
  alCambiar: (texto: string) => void
}) {
  const { baja, motivos } = estado
  const [modo, setModo] = useState<'ver' | 'motivo' | 'alta'>('ver')
  const [motivoAlta, setMotivoAlta] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const cerrar = useCallback(() => { setModo('ver'); setError(null) }, [])

  if (modo === 'motivo') {
    return <FormularioBaja cliente={cliente} usuarioId={usuarioId} equipoId={equipoId} motivos={motivos} completar
      alTerminar={(t) => { cerrar(); alCambiar(t) }} alCancelar={cerrar} />
  }

  async function volverAlAlta() {
    const m = motivoAlta.trim()
    if (!m) { setError('Explica por qué se vuelve a dar de alta.'); return }
    setOcupado(true); setError(null)
    const r = await darDeAltaDeNuevo(cliente, usuarioId, clave.current.para(JSON.stringify([equipoId, m])), equipoId, m)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); cerrar(); alCambiar('Equipo dado de alta de nuevo. Si tiene que volver a un plan, añádelo desde el plan.'); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  const motivo = nombreMotivo(motivos, baja.baja_motivo)
  return (
    <section className="ficha-equipo-bloque baja-equipo-estado" aria-label="Baja del equipo">
      <p className="ficha-equipo-rotulo">Baja</p>
      <p className="baja-equipo-linea">
        <Insignia tono="aviso">De baja</Insignia>{' '}
        <strong>{motivo ?? 'Sin motivo registrado'}</strong>
        {baja.baja_en ? <span className="suave"> · desde el {fechaCorta(hoyEnEspana(new Date(baja.baja_en)))}</span> : null}
        {motivo ? <span className="suave"> · {baja.baja_por ? `por ${baja.baja_por}` : 'sin autor registrado'}</span> : null}
      </p>
      {baja.baja_nota && <p className="baja-equipo-nota-texto">{baja.baja_nota}</p>}
      {!motivo && <p className="suave pequeno">Lo dio de baja una desinstalación o la baja simple de Datos, sin motivo.</p>}
      {modo === 'alta' ? (
        <div className="baja-equipo-alta">
          <label className="campo">Por qué se vuelve a dar de alta (obligatorio)
            <textarea rows={2} value={motivoAlta} disabled={ocupado} onChange={(e) => setMotivoAlta(e.target.value)} />
          </label>
          <p className="suave pequeno">Vuelve a estar activo, pero no vuelve solo a sus planes: si hace falta, añádelo desde el plan.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="baja-equipo-botones">
            <button type="button" disabled={ocupado || motivoAlta.trim() === ''} onClick={() => void volverAlAlta()}>
              {ocupado ? 'Guardando…' : 'Confirmar el alta'}
            </button>
            <button type="button" className="secundario" disabled={ocupado} onClick={cerrar}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="baja-equipo-botones">
          {!motivo && (admin || oficina) && <button type="button" className="secundario" onClick={() => setModo('motivo')}>Indicar el motivo</button>}
          {admin && <button type="button" className="secundario" onClick={() => setModo('alta')}>Volver a dar de alta</button>}
        </div>
      )}
    </section>
  )
}
