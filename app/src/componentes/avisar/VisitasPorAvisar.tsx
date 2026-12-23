// El mismo «Avisar» fuera de su pantalla: en la salida (EditarSalida), su ruta (RutaSalida) y la ficha del trabajo.
// Lee las visitas por salida o por trabajo y enseña su aviso y su respuesta; el registro es el de siempre (AvisarVisita).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { conAvisos, type VisitaAviso, type VisitasLeidas } from '../../lib/avisoVisita'
import { hoyEnEspana } from '../../lib/fechas'
import { cargarVisitasDe } from '../../lib/llamadas'
import { citaTexto } from '../../lib/plantillasAviso'
import { esOficina, useSesion } from '../../lib/sesion'
import { TarjetaFicha } from '../ficha/PiezasFicha'
import { AvisarVisita } from './AvisarVisita'
import { DetalleAviso, InsigniasVisita } from './EstadoVisita'

type De = { salidaId: number } | { trabajoId: number; planId: string | null }
export type Visitas = { leidas: VisitasLeidas | null; error: string | null; usuarioId: string; rol: string; recargar: () => Promise<void> }

/** Visitas de hoy en adelante de una salida o un trabajo, sin cerrar. `de` nulo: no se lee nada. Solo oficina y administración. */
export function useVisitas(cliente: SupabaseClient, de: De | null, vez: unknown = 0): Visitas {
  const { estado: sesion } = useSesion()
  const rol = sesion.tipo === 'dentro' ? sesion.perfil.rol : ''
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const [leidas, setLeidas] = useState<VisitasLeidas | null>(null)
  const [error, setError] = useState<string | null>(null)
  const clave = de && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol) ? JSON.stringify(de) : ''
  const turno = useRef(0)
  const recargar = useCallback(async () => {
    const mio = ++turno.current
    if (!clave) { setLeidas(null); return }
    try {
      const hoy = hoyEnEspana()
      const salidas = (await cargarVisitasDe(cliente, JSON.parse(clave) as De)).filter((s) => s.fecha >= hoy && s.estado !== 'CERRADA')
      const l = await conAvisos(cliente, salidas, hoy)
      if (mio === turno.current) { setLeidas(l); setError(null) }
    } catch (e) {
      if (mio === turno.current) { setLeidas(null); setError((e as Error).message) }
    }
  }, [cliente, clave])
  useEffect(() => { void recargar(); return () => { turno.current++ } }, [recargar, vez])
  return { leidas, error, usuarioId, rol, recargar }
}

const ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}

/** Aviso, respuesta y el botón «Avisar», que despliega las tres formas de hacerlo. */
export function AvisoDeVisita({ cliente, visitas, visita, bloqueado, conRespuesta }: {
  cliente: SupabaseClient; visitas: Visitas; visita: VisitaAviso
  /** Por qué no se puede avisar ahora (p. ej. cambios sin guardar). */
  bloqueado?: string | null
  conRespuesta?: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  if (!visitas.leidas) return null
  return (
    <div className="av av-en-fila">
      <div className="av-en-fila-cab">
        <InsigniasVisita v={visita} disponible={visitas.leidas.disponible} conRespuesta={conRespuesta} />
        <button type="button" className="secundario" aria-expanded={abierto} disabled={!!bloqueado} onClick={() => { setAbierto(!abierto); setAviso(null) }}>
          {abierto ? 'Cerrar' : 'Avisar'}
        </button>
      </div>
      {bloqueado && <p className="av-nota">{bloqueado}</p>}
      {!bloqueado && <DetalleAviso v={visita} />}
      {aviso && <p className="av-hecho" role="status">{aviso}</p>}
      {abierto && !bloqueado && (
        <AvisarVisita cliente={cliente} usuarioId={visitas.usuarioId} rol={visitas.rol} visita={visita} disponible={visitas.leidas.disponible}
          alCambiar={async (t) => { await visitas.recargar(); setAviso(t) }} />
      )}
    </div>
  )
}

/** Tarjeta con las visitas previstas y su aviso (ruta de la salida y ficha del trabajo). Sin visitas, no sale nada. */
export function VisitasPorAvisar({ cliente, de, titulo }: { cliente: SupabaseClient; de: De; titulo: string }) {
  const visitas = useVisitas(cliente, de)
  const { leidas, error } = visitas
  if (error) return <div className="fv"><p className="av-error" role="alert">No se han podido leer los avisos de las visitas: {error}</p></div>
  const lista = leidas ? [...leidas.salidas.flatMap((s) => s.paradas), ...leidas.canceladas].filter((p) => p.confirmacion !== 'APLAZADA' || !p.aplazada_a) : []
  if (lista.length === 0) return null
  return (
    <TarjetaFicha titulo={titulo} clase="av-tarjeta">
      <ul className="av-previstas">
        {lista.map((v) => (
          <li key={v.id} aria-label={`Visita ${v.plan_id}`}>
            <p><strong>{ACCION[v.accion] ?? v.accion} · {citaTexto({ fecha: v.fecha, hora: v.cita_hora })}</strong></p>
            {'salidaId' in de && <p className="av-nota">{[v.cliente, v.centro].filter(Boolean).join(' · ')}</p>}
            <AvisoDeVisita cliente={cliente} visitas={visitas} visita={v} />
          </li>
        ))}
      </ul>
    </TarjetaFicha>
  )
}
