// #F-14: una cola desmontada no sigue trabajando.
//
// El envío de la cola es asíncrono y su cadena de promesas sobrevive al desmontaje. Lo que llegaba
// tarde volvía a leer el almacén y a tocar el estado de un componente que ya no existía. En el
// navegador pasaba desapercibido; en las pruebas, si el entorno ya se había cerrado, reventaba con
// «window is not defined» y tumbaba la ejecución entera aunque todas las pruebas hubieran pasado.
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ProveedorCola } from './ProveedorCola'
import type { Almacen } from './almacen'
import type { Anotacion } from './tipos'
import { clienteFalso } from '../../pruebas/clienteFalso'

const TECNICO = '00000000-0000-4000-8000-000000000001'

const anotacion = (clave: string): Anotacion => ({
  clave, operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
  hecho_en: '2026-12-18T10:00:00.000Z', usuario_id: TECNICO, descripcion: 'Recogida · 9001-01-01',
  orden: 1, estado: 'PENDIENTE', intentos: 0,
})

/** Almacén en memoria que apunta cuándo se le pregunta, para ver si alguien sigue trabajando. */
function almacenEspia(inicial: Anotacion[]) {
  const filas = new Map(inicial.map((a) => [a.clave, a]))
  const espia = { lecturas: 0, desmontada: false, lecturasTrasDesmontar: 0 }
  const almacen: Almacen = {
    async todas() {
      espia.lecturas += 1
      if (espia.desmontada) espia.lecturasTrasDesmontar += 1
      return [...filas.values()]
    },
    async guardar(a) { filas.set(a.clave, a) },
    async borrar(c) { filas.delete(c) },
    async guardarFoto() {}, async leerFoto() { return null }, async borrarFoto() {},
  }
  return { almacen, espia }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('la cola desmontada no sigue trabajando', () => {
  it('un envío que termina después de cerrar la app no vuelve a leer el almacén', async () => {
    const { almacen, espia } = almacenEspia([anotacion('a1')])
    // El envío se queda a medias hasta que lo soltemos: así se desmonta con el envío en vuelo.
    let soltar: (() => void) | null = null
    const enVuelo = new Promise<void>((r) => { soltar = r })
    const f = clienteFalso({ sesionInicial: true })

    const vista = render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async () => {
          await enVuelo
          return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
        }}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )

    await tick()
    vista.unmount()                                  // se cierra la app con el envío a medias
    espia.desmontada = true

    soltar!()                                        // ahora responde el servidor
    for (let i = 0; i < 5; i++) await tick()         // margen de sobra para que llegue lo tardío

    // Queda UNA lectura, la del recuento final del propio envío: ese tiene que terminar, porque
    // cortarlo a medias perdería la confirmación del servidor y la anotación se reenviaría.
    // Lo que no puede quedar es la relectura para pintar, que es la que tocaba el estado.
    expect(espia.lecturasTrasDesmontar).toBe(1)
  })

  it('tras terminar el envío, una cola desmontada no vuelve a leer nunca más', async () => {
    const { almacen, espia } = almacenEspia([anotacion('a3')])
    const f = clienteFalso({ sesionInicial: true })
    const vista = render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async () => ({ data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 })}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )
    for (let i = 0; i < 5; i++) await tick()         // el envío termina estando montada

    vista.unmount()
    espia.desmontada = true
    for (let i = 0; i < 10; i++) await tick()

    expect(espia.lecturasTrasDesmontar).toBe(0)
  })

  it('el almacén se lee mientras la cola está montada (la prueba de arriba no pasa por no hacer nada)', async () => {
    const { almacen, espia } = almacenEspia([anotacion('a2')])
    const f = clienteFalso({ sesionInicial: true })
    render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async () => ({ data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 })}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )
    for (let i = 0; i < 5; i++) await tick()
    expect(espia.lecturas).toBeGreaterThan(0)
  })
})
