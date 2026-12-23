// Equipos del trabajo, uno por línea: modelo, nº de serie (con enlace a su ficha) y situación. Solo lectura. [C-PC]
// Si no se han podido leer uno a uno, sale el resumen por situación de siempre.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Insignia } from '../ui/Piezas'
import type { SituacionEquipos } from '../../lib/equiposFicha'
import { TarjetaFicha } from './PiezasFicha'

export function EquiposFicha({ situacion, leyendo = false, children }: { situacion: SituacionEquipos | null; leyendo?: boolean; children?: ReactNode }) {
  const s = situacion
  return (
    <TarjetaFicha titulo="Equipos" dato={s && s.total > 0 ? `${s.total} en este trabajo` : undefined}>
      {!s ? <p className="suave">No se han podido leer los equipos.</p>
        : s.total === 0 && s.lineas.length === 0 ? <p className="suave">Sin equipos contados.</p>
        : leyendo ? <p className="suave">Leyendo los equipos…</p>
        : s.filas.length === 0 ? <ul className="fv-lista">{s.lineas.map((l) => <li key={l}><strong>{l}</strong></li>)}</ul>
        : (
          <ul className="fv-lista">
            {s.filas.map((f) => (
              <li key={f.clave}>
                <span className="fv-lista-texto">
                  {f.equipoId == null ? <strong>{f.titulo}</strong> : <Link to={`/equipos/${f.equipoId}`}>{f.titulo}</Link>}
                  <span>{f.detalle}</span>
                </span>
                <Insignia tono={f.tono}>{f.situacion}</Insignia>
              </li>
            ))}
          </ul>
        )}
      {children}
    </TarjetaFicha>
  )
}
