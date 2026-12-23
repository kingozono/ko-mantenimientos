// Planes SAT › Borradores: lista e historial de los borradores de fechas y propuesta por zonas (decisión de
// administración del 23/12/2026). La revisión de uno está en RevisionBorrador. Repositorio público: sin datos.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { TEXTO_ESTADO, TEXTO_SIN_BORRADOR, plural, type Borrador, type EstadoBorrador } from '../../lib/borradorPlanes'
import { fechaCorta, type Fila } from '../../lib/vencimientos'
import { CabeceraFicha, FichaV2, TarjetaFicha } from '../ficha/PiezasFicha'
import { Insignia, type TonoInsignia } from '../ui/Piezas'
import { AvisoAnadido, rutaBorrador, type Borradores } from './AlBorrador'
import { PropuestaZonas } from './PropuestaZonas'
import { RevisionBorrador } from './RevisionBorrador'

export const TONO_ESTADO: Record<EstadoBorrador, TonoInsignia> = { BORRADOR: 'info', AUTORIZADO: 'ok', DESHECHO: 'aviso', DESCARTADO: 'neutra' }
export const cuando = (iso: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

/** Lo último que pasó con el borrador: quién y cuándo. */
export function ultimoPaso(b: Borrador): string {
  if (b.estado === 'DESHECHO') return `Deshecho por ${b.deshecho_por_nombre ?? '—'} el ${cuando(b.deshecho_en)}`
  if (b.estado === 'AUTORIZADO') return `Autorizado por ${b.autorizado_por_nombre ?? '—'} el ${cuando(b.autorizado_en)}`
  if (b.estado === 'DESCARTADO') return `Descartado por ${b.descartado_por_nombre ?? '—'} el ${cuando(b.descartado_en)}`
  return `Preparado por ${b.creado_por_nombre ?? '—'} el ${cuando(b.creado_en)}`
}
function cuenta(b: Borrador): string {
  if (b.estado === 'AUTORIZADO') return plural(b.movidos, 'plan movido', 'planes movidos')
  if (b.estado === 'DESHECHO') return `${plural(b.devueltos, 'plan devuelto', 'planes devueltos')}${b.no_devueltos > 0 ? `, ${b.no_devueltos} no` : ''}`
  return plural(b.planes, 'plan', 'planes')
}

export function BorradoresFechas({ borradores: b, id, filas, hoy, enMarcha, alMover }: {
  borradores: Borradores | null; id: number | null; filas: Fila[]; hoy: string; enMarcha: ReadonlySet<string>
  /** Tras autorizar o deshacer: la pantalla vuelve a leer los vencimientos. */
  alMover: () => void
}) {
  const navegar = useNavigate()
  const [proponer, setProponer] = useState(false)
  const volver = <Link to="/vencimientos">← Planes SAT</Link>
  if (!b || b.disponible !== true) {
    return (
      <FichaV2>
        <CabeceraFicha volver={volver} titulo="Borradores de fechas" />
        {!b ? <p className="fv-fila tono-neutra">Los borradores de fechas los preparan administración y oficina.</p>
          : b.error ? <p className="error" role="alert">No se han podido leer los borradores: {b.error}</p>
          : b.disponible === null ? <p className="suave">Leyendo los borradores…</p>
          : <p className="fv-fila tono-neutra">{TEXTO_SIN_BORRADOR}</p>}
      </FichaV2>
    )
  }
  if (id != null) {
    const elegido = b.todos.find((x) => x.id === id)
    if (!elegido) return <FichaV2><CabeceraFicha volver={<Link to={rutaBorrador()}>← Borradores</Link>} titulo="Borrador" /><p className="fv-fila tono-neutra">Ese borrador no existe.</p></FichaV2>
    return <RevisionBorrador key={id} borradores={b} borrador={elegido} filasPlanes={filas} hoy={hoy} alMover={alMover} />
  }
  const historial = b.todos.filter((x) => x.estado !== 'BORRADOR')
  return (
    <FichaV2>
      <CabeceraFicha volver={volver} titulo="Borradores de fechas"
        secundaria={b.esAdmin ? 'Aquí se preparan los cambios de fecha de los planes. Nada se mueve hasta que tú lo autorizas.' : 'Aquí se preparan los cambios de fecha de los planes. Los autoriza administración.'}
        accion={!proponer && (
          <div className="fv-bf-accion">
            <button type="button" onClick={() => setProponer(true)}>Proponer por zonas</button>
          </div>
        )} />
      <AvisoAnadido borradores={b} />
      {b.error && <p className="error" role="alert">No se han podido volver a leer los borradores: {b.error}</p>}
      {proponer && <PropuestaZonas borradores={b} filas={filas} hoy={hoy} enMarcha={enMarcha} alCerrar={() => setProponer(false)} alTerminar={() => setProponer(false)} />}
      <TarjetaFicha titulo="Por autorizar" dato={b.abiertos.length > 0 ? plural(b.abiertos.length, 'borrador', 'borradores') : undefined}>
        {b.abiertos.length === 0 ? (
          <p className="suave">No hay ningún borrador abierto. Se llenan desde Planes SAT: arrastrando un plan a otro mes, con «Mover a…», eligiendo varios en la lista, o con «Proponer por zonas».</p>
        ) : <Lista borradores={b.abiertos} alAbrir={(x) => navegar(rutaBorrador(x))} />}
      </TarjetaFicha>
      {historial.length > 0 && <TarjetaFicha titulo="Historial"><Lista borradores={historial} alAbrir={(x) => navegar(rutaBorrador(x))} /></TarjetaFicha>}
    </FichaV2>
  )
}

function Lista({ borradores, alAbrir }: { borradores: Borrador[]; alAbrir: (id: number) => void }) {
  return (
    <ul className="fv-lista fv-bf-lista">
      {borradores.map((x) => (
        <li key={x.id}>
          <span className="fv-lista-texto">
            <Link to={rutaBorrador(x.id)}>{x.nombre}</Link>
            <span>{ultimoPaso(x)}</span>
          </span>
          <span className="fv-bf-lista-datos">
            <span>{cuenta(x)}{x.primera_fecha ? ` · ${x.primera_fecha === x.ultima_fecha ? fechaCorta(x.primera_fecha) : `del ${fechaCorta(x.primera_fecha)} al ${fechaCorta(x.ultima_fecha)}`}` : ''}</span>
            <Insignia tono={TONO_ESTADO[x.estado]}>{TEXTO_ESTADO[x.estado]}</Insignia>
            <button type="button" className="secundario" aria-label={`${x.estado === 'BORRADOR' ? 'Revisar' : 'Ver'} ${x.nombre}`} onClick={() => alAbrir(x.id)}>{x.estado === 'BORRADOR' ? 'Revisar' : 'Ver'}</button>
          </span>
        </li>
      ))}
    </ul>
  )
}
