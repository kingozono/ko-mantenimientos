import { useSesion } from '../lib/sesion'

export function Usuario() {
  const { estado, salir } = useSesion()
  if (estado.tipo !== 'dentro') return null
  const { nombre, rol } = estado.perfil
  return (
    <>
      <span className="usuario">{nombre} · {rol === 'administracion' ? 'Oficina' : 'Técnico'}</span>
      <button onClick={() => void salir()}>Cerrar sesión</button>
    </>
  )
}
