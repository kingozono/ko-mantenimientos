import { SimuladorTecnico } from '../pantallas/SimuladorTecnico'
import type { RutaPantalla } from './tipos'

// Simular técnico en móvil (#271): solo administración; se entra desde «Simular móvil», junto a «Ver como».
export const rutas: RutaPantalla[] = [
  { ruta: 'simular-tecnico', elemento: ({ perfil }) => <SimuladorTecnico perfil={perfil} /> },
]
