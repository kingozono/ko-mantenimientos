// #F-14: una cola desmontada no sigue trabajando.
//
// El envío de la cola es asíncrono y su cadena de promesas sobrevive al desmontaje. Lo que llegaba
// tarde volvía a leer el almacén y a tocar el estado de un componente que ya no existía. En el
// navegador pasaba desapercibido; en las pruebas, si el entorno ya se había cerrado, reventaba con
// «window is not defined» y tumbaba la ejecución entera aunque todas las pruebas hubieran pasado.
//
// Cómo se sincroniza esta prueba. Las fases NO se separan contando vueltas del bucle de sucesos:
// un número de vueltas es una apuesta sobre las interioridades del proveedor, y en cuanto este
// gane o pierda un `await` la prueba deja de comprobar lo que dice comprobar, sin avisar y pasando
// igual. Cada fase espera a una señal de algo que de verdad ha ocurrido: que se ha llamado a
// `enviar`, y que el resultado ha quedado guardado en el almacén. Solo la comprobación final —que
// NO hay una relectura de más— necesita dejar correr el bucle, porque una ausencia no tiene señal:
// se deja correr hasta que el almacén se queda quieto, no un número de vueltas pactado.
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ProveedorCola } from './ProveedorCola'
import type { Almacen } from './almacen'
import type { Anotacion } from './tipos'
import { clienteFalso } from '../../pruebas/clienteFalso'

const TECNICO = '00000000-0000-4000-8000-000000000001'

const anotacion = (clave: string, orden = 1): Anotacion => ({
  clave, operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
  hecho_en: '2026-12-18T10:00:00.000Z', usuario_id: TECNICO, descripcion: 'Recogida · 9001-01-01',
  orden, estado: 'PENDIENTE', intentos: 0,
})

/** Una promesa que resuelve otro desde fuera: la señal con la que una fase espera a la anterior. */
function senal<T = void>() {
  let avisar!: (v: T) => void
  const llega = new Promise<T>((r) => { avisar = r })
  return { llega, avisar }
}

/**
 * Almacén en memoria que apunta cuándo se le pregunta, para ver si alguien sigue trabajando.
 * `alGuardar` da la señal de que una anotación ha quedado guardada como se esperaba: es el final
 * observable del envío, y lo que la prueba espera en lugar de contar vueltas.
 */
function almacenEspia(inicial: Anotacion[]) {
  const filas = new Map(inicial.map((a) => [a.clave, a]))
  const espia = { lecturas: 0, desmontada: false, lecturasTrasDesmontar: 0 }
  let esperas: { cumple: (a: Anotacion) => boolean; avisar: () => void }[] = []
  const almacen: Almacen = {
    async todas() {
      espia.lecturas += 1
      if (espia.desmontada) espia.lecturasTrasDesmontar += 1
      return [...filas.values()]
    },
    async guardar(a) {
      filas.set(a.clave, { ...a })
      esperas = esperas.filter((e) => (e.cumple(a) ? (e.avisar(), false) : true))
    },
    async borrar(c) { filas.delete(c) },
    async guardarFoto() {}, async leerFoto() { return null }, async borrarFoto() {},
  }
  const alGuardar = (cumple: (a: Anotacion) => boolean) => new Promise<void>((avisar) => {
    for (const a of filas.values()) if (cumple(a)) { avisar(); return }   // ya estaba guardada
    esperas.push({ cumple, avisar })
  })
  return { almacen, espia, alGuardar, leer: (c: string) => filas.get(c) }
}

const vuelta = () => new Promise((r) => setTimeout(r, 0))

/**
 * Deja correr el bucle de sucesos hasta que el almacén se queda quieto: dos vueltas seguidas sin una
 * lectura nueva. No es «esperar N vueltas»: la prueba no afirma cuántas hacen falta, solo espera a
 * que no quede nada en marcha. El tope es un seguro contra un bucle infinito, no el plazo esperado.
 */
async function hastaQueNoPaseNada(espia: { lecturas: number }) {
  for (let vueltas = 0, quietas = 0; vueltas < 200 && quietas < 2; vueltas++) {
    const antes = espia.lecturas
    await vuelta()
    quietas = espia.lecturas === antes ? quietas + 1 : 0
  }
}

