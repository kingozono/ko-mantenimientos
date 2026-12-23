// Terminar un trabajo de los tipos nuevos desde su ficha (plan de noche del 15/12, punto 4). [C-PC]
// Llama a fn_trabajo_terminar (BD-14). Si la base aún no la tiene, lo dice y no guarda nada. Respuesta perdida: la misma clave.
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { hoyEnEspana } from '../lib/fechas'
import { ANCLA_TERMINAR } from '../lib/pasoTrabajo'
import {
  desTodosResueltos, dondeEsta, equiposDeBajaEnDes, equiposDelCentro, equiposQueBloquean, faltaFuncion, huellaTerminar, leerFilasParaTerminar, quedanPorEntregar,
  terminarCierra, terminarTrabajo, validarTerminar, type CodigoTerminar, type DatosTerminar, type DesLeida, type EquipoQueBloquea, type FilaParaTerminar,
} from '../lib/terminarTrabajo'

const VACIO: DatosTerminar = { nota: '', resuelto: '', conCargo: '', fecha: '', fechaEnvio: '', resultado: '', equipos: [], nuevos: [] }
const TITULO: Record<CodigoTerminar, string> = {
  INC: 'Terminar la incidencia', DIA: 'Terminar el diagnóstico', REM: 'Terminar la asistencia remota', INS: 'Terminar la instalación',
  DES: 'Terminar la desinstalación', PRE: 'Presupuesto enviado', EST: 'Estudio enviado', FAB: 'Terminar la fabricación',
  ALQ: 'Terminar el alquiler o la cesión', INT: 'Terminar el trabajo interno',
}

