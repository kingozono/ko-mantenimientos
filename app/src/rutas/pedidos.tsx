import { SoloOficina } from '../componentes/Guardas'
import { Pedidos, PrepararPedidos } from '../pantallas/Pedidos'
import type { RutaPantalla } from './tipos'

// Pedidos para el ERP (#118): oficina y administración (la base de datos lo exige igualmente).
export const rutas: RutaPantalla[] = [
  { ruta: 'pedidos', elemento: ({ cliente, perfil }) => <SoloOficina><Pedidos cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { texto: 'Pedidos', orden: 45, para: 'oficina', icono: 'pedido',
      ayuda: 'Preparar los pedidos para el ERP y los ficheros generados: descargar, marcar importado o retirar' } },
  { ruta: 'pedidos/preparar', elemento: ({ cliente, perfil }) => <SoloOficina><PrepararPedidos cliente={cliente} perfil={perfil} /></SoloOficina> },
]
