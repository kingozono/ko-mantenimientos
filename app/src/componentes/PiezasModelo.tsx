// Ficha del modelo → Piezas (escandallo, #545). Las piezas salen del catálogo de artículos. Oficina y Administración
// las cambian; la lista se guarda entera, en el orden en que se ve. Es la base para que el técnico, más adelante,
// marque qué piezas cambió al cerrar un trabajo.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { guardarPiezas, leerArticulos, leerPiezas, type Articulo, type Pieza } from '../lib/articulos'

export function PiezasModelo({ cliente, usuarioId, modeloId, puedeCambiar }: {
  cliente: SupabaseClient; usuarioId: string; modeloId: number; puedeCambiar: boolean
}) {
  const [datos, setDatos] = useState<{ piezas: Pieza[]; articulos: Articulo[] } | null | { error: string } | undefined>(undefined)
  const [piezas, setPiezas] = useState<Pieza[]>([])
  const [buscar, setBuscar] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  useEffect(() => {
    let vivo = true
    Promise.all([leerPiezas(cliente, modeloId), leerArticulos(cliente)])
      .then(([p, a]) => { if (!vivo) return; if (p === null || a === null) setDatos(null); else { setDatos({ piezas: p, articulos: a }); setPiezas(p) } })
      .catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, modeloId])

  const porId = useMemo(() => new Map((datos && 'articulos' in datos ? datos.articulos : []).map((a) => [a.id, a])), [datos])
  const sugerencias = useMemo(() => {
    const t = buscar.trim().toLowerCase()
    if (!t || !datos || !('articulos' in datos)) return []
    const ya = new Set(piezas.map((p) => p.articulo_id))
    return datos.articulos.filter((a) => a.vigente && !a.es_servicio && !ya.has(a.id) && `${a.codigo} ${a.descripcion}`.toLowerCase().includes(t)).slice(0, 8)
  }, [buscar, datos, piezas])

  if (datos === undefined) return <section className="piezas-modelo"><h2>Piezas</h2><p className="suave">Cargando…</p></section>
  if (datos === null) return null // sin la migración aplicada, la ficha del modelo queda como antes
  if ('error' in datos) return <section className="piezas-modelo"><h2>Piezas</h2><p className="error" role="alert">No se han podido leer las piezas: {datos.error}</p></section>

  const cambiado = JSON.stringify(piezas) !== JSON.stringify(datos.piezas)
  const mover = (i: number, d: -1 | 1) => { const n = [...piezas]; [n[i], n[i + d]] = [n[i + d], n[i]]; setPiezas(n) }

  async function guardar() {
    setOcupado(true); setError(null); setAviso(null)
    const r = await guardarPiezas(cliente, usuarioId, clave.current.para(JSON.stringify(piezas)), modeloId, piezas)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setDatos({ piezas, articulos: (datos as { articulos: Articulo[] }).articulos }); setAviso('Piezas guardadas.'); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <section className="piezas-modelo" aria-label="Piezas del modelo">
      <h2>Piezas</h2>
      <p className="suave pequeno">Lo que lleva este modelo y se puede cambiar en un mantenimiento: base de conexión, lámparas, transformador, interruptor, filtros…</p>
      {piezas.length === 0 ? <p className="suave">Sin piezas todavía.</p> : (
        <ul className="lista-piezas">
          {piezas.map((p, i) => {
            const a = porId.get(p.articulo_id)
            return (
              <li key={p.articulo_id}>
                <span className="codigo">{a?.codigo ?? '?'}</span>
                <span className="nombre">{a?.descripcion ?? 'Artículo no encontrado'}</span>
                {puedeCambiar ? (
                  <>
                    <label className="cantidad">Lleva
                      <input type="number" min={1} max={999} value={p.cantidad} aria-label={`Cantidad de ${a?.descripcion ?? 'la pieza'}`}
                        onChange={(e) => setPiezas(piezas.map((x, j) => (j === i ? { ...x, cantidad: Math.max(1, Math.min(999, Number(e.target.value) || 1)) } : x)))} />
                    </label>
                    <button type="button" className="boton secundario pequeno" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
                    <button type="button" className="boton secundario pequeno" disabled={i === piezas.length - 1} onClick={() => mover(i, 1)} aria-label="Bajar">↓</button>
                    <button type="button" className="boton secundario pequeno" onClick={() => setPiezas(piezas.filter((_, j) => j !== i))}>Quitar</button>
                  </>
                ) : <span className="suave">× {p.cantidad}</span>}
              </li>
            )
          })}
        </ul>
      )}
      {puedeCambiar && (
        <>
          {datos.articulos.length === 0 ? (
            <p className="suave pequeno">Para añadir piezas, primero importa los artículos de Líder en Datos → Artículos.</p>
          ) : (
            <label className="campo">Añadir pieza
              <input type="search" value={buscar} placeholder="Código o descripción del artículo…" onChange={(e) => setBuscar(e.target.value)} />
            </label>
          )}
          {sugerencias.length > 0 && (
            <ul className="sugerencias-piezas" aria-label="Artículos que coinciden">
              {sugerencias.map((a) => (
                <li key={a.id}>
                  <button type="button" className="enlace" onClick={() => { setPiezas([...piezas, { articulo_id: a.id, cantidad: 1 }]); setBuscar('') }}>
                    <span className="codigo">{a.codigo}</span> {a.descripcion}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {aviso && <p className="ok" role="status">{aviso}</p>}
          <div className="acciones">
            <button type="button" className="boton" disabled={!cambiado || ocupado} onClick={() => void guardar()}>{ocupado ? 'Guardando…' : 'Guardar piezas'}</button>
            {cambiado && <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setPiezas(datos.piezas)}>Deshacer</button>}
          </div>
        </>
      )}
    </section>
  )
}
