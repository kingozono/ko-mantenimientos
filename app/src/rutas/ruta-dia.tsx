import { SoloTecnico } from '../componentes/Guardas'
import { AvisoFicharEntrada } from '../componentes/AvisoFicharEntrada'
import { RutaDia } from '../pantallas/RutaDia'
import { RutaDeTecnico } from '../pantallas/RutaDeTecnico'
import { RutaConSeguimiento } from '../pantallas/RutaConSeguimiento'
import { usePc } from '../lib/pantalla'
import { puedeVerSeguimiento } from '../lib/seguimientoAcceso'
import { esOficina } from '../lib/sesion'
import { Salidas } from '../pantallas/Salidas'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import type { RutaPantalla } from './tipos'

/** La ruta de siempre de cada perfil; en el PC, si puede ver el seguimiento (lib/seguimientoAcceso.ts), con la pestaña
 *  «Seguimiento de hoy» delante. Quien no tiene ruta propia (la Oficina, desde el 15/12) solo tiene esa pestaña. */
function RutaDelDia({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const pc = usePc()
  const miRuta = perfil.rol === 'administracion' ? <RutaDeTecnico cliente={cliente} />
    : perfil.rol === 'tecnico' ? <SoloTecnico>{(id) => <><AvisoFicharEntrada cliente={cliente} perfil={perfil} /><RutaDia cliente={cliente} usuarioId={id} tecnico={perfil.nombre} /></>}</SoloTecnico>
    : null
  // Encargo 1 de la estructura: en el PC, «Salidas» es una pestaña de Rutas para la oficina (la misma pantalla).
  const salidas = esOficina(perfil.rol) ? <Salidas cliente={cliente} /> : null
  if (pc && puedeVerSeguimiento(perfil.rol)) return <RutaConSeguimiento cliente={cliente} perfil={perfil} miRuta={miRuta} salidas={salidas} />
  return miRuta ?? <SoloTecnico>{() => null}</SoloTecnico>
}

export const rutas: RutaPantalla[] = [
  // Técnico: su ruta. Administración (trabajo de campo): la del técnico que elija.
  { ruta: 'ruta', elemento: ({ cliente, perfil }) => <RutaDelDia cliente={cliente} perfil={perfil} />,
    menu: { grupo: 'planificar', texto: 'Ruta del día', textoPc: 'Rutas', orden: 40, activaTambien: ['/salidas'], para: 'campo_o_oficina_pc', barra: { orden: 10, texto: 'Ruta', icono: 'chincheta' }, icono: 'ruta-dia', ayuda: 'Paradas del día: cómo llegar, llamar y registrar la recogida o la entrega' } },
]
