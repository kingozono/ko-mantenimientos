// «Falta el justificante» (#322): para cada recogida o entrega anotada en este móvil cuyo justificante no se pudo
// guardar, el cliente vuelve a firmar (o «Sin firma» con motivo) y se anota SOLO el justificante, con la clave de la
// operación ya anotada. Repositorio público: sin datos.
import { useState } from 'react'
import { useCola } from '../lib/cola/ProveedorCola'
import { pendientesDelTrabajo, quitarPendiente, type JustificantePendiente } from '../lib/cola/justificantePendiente'
import { FirmaCliente, TEXTO_RECOGIDA_MANTENIMIENTO, textoAcreditado, type ResultadoFirma } from './FirmaCliente'

export function RecuperarJustificante({ trabajoId }: { trabajoId: number }) {
  const { anotaciones, anotarJustificante } = useCola()
  const [abierto, setAbierto] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const pendientes = pendientesDelTrabajo(anotaciones, trabajoId)
  if (pendientes.length === 0 && !hecho) return null

  const guardar = async (p: JustificantePendiente, { firma, motivo, cantidad, textoFirmado }: ResultadoFirma) => {
    setOcupado(true); setError(null)
    try {
      const clase = p.datos.tipo.toLowerCase()
      // #322 (dictamen R13 sobre f517ffe, P1): se guarda el texto que se acaba de enseñar en esta nueva firma (el de la
      // instantánea, o el general si la anotación no lo traía): no se atribuye otro texto ni se da por aceptado antes.
      const titulo = `Justificante de ${clase}`
      await anotarJustificante({ ...p.datos, cantidad: cantidad || p.datos.cantidad, motivo, vistos: p.lineas,
        texto: firma ? textoFirmado ?? textoAcreditado(titulo, p.texto) : undefined }, firma,
        `Justificante de ${clase} (${firma ? 'firmado' : 'sin firma'}) · ${p.etiqueta}`)
      quitarPendiente(p.datos.operacion)
      setAbierto(null)
      setHecho(`Justificante ${firma ? 'firmado' : 'sin firma'} anotado. Se envía tras la operación de ${clase}.`)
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
        const clase = p.datos.tipo.toLowerCase()
        return abierto === p.datos.operacion ? (
          <FirmaCliente soloMotivo={p.soloMotivo} key={p.datos.operacion} titulo={`Justificante de ${clase}`}
            lineas={p.lineas} cantidad={p.datos.cantidad} botonConfirmar="Guardar justificante" desactivado={ocupado}
            modalidad={clase === 'intercambio' ? 'intercambio' : !p.sinIntercambio && p.texto === TEXTO_RECOGIDA_MANTENIMIENTO ? 'recogida' : undefined} texto={p.texto}
            alConfirmar={(r) => guardar(p, r)} alCancelar={() => setAbierto(null)} />
        ) : (
          <p key={p.datos.operacion}>
            {clase === "intercambio" ? "El intercambio" : "La " + clase} de {p.datos.cantidad} {p.datos.cantidad === 1 ? 'equipo' : 'equipos'} está anotada, pero sin justificante.{' '}
            <button type="button" className="boton secundario" disabled={ocupado} onClick={() => { setHecho(null); setAbierto(p.datos.operacion) }}>
              Firmar el justificante
            </button>
          </p>
        )
      })}
    </section>
  )
}
