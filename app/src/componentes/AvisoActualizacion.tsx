// Aviso de versión nueva de la app (PWA). No recarga sola: lo decide quien la usa.
import { useRegisterSW } from 'virtual:pwa-register/react'
import { programarComprobacion } from '../lib/actualizacion'

export function AvisoActualizacion() {
  const {
    needRefresh: [hayVersionNueva, setHayVersionNueva],
    updateServiceWorker,
  } = useRegisterSW({
    // Mira si hay versión nueva cada 30 minutos y al volver a la pestaña (si no, una pestaña abierta días no se entera).
    onRegisteredSW(_url, registro) { if (registro) programarComprobacion(registro, document) },
  })
  if (!hayVersionNueva) return null
  return (
    <div className="aviso" role="status">
      Hay una versión nueva de la app.
      <button onClick={() => updateServiceWorker(true)}>Actualizar</button>
      <button className="secundario" onClick={() => setHayVersionNueva(false)}>Luego</button>
    </div>
  )
}
