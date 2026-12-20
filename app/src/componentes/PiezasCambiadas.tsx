// Piezas cambiadas en un equipo del trabajo (#545; permiso del técnico aprobado el 20/12/2026). Se despliega bajo cada
// equipo al cerrar el mantenimiento: salen las piezas de su modelo; el técnico marca las que ha cambiado. Lo que la
// cobertura del trabajo no incluye se añade solo al pedido como cargo. Va en línea (no a la cola): sin conexión, lo dice.
// Sin la función en la base, o sin modelo ni escandallo, no se enseña nada que confunda.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { TEXTO_COBERTURA, leerOpcionesPiezas, marcarPieza, quitarPieza, type OpcionPieza } from '../lib/articulos'

const TEXTO_CARGO: Record<NonNullable<OpcionPieza['cargo']>, { texto: string; tono: 'ok' | 'info' | 'aviso' }> = {
  SIN_CARGO: { texto: 'Cubierta', tono: 'ok' },
  EN_PEDIDO: { texto: 'Cargo en el pedido', tono: 'info' },
  PENDIENTE_PRECIO: { texto: 'Cargo: falta el precio (oficina)', tono: 'aviso' },
  PENDIENTE_PEDIDO_ENVIADO: { texto: 'Cargo: el pedido ya salió (oficina)', tono: 'aviso' },
}

export function PiezasCambiadas({ cliente, usuarioId, trabajoEquipoId, nombreEquipo, puede }: {
  cliente: SupabaseClient; usuarioId: string; trabajoEquipoId: number; nombreEquipo: string; puede: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  const [opciones, setOpciones] = useState<OpcionPieza[] | null | undefined>(undefined)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const claves = useRef(new Map<string, ClaveGuardado>())

  const leer = useCallback(() => {
    leerOpcionesPiezas(cliente, trabajoEquipoId).then(setOpciones).catch((e: Error) => { setOpciones([]); setError(e.message) })
  }, [cliente, trabajoEquipoId])
  useEffect(() => { leer() }, [leer])

  if (opciones === undefined || opciones === null || opciones.length === 0) return null
  const anotadas = opciones.filter((o) => o.anotada_id != null)
  const cobertura = opciones[0].cobertura

  async function cambiar(o: OpcionPieza, marcar: boolean) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setError('Sin conexión: las piezas se anotan con cobertura.'); return }
    const k = `${o.articulo_id}-${marcar ? 'm' : 'q'}`
    const c = claves.current.get(k) ?? new ClaveGuardado()
    claves.current.set(k, c)
    setOcupado(o.articulo_id); setError(null)
    const r = marcar
      ? await marcarPieza(cliente, usuarioId, c.para(String(o.cantidad_habitual)), trabajoEquipoId, o.articulo_id, o.cantidad_habitual)
      : await quitarPieza(cliente, usuarioId, c.para(String(o.anotada_id)), o.anotada_id!)
    setOcupado(null)
    if (!r.error) { c.olvidar(); leer(); return }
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
          <p className="suave pequeno">{cobertura ? `Este trabajo tiene ${TEXTO_COBERTURA[cobertura]}.` : 'Este trabajo no tiene cobertura: todo lo que cambies es cargo.'} Marca solo lo que has cambiado.</p>
          <ul>
            {opciones.map((o) => (
              <li key={o.articulo_id}>
                <label className="filtro-casilla">
                  <input type="checkbox" checked={o.anotada_id != null} disabled={!puede || ocupado !== null}
                    onChange={(e) => void cambiar(o, e.target.checked)} />
                  <span>{o.descripcion}{o.cantidad_habitual > 1 ? ` × ${o.cantidad_habitual}` : ''}</span>
                </label>
                {o.anotada_id != null && o.cargo
                  ? <Insignia tono={TEXTO_CARGO[o.cargo].tono}>{TEXTO_CARGO[o.cargo].texto}</Insignia>
                  : <span className="suave pequeno">{o.cubierta ? 'Cubierta' : 'Sería cargo'}</span>}
              </li>
            ))}
          </ul>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
