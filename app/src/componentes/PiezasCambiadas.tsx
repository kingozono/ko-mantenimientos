// Piezas cambiadas en un equipo del trabajo (#545; permiso del técnico aprobado el 20/12/2026). Se despliega bajo cada
// equipo al cerrar el mantenimiento: salen las piezas de su modelo; el técnico marca las que ha cambiado y cuántas. Lo que
// la cobertura del trabajo no incluye queda como cargo para que la oficina lo pase al pedido («Cargos por revisar»).
// Va en línea (no a la cola): sin conexión, lo dice.
// Sin la función en la base, o sin modelo ni escandallo, no se enseña nada que confunda.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { TEXTO_COBERTURA, leerOpcionesPiezas, marcarPieza, quitarPieza, type OpcionPieza } from '../lib/articulos'

const sinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m)
  || (typeof navigator !== 'undefined' && navigator.onLine === false)

const TEXTO_CARGO: Record<NonNullable<OpcionPieza['cargo']>, { texto: string; tono: 'ok' | 'info' | 'aviso' }> = {
  SIN_CARGO: { texto: 'Cubierta', tono: 'ok' },
  POR_REVISAR: { texto: 'Cargo (lo revisa la oficina)', tono: 'info' },
  PENDIENTE_COBERTURA: { texto: 'Pendiente de cobertura', tono: 'aviso' },
}