describe('la cola desmontada no sigue trabajando', () => {
  it('un envío que termina después de cerrar la app no vuelve a leer el almacén', async () => {
    const { almacen, espia, alGuardar, leer } = almacenEspia([anotacion('a1')])
    const f = clienteFalso({ sesionInicial: true })
    // 2 · señal de que el servidor ya recibió el envío. 5 · señal con la que la prueba le contesta.
    const recibido = senal<Anotacion>()
    const responde = senal()

    const vista = render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async (a) => {
          recibido.avisar(a)
          await responde.llega                       // el envío se queda a medias hasta que lo soltemos
          return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
        }}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )

    // 1 · montada. 2 · se espera a que el envío esté de verdad en vuelo, no a que pasen N vueltas.
    const enviada = await recibido.llega
    // 3 · es la anotación que esperábamos: si no, lo de abajo mediría otra cosa.
    expect(enviada.clave).toBe('a1')
    expect(enviada.operacion).toBe('trabajo_recoger')

    // 4 · se cierra la app con el envío a medias.
    const guardada = alGuardar((a) => a.clave === 'a1' && a.estado === 'REGISTRADA')
    vista.unmount()
    espia.desmontada = true

    responde.avisar()                                // 5 · ahora responde el servidor
    await guardada                                   // 6 · el envío ha terminado de verdad

    // 7 · el resultado se guardó: el envío en vuelo DEBE terminar, porque cortarlo a medias perdería
    // la confirmación del servidor y la anotación se reenviaría.
    expect(leer('a1')).toMatchObject({ estado: 'REGISTRADA', resultado: 1 })

    // 8 · y no hay relectura para pintar, que es la que tocaba el estado de lo ya desmontado.
    // Queda UNA lectura tras desmontar: el recuento final del propio envío.
    await hastaQueNoPaseNada(espia)
    expect(espia.lecturasTrasDesmontar).toBe(1)
  })

  it('tras terminar el envío, una cola desmontada no vuelve a leer nunca más', async () => {
    const { almacen, espia, alGuardar } = almacenEspia([anotacion('a3')])
    const f = clienteFalso({ sesionInicial: true })
    const guardada = alGuardar((a) => a.clave === 'a3' && a.estado === 'REGISTRADA')
    const vista = render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async () => ({ data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 })}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )
    await guardada                                   // el envío termina estando montada
    await hastaQueNoPaseNada(espia)                  // y se deja acabar también su relectura

    vista.unmount()
    espia.desmontada = true
    await hastaQueNoPaseNada(espia)

    expect(espia.lecturasTrasDesmontar).toBe(0)
  })

  // Lo que pedía el revisor comprobar, no solo afirmar: qué pasa con lo que estaba encolado y aún no
  // había empezado a enviarse cuando se cerró la app. Tiene que salir igual. Es el sentido de la cola:
  // lo anotado sin red se envía en cuanto la haya, y cerrar la pantalla no es renunciar a enviarlo.
  it('lo que estaba encolado sin empezar también se envía, y tampoco relee para pintar', async () => {
    const { almacen, espia, alGuardar, leer } = almacenEspia([anotacion('b1', 1), anotacion('b2', 2)])
    const f = clienteFalso({ sesionInicial: true })
    const recibido = senal<Anotacion>()
    const responde = senal()
    let primera = true

    const vista = render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async (a) => {
          if (primera) {                             // solo la primera se queda a medias
            primera = false
            recibido.avisar(a)
            await responde.llega
          }
          return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
        }}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )

    expect((await recibido.llega).clave).toBe('b1')  // la segunda ni se ha intentado todavía
    expect(leer('b2')).toMatchObject({ estado: 'PENDIENTE' })

    const segundaGuardada = alGuardar((a) => a.clave === 'b2' && a.estado === 'REGISTRADA')
    vista.unmount()
    espia.desmontada = true

    responde.avisar()
    await segundaGuardada

    expect(leer('b1')).toMatchObject({ estado: 'REGISTRADA' })
    expect(leer('b2')).toMatchObject({ estado: 'REGISTRADA' })
    await hastaQueNoPaseNada(espia)
    expect(espia.lecturasTrasDesmontar).toBe(1)      // el recuento final, y nada más
  })

  it('el almacén se lee mientras la cola está montada (la prueba de arriba no pasa por no hacer nada)', async () => {
    const { almacen, espia, alGuardar } = almacenEspia([anotacion('a2')])
    const f = clienteFalso({ sesionInicial: true })
    const guardada = alGuardar((a) => a.clave === 'a2' && a.estado === 'REGISTRADA')
    render(
      <ProveedorCola cliente={f.cliente} usuarioId={TECNICO} almacen={almacen} intervaloMs={60_000}
        enviar={async () => ({ data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 })}>
        <p>Cola montada</p>
      </ProveedorCola>,
    )
    await guardada
    expect(espia.lecturas).toBeGreaterThan(0)
  })
})
