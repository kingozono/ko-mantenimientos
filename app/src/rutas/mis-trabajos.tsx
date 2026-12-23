import { SoloTecnico } from '../componentes/Guardas'
import { AvisoFicharEntrada } from '../componentes/AvisoFicharEntrada'
import { MisTrabajos } from '../pantallas/MisTrabajos'
import type { RutaPantalla } from './tipos'

// Solo del técnico. Desde aquí se llega al cierre de los trabajos sin parada ni equipos en el taller (P1-3 de #508).
export const rutas: RutaPantalla[] = [
  { ruta: 'mis-trabajos', elemento: ({ cliente, perfil }) => <SoloTecnico>{(id) => <><AvisoFicharEntrada cliente={cliente} perfil={perfil} /><MisTrabajos cliente={cliente} usuarioId={id} /></>}</SoloTecnico>,
    menu: { grupo: 'seguir', texto: 'Mis trabajos', orden: 53, para: 'tecnico', barra: { orden: 20, texto: 'Trabajos', icono: 'portapapeles' }, icono: 'maletin',
      ayuda: 'Tus trabajos abiertos, por tipo, y cómo seguir con cada uno' } },
]
