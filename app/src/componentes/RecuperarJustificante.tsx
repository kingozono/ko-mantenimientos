// «Falta el justificante» (#322): para cada recogida o entrega anotada en este móvil cuyo justificante no se pudo
// guardar, el cliente vuelve a firmar (o «Sin firma» con motivo) y se anota SOLO el justificante, con la clave de la
// operación ya anotada. Repositorio público: sin datos.
import { useState } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { pendientesDelTrabajo, quitarPendiente, type JustificantePendiente } from '../lib/cola/justificantePendiente'
import { FirmaCliente, textoAcreditado, type ResultadoFirma } from './FirmaCliente'

export function RecuperarJustificante({ trabajoId }: { trabajoId: number }) {
  const { anotaciones, anotarJustificante } = useCola()
  const [abierto, setAbierto] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const pendientes = pendientesDelTrabajo(anotaciones, trabajoId)
  if (pendientes.length === 0 && !hecho) return null

  const guardar = async (p: JustificantePendiente, { firma, motivo, cantidad }: ResultadoFirma) => {
    setOcupado(true); setError(null)
    try {
      const entrega = p.datos.tipo === 'ENTREGA'
      // #322 (dictamen R13 sobre f517ffe, P1): se guarda el texto que se acaba de enseñar en esta nueva firma (el de la
      // instantánea, o el general si la anotación no lo traía): no se atribuye otro texto ni se da por aceptado antes.
      const titulo = `Justificante de ${entrega ? 'entrega' : 'recogida'}`
      await anotarJustificante({ ...p.datos, cantidad: cantidad || p.datos.cantidad, motivo, vistos: p.lineas,
        texto: textoAcreditado(titulo, p.texto) }, firma,
        `Justificante de ${entrega ? 'entrega' : 'recogida'} (${firma ? 'firmado' : 'sin firma'}) · ${p.etiqueta}`)
      quitarPendiente(p.datos.operacion)
      setAbierto(null)
      setHecho(`Justificante ${firma ? 'firmado' : 'sin firma'} anotado. Se envía detrás de la ${entrega ? 'entrega' : 'recogida'}.`)
    } catch (e) {
      setError(`Tampoco se ha podido guardar ahora: ${(e as Error).message}. Prueba otra vez o usa «Sin firma».`)
    } finally { setOcupado(false) }
  }

  return (
    <section className="bloque justificante-pendiente" aria-labelledby={`falta-justificante-${trabajoId}`}>
      <h2 id={`falta-justificante-${trabajoId}`}>Falta el justificante</h2>
      {hecho && <p className="ok" role="status">{hecho}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {pendientes.map((p) => {
        const entrega = p.datos.tipo === 'ENTREGA'
        return abierto === p.datos.operacion ? (
          <FirmaCliente key={p.datos.operacion} titulo={`Justificante de ${entrega ? 'entrega' : 'recogida'}`}
            lineas={p.lineas} cantidad={p.datos.cantidad} botonConfirmar="Guardar justificante" desactivado={ocupado}
            texto={p.texto}
            alConfirmar={(r) => guardar(p, r)} alCancelar={() => setAbierto(null)} />
        ) : (
          <p key={p.datos.operacion}>
            La {entrega ? 'entrega' : 'recogida'} de {p.datos.cantidad} {p.datos.cantidad === 1 ? 'equipo' : 'equipos'} está anotada, pero sin justificante.{' '}
            <button type="button" className="boton secundario" disabled={ocupado} onClick={() => { setHecho(null); setAbierto(p.datos.operacion) }}>
              Firmar el justificante
            </button>
          </p>
        )
      })}
    </section>
  )
}
