// Un campo del formulario de datos maestros (#109), según su tipo.
import { useId } from 'react'
import type { Campo } from '../lib/datosMaestros'

export function CampoDato({ campo: c, valor, cambiar, desactivado, filas = 3 }: {
  campo: Campo; valor: string; cambiar: (v: string) => void; desactivado?: boolean
  /** Altura inicial (líneas) de un campo largo. */
  filas?: number
}) {
  const id = useId()
  // Etiqueta en una sola línea (todas las cajas a la misma altura); «obligatorio» es un asterisco que el
  // lector de pantalla lee entero. La ayuda va debajo de la caja, sin mover las demás.
  const etiqueta = (
    <span className="campo-etiqueta" title={c.etiqueta}>
      {c.etiqueta}
      {c.obligatorio && <><span className="obligatorio" aria-hidden="true"> *</span><span className="solo-lector"> (obligatorio)</span></>}
    </span>
  )
  const ayuda = c.ayuda || c.patron ? <span className="campo-ayuda suave pequeno">{c.ayuda ?? `Formato ${c.patron!.texto}.`}</span> : null
  if (c.tipo === 'si_no') {
    return (
      <label className="campo campo-si-no">
        <input type="checkbox" checked={valor === 'si'} disabled={desactivado} onChange={(e) => cambiar(e.target.checked ? 'si' : 'no')} />
        {' '}{c.etiqueta}
      </label>
    )
  }
  if (c.derivado) {
    return (
      <label className="campo campo-derivado">{etiqueta}
        <input readOnly value={c.etiquetasOpciones?.[valor] ?? valor} />
        <span className="campo-ayuda suave pequeno">{c.derivado}</span>
      </label>
    )
  }
  if (c.tipo === 'opciones') {
    return (
      <label className="campo">{etiqueta}
        <select value={valor} disabled={desactivado} onChange={(e) => cambiar(e.target.value)}>
          {!c.obligatorio && <option value="">{c.vacio ?? '—'}</option>}
          {c.obligatorio && !c.opciones!.includes(valor) && <option value="">Elige…</option>}
          {c.opciones!.map((o) => <option key={o} value={o}>{c.etiquetasOpciones?.[o] ?? o}</option>)}
        </select>
        {ayuda}
      </label>
    )
  }
  if (c.tipo === 'largo') {
    return (
      <label className="campo">{etiqueta}
        <textarea rows={filas} value={valor} disabled={desactivado} onChange={(e) => cambiar(e.target.value)} />
        {ayuda}
      </label>
    )
  }
  const tipo = c.tipo === 'entero' ? 'number' : c.tipo === 'fecha' ? 'date' : 'text'
  return (
    <label className="campo">{etiqueta}
      <input type={tipo} inputMode={c.tipo === 'entero' ? 'numeric' : undefined} min={c.min} max={c.max} value={valor}
        disabled={desactivado} list={c.sugerencias ? id : undefined} autoComplete="off"
        onChange={(e) => cambiar(e.target.value)} />
      {c.sugerencias && <datalist id={id}>{c.sugerencias.map((s) => <option key={s} value={s} />)}</datalist>}
      {ayuda}
    </label>
  )
}