export function PiezasCambiadas({ cliente, usuarioId, trabajoEquipoId, nombreEquipo, puede }: {
  cliente: SupabaseClient; usuarioId: string; trabajoEquipoId: number; nombreEquipo: string; puede: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  // undefined: leyendo · null: la base aún no tiene la función · lista · { error }: no se ha podido leer (P1-2: se ve y se reintenta)
  const [opciones, setOpciones] = useState<OpcionPieza[] | null | undefined | { error: string } | { sinRed: true }>(undefined)
  const [errorLectura, setErrorLectura] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cantidades, setCantidades] = useState<Record<number, number>>({})
  const claves = useRef(new Map<string, ClaveGuardado>())

  const ultima = useRef<typeof opciones>(undefined)
  useEffect(() => { ultima.current = opciones }, [opciones])
  // 4.ª vuelta, respuestas antiguas: cada lectura lleva su número. Solo la última lectura pedida puede cambiar la lista o
  // quitar el aviso; una lectura empezada antes de otra (o antes de una anotación confirmada) se descarta al llegar.
  const generacion = useRef(0)
  const leer = useCallback(() => {
    const mia = ++generacion.current
    const vigente = () => mia === generacion.current
    leerOpcionesPiezas(cliente, trabajoEquipoId)
      .then((o) => { if (!vigente()) return; setOpciones(o); setErrorLectura(null) })
      // Si ya había una lista, se conserva y se avisa de que puede no estar al día; si no, se enseña el error.
      .catch((e: Error) => {
        if (!vigente()) return
        // Sin cobertura no es un fallo del servidor: se dice sin alarmar y se vuelve a leer sola al recuperar la conexión.
        if (sinRed(e.message)) {
          // P1 residual (4.ª vuelta): si había lista, se conserva pero se dice expresamente que puede no estar al día.
          if (Array.isArray(ultima.current)) setErrorLectura('sin conexión'); else setOpciones({ sinRed: true })
          return
        }
        setErrorLectura(e.message); setOpciones((prev) => Array.isArray(prev) ? prev : { error: e.message })
      })
  }, [cliente, trabajoEquipoId])
  useEffect(() => { leer() }, [leer])
  useEffect(() => {
    const alVolver = () => leer()
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [leer])

  if (opciones && !Array.isArray(opciones) && 'sinRed' in opciones) {
    return <p className="suave pequeno piezas-cambiadas" role="status">Piezas cambiadas: sin conexión. Se verán y se podrán anotar con cobertura.</p>
  }
  if (opciones && !Array.isArray(opciones)) {
    return (
      <div className="piezas-cambiadas">
        <p className="error pequeno" role="alert">No se han podido leer las piezas de {nombreEquipo}: {opciones.error}{' '}
          <button type="button" className="enlace" onClick={leer}>Reintentar</button></p>
      </div>
    )
  }
  if (opciones === undefined || opciones === null || opciones.length === 0) return null
  const anotadas = opciones.filter((o) => o.anotada_id != null)
  const cobertura = opciones[0].cobertura

  async function cambiar(o: OpcionPieza, marcar: boolean) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setError('Sin conexión: las piezas se anotan con cobertura.'); return }
    const cantidad = cantidades[o.articulo_id] ?? o.cantidad_habitual
    const k = `${o.articulo_id}-${marcar ? `m${cantidad}` : 'q'}`
    const c = claves.current.get(k) ?? new ClaveGuardado()
    claves.current.set(k, c)
    setOcupado(o.articulo_id); setError(null)
    const r = marcar
      ? await marcarPieza(cliente, usuarioId, c.para(String(cantidad)), trabajoEquipoId, o.articulo_id, cantidad)
      : await quitarPieza(cliente, usuarioId, c.para(String(o.anotada_id)), o.anotada_id!)
    setOcupado(null)
    if (!r.error) {
      c.olvidar()
      generacion.current++ // invalida cualquier lectura en curso, anterior a esta confirmación
      // P1 residual: lo que la base ya confirmó se refleja aunque falle la relectura (el cargo exacto lo dirá la lista al releer).
      setOpciones((prev) => Array.isArray(prev) ? prev.map((x) => x.articulo_id !== o.articulo_id ? x
        : marcar ? { ...x, anotada_id: Number((r as { data?: unknown }).data) || -1, anotada_cantidad: cantidad, cargo: null }
          : { ...x, anotada_id: null, anotada_cantidad: null, cargo: null }) : prev)
      leer(); return
    }
    if (esRechazoDefinitivo(r)) c.olvidar()
    setError(textoError(r))
  }

  return (
    <div className="piezas-cambiadas">
      <button type="button" className="enlace" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        Piezas cambiadas{anotadas.length > 0 ? ` (${anotadas.length})` : ''}
      </button>
      {abierto && (
        <div className="panel-piezas" aria-label={`Piezas cambiadas de ${nombreEquipo}`}>
          <p className="suave pequeno">{cobertura ? `Este trabajo tiene ${TEXTO_COBERTURA[cobertura]}.` : 'Este trabajo no tiene cobertura: lo que cambies es cargo.'} Marca solo lo que has cambiado.</p>
          <ul>
            {opciones.map((o) => (
              <li key={o.articulo_id}>
                <label className="filtro-casilla">
                  <input type="checkbox" checked={o.anotada_id != null} disabled={!puede || ocupado !== null}
                    onChange={(e) => void cambiar(o, e.target.checked)} />
                  <span>{o.descripcion}{o.anotada_id != null && o.anotada_cantidad ? ` × ${o.anotada_cantidad}` : ''}
                    {o.en_escandallo === false && <span className="suave pequeno"> (ya no está en el modelo)</span>}</span>
                </label>
                {o.anotada_id == null && (   /* P1-3: la cantidad real se puede cambiar siempre, también si lo habitual es 1 */
                  <label className="cantidad-pieza">Cuántas
                    <input type="number" min={1} max={999} value={cantidades[o.articulo_id] ?? o.cantidad_habitual} disabled={!puede || ocupado !== null}
                      aria-label={`Cuántas ${o.descripcion}`}
                      onChange={(e) => setCantidades({ ...cantidades, [o.articulo_id]: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                  </label>
                )}
                {o.anotada_id != null && !o.cargo ? <Insignia tono="neutra">Anotada</Insignia>
                  : o.anotada_id != null && o.cargo
                  ? <Insignia tono={TEXTO_CARGO[o.cargo].tono}>{TEXTO_CARGO[o.cargo].texto}</Insignia>
                  : <span className="suave pequeno">{o.cubierta === null ? 'Cobertura sin revisar: se anota, sin cargo por ahora'
                    : o.cubierta ? 'Cubierta' : 'Sería cargo'}</span>}
              </li>
            ))}
          </ul>
          {errorLectura && (
            <p className="error pequeno" role="alert">No se ha podido actualizar la lista: {errorLectura}. Puede no estar al día.{' '}
              <button type="button" className="enlace" onClick={leer}>Reintentar</button></p>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
