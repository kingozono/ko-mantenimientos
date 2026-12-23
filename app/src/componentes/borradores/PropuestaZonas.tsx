// Planes SAT · propuesta del programa por zonas (23/12/2026): enseña qué juntaría, por qué, y lo que se elija va a un
// borrador, donde se edita y lo autoriza administración. La regla está en lib/propuestaZonas. Sin datos.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { mesesDesde, nombreMes, plural } from '../../lib/borradorPlanes'
import { MAXIMO_POR_DIA, proponerPorZonas } from '../../lib/propuestaZonas'
import { fechaCorta, opciones, type Fila } from '../../lib/vencimientos'
import { TarjetaFicha } from '../ficha/PiezasFicha'
import { AlBorrador, type Borradores } from './AlBorrador'

const DIA = new Intl.DateTimeFormat('es-ES', { weekday: 'long', timeZone: 'UTC' })

export function PropuestaZonas({ borradores, filas, hoy, enMarcha, alCerrar, alTerminar }: {
  borradores: Borradores; filas: Fila[]; hoy: string; enMarcha: ReadonlySet<string>; alCerrar: () => void; alTerminar: () => void
}) {
  const meses = useMemo(() => mesesDesde(hoy, 15), [hoy])
  const [desde, setDesde] = useState(meses[0])
  const [hasta, setHasta] = useState(meses[2])
  const [zona, setZona] = useState('')
  const [maximo, setMaximo] = useState(MAXIMO_POR_DIA)
  const [respetar, setRespetar] = useState(false)
  const [quitados, setQuitados] = useState<ReadonlySet<string>>(new Set())
  const provincias = useMemo(() => opciones(filas).provincias, [filas])
  const propuesta = useMemo(() => {
    const fuera = new Set([...enMarcha, ...borradores.enBorrador.keys()])
    if (respetar) for (const f of filas) if (f.fecha_visita && f.fecha_visita >= hoy) fuera.add(f.plan_id)
    return proponerPorZonas(filas, { hoy, desde, hasta, zona, maximo, fuera })
  }, [filas, hoy, desde, hasta, zona, maximo, respetar, enMarcha, borradores.enBorrador])
  const elegidos = propuesta.grupos.filter((g) => !quitados.has(g.clave))
  const nuevas = elegidos.flatMap((g) => g.filas)
  const noEntran: [string[], string][] = [
    [propuesta.sinZona, 'sin zona: ponle zona al centro en Datos'],
    [propuesta.vencidos, 'ya vencidos o con la visita pasada: van cuanto antes, ponles fecha a mano'],
    [propuesta.solos, 'sin otro plan de su zona con el que juntarse'],
    [propuesta.excluidos, `con un trabajo en marcha o ya en un borrador${respetar ? ', o con fecha puesta' : ''}`],
    [propuesta.sinMargen, 'sin vencimiento: no se sabe hasta cuándo se pueden mover'],
  ]
  return (
    <TarjetaFicha titulo="Propuesta por zonas" clase="fv-bf-propuesta" dato="Es solo una propuesta: nada se mueve">
      <p>Junta en el mismo día los planes de una misma zona, sin pasar del vencimiento de ninguno ni adelantar más de lo que permite su margen. Cada día, una sola zona. No tiene en cuenta festivos ni distancias.</p>
      <div className="fv-bf-filtros">
        <label>Visitas de <select value={desde} onChange={(e) => { setDesde(e.target.value); if (e.target.value > hasta) setHasta(e.target.value) }}>{meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select></label>
        <label>a <select value={hasta} onChange={(e) => setHasta(e.target.value)}>{meses.filter((m) => m >= desde).map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select></label>
        <label>Zona
          <select value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Todas</option>
            {provincias.map((p) => (
              <optgroup key={p.codigo} label={`${p.codigo}${p.nombre ? ` · ${p.nombre}` : ''}`}>
                <option value={p.codigo}>{p.nombre || p.codigo}, entera</option>
                {p.zonas.map((z) => <option key={z.codigo} value={z.codigo}>{z.codigo}{z.nombre ? ` · ${z.nombre}` : ''}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>Máximo por día <input type="number" min={2} max={30} value={maximo} onChange={(e) => setMaximo(Math.min(30, Math.max(2, Number(e.target.value) || 2)))} /></label>
        <label className="fv-bf-casilla"><input type="checkbox" checked={respetar} onChange={(e) => setRespetar(e.target.checked)} /> No tocar los que ya tienen fecha puesta</label>
      </div>
      {propuesta.grupos.length === 0 ? <p className="fv-bf-vacio">Con estos planes no hay nada que juntar.</p> : (
        <ul className="fv-bf-grupos" aria-label="Días propuestos">
          {propuesta.grupos.map((g) => (
            <li key={g.clave} className={quitados.has(g.clave) ? 'fv-bf-quitado' : undefined}>
              <label className="fv-bf-casilla fv-bf-grupo-titulo">
                <input type="checkbox" checked={!quitados.has(g.clave)}
                  onChange={(e) => setQuitados((x) => { const s = new Set(x); if (e.target.checked) s.delete(g.clave); else s.add(g.clave); return s })} />
                <span><strong>{DIA.format(new Date(`${g.fecha}T00:00:00Z`))} {fechaCorta(g.fecha)}</strong> · zona {g.zona}{g.zonaNombre ? ` · ${g.zonaNombre}` : ''} · {g.planes.length} planes</span>
              </label>
              <ul>
                {g.planes.map((p) => (
                  <li key={p.fila.plan_id}>
                    <Link to={`/planes/${p.fila.plan_id}`}>{p.fila.plan_id}</Link> <span>{p.fila.cliente}{p.fila.centro ? ` · ${p.fila.centro}` : ''}</span>
                    <span className="suave">{p.antes === g.fecha ? 'ya está ese día' : `ahora ${fechaCorta(p.actual)}`} · vence {fechaCorta(p.fila.vencimiento)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {noEntran.some(([l]) => l.length > 0) && (
        <details className="fv-bf-fuera">
          <summary>{plural(noEntran.reduce((n, [l]) => n + l.length, 0), 'plan no entra', 'planes no entran')} en la propuesta</summary>
          <ul>{noEntran.filter(([l]) => l.length > 0).map(([l, t]) => <li key={t}><strong>{l.length}</strong> {t}. <span className="suave">{l.slice(0, 12).join(', ')}{l.length > 12 ? '…' : ''}</span></li>)}</ul>
        </details>
      )}
      <AlBorrador borradores={borradores} filas={nuevas} alTerminar={alTerminar}
        otras={<button type="button" className="secundario" onClick={alCerrar}>Cerrar</button>} />
    </TarjetaFicha>
  )
}
