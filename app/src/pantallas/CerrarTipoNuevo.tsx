// Terminar un trabajo de los tipos nuevos (INC, DIA, REM, FAB, ALQ, INT) desde el móvil. [C-MÓVIL]
// Pasa por la cola como el resto (funciona sin cobertura). Si la base aún no tiene la función (BD-14, #487), lo dice y no anota nada.
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { nombreTipo } from '../lib/tiposTrabajo'
import { argsCierre, cargarTrabajoACerrar, esErrorDeRed, guardarInstantaneaCierre, leerInstantaneaCierre, seCierraEnMovil, terminarDisponible, validarCierre, type Capacidad, type DatosCierre, type TrabajoACerrar } from '../lib/cerrarTipoNuevo'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { AvisosDelCliente } from '../componentes/AvisoDelCliente'
import { useAvisosDeTrabajos } from '../lib/avisosTrabajo'
import { UrgenciaDelTrabajo } from '../componentes/Urgencia'

type Estado = { tipo: 'cargando' } | { tipo: 'ok'; trabajo: TrabajoACerrar; copia?: boolean } | { tipo: 'no_existe' } | { tipo: 'sin_datos'; mensaje: string }
const CLASE = { PENDIENTE: 'aviso', REGISTRADA: 'ok', CONFLICTO: 'neutra', RECHAZADA: 'aviso' } as const

