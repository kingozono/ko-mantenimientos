// Pantallas solo de un rol: si no es el suyo, se dice (no se redirige).
import type { ReactNode } from 'react'
import { esOficina, useSesion } from '../lib/sesion'

export function SoloOficina({ children }: { children: ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && esOficina(estado.perfil.rol)) return <>{children}</>
  return <section><h1>Solo para la oficina</h1><p>Esta pantalla es de la oficina.</p></section>
}

export function SoloTecnico({ children }: { children: (usuarioId: string) => ReactNode }) {
  const { estado } = useSesion()
  if (estado.tipo === 'dentro' && estado.perfil.rol === 'tecnico') return <>{children(estado.perfil.id)}</>
  return <section><h1>Solo para el técnico</h1><p>Esta pantalla es del técnico.</p></section>
}
