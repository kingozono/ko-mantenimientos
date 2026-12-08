// Simulador del técnico (#271): aislamiento del marco del móvil. Repositorio público: sin datos.

/** Nombre del marco: el panel de administración lo pone en el <iframe>. */
export const NOMBRE_MARCO = 'komto-simulador-tecnico'

/** Del panel al marco. */
export type MensajePanel = { tipo: 'red'; conectado: boolean }
/** Del marco al panel. */
export type MensajeMarco =
  | { tipo: 'listo'; migraciones: number; ultima: string }
  | { tipo: 'estado'; peticiones: number; bloqueadas: number; conectado: boolean }
  | { tipo: 'error'; mensaje: string }

/** Solo dentro de un marco de la propia web y con el nombre que pone el panel. */
export function marcoValido(w: Window): boolean {
  if (w.parent === w || w.name !== NOMBRE_MARCO) return false
  try { return w.parent.location.origin === w.location.origin } catch { return false }
}

/** Almacenamiento en memoria con la forma de Storage. */
export class AlmacenamientoMemoria implements Storage {
  private datos = new Map<string, string>()
  get length() { return this.datos.size }
  clear() { this.datos.clear() }
  getItem(k: string) { return this.datos.has(k) ? this.datos.get(k)! : null }
  key(i: number) { return [...this.datos.keys()][i] ?? null }
  removeItem(k: string) { this.datos.delete(k) }
  setItem(k: string, v: string) { this.datos.set(k, String(v)) }
}

/** Petición permitida: solo a la propia web (ficheros de la app y del Postgres simulado). */
export function urlPermitida(url: string, origen: string): boolean {
  try { return new URL(url, origen).origin === origen } catch { return false }
}

export type EstadoMarco = { conectado: boolean; bloqueadas: string[] }

/** Corta la red hacia fuera y lleva el almacenamiento del navegador a memoria. Devuelve el estado del marco. */
export function aislar(w: Window & typeof globalThis): EstadoMarco {
  const estado: EstadoMarco = { conectado: true, bloqueadas: [] }
  const origen = w.location.origin
  const fetchReal = w.fetch.bind(w)
  w.fetch = ((entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
    if (!urlPermitida(url, origen)) {
      estado.bloqueadas.push(url)
      return Promise.reject(new TypeError('Bloqueado por la simulación: solo se permite la propia web'))
    }
    return fetchReal(entrada, init)
  }) as typeof fetch
  const abrirXhr = w.XMLHttpRequest.prototype.open
  w.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, metodo: string, url: string | URL, ...resto: unknown[]) {
    if (!urlPermitida(String(url), origen)) { estado.bloqueadas.push(String(url)); throw new TypeError('Bloqueado por la simulación') }
    return (abrirXhr as (...a: unknown[]) => void).call(this, metodo, url, ...resto)
  } as typeof abrirXhr
  for (const nombre of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(w, nombre, { value: new AlmacenamientoMemoria(), configurable: true })
  }
  // El navegador puede decir «en línea» aunque la simulación esté sin cobertura: manda la simulación.
  Object.defineProperty(w.navigator, 'onLine', { get: () => estado.conectado, configurable: true })
  return estado
}
