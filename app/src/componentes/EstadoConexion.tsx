import { useEffect, useState } from 'react'

/** ¿Hay conexión? (modo avión o sin cobertura → false). Se actualiza con los eventos online/offline del navegador. */
export function useEnLinea(): boolean {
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
  return enLinea
}

/** Indica si el dispositivo está sin conexión (modo avión, sin cobertura). */
export function EstadoConexion() {
  const enLinea = useEnLinea()
  if (enLinea) return null
  return <div className="sin-conexion" role="status">Sin conexión</div>
}
