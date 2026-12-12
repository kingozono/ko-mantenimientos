import { SoloOficina } from '../componentes/Guardas'
import { Vencimientos } from '../pantallas/Vencimientos'
import type { RutaPantalla } from './tipos'

export const rutas: RutaPantalla[] = [
  { ruta: 'vencimientos', elemento: ({ cliente }) => <SoloOficina><Vencimientos cliente={cliente} /></SoloOficina>,
    menu: { texto: 'Agenda Planes', orden: 20, para: 'oficina', icono: 'calendario', ayuda: 'Vencimientos de los planes (lista) y previsión del año por meses y trimestres; de aquí salen los pedidos' } },
]
