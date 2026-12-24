// Planes SAT · llevar los planes elegidos en la lista a un día o a un mes, en un borrador (23/12/2026). Sin datos.
import { useMemo, useState } from 'react'
import { fechaPropuesta } from '../../lib/arrastrePlanes'
import { fechaActual, mesesDesde, nombreMes, plural, type FilaNueva } from '../../lib/borradorPlanes'
import { fechaCorta, type Fila } from '../../lib/vencimientos'
import { AlBorrador, Dialogo, type Borradores } from './AlBorrador'

export function DialogoVarios({ borradores, filas, hoy, alCerrar, alTerminar }: {
  borradores: Borradores; filas: Fila[]; hoy: string; alCerrar: () => void; alTerminar: () => void
}) {
  const meses = useMemo(() => mesesDesde(hoy, 18), [hoy])
  const [modo, setModo] = useState<'dia' | 'mes'>('mes')
  const [mes, setMes] = useState(meses[1])
  const [dia, setDia] = useState('')
  const planes = filas.map((f) => {
    const actual = fechaActual(f, hoy)
    const fecha = modo === 'dia' ? dia : fechaPropuesta(actual ?? `${mes}-01`, Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, hoy)
    return { f, actual, fecha, baja: f.activo_efectivo === false, igual: actual === fecha }
  })
  const valida = modo === 'mes' || (/^\d{4}-\d{2}-\d{2}$/.test(dia) && dia >= hoy)
  const entran: FilaNueva[] = valida ? planes.filter((p) => !p.baja && !p.igual).map((p) => ({ plan_id: p.f.plan_id, antes: p.f.fecha_visita ?? null, fecha: p.fecha })) : []
  const fuera = planes.length - entran.length
  return (
    <Dialogo titulo={`Cambiar la fecha de ${plural(filas.length, 'plan', 'planes')}`} ancho alCerrar={alCerrar}>
      <p>Se apuntan en un borrador. Ningún plan cambia hasta que administración lo autorice.</p>
      <div className="borrador-modo">
        <label className="borrador-opcion"><input type="radio" name="modo" checked={modo === 'mes'} onChange={() => setModo('mes')} /> A otro mes, el mismo día</label>
        <label className="borrador-opcion"><input type="radio" name="modo" checked={modo === 'dia'} onChange={() => setModo('dia')} /> Todos al mismo día</label>
        {modo === 'mes'
          ? <label>Mes <select value={mes} onChange={(e) => setMes(e.target.value)}>{meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select></label>
          : <label>Día <input type="date" value={dia} min={hoy} onChange={(e) => setDia(e.target.value)} /></label>}
      </div>
      {modo === 'dia' && dia !== '' && dia < hoy && <p className="error pequeno">No puede ser anterior a hoy.</p>}
      <ul className="borrador-lista-corta" aria-label="Planes elegidos">
        {planes.map((p) => (
          <li key={p.f.plan_id}>
            <span><strong className="mono">{p.f.plan_id}</strong> {p.f.cliente}</span>
            <span>{fechaCorta(p.actual)} → {p.baja ? 'de baja, no entra' : !valida ? '—' : p.igual ? 'ya tiene esa fecha' : <strong>{fechaCorta(p.fecha)}</strong>}</span>
          </li>
        ))}
      </ul>
      {valida && fuera > 0 && <p className="suave pequeno">{plural(fuera, 'plan no entra', 'planes no entran')} (de baja o ya con esa fecha).</p>}
      <AlBorrador borradores={borradores} filas={entran} alTerminar={alTerminar}
        otras={<button type="button" className="secundario" onClick={alCerrar}>Cancelar</button>} />
    </Dialogo>
  )
}
