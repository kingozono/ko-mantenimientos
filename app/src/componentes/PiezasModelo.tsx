// Ficha del modelo → Piezas y trabajos incluidos (escandallo, #545). Salen del catálogo de artículos: las piezas son
// los productos; los trabajos incluidos (limpieza, mano de obra…), los artículos de servicio. Con las coberturas ya en la
// base, cada fila lleva dos casillas: qué entra en la Cobertura TOTAL y qué en la SELECT. Oficina y Administración las
// cambian; la lista se guarda entera y nada se borra (lo que cambia queda de baja en la base).
// Desde el 24/12/2026, si la base ya las calcula (fn_modelo_coberturas), lo que cubre cada cobertura sale de su regla (Datos → Coberturas)
// y aquí solo se ponen excepciones, que cambia administración; se distingue lo que viene de la regla de lo puesto a mano.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { CoberturasPieza, FamiliaModelo } from './CoberturasModelo'
import { leerCalculoModelo, type CalculoPieza } from '../lib/coberturas'
import { guardarPiezas, leerArticulos, leerCoberturaDefinida, leerCoberturas, leerPiezas, marcarCoberturaDefinida, type Articulo, type CoberturaElegible, type Pieza } from '../lib/articulos'

type Datos = { piezas: Pieza[]; articulos: Articulo[]; conCobertura: boolean; definida: string | null | undefined
  /** Lo que calcula la base, por artículo. null: aún no lo calcula y valen las casillas de siempre. */
  calculo: CalculoPieza[] | null; coberturas: CoberturaElegible[] }

