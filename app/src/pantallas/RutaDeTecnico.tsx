// Ruta del día vista por administración (que también hace trabajo de campo): elige el técnico y ve
// su ruta con las mismas acciones (y, solo aquí, la «Hoja de ruta para imprimir»; el técnico ya no la tiene desde el 23/12). La recogida y la entrega quedan a nombre de quien las registra.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTecnicos, tecnicoPorDefecto, type Tecnico } from '../lib/salidas'
import { useMovilAdmin } from '../lib/movilAdmin'
import { RutasMovil } from './movilAdmin/RutasMovil'
import { RutaDia } from './RutaDia'

/** 23/12: en el móvil de administración, «Rutas» es el seguimiento del día; hacer la ruta de un técnico es `?vista=mi-ruta`. */
export function RutaDeTecnico({ cliente }: { cliente: SupabaseClient }) {
  const [params] = useSearchParams()
  return useMovilAdmin() && params.get('vista') !== 'mi-ruta' ? <RutasMovil cliente={cliente} /> : <HacerRuta cliente={cliente} />
}

function HacerRuta({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const [tecnicos, setTecnicos] = useState<Tecnico[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let vivo = true
    cargarTecnicos(cliente).then((t) => { if (vivo) setTecnicos(t) })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente])

  if (error) return <p className="error" role="alert">No se han podido leer los técnicos: {error}</p>
  if (tecnicos === null) return <p className="suave">Cargando…</p>
  if (tecnicos.length === 0) return <section><h1>Ruta del día</h1><p>No hay técnicos activos.</p></section>
  const pedido = params.get('tecnico')
  const elegido = tecnicos.find((t) => t.id === pedido) ?? tecnicos.find((t) => t.id === tecnicoPorDefecto(tecnicos, null))!
  const elegir = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('tecnico', id)
    setParams(p, { replace: true })
  }
  return (
    <>
      {tecnicos.length > 1 && (
        <form className="filtros" onSubmit={(e) => e.preventDefault()}>
          <label>Técnico
            <select value={elegido.id} onChange={(e) => elegir(e.target.value)}>
              {tecnicos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </label>
        </form>
      )}
      <RutaDia key={elegido.id} cliente={cliente} usuarioId={elegido.id} tecnico={elegido.nombre} etiqueta={`Ruta de ${elegido.nombre}`} hojaParaImprimir />
    </>
  )
}
