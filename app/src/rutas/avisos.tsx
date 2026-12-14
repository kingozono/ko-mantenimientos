import { SoloOficina } from '../componentes/Guardas'
import { Avisos } from '../pantallas/Avisos'
import type { RutaPantalla } from './tipos'

// Avisos (#114): llamadas recibidas de clientes. Oficina y administración (la base de datos lo exige igualmente).
export const rutas: RutaPantalla[] = [
  { ruta: 'avisos', elemento: ({ cliente, perfil }) => <SoloOficina><Avisos cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'planificacion', texto: 'Avisos', orden: 25, para: 'oficina', icono: 'campana', ayuda: 'Llamadas que recibimos del cliente: incidencia, pedido de mantenimiento, reparación o presupuesto' } },
]
