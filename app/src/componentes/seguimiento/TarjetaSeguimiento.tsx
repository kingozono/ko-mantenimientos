// Una tarjeta por técnico y día: progreso, posición deducida, último registro y último envío del móvil. [C-PC]
import { Insignia } from '../ui/Piezas'
import {
  horaEspana, textoAvisoSinRegistros, textoPosicion, textoProgreso, type GrupoSeg, type VisitaSeg,
} from '../../lib/seguimientoRuta'

const TEXTO_ACCION: Record<string, string> = {
  RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro', REPARACION: 'Reparación', PRESUPUESTO: 'Presupuesto',
}

const TEXTO_ESTADO: Record<string, string> = {
  PREPARADA: 'Preparada', CONFIRMADA: 'Decidida', EN_CURSO: 'En curso', CERRADA: 'Cerrada',
}

const TONO_VISITA = { pendiente: 'neutra', parcial: 'aviso', completa: 'ok', sin_detalle: 'info' } as const

function textoEstadoVisita(v: VisitaSeg): string {
  const hora = v.registradaEn ? ` ${horaEspana(v.registradaEn)}` : ''
  if (v.estado === 'completa') return `Registrada${hora}`
  if (v.estado === 'parcial') return `Parcial${hora}`
  if (v.estado === 'sin_detalle') return `Registrada${hora} · sin detalle de unidades`
  return 'Pendiente'
}

function FilaVisita({ v, n }: { v: VisitaSeg; n: number }) {
  return (
    <li className={`seg-visita${v.hecha ? ' hecha' : ''}`}>
      <span className="seg-num" aria-hidden="true">{n}</span>
      <div className="seg-visita-texto">
        <strong>{v.etiqueta || `Plan ${v.planId}`}</strong>
        <span className="suave">
          {TEXTO_ACCION[v.accion] ?? v.accion}{v.cita ? ` · cita ${v.cita}` : ''}
          {v.aplazadaAntes !== null ? ' · aplazada antes' : ''}
        </span>
        {v.detalle && <span className="suave">{v.detalle}</span>}
      </div>
      <Insignia tono={TONO_VISITA[v.estado]}>{textoEstadoVisita(v)}</Insignia>
    </li>
  )
}

export function TarjetaSeguimiento({ g, tecnico }: { g: GrupoSeg; tecnico: string }) {
  const registro = horaEspana(g.ultimoRegistro)
  const envio = horaEspana(g.ultimoEnvioMovil)
  const salidasTexto = g.salidas.length === 1
    ? `Salida ${g.salidas[0].id} · ${TEXTO_ESTADO[g.salidas[0].estado] ?? g.salidas[0].estado}`
    : `Salidas ${g.salidas.map((s) => s.id).join(' + ')}`
  const pct = g.total > 0 ? Math.round((g.hechas / g.total) * 100) : 0
  return (
    <article className="seg-tarjeta" aria-label={`Seguimiento de ${tecnico}`}>
      <header className="seg-cabeza">
        <div>
          <h2>{tecnico}</h2>
          <p className="suave">{salidasTexto}</p>
        </div>
        <div className="seg-progreso-texto">
          <span className="seg-cifra">{g.hechas}<small> / {g.total}</small></span>
          <span className="suave">{textoProgreso(g.hechas, g.total)}{g.parciales > 0 ? ` · ${g.parciales} ${g.parciales === 1 ? 'parcial' : 'parciales'}` : ''}{g.sinDetalle > 0 ? ` · ${g.sinDetalle} sin detalle de unidades` : ''}</span>
        </div>
      </header>
      <div className="seg-barra" role="progressbar" aria-valuemin={0} aria-valuemax={g.total} aria-valuenow={g.hechas}
        aria-label={`Progreso de ${tecnico}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="seg-posicion">{textoPosicion(g.posicion)}</p>
      <dl className="seg-datos">
        <div><dt>Último registro</dt><dd>{registro ? `${registro}` : 'Ninguno hoy'}</dd></div>
        <div><dt>Último envío del móvil</dt><dd>{envio ? `${envio}` : 'Ninguno hoy'}</dd></div>
      </dl>
      {g.avisoSinRegistros !== null && <p className="seg-aviso" role="status">{textoAvisoSinRegistros(g.avisoSinRegistros)}</p>}
      {g.salidas.length > 1 && (
        <p className="suave">Del mismo técnico y día: se ven juntas. En la app siguen siendo {g.salidas.length} salidas.</p>
      )}
      {g.aplazadasFundidas > 0 && (
        <p className="suave">
          {g.aplazadasFundidas === 1 ? 'Una visita aplazada y vuelta a citar ese día se muestra una sola vez.'
            : `${g.aplazadasFundidas} visitas aplazadas y vueltas a citar ese día se muestran una sola vez.`}
        </p>
      )}
      <ol className="seg-visitas">
        {g.visitas.map((v, i) => <FilaVisita key={v.id} v={v} n={i + 1} />)}
      </ol>
      {g.aplazadas.length > 0 && (
        <p className="suave">Aplazadas sin nueva cita hoy: {g.aplazadas.map((a) => a.etiqueta || `parada ${a.id}`).join(', ')}.</p>
      )}
    </article>
  )
}
