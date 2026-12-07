// Versión de la app y actualización automática (#253). Repositorio público: sin datos.
//
// Cada compilación lleva su versión (commit y fecha) y publica /version.json con la misma. La app lo pide
// SIN caché al abrir, al volver a la pestaña y cada cierto tiempo: si la versión publicada es otra, se
// actualiza sola en cuanto es seguro (nadie escribiendo). Así no depende solo de que el service worker se
// entere, que fallaba en silencio cuando la sesión de Cloudflare Access había caducado.
// La cola de anotaciones (IndexedDB) NUNCA se toca: solo se borran las copias de la app (Cache Storage).

declare const __APP_VERSION__: string
export const VERSION_APP: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'local'

export type Comprobacion =
  | { tipo: 'igual' }
  | { tipo: 'nueva'; version: string }
  | { tipo: 'sin_acceso' }     // la puerta de Cloudflare no deja pasar (sesión caducada): hay que volver a entrar
  | { tipo: 'sin_red' }

type Pedir = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'type' | 'headers' | 'json'>>

export async function comprobarVersion(pedir: Pedir, actual = VERSION_APP): Promise<Comprobacion> {
  let r: Awaited<ReturnType<Pedir>>
  try {
    // redirect manual: con la sesión de Access caducada llega una redirección a su página de entrada.
    r = await pedir(`/version.json?t=${Date.now()}`, { cache: 'no-store', redirect: 'manual', credentials: 'same-origin' })
  } catch {
    return { tipo: 'sin_red' }
  }
  if (r.type === 'opaqueredirect' || !r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return { tipo: 'sin_acceso' }
  try {
    const v = (await r.json()) as { version?: unknown }
    if (typeof v.version !== 'string' || !v.version) return { tipo: 'sin_acceso' }
    return v.version === actual ? { tipo: 'igual' } : { tipo: 'nueva', version: v.version }
  } catch {
    return { tipo: 'sin_acceso' }
  }
}

/** ¿Se puede recargar ya sin perder nada? No si la persona está escribiendo en un campo. */
export function esMomentoSeguro(doc: Pick<Document, 'activeElement' | 'visibilityState'> = document): boolean {
  if (doc.visibilityState === 'hidden') return true
  const a = doc.activeElement as HTMLElement | null
  if (!a) return true
  const etiqueta = a.tagName
  return !(etiqueta === 'INPUT' || etiqueta === 'TEXTAREA' || etiqueta === 'SELECT' || a.isContentEditable)
}

/** Borra las copias de la app del navegador (no la cola de anotaciones) y quita el service worker. */
export async function borrarCopiaApp(): Promise<void> {
  try {
    if ('caches' in globalThis) {
      const claves = await caches.keys()
      await Promise.all(claves.filter((k) => k.startsWith('workbox-') || k.includes('precache')).map((k) => caches.delete(k)))
    }
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? []
    await Promise.all(regs.map((r) => r.unregister()))
  } catch { /* si no se puede, la recarga lo intentará igual */ }
}

/** Texto corto para mostrar qué versión tiene este dispositivo. */
export function textoVersion(v = VERSION_APP): string {
  const [commit, fecha] = v.split('@')
  return fecha ? `${fecha} · ${commit.slice(0, 7)}` : commit.slice(0, 7)
}
