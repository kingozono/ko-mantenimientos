import { SoloTecnico } from '../componentes/Guardas'
import { RutaDia } from '../pantallas/RutaDia'
import { RutaDeTecnico } from '../pantallas/RutaDeTecnico'
import { RutaConSeguimiento } from '../pantallas/RutaConSeguimiento'
import { usePc } from '../lib/pantalla'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import type { RutaPantalla } from './tipos'

/** La ruta de siempre de cada perfil; en el PC, si puede ver el seguimiento (lib/seguimientoAcceso.ts), con la pestaña
 *  «Seguimiento de hoy» delante. Quien no tiene ruta propia (Oficina, si algún día lo ve) solo tiene esa pestaña. */
function RutaDelDia({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const pc = usePc()
  const miRuta = perfil.rol === 'administracion' ? <RutaDeTecnico cliente={cliente} />
    : perfil.rol === 'tecnico' ? <SoloTecnico>{(id) => <RutaDia cliente={cliente} usuarioId={id} tecnico={perfil.nombre} />}</SoloTecnico>
    : null
  if (pc && puedeVerSeguimiento(perfil.rol)) return <RutaConSeguimiento cliente={cliente} perfil={perfil} miRuta={miRuta} />
  return miRuta ?? <SoloTecnico>{() => null}</SoloTecnico>
}

export const rutas: RutaPantalla[] = [
  // Técnico: su ruta. Administración (trabajo de campo): la del técnico que elija.
  { ruta: 'ruta', elemento: ({ cliente, perfil }) => <RutaDelDia cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'planificacion', texto: 'Ruta del día', orden: 50, para: 'campo_o_oficina_pc', icono: 'ruta-dia', ayuda: 'Paradas del día: cómo llegar, llamar y registrar la recogida o la entrega' } },
]