export function CerrarTipoNuevo({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const { trabajoId } = useParams()
  if (sesion.tipo !== 'dentro' || !haceDeTecnico(sesion.perfil.rol)) {
    return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico (y de administración).</p></section>
  }
  return <Pantalla key={`${sesion.perfil.id}:${trabajoId}`} cliente={cliente} trabajoId={Number(trabajoId)} usuarioId={sesion.perfil.id} />
}

function Pantalla({ cliente, trabajoId, usuarioId }: { cliente: SupabaseClient; trabajoId: number; usuarioId: string }) {
  const { anotaciones, anotar } = useCola()
  const avisosCliente = useAvisosDeTrabajos(cliente, usuarioId, Number.isInteger(trabajoId) && trabajoId > 0 ? [trabajoId] : [])
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [disponible, setDisponible] = useState<Capacidad | null>(null)
  const [d, setD] = useState<DatosCierre>({ nota: '', resuelto: '' })
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let vivo = true
    cargarTrabajoACerrar(cliente, trabajoId)
      .then((t) => {
        if (!vivo) return
        if (t) guardarInstantaneaCierre(usuarioId, t)   // copia de lectura: abrir el cierre sin red o tras recargar en modo avión
        setEstado(t ? { tipo: 'ok', trabajo: t } : { tipo: 'no_existe' })
      })
      .catch((e: Error) => {
        if (!vivo) return
        const m = String(e?.message ?? e)
        // Sin red: se usa la copia guardada al ver el trabajo con cobertura (misma persona). Si no hay copia, se dice sin más.
        const copia = esErrorDeRed(m) ? leerInstantaneaCierre(usuarioId, trabajoId) : null
        setEstado(copia ? { tipo: 'ok', trabajo: copia, copia: true } : { tipo: 'sin_datos', mensaje: m })
      })
    return () => { vivo = false }
  }, [cliente, trabajoId, usuarioId])
  useEffect(() => {
    let vivo = true
    const mirar = () => { void terminarDisponible(cliente, usuarioId).then((v) => { if (vivo) setDisponible(v) }) }
    mirar()
    window.addEventListener('online', mirar)
    return () => { vivo = false; window.removeEventListener('online', mirar) }
  }, [cliente, usuarioId])

  const delTrabajo = anotaciones.filter((a) => a.operacion === 'trabajo_terminar' && Number(a.args.trabajo_id) === trabajoId)
  const viva = delTrabajo.find((a) => a.estado !== 'RECHAZADA')           // anotada o ya registrada: no se anota otra vez
  const rechazada = delTrabajo.filter((a) => a.estado === 'RECHAZADA').at(-1)

  if (estado.tipo === 'cargando') return <p className="suave">Cargando el trabajo…</p>
  if (estado.tipo === 'sin_datos') return <section><h1>Terminar trabajo</h1><p className="error" role="alert">No se ha podido leer el trabajo ({estado.mensaje}). Abre el trabajo una vez con cobertura (desde Taller, Mis trabajos o la ruta) y podrás terminarlo también sin ella.</p></section>
  if (estado.tipo === 'no_existe') return <section><h1>Terminar trabajo</h1><p>El trabajo no existe o no es tuyo: avisa a la oficina.</p></section>
  const t = estado.trabajo
  const etiqueta = `${codigoTrabajo(t.id)} · ${nombreTipo(t.tipo)}`

  if (!seCierraEnMovil(t.tipo)) {
    return <section><TituloSeccion etiqueta="Terminar trabajo" titulo={etiqueta} />
      <p className="aviso-linea" role="status">Este tipo de trabajo todavía no se termina desde el móvil: avisa a la oficina.</p></section>
  }
  if (t.estado !== 'ABIERTO') {
    return <section><TituloSeccion etiqueta="Terminar trabajo" titulo={etiqueta} /><p>Este trabajo ya no está abierto.</p></section>
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado || viva || disponible !== 'CONFIRMADA') return
    setError(null)
    const mal = validarCierre(t.tipo, d)
    if (mal) { setError(mal); return }
    setOcupado(true)
    try { await anotar('trabajo_terminar', argsCierre(t.id, t.tipo, d), `Terminar · ${etiqueta}`) }
    catch (e) { setError((e as Error).message) }
    finally { setOcupado(false) }
  }

  const conResuelto = ['INC', 'DIA', 'REM'].includes(t.tipo)
  const fijo = ocupado || !!viva || disponible !== 'CONFIRMADA'
  return (
    <section className="cerrar-tipo-nuevo">
      <TituloSeccion etiqueta="Terminar trabajo" titulo={etiqueta} />
      <UrgenciaDelTrabajo cliente={cliente} trabajoId={t.id} />
      {(t.cliente || t.centro) && <p className="suave">{[t.cliente, t.centro].filter(Boolean).join(' · ')}</p>}
      <AvisosDelCliente avisos={avisosCliente} contestar={!conResuelto} />
      {disponible === 'AUSENTE' && (
        <p className="aviso-linea" role="status">
          Terminar este tipo de trabajo aún no está disponible en la base de datos (llega con la próxima actualización de la base). No se ha anotado nada.
        </p>
      )}
      {disponible === 'DENEGADA' && (
        <p className="aviso-linea" role="status">Tu perfil no puede terminar trabajos. No se ha anotado nada.</p>
      )}
      {disponible === 'INDETERMINADA' && (
        <p className="aviso-linea" role="status">
          Ahora mismo no se puede comprobar si la base admite terminar este trabajo (sin cobertura o sin respuesta clara). No se ha anotado nada: vuelve a intentarlo con cobertura.
        </p>
      )}
      {estado.copia && <p className="suave pequeno" role="status">Datos del trabajo guardados en este móvil (sin cobertura). La base decidirá al enviar.</p>}
      {viva && (
        <p role="status">Cierre anotado: <Insignia tono={CLASE[viva.estado]}>{viva.estado === 'REGISTRADA' ? 'Trabajo terminado' : TEXTO_ESTADO[viva.estado]}</Insignia></p>
      )}
      {rechazada && !viva && (
        <p className="error" role="alert">El servidor no aceptó el cierre: {rechazada.ultimo_error ?? 'sin detalle'}. No se ha terminado. <Link to="/anotaciones">Ver anotaciones</Link> y avisa a la oficina.</p>
      )}
      <form className="bloque" aria-label="Terminar el trabajo" onSubmit={(ev) => void enviar(ev)}>
        <fieldset className="sin-marco" disabled={fijo}>
          {conResuelto && (
            <fieldset className="campo">
              <legend>¿Resuelto?</legend>
              <label className="casilla"><input type="radio" name="resuelto" checked={d.resuelto === 'RESUELTO'} onChange={() => setD({ ...d, resuelto: 'RESUELTO' })} /> Resuelto</label>
              <label className="casilla"><input type="radio" name="resuelto" checked={d.resuelto === 'PASA_A_OTRO'} onChange={() => setD({ ...d, resuelto: 'PASA_A_OTRO' })} /> Pasa a otro trabajo</label>
              {d.resuelto === 'PASA_A_OTRO' && <p className="suave pequeno">Lo anotas aquí; la oficina abre el trabajo siguiente.</p>}
            </fieldset>
          )}
          <label className="campo">Nota de cierre
            <textarea rows={4} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} /></label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="botones"><button type="submit" disabled={fijo}>{ocupado ? 'Guardando…' : 'Terminar trabajo'}</button></div>
      </form>
    </section>
  )
}
