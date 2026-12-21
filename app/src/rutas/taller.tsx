import { Taller } from '../pantallas/Taller'
import type { RutaPantalla } from './tipos'

// Del técnico y administración (trabajo en el taller); #374 (PC B-2): la oficina ve el tablero del taller.
// La propia pantalla decide qué ve cada perfil (y se monta de nuevo por usuario).
export const rutas: RutaPantalla[] = [
  { ruta: 'taller', elemento: ({ cliente }) => <Taller cliente={cliente} />,
    menu: { grupo: 'seguir', texto: 'Taller', orden: 52, para: 'campo_o_oficina_pc', donde: 'movil', mas: 'trabajo', icono: 'taller', ayuda: 'Equipos en el taller: terminar, dejar pendiente o rectificar' } },
]
