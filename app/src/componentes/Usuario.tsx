import { useState } from 'react'
import { useSesion, type Rol } from '../lib/sesion'
import { borrarCopia } from '../lib/ruta'
import { borrarCopiaEntrega } from '../lib/entrega'

const ETIQUETA_ROL: Record<Rol, string> = { administracion: 'Administración', oficina: 'Oficina', tecnico: 'Técnico' }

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
    else {                      // lo guardado para ir sin cobertura no se queda en el móvil
      borrarCopia()
      borrarCopiaEntrega()
    }
  }

  return (
    <>
      <span className="usuario">{nombre} · {ETIQUETA_ROL[rol]}</span>
      <button onClick={() => void cerrar()} disabled={cerrando}>{cerrando ? 'Cerrando…' : 'Cerrar sesión'}</button>
      {error && <p className="error error-flotante" role="alert">{error}</p>}
    </>
  )
}
