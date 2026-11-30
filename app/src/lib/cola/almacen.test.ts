// El almacén del móvil (IndexedDB) conserva las anotaciones al cerrar y volver a abrir la app.
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { AlmacenIndexedDB } from './almacen'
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
})
