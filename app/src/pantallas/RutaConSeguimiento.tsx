// Ruta del día con dos pestañas en el PC: «Seguimiento de hoy» (solo lectura) y «Mi ruta» (la de siempre, sin cambios).
// Quién ve el seguimiento: lib/seguimientoAcceso.ts (Administración y Oficina desde el 15/12). [C-PC]
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { SeguimientoRuta } from './SeguimientoRuta'

export const VISTA_SEGUIMIENTO = 'seguimiento'
export const VISTA_MI_RUTA = 'mi-ruta'

/** `miRuta`: la pantalla de siempre de este perfil (null si no tiene ruta propia: solo verá el seguimiento). */
export function RutaConSeguimiento({ cliente, miRuta }: { cliente: SupabaseClient; perfil: Perfil; miRuta: React.ReactNode | null }) {
  const [params] = useSearchParams()
  const vista = miRuta && params.get('vista') === VISTA_MI_RUTA ? VISTA_MI_RUTA : VISTA_SEGUIMIENTO
  const a = (v: string) => { const p = new URLSearchParams(params); p.set('vista', v); return `/ruta?${p.toString()}` }
  return (
    <section className="ruta-con-seguimiento">
      <TituloSeccion etiqueta="Rutas" titulo="Ruta del día" sub="Cómo van las salidas de hoy, según lo que registran los técnicos." />
      <nav className="pestanas-ruta" aria-label="Ruta del día">
        <Link to={a(VISTA_SEGUIMIENTO)} className={vista === VISTA_SEGUIMIENTO ? 'activa' : ''} aria-current={vista === VISTA_SEGUIMIENTO ? 'page' : undefined}>Seguimiento de hoy</Link>
        {miRuta && <Link to={a(VISTA_MI_RUTA)} className={vista === VISTA_MI_RUTA ? 'activa' : ''} aria-current={vista === VISTA_MI_RUTA ? 'page' : undefined}>Mi ruta</Link>}
      </nav>
      {vista === VISTA_SEGUIMIENTO ? <SeguimientoRuta cliente={cliente} enPestana /> : miRuta}
    </section>
  )
}
