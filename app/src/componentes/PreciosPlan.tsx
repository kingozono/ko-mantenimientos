// Precios de un plan por modelo de equipo (administración, 24/12/2026): el pactado con el cliente y el de la tarifa SAT. En la ficha del plan se ven y
// administración pone o quita el pactado; en los pedidos, un resumen de lo que toca. Sin la tarifa en la base no aparece nada. [C-PC]
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { aCentimos, euros } from '../lib/articulos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { guardarPactados, leerPreciosPlan, textoPrecioTarifa, type CambioPactado, type PrecioPlan } from '../lib/tarifa'

const dia = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es-ES')
const enTexto = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))

export function PreciosPlan({ cliente, usuarioId, planId, admin }: { cliente: SupabaseClient; usuarioId: string; planId: string; admin: boolean }) {
  const [lista, setLista] = useState<PrecioPlan[] | null>(null)
  const [textos, setTextos] = useState<Record<number, { precio: string; nota: string }>>({})
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const leer = useCallback((conservar = false) => {
    let vivo = true
    leerPreciosPlan(cliente, { plan: planId }).then((l) => { if (vivo) { setLista(l); if (!conservar) setTextos({}) } }).catch((e: Error) => { if (vivo) setError(`No se han podido leer los precios: ${e.message}`) })
    return () => { vivo = false }
  }, [cliente, planId])
  useEffect(() => leer(), [leer])
  if (!lista) return error ? <section className="bloque" aria-label="Precios del plan"><h2>Precios</h2><p className="error" role="alert">{error}</p></section> : null

  const de = (p: PrecioPlan) => textos[p.modelo_id] ?? { precio: enTexto(p.pactado_centimos), nota: p.pactado_nota ?? '' }
  const cambia = (p: PrecioPlan) => { const t = de(p), c = aCentimos(t.precio); return c !== p.pactado_centimos || (t.nota.trim() || null) !== p.pactado_nota }
  const cambiados = lista.filter(cambia)

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (ocupado) return
    setError(null); setAviso(null)
    const mal = cambiados.find((p) => Number.isNaN(aCentimos(de(p).precio)))
    if (mal) { setError(`El precio de ${mal.modelo} no se entiende: escríbelo como 45,00.`); return }
    const cambios: CambioPactado[] = cambiados.map((p) => ({ plan_id: planId, modelo_id: p.modelo_id, precio_centimos: aCentimos(de(p).precio), antes: p.pactado_centimos, nota: de(p).nota.trim() || null }))
    setOcupado(true)
    const r = await guardarPactados(cliente, usuarioId, clave.current.para(JSON.stringify(cambios)), cambios)
    setOcupado(false)
    // Una base sin la 20261228110000 se salta las notas sin precio y lo dice en la cuenta: lo que falte sigue escrito, y nunca se da por guardado.
    if (!r.error && typeof r.data === 'number' && r.data < cambios.length) {
      clave.current.olvidar(); setError(`${r.data === 0 ? 'No se ha guardado' : 'Los precios se han guardado, pero alguna nota no'}: una nota sin precio pactado necesita que se actualice la base de datos.`)
      leer(true); return
    }
    if (!r.error) { clave.current.olvidar(); setAviso('Guardado. Vale para los pedidos que se preparen desde ahora.'); leer(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <section className="bloque precios-plan" aria-label="Precios del plan">
      <h2>Precios</h2>
      {lista.length === 0 ? <p className="suave">El plan no tiene equipos con modelo: no se sabe qué precio le toca.</p> : (
        <form onSubmit={(e) => void guardar(e)}>
          <ul>
            {lista.map((p) => (
              <li key={p.modelo_id}>
                <p><strong>{p.modelo}</strong> <span className="suave pequeno">{p.equipos === 0 ? 'ya no está en el plan' : p.equipos === 1 ? '1 equipo' : `${p.equipos} equipos`}</span></p>
                <p className="pequeno">Tarifa: {textoPrecioTarifa(p.tarifa_centimos)}{p.tarifa_desde && ` desde el ${dia(p.tarifa_desde)}`}{p.tarifa_grupo && ` (${p.tarifa_grupo})`}</p>
                {admin ? (
                  <div className="precios-campos">
                    <label className="campo">Precio pactado (€)<input inputMode="decimal" aria-label={`Precio pactado de ${p.modelo}`} value={de(p).precio} disabled={ocupado} placeholder="Sin pactar"
                      onChange={(e) => setTextos({ ...textos, [p.modelo_id]: { ...de(p), precio: e.target.value } })} /></label>
                    <label className="campo">Nota<input aria-label={`Nota del precio de ${p.modelo}`} maxLength={300} value={de(p).nota} disabled={ocupado}
                      onChange={(e) => setTextos({ ...textos, [p.modelo_id]: { ...de(p), nota: e.target.value } })} /></label>
                  </div>
                ) : <p>Pactado: <strong>{p.pactado_centimos == null ? 'no' : euros(p.pactado_centimos)}</strong>{p.pactado_nota && <span className="suave pequeno"> · {p.pactado_nota}</span>}</p>}
                {p.pactado_en && <p className="suave pequeno">{p.pactado_centimos == null ? 'Nota del' : 'Pactado el'} {dia(p.pactado_en)}{p.pactado_por && `, puesto por ${p.pactado_por}`}.</p>}
              </li>
            ))}
          </ul>
          <p className="suave pequeno">Netos, por equipo y con el desplazamiento incluido. El pactado manda sobre la tarifa.{admin ? ' Déjalo vacío para que valga la tarifa.' : ' Lo cambia administración.'}</p>
          {admin && <button type="submit" className="boton" disabled={ocupado || cambiados.length === 0}>{ocupado ? 'Guardando…' : 'Guardar precios'}</button>}
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p className="ok" role="status">{aviso}</p>}
    </section>
  )
}

/** En un pedido: lo que toca a cada modelo. La propuesta solo pone el precio sola cuando no hay duda de a qué línea va; esto lo enseña siempre. */
export function PreciosDelPlan({ cliente, planId, trabajoId }: { cliente: SupabaseClient; planId?: string; trabajoId?: number }) {
  const [lista, setLista] = useState<PrecioPlan[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let vivo = true
    leerPreciosPlan(cliente, { plan: planId, trabajo: trabajoId }).then((l) => { if (vivo) setLista(l) }).catch(() => { if (vivo) setError(true) })
    return () => { vivo = false }
  }, [cliente, planId, trabajoId])
  if (error) return <p className="suave pequeno">No se han podido leer la tarifa ni los precios pactados de este plan.</p>
  const con = (lista ?? []).filter((p) => p.equipos > 0 && (p.pactado_centimos ?? p.tarifa_centimos) != null)
  if (con.length === 0) return null
  return (
    <div className="precios-pedido">
      <p className="pequeno"><strong>{trabajoId ? 'Precio de este trabajo' : 'Precio de este plan'}</strong>, por equipo y con el desplazamiento incluido:</p>
      <ul>
        {con.map((p) => (
          <li key={p.modelo_id} className="pequeno">{p.modelo} × {p.equipos}: <strong>{euros(p.pactado_centimos ?? p.tarifa_centimos)}</strong>{' '}
            {p.pactado_centimos != null ? `pactado${p.tarifa_centimos != null ? ` (tarifa: ${euros(p.tarifa_centimos)})` : ''}` : 'de tarifa'}</li>
        ))}
      </ul>
    </div>
  )
}
