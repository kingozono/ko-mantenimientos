// Diagnóstico de un equipo (encargo 3 del móvil V1.2, diseño validado por administración el 23/12/2026; maqueta «Diagnóstico»).
// Se llega desde el Taller, en los trabajos de Reparación y de Diagnóstico. El técnico solo diagnostica: qué le pasa, causa,
// qué haría falta (piezas y trabajo) y horas estimadas, con fotos. La oficina, con ese detalle, prepara el presupuesto
// valorado: aquí no hay precios ni presupuesto. Va por la cola del móvil (operación `trabajo_equipo_diagnosticar`): funciona
// sin cobertura y reenviar no duplica (misma clave). Diagnosticar no cierra el trabajo ni cambia la situación del equipo.
// Repositorio público: sin datos.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { haceDeTecnico, useSesion } from '../lib/sesion'
import { nombreFila } from '../lib/taller'
import { CabeceraTrabajo } from '../componentes/CabeceraTrabajo'
import { FotosRegistro, TEXTO_FOTO_EQUIPO } from '../componentes/FotosRegistro'
import { Insignia } from '../componentes/ui/Piezas'
import { AvisoMovil, Pildora, TarjetaMovil, type TonoMovil } from '../componentes/movil/PiezasMovil'
import {
  argsDiagnostico, capacidadConfirmada, leerDiagnosticosFilas, recordarCapacidad, seDiagnostica, TEXTO_DIAGNOSTICADO,
  TEXTO_NO_DISPONIBLE, TEXTO_SOLO_DIAGNOSTICO, type Borrador, type Diagnostico as Diag,
} from '../lib/diagnostico'

/** Lo que el Taller pasa al abrir la pantalla: así se puede diagnosticar sin cobertura (sin volver a leer el trabajo). */
export type EstadoNavegacion = { nombre?: string; tipo?: string; cliente?: string; centro?: string; plan_id?: string | null }

type Datos = {
  nombre: string; tipo: string; estado: string; cliente: string; centro: string; plan_id: string | null | undefined
  vigente: Diag | null
  /** false: la base aún no tiene el diagnóstico (no se encola nada). */
  disponible: boolean
}
type Carga = { tipo: 'cargando' } | { tipo: 'ok'; datos: Datos; sinRed: boolean } | { tipo: 'no' } | { tipo: 'error'; mensaje: string }

const esSinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine
const CLASE: Record<Anotacion['estado'], string> = {
  PENDIENTE: 'estado-ambar', REGISTRADA: 'estado-verde', CONFLICTO: 'estado-azul', RECHAZADA: 'estado-rojo',
}
const TONO: Record<Anotacion['estado'], TonoMovil> = { PENDIENTE: 'aviso', REGISTRADA: 'ok', CONFLICTO: 'info', RECHAZADA: 'alerta' }

/** Qué ha pasado con el diagnóstico anotado. CONFLICTO no es «la oficina ya lo tiene»: está guardado en el servidor pero SIN
 *  aplicar, a la espera de que la oficina lo resuelva (fn_conflicto_resolver). La anotación se conserva tal cual. */
const TEXTO_DIAG_PENDIENTE_OFICINA = 'Pendiente de resolución por la oficina'
function estadoDiagnostico(a: Pick<Anotacion, 'estado' | 'ultimo_error'>): { titulo: string; texto: string } {
  switch (a.estado) {
    case 'PENDIENTE': return { titulo: 'Pendiente de enviar', texto: 'Se envía a la oficina en cuanto haya cobertura.' }
    case 'REGISTRADA': return { titulo: 'Recibido en la oficina', texto: 'La oficina ya lo tiene para preparar el presupuesto.' }
    case 'CONFLICTO': return { titulo: TEXTO_DIAG_PENDIENTE_OFICINA,
      texto: 'Llegó después de un cambio de la oficina en el trabajo y todavía no se ha aplicado. Se conserva tal como lo anotaste: la oficina decide si lo aplica.' }
    case 'RECHAZADA': return { titulo: 'No se ha aplicado', texto: a.ultimo_error ?? '' }
  }
}
const VACIO: Borrador = { averia: '', causa: '', necesita: '', horas: '' }
const deDiagnostico = (d: Pick<Diag, 'averia' | 'causa' | 'necesita' | 'horas_estimadas'>): Borrador => ({
  averia: d.averia, causa: d.causa ?? '', necesita: d.necesita ?? '',
  horas: d.horas_estimadas == null ? '' : String(d.horas_estimadas).replace('.', ','),
})
const deAnotacion = (a: Anotacion): Borrador => ({
  averia: String(a.args.averia ?? ''), causa: String(a.args.causa ?? ''), necesita: String(a.args.necesita ?? ''),
  horas: a.args.horas_estimadas == null ? '' : String(a.args.horas_estimadas).replace('.', ','),
})

