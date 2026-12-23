// «Salida de hoy» (23/12/2026, administración: «si hay salidas, ¿dónde se ven?»): tarjeta compacta arriba en «Mis trabajos» del
// técnico, en el móvil, cuando tiene salida hoy. Misma lectura que la Ruta del día (lib/ruta · cargarRuta) y misma regla de
// «hecha» y «siguiente» (lib/siguienteParada). Solo lee. Sin salida hoy no sale nada; si la lectura falla, tampoco (y no rompe:
// la Ruta del día ya avisa del error). [C-MÓVIL · piezas V1.2]
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarRuta, hoyEnEspana, type Ruta } from '../../lib/ruta'
import { anotadaEnCola, aplazadaEnCola, situacionSig } from '../../lib/siguienteParada'
import { useColaSiHay } from '../../lib/cola/ProveedorCola'
import { usePc } from '../../lib/pantalla'
import { TarjetaMovil } from './PiezasMovil'

type AnotacionMinima = { operacion: string; estado: string; args: Record<string, unknown> }
export type ResumenSalida = { paradas: number; hechas: number; siguiente: { centro: string; hora: string | null } | null }

/** Resumen de la salida de hoy, o null si no hay salida. Cuentan las paradas vigentes (ni canceladas ni aplazadas), como en la Ruta. */
export function resumenSalida(ruta: Ruta, anotaciones: readonly AnotacionMinima[] = []): ResumenSalida | null {
  if (ruta.salidas.length === 0) return null
  const anotada = anotadaEnCola(anotaciones), aplazada = aplazadaEnCola(anotaciones)
  const situ = ruta.paradas.map((p) => ({ p, s: situacionSig(p, anotada, aplazada) }))
  const activas = situ.filter((x) => x.s !== 'CANCELADA' && x.s !== 'APLAZADA')
  const sig = activas.find((x) => x.s !== 'HECHA')?.p
  return {
    paradas: activas.length,
    hechas: activas.filter((x) => x.s === 'HECHA').length,
    siguiente: sig ? { centro: sig.centro || sig.cliente || sig.plan_id, hora: sig.cita_hora ? sig.cita_hora.slice(0, 5) : null } : null,
  }
}

export function textoResumenSalida(r: ResumenSalida): string {
  const partes = [`Hoy: ${r.paradas} ${r.paradas === 1 ? 'parada' : 'paradas'}`, `${r.hechas} ${r.hechas === 1 ? 'hecha' : 'hechas'}`]
  if (r.siguiente) partes.push(`siguiente: ${r.siguiente.centro}${r.siguiente.hora ? ` ${r.siguiente.hora}` : ''}`)
  else if (r.paradas > 0) partes.push('ruta hecha')
  return partes.join(' · ')
}

export function SalidaDeHoy({ cliente, usuarioId }: { cliente: SupabaseClient; usuarioId: string }) {
  const pc = usePc()
  const cola = useColaSiHay()
  const [ruta, setRuta] = useState<Ruta | null>(null)
  useEffect(() => {
    if (pc) return
    let vivo = true
    cargarRuta(cliente, usuarioId, hoyEnEspana()).then((r) => { if (vivo) setRuta(r) }).catch(() => { if (vivo) setRuta(null) })
    return () => { vivo = false }
  }, [cliente, usuarioId, pc])
  if (pc || !ruta) return null
  const r = resumenSalida(ruta, cola?.anotaciones ?? [])
  if (!r) return null
  return (
    <TarjetaMovil ajustada className="mv-salida-hoy" etiqueta="Salida de hoy">
      <p className="mv-salida-hoy-texto"><strong>Salida de hoy</strong><br />{textoResumenSalida(r)}</p>
      <Link to="/ruta" className="mv-boton secundario">Ver la ruta</Link>
    </TarjetaMovil>
  )
}
