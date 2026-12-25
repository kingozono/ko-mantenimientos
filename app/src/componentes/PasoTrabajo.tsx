// Botón del siguiente paso de un trabajo, a la izquierda de «Cerrar trabajo» (queja del administrador del 23/12). [C-PC]
// Qué paso toca lo decide lib/pasoTrabajo con lo que da la base. Dar entrada, entregar y terminar llevan a su pantalla de siempre;
// Con los equipos aún en el cliente, el botón sale de lib/recogidaPrevista (programar la recogida, ver su salida o «Han llegado»).
// «Registrar resultado» se hace aquí mismo, en un formulario pequeño con la misma función que Entrega (fn_trabajo_registrar_resultado).
// 25/12/2026 (administración: «algún botón que haga 2 pasos»): si queda completo, «Registrar y cerrar» cierra a continuación.
import { useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { siguientePaso, type DatosPaso } from '../lib/pasoTrabajo'
import { opcionesEnCliente, type LecturaRecogidas, type TrabajoRecogida } from '../lib/recogidaPrevista'
import { argsResultado, registrarResultado, validarResultado, type DatosResultado } from '../lib/registrarResultado'
import { cerrarTrabajo } from '../lib/cerrarTrabajo'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { hoyEnEspana } from '../lib/fechas'
import { textoResultado } from '../lib/entrega'
import { codigoTrabajo } from '../lib/trabajoCodigo'

/** Lo que hace falta para el formulario del resultado (de v_trabajos_progreso). */
export type DatosResultadoTrabajo = {
  alcance_vigente: number | null; pendientes: number | null
  /** `completo` de v_trabajos_progreso; si no llega, se toma «sin pendientes». */
  completo?: boolean | null
  fecha_ultimo_terminado?: string | null
}

export function PasoTrabajo({ cliente, usuarioId, rol, trabajo, recogidas, alHacer }: {
  cliente: SupabaseClient; usuarioId: string; rol: string
  trabajo: DatosPaso & DatosResultadoTrabajo & TrabajoRecogida
  /** Paradas de recogida ya leídas por la pantalla (useRecogidas): una lectura para todos sus trabajos. */
  recogidas: LecturaRecogidas
  alHacer: () => void
}) {
  const paso = siguientePaso(trabajo, rol)
  if (!paso) return null
  if (paso.tipo === 'resultado') {
    if (!paso.puede) return <span className="suave pequeno paso-trabajo-nota">Falta el resultado: lo registra el técnico o administración.</span>
    return <RegistrarResultado cliente={cliente} usuarioId={usuarioId} trabajo={trabajo} alRegistrar={alHacer} />
  }
  if (paso.tipo === 'en_cliente') {
    const o = opcionesEnCliente(trabajo, rol, recogidas)
    return (
      <>
        {o.principal && <Link className="boton paso-trabajo" to={o.principal.a}>{o.principal.texto}</Link>}
        {o.secundaria && <Link className="boton secundario paso-secundario" to={o.secundaria.a}>{o.secundaria.texto}</Link>}
        <NotasPaso notas={o.notas} />
      </>
    )
  }
  const principal = <Link className="boton paso-trabajo" to={paso.a}>{paso.texto}</Link>
  if (paso.tipo !== 'entrada' || paso.enCliente === 0) return principal
  // Unos de camino y otros aún en el cliente: manda dar entrada a los recogidos; ir a por el resto, de segunda opción.
  const resto = opcionesEnCliente(trabajo, rol, recogidas)
  const ir = resto.principal && resto.secundaria ? resto.principal : null       // si solo queda «Han llegado», es la misma pantalla
  const quedan = paso.enCliente === 1 ? 'Queda 1 en el cliente' : `Quedan ${paso.enCliente} en el cliente`
  return (
    <>
      {principal}
      {ir && <Link className="boton secundario paso-secundario" to={ir.a}>{ir.texto}</Link>}
      <NotasPaso notas={[{ texto: `${quedan}: si también han llegado, dales entrada en la misma pantalla.`, aviso: false }, ...resto.notas]} />
    </>
  )
}

function NotasPaso({ notas }: { notas: { texto: string; aviso: boolean }[] }) {
  if (notas.length === 0) return null
  return <div className="paso-notas">{notas.map((n) => <p key={n.texto} className={n.aviso ? 'paso-nota ambar' : 'paso-nota'}>{n.texto}</p>)}</div>
}

function RegistrarResultado({ cliente, usuarioId, trabajo, alRegistrar }: {
  cliente: SupabaseClient; usuarioId: string; trabajo: DatosPaso & DatosResultadoTrabajo; alRegistrar: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [d, setD] = useState<DatosResultado>({ completo: '', periodicidad: '', notas: '' })
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const claveCierre = useRef(new ClaveGuardado())
  // Resultado guardado pero cierre sin confirmar: se avisa y se puede repetir solo el cierre.
  const [registrado, setRegistrado] = useState(false)
  const idTitulo = useId()
  const { id, tipo } = trabajo
  const sinCantidad = trabajo.alcance_vigente == null
  const pendientes = trabajo.pendientes ?? 0
  const completoSistema = trabajo.completo ?? (trabajo.alcance_vigente != null && trabajo.alcance_vigente > 0 && pendientes === 0)
  const completo = sinCantidad ? (d.completo === 'si' ? true : d.completo === 'no' ? false : null) : completoSistema
  const efecto = textoResultado({ tipo, pendientes, fecha_ultimo_terminado: trabajo.fecha_ultimo_terminado ?? null }, completo)

  if (!abierto) return <button type="button" className="paso-trabajo" onClick={() => setAbierto(true)}>Registrar resultado</button>

  const cerrar = async () => {
    setOcupado(true)
    setError(null)
    const k = claveCierre.current
    const r = await cerrarTrabajo(cliente, usuarioId, k.para(String(id)), id, '')
    setOcupado(false)
    if (!r.error) { k.olvidar(); setRegistrado(false); setAbierto(false); alRegistrar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(`El resultado está registrado, pero el trabajo sigue abierto: ${textoError(r)}`)
  }

  const enviar = async (ev: FormEvent, yCerrar = false) => {
    ev.preventDefault()
    if (ocupado) return
    const fallo = validarResultado(sinCantidad, tipo, d)
    if (fallo) { setError(fallo); return }
    setOcupado(true)
    setError(null)
    const fecha = hoyEnEspana()
    const k = clave.current
    const args = argsResultado('', usuarioId, id, fecha, sinCantidad, tipo, d)
    const r = await registrarResultado(cliente, usuarioId, { ...args, p_clave: k.para(JSON.stringify(args)) })
    setOcupado(false)
    if (!r.error && yCerrar) { k.olvidar(); setRegistrado(true); await cerrar(); return }
    if (!r.error) { k.olvidar(); setAbierto(false); setD({ completo: '', periodicidad: '', notas: '' }); alRegistrar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
  }

  if (registrado) {
    return (
      <div className="paso-resultado" role="dialog" aria-labelledby={idTitulo}>
        <p className="paso-resultado-titulo" id={idTitulo}><strong>Cerrar el trabajo <span className="mono">{codigoTrabajo(id)}</span></strong></p>
        {error ? <p className="error pequeno" role="alert">{error}</p> : <p className="pequeno" role="status">Resultado registrado. Cerrando…</p>}
        <span className="botones">
          <button type="button" disabled={ocupado} onClick={() => void cerrar()}>{ocupado ? 'Cerrando…' : 'Reintentar el cierre'}</button>
          <button type="button" className="secundario" disabled={ocupado} onClick={() => { setRegistrado(false); setAbierto(false); setError(null); alRegistrar() }}>Dejarlo abierto</button>
        </span>
      </div>
    )
  }
  return (
    <form className="paso-resultado" role="dialog" aria-labelledby={idTitulo} onSubmit={(ev) => void enviar(ev)}>
      <p className="paso-resultado-titulo" id={idTitulo}><strong>Resultado del trabajo <span className="mono">{codigoTrabajo(id)}</span></strong></p>
      {sinCantidad ? (
        <fieldset className="campo">
          <legend>¿Está completo? (el trabajo no tiene cantidad)</legend>
          <label><input type="radio" name={`completo-${id}`} checked={d.completo === 'si'} onChange={() => setD({ ...d, completo: 'si' })} /> Sí, completo</label>
          <label><input type="radio" name={`completo-${id}`} checked={d.completo === 'no'} onChange={() => setD({ ...d, completo: 'no' })} /> No, queda parte</label>
        </fieldset>
      ) : (
        <p className="pequeno">{completoSistema ? 'Completo: todos los equipos previstos están terminados.' : `Parcial: faltan ${pendientes} por terminar.`}
          <span className="suave"> Lo calcula el sistema con los equipos terminados.</span></p>
      )}
      {tipo === 'MANTENIMIENTO' && (
        <label className="campo">Periodicidad confirmada en meses (opcional)
          <input type="number" inputMode="numeric" min={1} max={60} value={d.periodicidad} onChange={(e) => setD({ ...d, periodicidad: e.target.value })} />
        </label>
      )}
      <label className="campo">Notas (opcional)
        <input value={d.notas} maxLength={500} onChange={(e) => setD({ ...d, notas: e.target.value })} />
      </label>
      <p className="suave pequeno" data-testid="efecto-resultado">{efecto.linea}</p>
      {completo === true && <p className="suave pequeno">«Registrar y cerrar» también cierra el trabajo: después el técnico ya no puede rectificarlo.</p>}
      {error && <p className="error pequeno" role="alert">{error}</p>}
      <span className="botones">
        {completo === true && (
          <button type="button" disabled={ocupado} onClick={(ev) => void enviar(ev, true)}>{ocupado ? 'Guardando…' : 'Registrar y cerrar'}</button>
        )}
        <button type="submit" className={completo === true ? 'secundario' : undefined} disabled={ocupado || (sinCantidad && !d.completo)}>{ocupado ? 'Guardando…' : efecto.boton}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => { setAbierto(false); setError(null) }}>Cancelar</button>
      </span>
    </form>
  )
}
