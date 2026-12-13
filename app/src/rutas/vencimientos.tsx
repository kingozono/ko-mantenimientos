import { SoloOficina } from '../componentes/Guardas'
import { Vencimientos } from '../pantallas/Vencimientos'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'vencimientos', elemento: ({ cliente, perfil }) => <SoloOficina><Vencimientos cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'planificacion', texto: 'Agenda Planes', orden: 20, para: 'oficina', icono: 'calendario', ayuda: 'Vencimientos de los planes (lista) y previsión del año por meses y trimestres; de aquí salen los pedidos' } },
]
