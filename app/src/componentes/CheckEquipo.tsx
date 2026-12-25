// El check que contesta el técnico al terminar un equipo (24/12/2026): líneas grandes, un toque por línea. [MÓVIL y PC]
// Solo el formulario: ni lee ni guarda. Lo usan la ventana de «Terminado» (TerminarConCheck) y la vista previa de la ficha del modelo.
import { useId, useRef, useState, type ReactNode } from 'react'
import { AYUDA_CAUSA, TEXTO_CAUSA, TEXTO_TRANSPORTE, type Causa, type TransportePor } from '../lib/coberturas'
import { deEnviado, paraEnviar, queFalta, respuestaNueva, respuestasIniciales, textoRespuesta,
  type CheckDeEquipo, type CheckEnviado, type LineaCheck, type Respuesta, type Respuestas } from '../lib/checks'
import { Insignia } from './ui/Piezas'

export function CheckEquipo({ datos, anterior = null, ocupado = false, error = null, vistaPrevia = false, alTocar, alTerminar, alCancelar }: {
  datos: CheckDeEquipo
  /** Lo que se contestó en el equipo anterior del mismo modelo, para repetirlo. */
  anterior?: { nombre: string; check: CheckEnviado } | null
  ocupado?: boolean; error?: string | null
  /** En la ficha del modelo: se puede tocar, pero no guarda nada. */
  vistaPrevia?: boolean
  alTocar?: () => void; alTerminar?: (c: CheckEnviado) => void; alCancelar?: () => void
}) {
  const [r, setR] = useState<Respuestas>(() => respuestasIniciales(datos))
  const [ninguna, setNinguna] = useState(false)
  const [repetido, setRepetido] = useState(false)
  const [avisar, setAvisar] = useState(false)       // se ha intentado terminar: se señala lo que falta
  const aviso = useRef<HTMLDivElement>(null)
  const lineas = datos.lineas ?? []
  const piezas = lineas.filter((l) => l.clase === 'PIEZA'), tareas = lineas.filter((l) => l.clase === 'TAREA')
  const falta = avisar ? queFalta(datos, r, ninguna) : []
  const cambiadas = piezas.filter((l) => r[l.linea_id]?.respuesta === 'SI').length

  const poner = (l: LineaCheck, x: Partial<Respuesta> & Pick<Respuesta, 'respuesta'>) => {
    alTocar?.(); setRepetido(false)
    setR((antes) => ({ ...antes, [l.linea_id]: { ...(antes[l.linea_id] ?? respuestaNueva(l, x.respuesta)), ...x } }))
    if (l.clase === 'PIEZA' && x.respuesta === 'SI') setNinguna(false)
  }
  const ningunaPieza = () => {
    alTocar?.(); setRepetido(false)
    if (ninguna) { setNinguna(false); return }
    setR((antes) => ({ ...antes, ...Object.fromEntries(piezas.map((l) => [l.linea_id, respuestaNueva(l, 'NO')])) }))
    setNinguna(datos.otras.length === 0)
  }
  const repetir = () => {
    if (!anterior) return
    const x = deEnviado(datos, anterior.check)
    alTocar?.(); setR(x.respuestas); setNinguna(x.ninguna); setRepetido(true)
  }
  const terminar = () => {
    setAvisar(true)
    if (queFalta(datos, r, ninguna).length === 0) { alTerminar?.(paraEnviar(datos, r, ninguna, repetido)); return }
    // Tras pintar la lista de lo que falta, se lleva la vista hasta ella.
    setTimeout(() => { aviso.current?.focus(); aviso.current?.scrollIntoView?.({ block: 'nearest' }) }, 0)
  }
  const grupo = (titulo: string, filas: LineaCheck[], extra?: ReactNode) => filas.length > 0 && (
    <fieldset className="chk-grupo" disabled={ocupado}>
      <legend>{titulo}</legend>
      <ul>
        {filas.map((l) => <Linea key={l.linea_id} l={l} x={r[l.linea_id]} causas={datos.causas} falta={falta.some((f) => f.linea_id === l.linea_id)} alPoner={(x) => poner(l, x)} />)}
      </ul>
      {extra}
    </fieldset>
  )

  return (
    <div className="chk">
      {datos.anterior && <p className="chk-nota">Este equipo se rectificó. Está puesto lo que contestaste entonces: repásalo.</p>}
      {anterior && !repetido && (
        <div className="chk-repetir">
          <p><strong>Equipo anterior</strong> · {anterior.nombre}</p>
          <ul>{lineas.map((l) => { const x = anterior.check.respuestas.find((q) => Number(q.linea_id) === Number(l.linea_id)); return <li key={l.linea_id}>{l.descripcion}: <strong>{textoRespuesta(l.clase, x)}</strong></li> })}</ul>
          <button type="button" className="secundario" disabled={ocupado} onClick={repetir}>Poner lo mismo en este</button>
        </div>
      )}
      {repetido && anterior && <p className="chk-nota" role="status">Puesto lo mismo que en {anterior.nombre}. Repásalo antes de terminar.</p>}
      {grupo('Piezas', piezas, (
        <>
          {datos.otras.length > 0 && <p className="chk-nota">También anotado: {datos.otras.map((o) => `${o.descripcion} × ${o.cantidad}`).join(', ')}.</p>}
          {cambiadas === 0 && (
            <button type="button" className={`chk-ninguna${ninguna ? ' puesta' : ''}`} aria-pressed={ninguna} onClick={ningunaPieza}>
              <span className="chk-caja" aria-hidden="true">{ninguna ? '✓' : ''}</span>
              {datos.otras.length > 0 ? 'No he cambiado ninguna más' : 'No he cambiado ninguna pieza'}
            </button>
          )}
        </>
      ))}
      {grupo('Tareas', tareas)}
      {falta.length > 0 && (
        <div className="chk-falta" role="alert" tabIndex={-1} ref={aviso}>
          <strong>Falta por contestar</strong>
          <ul>{falta.map((f) => <li key={f.texto}>{f.texto}</li>)}</ul>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="chk-pie">
        {vistaPrevia
          ? <button type="button" onClick={() => setAvisar(true)}>Terminar equipo</button>
          : <>
            <button type="button" disabled={ocupado} onClick={terminar}>{ocupado ? 'Guardando…' : 'Terminar equipo'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
          </>}
        {vistaPrevia && avisar && falta.length === 0 && <p className="chk-nota" role="status">Con esto se terminaría el equipo. Aquí no se guarda nada.</p>}
      </div>
    </div>
  )
}

function Linea({ l, x, causas, falta, alPoner }: {
  l: LineaCheck; x: Respuesta | undefined; causas: Causa[]; falta: boolean; alPoner: (x: Partial<Respuesta> & Pick<Respuesta, 'respuesta'>) => void
}) {
  const id = useId()
  const pieza = l.clase === 'PIEZA'
  const opcion = (v: 'SI' | 'NO', texto: string) => (
    <button type="button" className={`chk-opcion ${v === 'SI' ? 'si' : 'no'}`} aria-pressed={x?.respuesta === v} onClick={() => alPoner({ respuesta: v })}>{texto}</button>
  )
  const cuantas = (n: number) => alPoner({ respuesta: 'SI', cantidad: Math.max(1, Math.min(999, n)) })
  return (
    <li className={`chk-linea${falta ? ' falta' : ''}`}>
      <div className="chk-linea-cabeza">
        <span id={id} className="chk-nombre">{l.descripcion}</span>
        {!l.obligatorio && <Insignia>Opcional</Insignia>}
      </div>
      <div className="chk-opciones" role="group" aria-labelledby={id}>
        {opcion('SI', pieza ? 'Cambiada' : 'Hecha')}{opcion('NO', pieza ? 'No cambiada' : 'No hecha')}
      </div>
      {pieza && x?.respuesta === 'SI' && (
        <div className="chk-detalle">
          <div className="chk-cantidad" role="group" aria-label={`Cuántas ${l.descripcion}`}>
            <span>Cuántas</span>
            <button type="button" className="secundario" aria-label="Una menos" disabled={x.cantidad <= 1} onClick={() => cuantas(x.cantidad - 1)}>−</button>
            <output aria-live="polite">{x.cantidad}</output>
            <button type="button" className="secundario" aria-label="Una más" disabled={x.cantidad >= 999} onClick={() => cuantas(x.cantidad + 1)}>+</button>
          </div>
          <label className="campo">Por qué
            <select value={x.causa} onChange={(e) => alPoner({ respuesta: 'SI', causa: e.target.value as Causa, por: '' })}>
              {[...new Set([...causas, x.causa])].map((c) => <option key={c} value={c}>{TEXTO_CAUSA[c]}</option>)}
            </select>
          </label>
          {AYUDA_CAUSA[x.causa] && <p className="causa-ayuda" role="status">{AYUDA_CAUSA[x.causa]}</p>}
          {x.causa === 'TRANSPORTE' && (
            <label className="campo">Quién lo llevaba
              <select value={x.por} onChange={(e) => alPoner({ respuesta: 'SI', por: e.target.value as TransportePor })}>
                <option value="" disabled>Elige…</option>
                {(Object.keys(TEXTO_TRANSPORTE) as TransportePor[]).map((p) => <option key={p} value={p}>{TEXTO_TRANSPORTE[p]}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </li>
  )
}
