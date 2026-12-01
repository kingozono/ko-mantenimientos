import { SoloTecnico } from '../componentes/Guardas'
import { RutaDia } from '../pantallas/RutaDia'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'ruta', elemento: ({ cliente, perfil }) => <SoloTecnico>{(id) => <RutaDia cliente={cliente} usuarioId={id} tecnico={perfil.nombre} />}</SoloTecnico>,
    menu: { texto: 'Ruta', orden: 20, para: 'tecnico', icono: 'ruta', ayuda: 'Paradas del día: cómo llegar, llamar y registrar la recogida o la entrega' } },
]