export function Diagnostico({ cliente }: { cliente: SupabaseClient }) {
  const { estado: sesion } = useSesion()
  const { trabajoId, filaId } = useParams()
  if (sesion.tipo !== 'dentro' || !haceDeTecnico(sesion.perfil.rol)) {
    return <section><h1>Solo para el técnico</h1><p>El diagnóstico lo escribe el técnico en el taller. La oficina lo ve en la ficha del trabajo.</p></section>
  }
  const t = Number(trabajoId); const f = Number(filaId)
  if (!Number.isSafeInteger(t) || t <= 0 || !Number.isSafeInteger(f) || f <= 0) return <section><h1>Equipo no válido</h1></section>
  return <Pantalla key={`${sesion.perfil.id}:${t}:${f}`} cliente={cliente} trabajoId={t} filaId={f} usuarioId={sesion.perfil.id} />
}

async function cargar(cliente: SupabaseClient, trabajoId: number, filaId: number, nav: EstadoNavegacion): Promise<Datos | null> {
  const [fr, tr] = await Promise.all([
    cliente.from('trabajo_equipos').select('id, trabajo_id, equipo_id, cantidad, anulado, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)')
      .eq('id', filaId).maybeSingle(),
    cliente.from('trabajos').select('id, tipo, estado, plan_id').eq('id', trabajoId).maybeSingle(),
  ])
  if (fr.error) throw new Error(fr.error.message)
  if (tr.error) throw new Error(tr.error.message)
  const fila = fr.data as { trabajo_id: number; equipo_id: number | null; cantidad: number; anulado: boolean
    equipos: { modelo: string | null; numero_serie: string | null } | null } | null
  const trabajo = tr.data as { tipo: string; estado: string; plan_id: string | null } | null
  if (!fila || !trabajo || Number(fila.trabajo_id) !== trabajoId || fila.anulado) return null
  const lectura = await leerDiagnosticosFilas(cliente, [filaId])
  return {
    nombre: nombreFila({ equipo_id: fila.equipo_id, cantidad: fila.cantidad, modelo: fila.equipos?.modelo ?? null, numero_serie: fila.equipos?.numero_serie ?? null }),
    tipo: trabajo.tipo, estado: trabajo.estado, cliente: nav.cliente ?? '', centro: nav.centro ?? '', plan_id: trabajo.plan_id,
    vigente: lectura?.get(filaId) ?? null, disponible: lectura !== null,
  }
}

