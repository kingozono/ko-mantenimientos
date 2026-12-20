// Ficha del plan → Cobertura contratada (#545): Cobertura TOTAL, Cobertura SELECT o sin cobertura. La cambia
// Administración. Al abrir un trabajo, la del plan queda congelada en el trabajo: cambiarla aquí no toca lo ya abierto.
import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { guardarCoberturaPlan, leerCoberturaPlan, leerCoberturas, type CodigoCobertura } from '../lib/articulos'

export function CoberturaPlan({ cliente, usuarioId, planId, admin }: { cliente: SupabaseClient; usuarioId: string; planId: string; admin: boolean }) {
  const [estado, setEstado] = useState<{ actual: CodigoCobertura | null; opciones: { codigo: CodigoCobertura; nombre: string }[] } | null | undefined>(undefined)
  const [elegida, setElegida] = useState<string>('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  useEffect(() => {
    let vivo = true
    Promise.all([leerCoberturas(cliente), leerCoberturaPlan(cliente, planId)])
      .then(([opciones, actual]) => {
        if (!vivo) return
        if (opciones === null || actual === undefined) { setEstado(null); return }
        setEstado({ actual, opciones }); setElegida(actual ?? '')
      })
      .catch(() => { if (vivo) setEstado(null) })
    return () => { vivo = false }
  }, [cliente, planId])

  if (!estado) return null // sin la migración, la ficha del plan queda como antes
  const nombre = (c: CodigoCobertura | null) => (c ? estado.opciones.find((o) => o.codigo === c)?.nombre ?? c : 'Sin cobertura')

  async function guardar() {
    const nueva = (elegida || null) as CodigoCobertura | null
    setOcupado(true); setError(null); setAviso(null)
    const r = await guardarCoberturaPlan(cliente, usuarioId, clave.current.para(JSON.stringify(nueva)), planId, nueva)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setEstado({ ...estado!, actual: nueva }); setAviso('Cobertura guardada. Los trabajos ya abiertos conservan la suya.'); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <section className="cobertura-plan bloque" aria-label="Cobertura del plan">
      <h2>Cobertura contratada</h2>
      {admin ? (
        <div className="fila-cobertura">
          <label className="campo">Cobertura
            <select value={elegida} disabled={ocupado} onChange={(e) => setElegida(e.target.value)}>
              <option value="">Sin cobertura</option>
              {estado.opciones.map((o) => <option key={o.codigo} value={o.codigo}>{o.nombre}</option>)}
            </select>
          </label>
          <button type="button" className="boton" disabled={ocupado || elegida === (estado.actual ?? '')} onClick={() => void guardar()}>
            {ocupado ? 'Guardando…' : 'Guardar cobertura'}
          </button>
        </div>
      ) : <p>{nombre(estado.actual)}</p>}
      <p className="suave pequeno">Qué incluye cada cobertura se marca en la ficha de cada modelo. Al abrir un trabajo, la cobertura queda fijada en él.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="ok" role="status">{aviso}</p>}
    </section>
  )
}
