import { SoloTecnico } from '../componentes/Guardas'
import { RutaDia } from '../pantallas/RutaDia'
import { RutaDeTecnico } from '../pantallas/RutaDeTecnico'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  // Técnico: su ruta. Administración (trabajo de campo): la del técnico que elija.
  { ruta: 'ruta', elemento: ({ cliente, perfil }) => perfil.rol === 'administracion' ? <RutaDeTecnico cliente={cliente} />
    : <SoloTecnico>{(id) => <RutaDia cliente={cliente} usuarioId={id} tecnico={perfil.nombre} />}</SoloTecnico>,
    menu: { grupo: 'planificacion', texto: 'Ruta del día', orden: 50, para: 'campo', icono: 'ruta', ayuda: 'Paradas del día: cómo llegar, llamar y registrar la recogida o la entrega' } },
]
