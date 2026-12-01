// El almacén del móvil (IndexedDB) conserva las anotaciones al cerrar y volver a abrir la app.
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { AlmacenIndexedDB, type AvisoAlmacen } from './almacen'
import type { Anotacion } from './tipos'

const a = (clave: string, orden: number): Anotacion => ({
  clave, operacion: 'trabajo_recoger', args: { trabajo_id: 1 }, hecho_en: '2026-12-02T09:00:00Z',
  usuario_id: 'u', descripcion: 'Ficticia', orden, estado: 'PENDIENTE', intentos: 0,
})

describe('AlmacenIndexedDB', () => {
  it('lo guardado sigue ahí al «reabrir la app» (otra conexión a la misma base)', async () => {
    const fabrica = new IDBFactory()
    const primera = new AlmacenIndexedDB(fabrica)
    await primera.guardar(a('c2', 2))
    await primera.guardar(a('c1', 1))
    const reabierta = new AlmacenIndexedDB(fabrica)
    expect((await reabierta.todas()).map((x) => x.clave)).toEqual(['c1', 'c2'])
  })
  it('guardar con la misma clave actualiza, no duplica', async () => {
    const al = new AlmacenIndexedDB(new IDBFactory())
    await al.guardar(a('c1', 1))
    await al.guardar({ ...a('c1', 1), estado: 'REGISTRADA' })
    expect(await al.todas()).toHaveLength(1)
    expect((await al.todas())[0].estado).toBe('REGISTRADA')
  })
  it('borrar', async () => {
    const al = new AlmacenIndexedDB(new IDBFactory())
    await al.guardar(a('c1', 1))
    await al.borrar('c1')
    expect(await al.todas()).toEqual([])
  })

  it('actualizar la base con otra pestaña de la versión anterior abierta: espera y avisa (no queda inutilizada)', async () => {
    const fabrica = new IDBFactory()
    // Pestaña antigua: versión 1, solo anotaciones, sin manejar «versionchange» (no suelta la base).
    const antigua = await new Promise<IDBDatabase>((ok, mal) => {
      const r = fabrica.open('ko-mto', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('anotaciones', { keyPath: 'clave' })
      r.onsuccess = () => ok(r.result)
      r.onerror = () => mal(r.error)
    })
    const avisos: AvisoAlmacen[] = []
    const nueva = new AlmacenIndexedDB(fabrica, (x) => avisos.push(x))
    let guardada = false
    const guardando = nueva.guardar(a('c1', 1)).then(() => { guardada = true })
    await new Promise((r) => setTimeout(r, 30))
    expect(avisos).toEqual(['bloqueada'])
    expect(guardada).toBe(false)                         // espera, no se pierde ni falla

    antigua.close()                                      // se cierra o recarga la pestaña antigua
    await guardando
    expect(avisos).toEqual(['bloqueada', null])
    expect((await nueva.todas()).map((x) => x.clave)).toEqual(['c1'])
    await nueva.guardarFoto('c1', { datos: new Uint8Array([1]).buffer, tipo: 'image/jpeg' })
    expect(await nueva.leerFoto('c1')).not.toBeNull()   // ya en la versión 2
  })

  it('si otra pestaña abre una versión nueva, esta suelta la base (no la bloquea) y avisa de recargar', async () => {
    const fabrica = new IDBFactory()
    const avisos: AvisoAlmacen[] = []
    const almacen = new AlmacenIndexedDB(fabrica, (x) => avisos.push(x))
    await almacen.guardar(a('c1', 1))
    const bloqueos: string[] = []
    await new Promise<void>((ok, mal) => {
      const r = fabrica.open('ko-mto', 3)                // «versión nueva» de la app
      r.onblocked = () => bloqueos.push('bloqueada')
      r.onsuccess = () => { r.result.close(); ok() }
      r.onerror = () => mal(r.error)
    })
    expect(bloqueos).toEqual([])
    expect(avisos.at(-1)).toBe('obsoleta')
  })

  it('si abrir falla una vez, no queda rota: la siguiente operación vuelve a abrir', async () => {
    const real = new IDBFactory()
    let n = 0
    const fabrica = { open: (...x: Parameters<IDBFactory['open']>) => {
      if (n++ === 0) throw new Error('fallo puntual')
      return real.open(...x)
    } } as unknown as IDBFactory
    const almacen = new AlmacenIndexedDB(fabrica)
    await new Promise((r) => setTimeout(r, 0))
    await almacen.guardar(a('c1', 1))
    expect((await almacen.todas()).map((x) => x.clave)).toEqual(['c1'])
  })
})