function Pantalla({ cliente, trabajoId, filaId, usuarioId }: { cliente: SupabaseClient; trabajoId: number; filaId: number; usuarioId: string }) {
  const { anotaciones, anotar } = useCola()
  const nav = ((useLocation().state ?? {}) as EstadoNavegacion)
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [b, setB] = useState<Borrador>(VACIO)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [guardada, setGuardada] = useState<string | null>(null)   // clave de la anotación hecha en esta visita

  const mias = anotaciones.filter((a) => a.operacion === 'trabajo_equipo_diagnosticar' && Number(a.args.trabajo_equipo_id) === filaId)
  const ultima = mias.length > 0 ? mias[mias.length - 1] : undefined
  const enviada = guardada ? anotaciones.find((a) => a.clave === guardada) : undefined

  const leer = useCallback(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    cargar(cliente, trabajoId, filaId, nav).then((datos) => {
      if (!vivo) return
      if (!datos) { setCarga({ tipo: 'no' }); return }
      recordarCapacidad(usuarioId, datos.disponible)
      setCarga({ tipo: 'ok', datos, sinRed: false })
    }).catch((e: Error) => {
      if (!vivo) return
      const m = String(e?.message ?? e)
      // Sin cobertura: con lo que trajo el Taller, y solo si el diagnóstico ya estaba en marcha la última vez que se comprobó.
      if (esSinRed(m) && nav.nombre) {
        setCarga({ tipo: 'ok', sinRed: true, datos: { nombre: nav.nombre, tipo: nav.tipo ?? '', estado: 'ABIERTO', cliente: nav.cliente ?? '',
          centro: nav.centro ?? '', plan_id: nav.plan_id, vigente: null, disponible: capacidadConfirmada(usuarioId) } })
      } else setCarga({ tipo: 'error', mensaje: m })
    })
    return () => { vivo = false }
    // nav: solo al abrir la pantalla (lo que trajo el Taller no cambia).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, trabajoId, filaId, usuarioId])
  useEffect(() => leer(), [leer])

  // Al cargar: lo último que se anotó en este móvil (si aún no ha llegado) o el diagnóstico vigente, para corregirlo.
  const listo = carga.tipo === 'ok'
  useEffect(() => {
    if (carga.tipo !== 'ok') return
    // CONFLICTO también: no está aplicado (el vigente no lo incluye), así que se parte de lo que anotó el técnico.
    const pendiente = ultima && ultima.estado !== 'REGISTRADA' ? ultima : undefined
    setB(pendiente ? deAnotacion(pendiente) : carga.datos.vigente ? deDiagnostico(carga.datos.vigente) : VACIO)
    // Solo al terminar de cargar: luego manda lo que escribe el técnico.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo])

  const volver = <Link className="cab-trabajo-enlace" to="/taller">← Taller</Link>
  if (carga.tipo === 'cargando') return <section className="diagnostico">{volver}<p className="suave">Cargando el equipo…</p></section>
  if (carga.tipo === 'no') return <section className="diagnostico">{volver}<h1>Equipo no disponible</h1><p>No está en este trabajo o el trabajo no es tuyo.</p></section>
  if (carga.tipo === 'error') {
    return (
      <section className="diagnostico">{volver}
        <p className="aviso-linea" role="status">No se ha podido leer el equipo ({carga.mensaje}). <button className="secundario" onClick={() => { leer() }}>Reintentar</button></p>
      </section>
    )
  }
  const d = carga.datos
  const abierto = d.estado === 'ABIERTO'
  const valeTipo = !d.tipo || seDiagnostica(d.tipo)

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    const r = argsDiagnostico(filaId, b)
    if ('error' in r) { setError(r.error); return }
    setOcupado(true)
    try {
      setGuardada(await anotar('trabajo_equipo_diagnosticar', r.args, `Diagnóstico · ${d.nombre} · trabajo ${trabajoId}`))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  const campo = (k: keyof Borrador) => ({ value: b[k], onChange: (e: { target: { value: string } }) => setB((x) => ({ ...x, [k]: e.target.value })) })

  return (
    <section className="diagnostico">
      <CabeceraTrabajo etiqueta="Diagnóstico" trabajoId={trabajoId} tipo={d.tipo || nav.tipo} cliente={d.cliente} centro={d.centro}
        planId={d.plan_id} accion={volver} supabase={carga.sinRed ? undefined : cliente} />
      <h2 className="diag-equipo">{d.nombre}</h2>
      {d.vigente && !enviada && <p><Insignia tono="info">{TEXTO_DIAGNOSTICADO}</Insignia></p>}
      <p className="aviso-linea diag-aviso" role="note">{TEXTO_SOLO_DIAGNOSTICO}</p>
      {carga.sinRed && <p className="aviso-linea" role="status">Sin conexión: el diagnóstico se guarda en el móvil y se envía solo en cuanto haya cobertura.</p>}

      {!enviada && ultima?.estado === 'CONFLICTO' && (
        <AvisoMovil tono="info" titulo={TEXTO_DIAG_PENDIENTE_OFICINA}>{estadoDiagnostico(ultima).texto}</AvisoMovil>
      )}

      {!d.disponible ? <p className="aviso-linea" role="status">{TEXTO_NO_DISPONIBLE}</p>
        : !abierto ? <p className="aviso-linea" role="status">El trabajo ya no está abierto: el diagnóstico ya no se puede cambiar desde el móvil.</p>
        : !valeTipo ? <p className="aviso-linea" role="status">El diagnóstico es de los trabajos de reparación y de diagnóstico.</p>
        : enviada ? (
          <TarjetaMovil className="bloque diag-hecho" etiqueta="Diagnóstico guardado">
            <p role="status"><strong>Diagnóstico guardado.</strong> <Pildora tono={TONO[enviada.estado]}>{estadoDiagnostico(enviada).titulo}</Pildora></p>
            <AvisoMovil tono={TONO[enviada.estado]}>{estadoDiagnostico(enviada).texto}</AvisoMovil>
            <div className="botones">
              <Link className="boton" to="/taller">Volver al taller</Link>
              <button type="button" className="secundario" onClick={() => setGuardada(null)}>Corregir</button>
            </div>
          </TarjetaMovil>
        ) : (
          <form className="bloque diag-form" onSubmit={(e) => void enviar(e)} aria-label="Diagnóstico del equipo">
            {ultima && ultima.estado !== 'REGISTRADA' && ultima.estado !== 'CONFLICTO' && (
              <p className="pequeno">Último diagnóstico anotado en este móvil: <span className={`estado ${CLASE[ultima.estado]}`}>{TEXTO_ESTADO[ultima.estado]}</span>
                {ultima.estado === 'RECHAZADA' && ultima.ultimo_error ? ` · ${ultima.ultimo_error}` : ''}</p>
            )}
            <label className="campo">Qué le pasa al equipo
              <textarea rows={4} aria-required="true" placeholder="Lo que se observa" {...campo('averia')} />
            </label>
            <label className="campo">Causa
              <textarea rows={3} placeholder="Por qué falla" {...campo('causa')} />
            </label>
            <label className="campo">Qué haría falta
              <textarea rows={3} placeholder="Piezas y trabajo necesarios" {...campo('necesita')} />
            </label>
            <label className="campo">Tiempo de trabajo estimado (horas)
              <input inputMode="decimal" placeholder="Por ejemplo, 1,5" {...campo('horas')} />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="boton-grande diag-enviar" disabled={ocupado}>
              {ocupado ? 'Guardando…' : d.vigente || ultima ? 'Enviar diagnóstico corregido a la oficina' : 'Enviar diagnóstico a la oficina'}
            </button>
          </form>
        )}

      <div className="bloque diag-fotos">
        <h3>Fotos</h3>
        <FotosRegistro tabla="trabajo_equipos" registroId={filaId} descripcion={`Foto · ${d.nombre} · trabajo ${trabajoId}`}
          texto={TEXTO_FOTO_EQUIPO} ayuda="Del equipo y de la avería: la oficina las ve con el diagnóstico." desactivado={!abierto} />
      </div>
    </section>
  )
}
