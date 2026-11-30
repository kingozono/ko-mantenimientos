// Aviso de versión nueva de la app (PWA). No recarga sola: lo decide quien la usa.
import { useRegisterSW } from 'virtual:pwa-register/react'

export function AvisoActualizacion() {
  const {
    needRefresh: [hayVersionNueva, setHayVersionNueva],
    updateServiceWorker,
  } = useRegisterSW()
  if (!hayVersionNueva) return null
  return (
    <div className="aviso" role="status">
      Hay una versión nueva de la app.
      <button onClick={() => updateServiceWorker(true)}>Actualizar</button>
      <button className="secundario" onClick={() => setHayVersionNueva(false)}>Luego</button>
    </div>
  )
}
