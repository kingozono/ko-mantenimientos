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

/** Marca del paso: ✓ hecha, número si no; la parcial y la «sin detalle» llevan su tono. */
function Marca({ v, n }: { v: VisitaSeg; n: number }) {
  if (v.hecha) {
    return (
      <span className="seg-num" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    )
  }
  return <span className="seg-num" aria-hidden="true">{n}</span>
}

/** Un paso del recorrido. `tramo`: cómo es la línea que llega a este paso desde el anterior. */
function PasoVisita({ v, n, tramo, siguiente }: { v: VisitaSeg; n: number; tramo: 'hecho' | 'actual' | 'pendiente' | null; siguiente: boolean }) {
  return (
    <li className={`seg-paso seg-${v.estado}${v.hecha ? ' hecha' : ''}${siguiente ? ' siguiente' : ''}${tramo ? ` tramo-${tramo}` : ''}`}>
      <Marca v={v} n={n} />
      <div className="seg-visita-texto">
        <strong>{v.etiqueta || `Plan ${v.planId}`}</strong>
        <span className="suave">
          {TEXTO_ACCION[v.accion] ?? v.accion}{v.cita ? ` · cita ${v.cita}` : ''}
          {v.aplazadaAntes !== null ? ' · aplazada antes' : ''}
        </span>
        {v.detalle && <span className="suave">{v.detalle}</span>}
        {/* 16/12: el halo azul es decorativo; que es la siguiente lo dice la insignia, en texto. */}
        {siguiente && v.estado === 'pendiente' ? <Insignia tono="info">Siguiente parada</Insignia>
          : <Insignia tono={TONO_VISITA[v.estado]}>{textoEstadoVisita(v)}</Insignia>}
      </div>
    </li>
  )
}

/** Parada aplazada hoy sin nueva cita: icono de pausa, sin número (no cuenta en «N de M»). */
function PasoAplazada({ etiqueta }: { etiqueta: string }) {
  return (
    <li className="seg-paso seg-aplazada tramo-pendiente">
      <span className="seg-num" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 4v8M10 4v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </span>
      <div className="seg-visita-texto">
        <strong>{etiqueta}</strong>
        <Insignia tono="aviso">Aplazada</Insignia>
      </div>
    </li>
  )
}

/** El tramo que llega a la visita `i` (0, 1, 2…): hecho si las dos están hechas; «actual» (discontinuo) si el técnico
 *  está entre la anterior y esta según su último registro; pendiente en otro caso. Sin GPS: se deduce de lo registrado. */
function tramoHacia(g: GrupoSeg, i: number): 'hecho' | 'actual' | 'pendiente' | null {
  if (i === 0) return null
  const p = g.posicion
  if (p.tipo === 'entre' && p.hasta === i + 1) return 'actual'
  return g.visitas[i - 1].hecha && g.visitas[i].hecha ? 'hecho' : 'pendiente'
}

export function TarjetaSeguimiento({ g, tecnico }: { g: GrupoSeg; tecnico: string }) {
  const registro = horaEspana(g.ultimoRegistro)
  const envio = horaEspana(g.ultimoEnvioMovil)
  const salidasTexto = g.salidas.length === 1
    ? `Salida ${g.salidas[0].id} · ${TEXTO_ESTADO[g.salidas[0].estado] ?? g.salidas[0].estado}`
    : `Salidas ${g.salidas.map((s) => s.id).join(' + ')}`
  const pct = g.total > 0 ? Math.round((g.hechas / g.total) * 100) : 0
  /** 16/12: la siguiente parada es la primera que no está hecha (ninguna si la ruta ha terminado). */
  const siguiente = g.posicion.tipo === 'terminada' ? -1 : g.visitas.findIndex((v) => !v.hecha)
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
      <p className="seg-posicion">Posición estimada: <strong>{textoPosicion(g.posicion)}</strong>
        {g.posicion.tipo === 'entre' && <span className="suave"> (tramo discontinuo, sin GPS)</span>}</p>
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
      <ol className="seg-visitas seg-recorrido" aria-label={`Paradas de ${tecnico}`}>
        {g.visitas.map((v, i) => <PasoVisita key={v.id} v={v} n={i + 1} tramo={tramoHacia(g, i)} siguiente={i === siguiente} />)}
      </ol>
      {g.aplazadas.length > 0 && (
        <>
          <ol className="seg-visitas seg-recorrido seg-aplazadas" aria-label={`Aplazadas de ${tecnico}`}>
            {g.aplazadas.map((a) => <PasoAplazada key={a.id} etiqueta={a.etiqueta || `Parada ${a.id}`} />)}
          </ol>
          <p className="suave">Aplazadas sin nueva cita hoy: {g.aplazadas.map((a) => a.etiqueta || `parada ${a.id}`).join(', ')}.</p>
        </>
      )}
    </article>
  )
}
