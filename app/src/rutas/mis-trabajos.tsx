import { SoloTecnico } from '../componentes/Guardas'
import { MisTrabajos } from '../pantallas/MisTrabajos'
import type { RutaPantalla } from './tipos'

// Solo del técnico. Desde aquí se llega al cierre de los trabajos sin parada ni equipos en el taller (P1-3 de #508).
export const rutas: RutaPantalla[] = [
  { ruta: 'mis-trabajos', elemento: ({ cliente }) => <SoloTecnico>{(id) => <MisTrabajos cliente={cliente} usuarioId={id} />}</SoloTecnico>,
    menu: { grupo: 'operativa', texto: 'Mis trabajos', orden: 56, para: 'tecnico', icono: 'maletin',
      ayuda: 'Tus trabajos abiertos que terminas desde el móvil: incidencia, diagnóstico, asistencia remota, fabricación, alquiler, interno' } },
]
