// Dónde viven las anotaciones en el móvil: IndexedDB (sobrevive a cerrar la app, al modo avión y a
// reiniciar el teléfono). En las pruebas se puede usar el almacén en memoria.
import type { Anotacion, FotoGuardada } from './tipos'

export interface Almacen {
  todas(): Promise<Anotacion[]>
  guardar(a: Anotacion): Promise<void>
  borrar(clave: string): Promise<void>
  /** Fotos (#41): el fichero va aparte de la anotación, con la misma clave. */
  guardarFoto(clave: string, foto: FotoGuardada): Promise<void>
  leerFoto(clave: string): Promise<FotoGuardada | null>
  borrarFoto(clave: string): Promise<void>
}

const BD = 'ko-mto'
const VERSION = 2                     // 2: tabla de fotos (#41)
const TABLA = 'anotaciones'
const FOTOS = 'fotos'

function pedir<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, mal) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => mal(r.error)
  })
}

/**
 * Avisos del almacén para la pantalla:
 *  - 'bloqueada': otra pestaña tiene abierta la base con una versión anterior de la app y no deja
 *    actualizarla. Se espera (la apertura sigue en curso y termina sola al cerrar o recargar esa
 *    pestaña); mientras tanto, lo anotado espera también.
 *  - 'obsoleta': otra pestaña abrió una versión NUEVA de la app; esta cierra su conexión para no
 *    bloquearla y hay que recargar.
 *  - null: todo normal.
 */
export type AvisoAlmacen = 'bloqueada' | 'obsoleta' | null

function abrir(fabrica: IDBFactory, alAviso?: (a: AvisoAlmacen) => void): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const r = fabrica.open(BD, VERSION)
    r.onupgradeneeded = () => {
      const bd = r.result
      if (!bd.objectStoreNames.contains(TABLA)) bd.createObjectStore(TABLA, { keyPath: 'clave' })
      if (!bd.objectStoreNames.contains(FOTOS)) bd.createObjectStore(FOTOS)
    }
    r.onsuccess = () => { alAviso?.(null); ok(r.result) }
    r.onerror = () => mal(r.error)
    // No es un error: la apertura sigue en curso y termina cuando la otra pestaña suelta la base.
    r.onblocked = () => alAviso?.('bloqueada')
  })
}

export class AlmacenIndexedDB implements Almacen {
  private bd: Promise<IDBDatabase> | null = null
  private readonly fabrica: IDBFactory
  private readonly alAviso?: (a: AvisoAlmacen) => void
  constructor(fabrica: IDBFactory = indexedDB, alAviso?: (a: AvisoAlmacen) => void) {
    this.fabrica = fabrica
    this.alAviso = alAviso
    void this.conexion().catch(() => undefined)        // se abre ya; un fallo se reintenta al usarla
  }
  /** Conexión abierta (o en curso). Si falla o se cierra, la siguiente llamada vuelve a abrir. */
  private conexion(): Promise<IDBDatabase> {
    if (!this.bd) {
      const p: Promise<IDBDatabase> = abrir(this.fabrica, this.alAviso).then((bd) => {
        // Otra pestaña con una versión nueva quiere actualizar la base: soltarla para no bloquearla.
        bd.onversionchange = () => {
          bd.close()
          if (this.bd === p) this.bd = null
          this.alAviso?.('obsoleta')
        }
        return bd
      })
      p.catch(() => { if (this.bd === p) this.bd = null })
      this.bd = p
    }
    return this.bd
  }
  private async tabla(modo: IDBTransactionMode, nombre = TABLA) {
    return (await this.conexion()).transaction(nombre, modo).objectStore(nombre)
  }
  async todas() {
    const filas = await pedir((await this.tabla('readonly')).getAll() as IDBRequest<Anotacion[]>)
    return filas.sort((a, b) => a.orden - b.orden)
  }
  async guardar(a: Anotacion) {
    const t = await this.tabla('readwrite')
    await pedir(t.put(a))
    await new Promise<void>((ok, mal) => {
      t.transaction.oncomplete = () => ok()
      t.transaction.onerror = () => mal(t.transaction.error)
    })
  }
  async borrar(clave: string) {
    await pedir((await this.tabla('readwrite')).delete(clave))
  }
  async guardarFoto(clave: string, foto: FotoGuardada) {
    const t = await this.tabla('readwrite', FOTOS)
    await pedir(t.put(foto, clave))
    await new Promise<void>((ok, mal) => {
      t.transaction.oncomplete = () => ok()
      t.transaction.onerror = () => mal(t.transaction.error)
    })
  }
  async leerFoto(clave: string) {
    return ((await pedir((await this.tabla('readonly', FOTOS)).get(clave))) as FotoGuardada | undefined) ?? null
  }
  async borrarFoto(clave: string) {
    await pedir((await this.tabla('readwrite', FOTOS)).delete(clave))
  }
}

export class AlmacenMemoria implements Almacen {
  filas = new Map<string, Anotacion>()
  async todas() {
    return [...this.filas.values()].map((a) => structuredClone(a)).sort((a, b) => a.orden - b.orden)
  }
  async guardar(a: Anotacion) {
    this.filas.set(a.clave, structuredClone(a))
  }
  async borrar(clave: string) {
    this.filas.delete(clave)
  }
  fotos = new Map<string, FotoGuardada>()
  async guardarFoto(clave: string, foto: FotoGuardada) {
    this.fotos.set(clave, foto)
  }
  async leerFoto(clave: string) {
    return this.fotos.get(clave) ?? null
  }
  async borrarFoto(clave: string) {
    this.fotos.delete(clave)
  }
}

/** Pide al navegador que no borre estos datos aunque falte espacio (Android lo respeta para PWA instaladas). */
export async function pedirPersistencia(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}
