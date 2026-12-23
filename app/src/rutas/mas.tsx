import { SoloTecnico } from '../componentes/Guardas'
import { Mas } from '../pantallas/Mas'
import type { RutaPantalla } from './tipos'

// «Más» (decisión del 20/12/2026, maqueta MovilMas; 21/12: cuarta pestaña, tras Equipos): solo en la barra inferior del técnico en el móvil. Reúne todo lo que el técnico
// tiene en su menú y no va en la barra (Taller, Materiales y cargos, Enviado…): nada desaparece. En el PC no sale.
export const rutas: RutaPantalla[] = [
  { ruta: 'mas', elemento: ({ cliente }) => <SoloTecnico>{() => <Mas cliente={cliente} />}</SoloTecnico>,
    menu: { texto: 'Más', orden: 99, para: 'tecnico', donde: 'barra', barra: { orden: 40, icono: 'rayas' }, icono: 'mas',
      ayuda: 'El resto de pantallas: taller, materiales y cargos, lo enviado' } },
]