export function PiezasModelo({ cliente, usuarioId, modeloId, puedeCambiar, admin = false, alGuardar }: {
  cliente: SupabaseClient; usuarioId: string; modeloId: number; puedeCambiar: boolean
  /** Solo administración pone excepciones y la familia del modelo. */
  admin?: boolean
  /** El check del técnico sale de estas piezas: se vuelve a leer. */
  alGuardar?: () => void
}) {
  const [datos, setDatos] = useState<Datos | null | { error: string } | undefined>(undefined)
  const [piezas, setPiezas] = useState<Pieza[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    Promise.all([leerPiezas(cliente, modeloId), leerArticulos(cliente), leerCoberturas(cliente).catch(() => null),
      leerCoberturaDefinida(cliente, modeloId).catch(() => undefined), leerCalculoModelo(cliente, modeloId)])
      .then(([p, a, c, definida, calculo]) => {
        if (!vivo) return
        if (p === null || a === null) { setDatos(null); return }
        const conCobertura = c !== null && c.length > 0
        const excepciones = (id: number) => Object.fromEntries((calculo ?? []).filter((q) => Number(q.articulo_id) === id && q.excepcion !== null).map((q) => [q.cobertura, q.excepcion!]))
        const normal: Pieza[] = calculo ? p.map(({ articulo_id, cantidad }) => ({ articulo_id, cantidad, excepciones: excepciones(articulo_id) }))
          : conCobertura ? p.map((x) => ({ ...x, cubre_total: !!x.cubre_total, cubre_select: !!x.cubre_select })) : p
        setDatos({ piezas: normal, articulos: a, conCobertura, definida, calculo, coberturas: c ?? [] }); setPiezas(normal)
      })
      .catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, modeloId, vez])

  const porId = useMemo(() => new Map((datos && 'articulos' in datos ? datos.articulos : []).map((a) => [a.id, a])), [datos])

  if (datos === undefined) return <section className="piezas-modelo"><h2>Piezas</h2><p className="suave">Cargando…</p></section>
  if (datos === null) return null // sin la migración aplicada, la ficha del modelo queda como antes
  if ('error' in datos) return <section className="piezas-modelo"><h2>Piezas</h2><p className="error" role="alert">No se han podido leer las piezas: {datos.error}</p></section>

  const cambiado = JSON.stringify(piezas) !== JSON.stringify(datos.piezas)
  const esServicio = (p: Pieza) => !!porId.get(p.articulo_id)?.es_servicio
  const cambiar = (articuloId: number, cambio: Partial<Pieza>) => setPiezas(piezas.map((x) => (x.articulo_id === articuloId ? { ...x, ...cambio } : x)))
  const mover = (articuloId: number, d: -1 | 1) => {
    const i = piezas.findIndex((x) => x.articulo_id === articuloId)
    const misma = esServicio(piezas[i])
    let j = i + d
    while (j >= 0 && j < piezas.length && esServicio(piezas[j]) !== misma) j += d
    if (j < 0 || j >= piezas.length) return
    const n = [...piezas]; [n[i], n[j]] = [n[j], n[i]]; setPiezas(n)
  }
  // Decisión del 20/12: al añadir, TOTAL marcada y SELECT sin marcar.
  const añadir = (a: Articulo) => {
    // Con la regla en la base: hereda; se le pregunta qué saldría para enseñarlo antes de guardar.
    if (datos.calculo) {
      void leerCalculoModelo(cliente, modeloId, [a.id]).catch(() => null).then((q) => setDatos((d) => (d && 'piezas' in d && d.calculo && q
        ? { ...d, calculo: [...d.calculo.filter((x) => Number(x.articulo_id) !== a.id), ...q] } : d)))
    }
    setPiezas([...piezas, datos.calculo ? { articulo_id: a.id, cantidad: 1, excepciones: {} } : datos.conCobertura ? { articulo_id: a.id, cantidad: 1, cubre_total: true, cubre_select: false } : { articulo_id: a.id, cantidad: 1 }])
  }

  async function revisada(definida: boolean) {
    setOcupado(true); setError(null); setAviso(null)
    const r = await marcarCoberturaDefinida(cliente, usuarioId, clave.current.para(`definida-${definida}`), modeloId, definida)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); setDatos({ ...(datos as Datos), definida: definida ? new Date().toISOString() : null }); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  async function guardar() {
    setOcupado(true); setError(null); setAviso(null)
    const r = await guardarPiezas(cliente, usuarioId, clave.current.para(JSON.stringify(piezas)), modeloId,
      // La oficina no toca coberturas: no las manda y la base conserva las que hay.
      datos && 'calculo' in datos && datos.calculo && !admin ? piezas.map(({ articulo_id, cantidad }) => ({ articulo_id, cantidad })) : piezas)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      // P1-1 (2.ª vuelta): si cambió qué cubre cada modalidad, la base quita la marca de «revisadas»: se vuelve a leer.
      const antes = (datos as Datos).definida
      const definida = await leerCoberturaDefinida(cliente, modeloId).catch(() => antes)
      setDatos({ ...(datos as Datos), piezas, definida })
      if ((datos as Datos).calculo) setVez((v) => v + 1)
      alGuardar?.()
      setAviso(antes && !definida ? 'Guardado. Al cambiar lo que cubre cada cobertura, hay que volver a revisarlas: hasta entonces lo que anote el técnico queda pendiente.' : 'Guardado.')
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  const lista = (servicio: boolean, titulo: string, explicacion: string, vacio: string) => {
    const filas = piezas.filter((p) => esServicio(p) === servicio)
    return (
      <div className="grupo-piezas">
        <h3>{titulo}</h3>
        <p className="suave pequeno">{explicacion}</p>
        {filas.length === 0 ? <p className="suave">{vacio}</p> : (
          <ul className="lista-piezas">
            {datos.conCobertura && !datos.calculo && (
              <li className="cabecera-piezas" aria-hidden="true"><span className="nombre" /><span className="col-cob">TOTAL</span><span className="col-cob">BÁSICA</span>{puedeCambiar && <span className="col-acciones" />}</li>
            )}
            {filas.map((p, i) => {
              const a = porId.get(p.articulo_id)
              const nombre = a?.descripcion ?? 'Artículo no encontrado'
              return (
                <li key={p.articulo_id}>
                  <span className="nombre"><span className="codigo">{a?.codigo ?? '?'}</span> {nombre}
                    {!servicio && (puedeCambiar ? (
                      <label className="cantidad">Lleva
                        <input type="number" min={1} max={999} value={p.cantidad} aria-label={`Cantidad de ${nombre}`}
                          onChange={(e) => cambiar(p.articulo_id, { cantidad: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                      </label>
                    ) : <span className="suave"> × {p.cantidad}</span>)}
                  </span>
                  {datos.calculo && <CoberturasPieza nombre={nombre} pieza={p} coberturas={datos.coberturas} admin={admin}
                    calculo={datos.calculo.filter((q) => Number(q.articulo_id) === p.articulo_id)} alCambiar={(excepciones) => cambiar(p.articulo_id, { excepciones })} />}
                  {datos.conCobertura && !datos.calculo && (['cubre_total', 'cubre_select'] as const).map((c) => (
                    <span key={c} className="col-cob">
                      <input type="checkbox" checked={!!p[c]} disabled={!puedeCambiar}
                        aria-label={`${nombre} entra en la Cobertura ${c === 'cubre_total' ? 'TOTAL' : 'BÁSICA'}`}
                        onChange={(e) => cambiar(p.articulo_id, { [c]: e.target.checked })} />
                    </span>
                  ))}
                  {puedeCambiar && (
                    <span className="col-acciones">
                      <button type="button" className="boton secundario pequeno" disabled={i === 0} onClick={() => mover(p.articulo_id, -1)} aria-label={`Subir ${nombre}`}>↑</button>
                      <button type="button" className="boton secundario pequeno" disabled={i === filas.length - 1} onClick={() => mover(p.articulo_id, 1)} aria-label={`Bajar ${nombre}`}>↓</button>
                      <button type="button" className="boton secundario pequeno" onClick={() => setPiezas(piezas.filter((x) => x.articulo_id !== p.articulo_id))} aria-label={`Quitar ${nombre}`}>Quitar</button>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {puedeCambiar && datos.articulos.length > 0 && <Buscar articulos={datos.articulos} servicio={servicio} ya={piezas} alElegir={añadir}
          etiqueta={servicio ? 'Añadir trabajo incluido' : 'Añadir pieza'} />}
      </div>
    )
  }

  return (
    <section className="piezas-modelo" aria-label="Piezas del modelo">
      <h2>Piezas y coberturas</h2>
      {datos.calculo && (
        <>
          <p className="suave pequeno">Lo que cubre cada cobertura sale de su regla (Datos → Coberturas).{admin ? ' Aquí solo se ponen las excepciones de este modelo.' : ' Las excepciones las pone administración.'} Lo que no esté cubierto será cargo cuando el técnico lo anote, una vez declaradas revisadas las coberturas.{datos.coberturas.some((c) => c.activa !== false && c.cubre_mal_uso === false) && ` El mal uso evidente no entra en: ${datos.coberturas.filter((c) => c.activa !== false && c.cubre_mal_uso === false).map((c) => c.nombre).join(', ')}.`}</p>
          <FamiliaModelo cliente={cliente} usuarioId={usuarioId} modeloId={modeloId} admin={admin} bloqueado={cambiado} alGuardar={() => setVez((v) => v + 1)} />
        </>
      )}
      {datos.conCobertura && !datos.calculo && <p className="suave pequeno">Marca qué entra en cada cobertura. Lo que no esté marcado será cargo cuando el técnico lo anote, una vez declaradas revisadas las coberturas.</p>}
      {datos.conCobertura && datos.definida !== undefined && (
        <div className={`estado-cobertura${datos.definida ? ' revisada' : ''}`} role="status">
          {datos.definida
            ? <span>Coberturas revisadas el {new Date(datos.definida).toLocaleDateString('es-ES')}. Las piezas que anote el técnico calculan su cargo. Si cambias qué cubre cada cobertura, habrá que volver a revisarlas.</span>
            : <span>Coberturas sin revisar: lo que anote el técnico queda «pendiente de cobertura» y no se cobra.</span>}
          {puedeCambiar && (
            <button type="button" className="boton secundario pequeno" disabled={ocupado || cambiado} title={cambiado ? 'Guarda antes los cambios' : undefined}
              onClick={() => void revisada(!datos.definida)}>{datos.definida ? 'Volver a «sin revisar»' : 'Marcar coberturas como revisadas'}</button>
          )}
        </div>
      )}
      {puedeCambiar && datos.articulos.length === 0 && <p className="suave pequeno">Para añadir piezas, primero importa los artículos de Líder en Datos → Artículos.</p>}
      {lista(false, 'Piezas', 'Lo que lleva este modelo y se puede cambiar en un mantenimiento: base de conexión, lámparas, transformador, interruptor, filtros…', 'Sin piezas todavía.')}
      {datos.conCobertura && lista(true, 'Trabajos incluidos', 'Desplazamiento, mano de obra, limpieza, diagnóstico… (artículos de servicio).', 'Sin trabajos todavía.')}
      {puedeCambiar && (
        <>
          {error && <p className="error" role="alert">{error}</p>}
          {aviso && <p className="ok" role="status">{aviso}</p>}
          <div className="acciones">
            <button type="button" className="boton" disabled={!cambiado || ocupado} onClick={() => void guardar()}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
            {cambiado && <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setPiezas(datos.piezas)}>Deshacer</button>}
          </div>
        </>
      )}
    </section>
  )
}

function Buscar({ articulos, servicio, ya, alElegir, etiqueta }: {
  articulos: Articulo[]; servicio: boolean; ya: Pieza[]; alElegir: (a: Articulo) => void; etiqueta: string
}) {
  const [q, setQ] = useState('')
  const t = q.trim().toLowerCase()
  const usados = new Set(ya.map((p) => p.articulo_id))
  const sugerencias = t ? articulos.filter((a) => a.vigente && !!a.es_servicio === servicio && !usados.has(a.id)
    && `${a.codigo} ${a.descripcion}`.toLowerCase().includes(t)).slice(0, 8) : []
  return (
    <>
      <label className="campo">{etiqueta}
        <input type="search" value={q} placeholder="Código o descripción del artículo…" onChange={(e) => setQ(e.target.value)} />
      </label>
      {sugerencias.length > 0 && (
        <ul className="sugerencias-piezas" aria-label="Artículos que coinciden">
          {sugerencias.map((a) => (
            <li key={a.id}>
              <button type="button" className="enlace" onClick={() => { alElegir(a); setQ('') }}><span className="codigo">{a.codigo}</span> {a.descripcion}</button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
