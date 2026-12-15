// F3 · Ordenar las paradas pendientes del día (#297). [C-MÓVIL] Lista con «Subir» y «Bajar» (botones de 44 px, sin arrastrar):
// solo se mueven las paradas que el servidor deja mover (`Ruta.movibles`, menos lo que este móvil ya ha empezado o pospuesto);
// las demás se ven en su sitio con el motivo. «Guardar orden» no escribe aquí: entrega a la pantalla lo que hay que anotar.
import { useState } from 'react'
import type { Anotacion } from '../lib/cola/tipos'
import type { Parada, Ruta } from '../lib/ruta'
import { colocar, igual, mover, ordenParaOrdenar } from '../lib/reordenar'
import { Icono } from './ui/Icono'

export type CambioOrden = { salida_id: number; antes: number[]; nuevo: number[] }

const ACCION: Record<Parada['accion'], string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}
const nombre = (p: Parada) => [p.cliente, p.centro].filter(Boolean).join(' · ')

/** Salidas que se pueden ordenar ahora (al menos dos movibles tras descontar lo anotado en este móvil). */
export function salidasOrdenables(ruta: Ruta, anotaciones: readonly Anotacion[]): { salida_id: number; antes: number[] }[] {
  return ruta.salidas.flatMap((s) => {
    const antes = ordenParaOrdenar(ruta, s.id, anotaciones)
    return antes && antes.length >= 2 ? [{ salida_id: s.id, antes }] : []
  })
}

export function OrdenarParadas({ ruta, activas, anotaciones, ocultas, onGuardar, onCerrar }: {
  ruta: Ruta
  /** Paradas vigentes (ni aplazadas ni canceladas) en el orden en que se ven, con su número. */
  activas: readonly Parada[]
  anotaciones: readonly Anotacion[]
  /** Cuántas aplazadas y canceladas quedan aparte (no se mueven). */
  ocultas: number
  onGuardar: (cambios: CambioOrden[]) => Promise<void>
  onCerrar: () => void
}) {
  const grupos = salidasOrdenables(ruta, anotaciones)
  // Lo que el técnico ha movido, con el `antes` sobre el que lo movió. Si el `antes` de esa salida cambia mientras tanto (otra
  // anotación de este móvil, otra pestaña, otro dispositivo, la oficina), esa edición ya no vale: se descarta y se avisa. Nunca
  // se envía un `nuevo` calculado sobre un `antes` que ya no es el actual.
  const [edicion, setEdicion] = useState<Record<number, { base: number[]; orden: number[] }>>({})
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const vigente = (g: { salida_id: number; antes: number[] }) => {
    const e = edicion[g.salida_id]
    return e && igual(e.base, g.antes) ? e.orden : null
  }
  const ordenDe = (g: { salida_id: number; antes: number[] }) => vigente(g) ?? g.antes
  const invalidadas = grupos.some((g) => edicion[g.salida_id] && vigente(g) === null)
  const cambios: CambioOrden[] = grupos.filter((g) => !igual(ordenDe(g), g.antes)).map((g) => ({ salida_id: g.salida_id, antes: g.antes, nuevo: ordenDe(g) }))
  const mueve = (g: { salida_id: number; antes: number[] }, id: number, sentido: -1 | 1) =>
    setEdicion((e) => ({ ...e, [g.salida_id]: { base: g.antes, orden: mover(ordenDe(g), id, sentido) } }))

  const guardar = async () => {
    setGuardando(true); setError(null)
    try { await onGuardar(cambios) } catch (e) { setError(e instanceof Error ? e.message : String(e)); setGuardando(false) }
  }

  return (
    <section className="ordenar" aria-label="Ordenar paradas">
      <p className="suave">Cambia el orden de las paradas que aún no has empezado. Las empezadas se quedan en su sitio.</p>
      {invalidadas && <p className="aviso-linea" role="status">La ruta ha cambiado mientras ordenabas: se ha descartado lo que habías movido. Vuelve a ordenar.</p>}
      {grupos.length === 0 && <p className="aviso-linea" role="status">Ya no hay paradas que se puedan ordenar.</p>}
      {grupos.map((g) => {
        const filas = colocar(activas.filter((p) => p.salida_id === g.salida_id), g.antes, ordenDe(g))
        const movibles = ordenDe(g)
        // El número es el PUESTO en la lista (cambia al mover), contando las paradas vigentes de salidas anteriores.
        const primera = activas.findIndex((p) => p.salida_id === g.salida_id)
        return (
          <ol key={g.salida_id} className="ordenar-lista">
            {filas.map((p, k) => {
              const i = movibles.indexOf(p.id)
              const numero = primera + k + 1
              return (
                <li key={p.id} className="ordenar-fila">
                  <span className="parada-num" aria-hidden="true">{numero}</span>
                  <div className="ordenar-texto">
                    <strong>{ACCION[p.accion]}{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</strong>
                    <span className="suave pequeno">{nombre(p)}</span>
                    {i < 0 && <span className="suave pequeno">Empezada: se queda en su sitio</span>}
                  </div>
                  {i >= 0 && (
                    <div className="ordenar-botones">
                      <button type="button" className="secundario ordenar-boton" aria-label={`Subir parada ${numero} (${nombre(p)})`}
                        disabled={i === 0 || guardando} onClick={() => mueve(g, p.id, -1)}>
                        <Icono nombre="subir" />Subir
                      </button>
                      <button type="button" className="secundario ordenar-boton" aria-label={`Bajar parada ${numero} (${nombre(p)})`}
                        disabled={i === movibles.length - 1 || guardando} onClick={() => mueve(g, p.id, 1)}>
                        <Icono nombre="bajar" />Bajar
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )
      })}
      {ocultas > 0 && <p className="suave pequeno">{ocultas === 1 ? '1 parada aplazada o cancelada queda aparte: no se mueve.' : `${ocultas} paradas aplazadas o canceladas quedan aparte: no se mueven.`}</p>}
      {error && <p className="error" role="alert">No se ha podido anotar el orden: {error}</p>}
      <div className="parada-botones">
        <button type="button" onClick={guardar} disabled={cambios.length === 0 || guardando}>{guardando ? 'Guardando…' : 'Guardar orden'}</button>
        <button type="button" className="secundario" onClick={onCerrar} disabled={guardando}>Cancelar</button>
      </div>
    </section>
  )
}
