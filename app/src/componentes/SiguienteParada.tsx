// «Siguiente parada» tras confirmar una recogida o entrega (#301). [C-MÓVIL] No escribe nada: ni salida, ni llegada,
// ni ubicación. «Navegar» y «Ver mapa» son enlaces normales; la parada no pasa a hecha por abrirlos.
import { Link } from 'react-router-dom'
import { enlaceMapas, enlaceTelefono, hoyEnEspana, leerCopia, type Accion, type Parada } from '../lib/ruta'
import type { Anotacion } from '../lib/cola/tipos'
import { enlaceConsulta, saltoTrasConfirmar, type ContextoSalto } from '../lib/siguienteParada'
import { Icono } from './ui/Icono'

const ACCION: Record<Accion, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}

/** «1 aplazada», «2 aplazadas». */
function plural(n: number, femenino: string): string {
  return `${n} ${n === 1 ? femenino : femenino + 's'}`
}

export function SiguienteParada({ paradas, fecha, ...ctx }: { paradas: readonly Parada[]; fecha: string } & ContextoSalto) {
  const salto = saltoTrasConfirmar(paradas, ctx)
  if (salto.tipo === 'sin_salto') return null
  const volver = <Link className="boton secundario" to={`/ruta?fecha=${fecha}`}>Volver a la ruta</Link>
  if (salto.tipo === 'fin') {
    return (
      <section className="tarjeta" aria-label="Fin de ruta">
        <p><strong>Fin de ruta:</strong> no quedan paradas pendientes.</p>
        <p className="suave pequeno">Además de la que acabas de confirmar: {plural(salto.hechas, 'hecha')} · {plural(salto.empezadas, 'empezada')} · {plural(salto.aplazadas, 'aplazada')} · {plural(salto.canceladas, 'cancelada')}</p>
        {volver}
      </section>
    )
  }
  const p = salto.parada as Parada
  const mapa = enlaceMapas(p.direccion), consulta = enlaceConsulta(p.direccion)
  const tel = enlaceTelefono(p.telefono), movil = enlaceTelefono(p.telefono_movil)
  return (
    <section className="tarjeta" aria-label="Siguiente parada">
      <p className="etiqueta">Siguiente parada{p.cita_hora ? ` · ${p.cita_hora.slice(0, 5)}` : ''}</p>
      <h2>{p.centro}</h2>
      <p>{p.direccion}</p>
      <p className="suave pequeno">{ACCION[p.accion]} · {p.cliente}</p>
      <div className="parada-botones">
        {mapa && <a className="boton" href={mapa} target="_blank" rel="noopener noreferrer"><Icono nombre="ruta" />Navegar</a>}
        {consulta && <a className="boton secundario" href={consulta} target="_blank" rel="noopener noreferrer">Ver mapa</a>}
        {tel && <a className="boton secundario" href={tel}><Icono nombre="telefono" />Llamar</a>}
        {movil && <a className="boton secundario" href={movil}><Icono nombre="telefono" />{tel ? 'Llamar al móvil' : 'Llamar'}</a>}
      </div>
      <p className="suave pequeno">Abrir el mapa no registra salida ni llegada, y la parada no pasa a hecha.</p>
      {volver}
    </section>
  )
}

/** Para Recogida y Entrega: lee la copia de la ruta de HOY guardada en el móvil (sin red, sin escribir) y ofrece el salto.
 *  Solo hay salto si se entró desde una parada (`?parada=`) y la parada está en la ruta de hoy. */
export function SaltoTrasConfirmar({ usuarioId, confirmadaId, anotaciones }: { usuarioId: string; confirmadaId: number | null; anotaciones: readonly Anotacion[] }) {
  const ruta = leerCopia(usuarioId, hoyEnEspana())
  if (!ruta || confirmadaId == null) return null
  const anotada = (p: { trabajo_id: number | null }) => anotaciones.some((x) => (x.operacion === 'trabajo_recoger' || x.operacion === 'trabajo_entregar')
    && x.estado === 'PENDIENTE' && p.trabajo_id != null && Number(x.args.trabajo_id) === p.trabajo_id)
  return <SiguienteParada paradas={ruta.paradas} fecha={ruta.fecha} confirmadaId={confirmadaId} confirmacion="efectiva" anotada={anotada} />
}
