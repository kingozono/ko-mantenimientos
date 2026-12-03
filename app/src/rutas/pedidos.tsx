import { SoloOficina } from '../componentes/Guardas'
import { Pedidos, PrepararPedidos } from '../pantallas/Pedidos'
import { BorradoresPedidos } from '../pantallas/BorradoresPedidos'
import type { RutaPantalla } from './tipos'

// Pedidos para el ERP (#118): oficina y administración (la base de datos lo exige igualmente).
export const rutas: RutaPantalla[] = [
  { ruta: 'pedidos', elemento: ({ cliente, perfil }) => <SoloOficina><Pedidos cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { texto: 'Pedidos para Líder', orden: 45, para: 'oficina', icono: 'pedido',
      ayuda: 'Preparar los pedidos para el ERP y los ficheros generados: descargar, marcar importado o retirar' } },
  { ruta: 'pedidos/preparar', elemento: ({ cliente, perfil }) => <SoloOficina><PrepararPedidos cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'pedidos/borradores', elemento: ({ cliente, perfil }) => <BorradoresPedidos cliente={cliente} perfil={perfil} />,
    menu: { texto: 'Borradores de pedidos', orden: 45, para: 'tecnico', icono: 'pedido',
      ayuda: 'Preparar referencias y cantidades para los trabajos a tu alcance' } },
  { ruta: 'pedidos/borradores/:trabajoId', elemento: ({ cliente, perfil }) => <BorradoresPedidos cliente={cliente} perfil={perfil} /> },
]