export function TerminarTrabajo({ cliente, usuarioId, trabajoId, tipo, centroId, alTerminar, marcaCargo = true, dondeSeHace = null, conEntrega = false }: {
  cliente: SupabaseClient; usuarioId: string; trabajoId: number; tipo: CodigoTerminar; centroId: number | null; alTerminar: () => void
  /** El cargo de una asistencia remota lo marca solo la oficina o administración (la base lo rechaza al técnico). */
  marcaCargo?: boolean
  /** donde_se_hace del trabajo (CENTRO o TALLER): la regla de la base para los equipos sin entregar depende de ello. */
  dondeSeHace?: string | null
  /** Si la ficha ofrece la pantalla de entrega de este trabajo: entonces el aviso enlaza «Entregar». */
  conEntrega?: boolean
}) {
  const [clave] = useState(() => new ClaveGuardado<DatosTerminar>(`ko-mto-terminar:${usuarioId}:${trabajoId}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  const [d, setD] = useState<DatosTerminar>(pendiente ?? { ...VACIO, fecha: hoyEnEspana(), fechaEnvio: hoyEnEspana() })
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [noDisponible, setNoDisponible] = useState(false)
  const [delCentro, setDelCentro] = useState<{ id: number; texto: string }[] | null | 'error'>(null)
  // DES: 'cargando' hasta leer los equipos del trabajo; 'error' si no se pueden leer (no se termina a ciegas).
  const [estadoDes, setEstadoDes] = useState<DesLeida | 'cargando' | 'error'>('cargando')
  const [intentoDes, setIntentoDes] = useState(0)
  const deBaja = typeof estadoDes === 'object' ? estadoDes : null
  // 23/12 (T-00014): equipos del trabajo que harían que la base respondiera «Quedan N equipos por entregar».
  const [filas, setFilas] = useState<FilaParaTerminar[] | null>(null)
  const [intentoFilas, setIntentoFilas] = useState(0)
  /** N de «Quedan N equipos por entregar» si la base ha rechazado el cierre por eso. */
  const [quedanBase, setQuedanBase] = useState<number | null>(null)
  const cambiar = (p: Partial<DatosTerminar>) => setD((x) => ({ ...x, ...p }))
  // Baja de equipos (21/12): en una DES, los equipos ya dados de baja con motivo cuentan como retirados.
  const desTodosDeBaja = tipo === 'DES' && desTodosResueltos(deBaja)
  // Decisión de administración (21/12 22:30): una DES se puede terminar retirando solo una parte. Los equipos del trabajo que
  // no se marcan se quedan activos en el centro, y la pantalla lo dice antes de terminar.
  const seQuedan = tipo === 'DES' && deBaja && d.equipos.length > 0 ? deBaja.activosDelTrabajo.filter((e) => !d.equipos.includes(e.id)) : []

  useEffect(() => {
    if (tipo !== 'DES') return
    let vivo = true
    setEstadoDes('cargando')
    equiposDeBajaEnDes(cliente, trabajoId).then((x) => { if (vivo) setEstadoDes(x ?? 'error') })
    return () => { vivo = false }
  }, [cliente, tipo, trabajoId, intentoDes])

  useEffect(() => {
    let vivo = true
    leerFilasParaTerminar(cliente, trabajoId).then((x) => { if (vivo) setFilas(x) })
    return () => { vivo = false }
  }, [cliente, trabajoId, intentoFilas])
  const bloquean = filas && terminarCierra(tipo, d) ? equiposQueBloquean(filas, tipo, dondeSeHace) : []
  const idsBloquean = new Set(bloquean.map((b) => b.equipoId).filter((x): x is number => x != null))

  useEffect(() => {
    if (tipo !== 'DES' || centroId == null) return
    let vivo = true
    equiposDelCentro(cliente, centroId).then((l) => { if (vivo) setDelCentro(l ?? 'error') })
    return () => { vivo = false }
  }, [cliente, tipo, centroId])

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado) return
    setError(null)
    setQuedanBase(null)
    // P1 del dictamen sobre bd0625d: una DES no se termina hasta saber qué equipos del trabajo se quedan (aviso del cierre parcial).
    if (tipo === 'DES' && estadoDes === 'cargando') { setError('Espera a que se carguen los equipos de la desinstalación.'); return }
    if (tipo === 'DES' && estadoDes === 'error') { setError('No se han podido leer los equipos de la desinstalación: pulsa «Reintentar» antes de terminar.'); return }
    const mal = validarTerminar(tipo, d, { desTodosDeBaja })
    if (mal) { setError(mal); return }
    let k: string
    try { k = clave.para(huellaTerminar(trabajoId, tipo, d), d) } catch (e) {
      if (e instanceof GuardadoPendiente) { setSinConfirmar(true); setError(e.message); return }
      throw e
    }
    setOcupado(true)
    try {
      const r = await terminarTrabajo(cliente, usuarioId, k, trabajoId, tipo, d)
      if (!r.error) { clave.olvidar(); setSinConfirmar(false); alTerminar(); return }
      if (faltaFuncion(r)) {
        // BD-14 sin aplicar: no se ha guardado nada (la función no existe), así que la clave se olvida.
        clave.olvidar(); setSinConfirmar(false); setNoDisponible(true)
        return
      }
      if (esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
      const n = quedanPorEntregar(r.error.message)
      if (n != null) {
        // Se traduce al aviso con la lista (vuelve a leer los equipos: puede que algo haya cambiado desde que se abrió la ficha).
        setQuedanBase(n); setIntentoFilas((x) => x + 1)
        return
      }
      setError(textoError(r))
    } finally { setOcupado(false) }
  }

  const fijo = ocupado || sinConfirmar
  const conNota = ['INC', 'DIA', 'REM', 'FAB', 'ALQ', 'INT'].includes(tipo)
  return (
    <form id={ANCLA_TERMINAR} className="bloque terminar-trabajo" aria-label={TITULO[tipo]} onSubmit={(ev) => void enviar(ev)}>
      <h2>{TITULO[tipo]}</h2>
      {noDisponible && (
        <p className="aviso-linea" role="status">Terminar este tipo de trabajo aún no está disponible en la base de datos. No se ha guardado nada.</p>
      )}
      {sinConfirmar && <p className="aviso-linea" role="status">Hay un envío sin confirmar (no llegó la respuesta). Pulsa «Comprobar y terminar»: si ya se hizo, no se repetirá.</p>}
      <fieldset className="sin-marco" disabled={fijo}>
        {(tipo === 'INC' || tipo === 'DIA' || tipo === 'REM') && (
          <fieldset className="campo">
            <legend>¿Resuelto?</legend>
            <label className="casilla"><input type="radio" name="resuelto" checked={d.resuelto === 'RESUELTO'} onChange={() => cambiar({ resuelto: 'RESUELTO' })} /> Resuelto</label>
            <label className="casilla"><input type="radio" name="resuelto" checked={d.resuelto === 'PASA_A_OTRO'} onChange={() => cambiar({ resuelto: 'PASA_A_OTRO' })} /> Pasa a otro trabajo</label>
          </fieldset>
        )}
        {tipo === 'REM' && marcaCargo && (
          <label className="campo">Cargo
            <select value={d.conCargo} onChange={(e) => cambiar({ conCargo: e.target.value as DatosTerminar['conCargo'] })}>
              <option value="">Sin decidir (se marca después)</option><option value="SI">Con cargo</option><option value="NO">Sin cargo</option>
            </select></label>
        )}
        {(tipo === 'INS' || tipo === 'DES') && (
          <label className="campo">Fecha de la {tipo === 'INS' ? 'instalación' : 'desinstalación'}
            <input type="date" value={d.fecha} onChange={(e) => cambiar({ fecha: e.target.value })} /></label>
        )}
        {tipo === 'DES' && (
          <fieldset className="campo">
            <legend>Equipos retirados</legend>
            <p className="suave pequeno" data-testid="des-retirado-explica">Marcar un equipo como retirado lo da de baja al terminar, pero <strong>si
              el equipo ya está en el taller</strong> (se recogió) marcarlo no basta: antes hay que darlo de baja desde su ficha
              («Dar de baja», con su motivo) o entregarlo.</p>
            {estadoDes === 'cargando' && <p className="suave pequeno" role="status">Cargando los equipos de la desinstalación…</p>}
            {estadoDes === 'error' && (
              <p className="error" role="alert">No se han podido leer los equipos de la desinstalación.{' '}
                <button type="button" className="secundario" onClick={() => setIntentoDes((n) => n + 1)}>Reintentar</button></p>
            )}
            {deBaja && deBaja.deBaja.length > 0 && (
              <div className="ya-de-baja" data-testid="des-ya-de-baja">
                <p className="pequeno">Ya dados de baja (cuentan como retirados, no hay que marcarlos):</p>
                <ul>{deBaja.deBaja.map((e) => <li key={e.id}>{e.texto} · <span className="suave">{e.motivo}</span></li>)}</ul>
                {desTodosDeBaja && <p className="aviso-linea" role="status">Todos los equipos de esta desinstalación ya están dados de baja: puedes terminarla sin marcar ninguno.</p>}
              </div>
            )}
            {deBaja && deBaja.sinMotivo.length > 0 && (
              <div className="aviso-linea" role="status" data-testid="des-sin-motivo">
                <p>De baja <strong>sin motivo</strong> (no cuentan como retirados; para terminar sin marcar, administración tiene que registrar su motivo):</p>
                <ul>{deBaja.sinMotivo.map((e) => <li key={e.id}>{e.texto}</li>)}</ul>
              </div>
            )}
            {centroId == null ? <p className="suave pequeno">El trabajo no tiene centro: no hay equipos que retirar.</p>
              : delCentro === null ? <p className="suave pequeno">Cargando los equipos del centro…</p>
              : delCentro === 'error' ? <p className="error">No se han podido leer los equipos del centro.</p>
              : delCentro.length === 0 ? (desTodosDeBaja ? null : <p className="suave pequeno">El centro no tiene equipos activos.</p>)
              : delCentro.map((e) => (
                <label key={e.id} className="casilla"><input type="checkbox" checked={d.equipos.includes(e.id)}
                  onChange={(ev) => cambiar({ equipos: ev.target.checked ? [...d.equipos, e.id] : d.equipos.filter((x) => x !== e.id) })} /> {e.texto}
                  {idsBloquean.has(e.id) && <span className="pequeno"> · <strong>está en el taller</strong>: hay que darlo de baja, marcarlo no basta</span>}</label>
              ))}
          </fieldset>
        )}
        {(tipo === 'INS' || tipo === 'FAB') && (
          <fieldset className="campo equipos-nuevos">
            <legend>{tipo === 'INS' ? 'Equipos instalados' : 'Equipos fabricados que se quedan (opcional)'}</legend>
            {d.nuevos.map((n, i) => (
              <div key={i} className="fila-campos">
                <label className="campo">Modelo<input value={n.modelo} onChange={(e) => cambiar({ nuevos: d.nuevos.map((x, j) => (j === i ? { ...x, modelo: e.target.value } : x)) })} /></label>
                <label className="campo">Nº de serie<input value={n.numero_serie} onChange={(e) => cambiar({ nuevos: d.nuevos.map((x, j) => (j === i ? { ...x, numero_serie: e.target.value } : x)) })} /></label>
                <button type="button" className="secundario" onClick={() => cambiar({ nuevos: d.nuevos.filter((_, j) => j !== i) })}>Quitar</button>
              </div>
            ))}
            <button type="button" className="secundario" onClick={() => cambiar({ nuevos: [...d.nuevos, { modelo: '', numero_serie: '' }] })}>Añadir equipo</button>
          </fieldset>
        )}
        {(tipo === 'PRE' || tipo === 'EST') && (
          <>
            <label className="campo">Fecha de envío<input type="date" value={d.fechaEnvio} onChange={(e) => cambiar({ fechaEnvio: e.target.value })} /></label>
            <fieldset className="campo">
              <legend>Resultado</legend>
              {(['ACEPTADO', 'RECHAZADO', 'PENDIENTE'] as const).map((r) => (
                <label key={r} className="casilla"><input type="radio" name="resultado" checked={d.resultado === r} onChange={() => cambiar({ resultado: r })} />
                  {' '}{r === 'ACEPTADO' ? 'Aceptado' : r === 'RECHAZADO' ? 'Rechazado' : 'Pendiente (el trabajo sigue abierto)'}</label>
              ))}
            </fieldset>
          </>
        )}
        {conNota && <label className="campo">Nota de cierre<textarea rows={3} value={d.nota} onChange={(e) => cambiar({ nota: e.target.value })} /></label>}
      </fieldset>
      {seQuedan.length > 0 && (
        <div className="aviso-linea" role="status" data-testid="des-se-quedan">
          <p>Estos equipos de la desinstalación no están marcados y <strong>se quedan activos en el centro</strong>:</p>
          <ul>{seQuedan.map((e) => <li key={e.id}>{e.texto}</li>)}</ul>
        </div>
      )}
      {(bloquean.length > 0 || quedanBase != null) && (
        <EquiposPorResolver bloquean={bloquean} quedanBase={quedanBase} tipo={tipo} trabajoId={trabajoId} conEntrega={conEntrega} />
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button type="submit" disabled={ocupado || noDisponible || (tipo === 'DES' && estadoDes === 'error')}>
          {ocupado ? 'Guardando…' : sinConfirmar ? 'Comprobar y terminar' : (tipo === 'PRE' || tipo === 'EST') && d.resultado === 'PENDIENTE' ? 'Guardar' : 'Terminar'}
        </button>
      </div>
    </form>
  )
}

/** Aviso «qué equipo falta y cómo resolverlo» (23/12, T-00014). Antes de pulsar, como aviso; tras el rechazo de la base, como error. */
function EquiposPorResolver({ bloquean, quedanBase, tipo, trabajoId, conEntrega }: {
  bloquean: EquipoQueBloquea[]; quedanBase: number | null; tipo: CodigoTerminar; trabajoId: number; conEntrega: boolean
}) {
  const des = tipo === 'DES'
  const rechazo = quedanBase != null
  const entregar = conEntrega ? <Link className="boton secundario" to={`/trabajos/${trabajoId}/entrega`}>Entregar</Link> : null
  return (
    <div className={rechazo ? 'error' : 'aviso-linea'} role={rechazo ? 'alert' : undefined} data-testid="terminar-equipos-pendientes">
      <p><strong>{rechazo
        ? `No se ha podido terminar: ${quedanBase === 1 ? 'queda 1 equipo' : `quedan ${quedanBase} equipos`} del trabajo sin entregar.`
        : 'Antes de terminar hay que resolver estos equipos (si no, la base no dejará terminar):'}</strong></p>
      {bloquean.length > 0 ? (
        <ul>
          {bloquean.map((b, i) => (
            <li key={b.equipoId ?? `sin-${i}`}>
              {b.equipoId == null
                ? <>{b.texto} {b.cantidad === 1 ? dondeEsta(b.situacion) : dondeEsta(b.situacion).replace(/^está /, 'están ').replace(/^sigue /, 'siguen ')}: {b.cantidad === 1 ? 'entrégalo' : 'entrégalos'} antes de terminar.</>
                : des && b.bajaSinMotivo
                  ? <>El equipo {b.texto} {dondeEsta(b.situacion)} y está de baja <strong>sin motivo</strong>: indica el motivo de la baja en su ficha o entrégalo antes de terminar.</>
                  : des
                    ? <>El equipo {b.texto} {dondeEsta(b.situacion)}: dalo de baja o entrégalo antes de terminar.</>
                    : <>El equipo {b.texto} {dondeEsta(b.situacion)}: entrégalo antes de terminar.</>}
              {' '}
              {b.equipoId != null && (
                <Link className="boton secundario" to={`/equipos/${b.equipoId}`}>{des ? (b.bajaSinMotivo ? 'Ficha del equipo (motivo de la baja)' : 'Ficha del equipo (Dar de baja)') : 'Ficha del equipo'}</Link>
              )}
              {' '}{entregar}
            </li>
          ))}
        </ul>
      ) : (
        <p>Entrégalos{des ? ' o, si ya están en el taller, dalos de baja desde su ficha («Dar de baja»)' : ''} antes de terminar.{' '}{entregar}</p>
      )}
      {des && <p className="pequeno">Marcar un equipo como retirado no lo da de baja mientras esté en el taller: hay que usar «Dar de baja» en su ficha.</p>}
    </div>
  )
}
