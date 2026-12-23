// Aviso «No has fichado la entrada» (encargo de administración, 23/12/2026): arriba en la Ruta del día y en Mis trabajos
// del técnico. Solo recuerda: el botón lleva a Mi jornada (/jornada), donde se ficha con la hora del servidor y, si está
// activado, el punto de ubicación. Aquí NO se ficha nunca.
// No sale si el registro está apagado, la persona no ficha o no está dada de alta, ya está trabajando o en pausa, o es de
// oficina o administración (también con una vista prestada). Sin conexión o si falla la lectura, tampoco: mejor no avisar
// que avisar en falso, y nunca rompe la pantalla en la que va.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { debeFicharEntrada } from '../lib/jornada'
import { esOficina, useSesion, type Perfil } from '../lib/sesion'

export function AvisoFicharEntrada({ cliente, perfil }: { cliente: SupabaseClient; perfil: Pick<Perfil, 'id' | 'rol' | 'rolReal'> }) {
  const [mostrar, setMostrar] = useState(false)
  const deOficina = esOficina(perfil.rolReal ?? perfil.rol)
  useEffect(() => {
    setMostrar(false)
    if (deOficina || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    let vivo = true
    debeFicharEntrada(cliente, perfil.id).then((si) => { if (vivo) setMostrar(si) }, () => { /* sin aviso */ })
    return () => { vivo = false }
  }, [cliente, perfil.id, deOficina])
  if (!mostrar) return null
  return (
    <div className="aviso-fichar" role="status">
      <p className="aviso-fichar-texto">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
        </svg>
        <strong>No has fichado la entrada</strong>
      </p>
      <Link to="/jornada" className="boton aviso-fichar-boton">Fichar entrada</Link>
    </div>
  )
}

/** Perfil de la sesión si la pantalla va dentro de la app; fuera (una pantalla montada sola en una prueba), ninguno. */
function usePerfilSiHay(): Perfil | null {
  try {
    const { estado } = useSesion()
    return estado.tipo === 'dentro' ? estado.perfil : null
  } catch { return null }
}

/** El aviso montado dentro de la propia pantalla (Ruta del día, Mis trabajos), con el perfil de la sesión. Sin sesión, nada. */
export function AvisoFicharEntradaAqui({ cliente }: { cliente: SupabaseClient }) {
  const perfil = usePerfilSiHay()
  return perfil ? <AvisoFicharEntrada cliente={cliente} perfil={perfil} /> : null
}
