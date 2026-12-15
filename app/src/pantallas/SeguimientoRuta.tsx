// Seguimiento de las rutas de hoy, en PC y solo para Administración (solo lectura). [C-PC]
// Sin ubicación del técnico: la posición se deduce de lo registrado. Pantalla aislada: no toca Ruta del día.
import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useSesion } from '../lib/sesion'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { usePc } from '../lib/pantalla'
import { hoyEnEspana } from '../lib/fechas'
import { cargarSeguimiento, horaEspana, type SeguimientoLeido } from '../lib/seguimientoRuta'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { TarjetaSeguimiento } from '../componentes/seguimiento/TarjetaSeguimiento'

/** Quién lo ve lo decide `lib/seguimientoAcceso.ts` (Administración y Oficina desde el 15/12). */
export function SoloAdministracion({ children }: { children: React.ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && puedeVerSeguimiento(estado.perfil.rol)) return <>{children}</>
  return <section><h1>Solo para Administración y Oficina</h1><p>Esta pantalla es de Administración y de la Oficina.</p></section>
}

/** Solo en PC (≥ 1024 px): en el móvil no se enseña ni se lee nada. */
export function SoloPc({ children }: { children: React.ReactNode }) {
  const pc = usePc()
  if (pc) return <>{children}</>
  return <section><h1>Solo en PC</h1><p>El seguimiento de rutas se ve desde un ordenador.</p></section>
}

export function SeguimientoRuta({ cliente, enPestana = false }: { cliente: SupabaseClient; enPestana?: boolean }) {
  const [datos, setDatos] = useState<SeguimientoLeido | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const hoy = hoyEnEspana()

  const leer = useCallback(() => {
    let vivo = true
    setCargando(true); setError(null)
    cargarSeguimiento(cliente, hoy)
      .then((d) => vivo && setDatos(d))
      .catch((e: Error) => vivo && setError(e.message))
      .finally(() => vivo && setCargando(false))
    return () => { vivo = false }
  }, [cliente, hoy])
  useEffect(() => leer(), [leer])

  return (
    <section>
      <div className="titulo-con-accion">
        {enPestana ? <h2 className="seg-titulo-pestana">Seguimiento de hoy</h2>
          : <TituloSeccion etiqueta="Rutas" titulo="Seguimiento de hoy"
              sub="Qué ha registrado cada técnico hoy. No muestra su ubicación: la posición se deduce de lo registrado." />}
        <button type="button" className="secundario" onClick={() => leer()} disabled={cargando}>{cargando ? 'Actualizando…' : 'Actualizar'}</button>
      </div>
      <p className="seg-aviso seg-aviso-general">Sin ubicación exacta del técnico: la posición se deduce de lo que registra en su ruta
        (recogidas, entregas, aplazamientos). Si el móvil no tiene cobertura, lo anotado llega más tarde.</p>
      {error && <p className="error" role="alert">No se ha podido leer el seguimiento: {error}</p>}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && datos.grupos.length === 0 && <p>No hay salidas para hoy.</p>}
      {datos && datos.grupos.length > 0 && (
        <>
          <div className="seg-rejilla">
            {datos.grupos.map((g) => (
              <TarjetaSeguimiento key={g.clave} g={g} tecnico={g.tecnicoId ? (datos.tecnicos[g.tecnicoId] ?? 'Técnico') : 'Sin técnico'} />
            ))}
          </div>
          <p className="suave">Leído a las {horaEspana(datos.leidoEn)}. Solo lectura: nada de esta pantalla cambia datos.</p>
        </>
      )}
    </section>
  )
}
