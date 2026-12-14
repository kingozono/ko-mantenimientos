import { SoloOficina } from '../componentes/Guardas'
import { Pedidos, PrepararPedidos } from '../pantallas/Pedidos'
import { BorradoresPedidos } from '../pantallas/BorradoresPedidos'
import type { RutaPantalla } from './tipos'

// Pedidos para el ERP (#118): oficina y administración (la base de datos lo exige igualmente).
export const rutas: RutaPantalla[] = [
  { ruta: 'pedidos', elemento: ({ cliente, perfil }) => <SoloOficina><Pedidos cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'administracion', texto: 'Pedidos', orden: 30, para: 'oficina', icono: 'pedido',
      ayuda: 'Preparar los pedidos para el ERP y los ficheros generados: descargar, marcar importado o retirar' } },
  { ruta: 'pedidos/preparar', elemento: ({ cliente, perfil }) => <SoloOficina><PrepararPedidos cliente={cliente} perfil={perfil} /></SoloOficina> },
  { ruta: 'pedidos/borradores', elemento: ({ cliente, perfil }) => <BorradoresPedidos cliente={cliente} perfil={perfil} />,
    // #251: el técnico prepara conceptos para revisión; no genera pedidos ni facturas.
    menu: { grupo: 'operativa', texto: 'Materiales y cargos', orden: 65, para: 'tecnico', icono: 'pedido',
      ayuda: 'Preparar referencias y cantidades para que administración las revise (no es un pedido ni una factura)' } },
  { ruta: 'pedidos/borradores/:trabajoId', elemento: ({ cliente, perfil }) => <BorradoresPedidos cliente={cliente} perfil={perfil} /> },
]
