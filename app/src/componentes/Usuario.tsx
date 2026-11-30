import { useState } from 'react'
import { esOficina, useSesion } from '../lib/sesion'

export function Usuario() {
  const { estado, salir } = useSesion()
  const [cerrando, setCerrando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (estado.tipo !== 'dentro') return null
  const { nombre, rol } = estado.perfil

  async function cerrar() {
    setCerrando(true)
    setError(null)
    const fallo = await salir()
    setCerrando(false)
    if (fallo) setError(fallo)
  }

  return (
    <>
      <span className="usuario">{nombre} · {esOficina(rol) ? 'Oficina' : 'Técnico'}</span>
      <button onClick={() => void cerrar()} disabled={cerrando}>{cerrando ? 'Cerrando…' : 'Cerrar sesión'}</button>
      {error && <p className="error error-flotante" role="alert">{error}</p>}
    </>
  )
}
