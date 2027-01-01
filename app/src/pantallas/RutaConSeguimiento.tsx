// «Rutas» en el PC: «Seguimiento de hoy» (solo lectura), «Mi ruta» (la de siempre, sin cambios) y, para la oficina,
// «Salidas» (la pantalla de siempre, montada aquí: encargo 1 de la estructura; /salidas sigue respondiendo).
// Quién ve el seguimiento: lib/seguimientoAcceso.ts (Administración y Oficina desde el 15/12). [C-PC]
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { SeguimientoRuta } from './SeguimientoRuta'
import { esAccionFiltro } from '../lib/seguimientoRuta'

export const VISTA_SEGUIMIENTO = 'seguimiento'
export const VISTA_MI_RUTA = 'mi-ruta'
export const VISTA_SALIDAS = 'salidas'

/** `miRuta`: la pantalla de siempre de este perfil (null si no tiene ruta propia: solo verá el seguimiento). */
export function RutaConSeguimiento({ cliente, miRuta, salidas = null }: {
  cliente: SupabaseClient; perfil: Perfil; miRuta: React.ReactNode | null; salidas?: React.ReactNode | null
}) {
  const [params] = useSearchParams()
  const pedida = params.get('vista')
  const vista = miRuta && pedida === VISTA_MI_RUTA ? VISTA_MI_RUTA : salidas && pedida === VISTA_SALIDAS ? VISTA_SALIDAS : VISTA_SEGUIMIENTO
  // Desde el Panel («Entregas previstas»): solo esa acción. Al cambiar de pestaña, el filtro no se arrastra.
  const pedidaAccion = params.get('accion')
  const accion = esAccionFiltro(pedidaAccion) ? pedidaAccion : null
  const a = (v: string) => { const p = new URLSearchParams(params); p.set('vista', v); p.delete('accion'); return `/ruta?${p.toString()}` }
  return (
    <section className="ruta-con-seguimiento">
      <CabeceraPantalla etiqueta="Planificar" titulo="Rutas" sub="Cómo van las salidas de hoy y la preparación de las próximas."
        acciones={salidas && <Link className="boton" to="/salidas/nueva">Preparar salida</Link>} />
      <nav className="pestanas-ruta" aria-label="Rutas">
        <Link to={a(VISTA_SEGUIMIENTO)} className={vista === VISTA_SEGUIMIENTO ? 'activa' : ''} aria-current={vista === VISTA_SEGUIMIENTO ? 'page' : undefined}>Seguimiento de hoy</Link>
        {miRuta && <Link to={a(VISTA_MI_RUTA)} className={vista === VISTA_MI_RUTA ? 'activa' : ''} aria-current={vista === VISTA_MI_RUTA ? 'page' : undefined}>Mi ruta</Link>}
        {salidas && <Link to={a(VISTA_SALIDAS)} className={vista === VISTA_SALIDAS ? 'activa' : ''} aria-current={vista === VISTA_SALIDAS ? 'page' : undefined}>Salidas</Link>}
      </nav>
      {vista === VISTA_SEGUIMIENTO ? <SeguimientoRuta cliente={cliente} enPestana accion={accion} /> : vista === VISTA_SALIDAS ? salidas : miRuta}
    </section>
  )
}
