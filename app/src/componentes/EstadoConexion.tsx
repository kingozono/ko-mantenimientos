import { useEffect, useState } from 'react'

/** Indica si el dispositivo está sin conexión (modo avión, sin cobertura). */
export function EstadoConexion() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setEnLinea(true)
    const off = () => setEnLinea(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (enLinea) return null
  return <div className="sin-conexion" role="status">Sin conexión</div>
}
