// Actualización automática de la app (#253, decisión de administración 07/12/2026: «que se actualice sola»).
// Se actualiza sola si hay versión nueva y NADIE ha tocado la página desde que se abrió (no puede haber nada a
// medias). Si se ha tocado algo, no se recarga nunca sola: avisa «guarda lo que estés haciendo» y espera a que
// la persona pulse «Actualizar ahora» (o a la próxima vez que se abra la app). Nunca toca la cola de anotaciones.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { INTERVALO_COMPROBACION_MS } from '../lib/actualizacion'
import { borrarCopiaApp, comprobarVersion, textoVersion, vigilarInteraccion } from '../lib/version'

export function AvisoActualizacion({ pedir = (u: string, i: RequestInit) => fetch(u, i), recargar = () => window.location.reload() }: {
  pedir?: (u: string, i: RequestInit) => Promise<Response>; recargar?: () => void
} = {}) {
  const registro = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const { needRefresh: [swNuevo], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, r) { registro.current = r },
  })
  const [nueva, setNueva] = useState(false)
  const [sinAcceso, setSinAcceso] = useState(false)
  const aplicando = useRef(false)

  // Cualquier interacción desde que se abrió la página (teclear, pulsar, elegir) impide recargar sola.
  // Se empieza a vigilar al montar, antes de la primera comprobación.
  const interaccion = useRef<ReturnType<typeof vigilarInteraccion> | null>(null)
  if (interaccion.current === null && typeof document !== 'undefined') interaccion.current = vigilarInteraccion()
  useEffect(() => () => { interaccion.current?.parar() }, [])

  const aplicar = useCallback(async () => {
    if (aplicando.current) return
    aplicando.current = true
    // Con el service worker nuevo ya esperando, basta activarlo; si no, se borra la copia y se recarga.
    if (registro.current?.waiting) { await updateServiceWorker(true); return }
    await borrarCopiaApp()
    recargar()
  }, [updateServiceWorker, recargar])

  const mirar = useCallback(async () => {
    // En el servidor de desarrollo no hay version.json (solo se genera al compilar).
    if (!navigator.onLine || (import.meta.env.DEV && import.meta.env.MODE !== 'test')) return
    registro.current?.update().catch(() => { /* lo cubre version.json */ })
    const c = await comprobarVersion(pedir)
    setSinAcceso(c.tipo === 'sin_acceso')
    if (c.tipo === 'nueva') setNueva(true)
  }, [pedir])

  // Al abrir, al volver a la pestaña y cada cierto tiempo.
  useEffect(() => {
    void mirar()
    const t = setInterval(() => void mirar(), INTERVALO_COMPROBACION_MS)
    const alVolver = () => { if (document.visibilityState === 'visible') void mirar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver) }
  }, [mirar])

  // Hay versión nueva: sola solo si no se ha tocado nada; si no, aviso y la persona decide.
  const hayNueva = nueva || swNuevo
  useEffect(() => {
    if (hayNueva && !interaccion.current?.tocada()) void aplicar()
  }, [hayNueva, aplicar])

  return (
    <>
      {hayNueva && (
        <div className="aviso" role="status">
          Hay una versión nueva de la app. Guarda lo que estés haciendo y pulsa «Actualizar ahora» (si cierras y vuelves a abrir la app, se instala sola).
          <button onClick={() => void aplicar()}>Actualizar ahora</button>
        </div>
      )}
      {!hayNueva && sinAcceso && (
        <div className="aviso" role="status">
          No se ha podido comprobar si hay versión nueva (hay que volver a entrar).
          <button onClick={() => void borrarCopiaApp().then(recargar)}>Volver a entrar</button>
        </div>
      )}
      <p className="version-app suave pequeno">Versión {textoVersion()}</p>
    </>
  )
}
