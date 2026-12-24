// Ficha del modelo → «Check del técnico» (24/12/2026): de los artículos del modelo, cuáles contesta el técnico al terminar un equipo, en qué
// orden y si son obligatorios. Lo cambia administración; la oficina lo ve. Cada cambio es una versión nueva en la base. [C-PC]
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { copiarCheckModelo, guardarCheckModelo, leerArticulosModelo, leerCheckModelo, leerModelosConCheck, previaCopia,
  type ArticuloModelo, type CheckDeEquipo, type CheckDeOtro, type CheckModelo as Check, type Clase, type LineaModelo } from '../lib/checks'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { CheckEquipo } from './CheckEquipo'
import { Insignia } from './ui/Piezas'

type Linea = { articulo_id: number; obligatorio: boolean }
type Datos = { articulos: ArticuloModelo[]; check: Check | null }
const TITULO: Record<Clase, string> = { PIEZA: 'Piezas: ¿la ha cambiado?', TAREA: 'Tareas: ¿la ha hecho?' }

export function CheckModelo({ cliente, usuarioId, modeloId, admin, vez = 0, alCambiarPiezas }: {
  cliente: SupabaseClient; usuarioId: string; modeloId: number; admin: boolean
  /** Sube cuando se guardan las piezas del modelo: hay que volver a leerlas. */
  vez?: number
  /** Copiar de otro modelo puede añadir piezas a este. */
  alCambiarPiezas?: () => void
}) {
  const [datos, setDatos] = useState<Datos | null | { error: string } | undefined>(undefined)
  const [lineas, setLineas] = useState<Linea[]>([])
  const [mia, setMia] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [previa, setPrevia] = useState(false)
  const [copiar, setCopiar] = useState(false)
  const clave = useRef(new ClaveGuardado())
  // Lo que se está preparando no se pierde al releer porque se hayan guardado las piezas.
  const sinGuardar = useRef(false)

  useEffect(() => {
    let vivo = true
    leerCheckModelo(cliente, modeloId).then(async (check) => {
      if (check === undefined) { if (vivo) setDatos(null); return }
      const articulos = await leerArticulosModelo(cliente, modeloId)
      if (!vivo) return
      setDatos({ articulos, check })
      if (!sinGuardar.current) setLineas(deCheck(check, articulos))
    }).catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, modeloId, vez, mia])

  const porId = useMemo(() => new Map((datos && 'articulos' in datos ? datos.articulos : []).map((a) => [a.articulo_id, a])), [datos])
  if (datos === undefined) return <section className="piezas-modelo"><h2>Check del técnico</h2><p className="suave">Cargando…</p></section>
  if (datos === null) return null           // sin la migración aplicada, la ficha queda como antes
  if ('error' in datos) return <section className="piezas-modelo"><h2>Check del técnico</h2><p className="error" role="alert">No se ha podido leer el check: {datos.error}</p></section>

  const { articulos, check } = datos
  const guardadas = deCheck(check, articulos)
  // Lo que el check tiene y el modelo ya no lleva: se avisa y, al guardar, sale.
  const huerfanas = (check?.lineas ?? []).filter((l) => !porId.has(Number(l.articulo_id)))
  // El artículo ha pasado de pieza a servicio, o ha cambiado de nombre, desde que se guardó.
  const antiguas = (check?.lineas ?? []).some((l) => { const a = porId.get(Number(l.articulo_id)); return a && (a.clase !== l.clase || a.descripcion !== l.descripcion) })
  // Un artículo que ya no está en el modelo (se acaba de quitar) deja de contar aunque estuviera marcado.
  const vigentes = lineas.filter((l) => porId.has(l.articulo_id))
  const cambiado = JSON.stringify(vigentes) !== JSON.stringify(guardadas) || huerfanas.length > 0 || antiguas
  const tocadas = JSON.stringify(vigentes) !== JSON.stringify(guardadas)
  sinGuardar.current = tocadas
  const clase = (l: Linea) => porId.get(l.articulo_id)?.clase ?? 'PIEZA'
  const poner = (n: Linea[]) => { setAviso(null); setLineas([...n.filter((l) => clase(l) === 'PIEZA'), ...n.filter((l) => clase(l) === 'TAREA')]) }
  const mover = (i: number, j: number) => { const n = [...vigentes]; [n[i], n[j]] = [n[j], n[i]]; poner(n) }

  async function guardar() {
    setOcupado(true); setError(null); setAviso(null)
    const r = await guardarCheckModelo(cliente, usuarioId, clave.current.para(JSON.stringify(vigentes)), modeloId, vigentes)
    setOcupado(false)
    if (r.error) { if (esRechazoDefinitivo(r)) clave.current.olvidar(); setError(textoError(r)); return }
    clave.current.olvidar(); sinGuardar.current = false; setMia((n) => n + 1)
    setAviso(vigentes.length ? 'Check guardado. Lo que ya estuviera hecho con el anterior no cambia.' : 'Guardado: este modelo se queda sin check.')
  }

  const grupo = (c: Clase) => {
    const suyos = articulos.filter((a) => a.clase === c)
    if (suyos.length === 0) return null
    const dentro = vigentes.map((l, i) => ({ l, i })).filter(({ l }) => clase(l) === c), fuera = suyos.filter((a) => !vigentes.some((l) => l.articulo_id === a.articulo_id))
    const fila = (a: ArticuloModelo, l?: Linea, k = 0, i = 0) => (
      <li key={a.articulo_id} className={l ? 'dentro' : undefined}>
        <label className="chkm-nombre">
          <input type="checkbox" checked={!!l} disabled={ocupado} aria-label={`${a.descripcion} en el check`}
            onChange={() => poner(l ? vigentes.filter((x) => x !== l) : [...vigentes, { articulo_id: a.articulo_id, obligatorio: true }])} />
          <span><span className="codigo">{a.codigo}</span> {a.descripcion}</span>
        </label>
        {l && (
          <span className="chkm-acciones">
            <label className="chkm-obligatorio"><input type="checkbox" checked={l.obligatorio} disabled={ocupado} aria-label={`${a.descripcion}: obligatorio`}
              onChange={(e) => poner(vigentes.map((x) => (x === l ? { ...x, obligatorio: e.target.checked } : x)))} /> Obligatorio</label>
            <button type="button" className="secundario" disabled={ocupado || k === 0} onClick={() => mover(i, dentro[k - 1].i)} aria-label={`Subir ${a.descripcion}`}>↑</button>
            <button type="button" className="secundario" disabled={ocupado || k === dentro.length - 1} onClick={() => mover(i, dentro[k + 1].i)} aria-label={`Bajar ${a.descripcion}`}>↓</button>
          </span>
        )}
      </li>
    )
    return (
      <div className="grupo-piezas">
        <h3>{TITULO[c]}</h3>
        <ul className="chkm-lista">{dentro.map(({ l, i }, k) => fila(porId.get(l.articulo_id)!, l, k, i))}{fuera.map((a) => fila(a))}</ul>
      </div>
    )
  }

  return (
    <section className="piezas-modelo" aria-label="Check del técnico">
      <h2>Check del técnico</h2>
      <p className="suave pequeno">Lo que el técnico contesta al terminar un equipo de este modelo, en mantenimientos. «Obligatorio» quiere decir que tiene que contestar, no que tenga que cambiar la pieza.</p>
      {!check && (
        <div className="estado-cobertura" role="status"><span><strong>Este modelo no tiene check.</strong> El técnico termina el equipo sin contestar nada y queda anotado «sin check».</span></div>
      )}
      {check && <p className="pequeno">Versión {check.version}, desde el {new Date(check.alta_en).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}.</p>}
      {huerfanas.length > 0 && <p className="aviso-linea" role="status">{huerfanas.map((l) => `«${l.descripcion}»`).join(', ')} ya no {huerfanas.length === 1 ? 'está' : 'están'} en las piezas del modelo, pero el técnico {huerfanas.length === 1 ? 'la sigue' : 'las sigue'} viendo.{admin && ' Pulsa «Guardar check» para quitarlo.'}</p>}
      {antiguas && admin && <p className="aviso-linea" role="status">Algún artículo ha cambiado de nombre o de tipo. Pulsa «Guardar check» para que el técnico lo vea al día.</p>}
      {admin ? (
        <>
          {articulos.length === 0 ? <p className="suave">Primero añade sus artículos en «Piezas y coberturas» y guárdalos. También puedes copiar el check de otro modelo.</p> : <>{grupo('PIEZA')}{grupo('TAREA')}</>}
          {error && <p className="error" role="alert">{error}</p>}
          {aviso && <p className="ok" role="status">{aviso}</p>}
          <div className="acciones">
            <button type="button" className="boton" disabled={!cambiado || ocupado} onClick={() => void guardar()}>{ocupado ? 'Guardando…' : 'Guardar check'}</button>
            {tocadas && <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setLineas(guardadas)}>Deshacer</button>}
            <button type="button" className="boton secundario" aria-expanded={previa} disabled={vigentes.length === 0} onClick={() => setPrevia(!previa)}>{previa ? 'Cerrar vista previa' : 'Ver como el técnico'}</button>
            <button type="button" className="boton secundario" aria-expanded={copiar} disabled={ocupado || cambiado} title={cambiado ? 'Guarda antes los cambios' : undefined} onClick={() => setCopiar(!copiar)}>Copiar de otro modelo</button>
          </div>
          {copiar && !cambiado && <Copiar cliente={cliente} usuarioId={usuarioId} modeloId={modeloId} articulos={articulos} check={check} alCancelar={() => setCopiar(false)}
            alCopiar={(texto, conPiezas) => { setCopiar(false); setAviso(texto); setMia((n) => n + 1); if (conPiezas) alCambiarPiezas?.() }} />}
        </>
      ) : check && (
        <>
          <ol className="chkm-lectura">{check.lineas.map((l) => <li key={l.articulo_id}>{l.descripcion} <Insignia>{l.clase === 'TAREA' ? 'Tarea' : 'Pieza'}</Insignia> {l.obligatorio && <Insignia tono="info">Obligatorio</Insignia>}</li>)}</ol>
          <div className="acciones"><button type="button" className="boton secundario" aria-expanded={previa} onClick={() => setPrevia(!previa)}>{previa ? 'Cerrar vista previa' : 'Ver como el técnico'}</button></div>
        </>
      )}
      {previa && vigentes.length > 0 && (
        <div className="chkm-previa" role="group" aria-label="Vista previa del check">
          <p className="chkm-previa-titulo">Vista previa · no guarda nada{tocadas && ' · con los cambios sin guardar'}</p>
          <CheckEquipo key={JSON.stringify(vigentes)} vistaPrevia datos={deMuestra(vigentes, porId)} />
        </div>
      )}
    </section>
  )
}

const deCheck = (check: Check | null, articulos: ArticuloModelo[]): Linea[] => (check?.lineas ?? []).filter((l) => articulos.some((a) => a.articulo_id === Number(l.articulo_id)))
  .map((l) => ({ articulo_id: Number(l.articulo_id), obligatorio: l.obligatorio }))
const deMuestra = (lineas: Linea[], porId: Map<number, ArticuloModelo>): CheckDeEquipo => ({
  trabajo_equipo_id: 0, equipo_id: 0, modelo_id: 0, modelo: null, sin_check: null, check_id: 0, version: null, causas: ['DESGASTE', 'CAIDA', 'TRANSPORTE', 'MAL_USO'], otras: [], anterior: null,
  lineas: lineas.map((l) => { const a = porId.get(l.articulo_id)!; return { linea_id: l.articulo_id, articulo_id: l.articulo_id, clase: a.clase, descripcion: a.descripcion, obligatorio: l.obligatorio, habitual: a.cantidad } }),
})

function Copiar({ cliente, usuarioId, modeloId, articulos, check, alCopiar, alCancelar }: {
  cliente: SupabaseClient; usuarioId: string; modeloId: number; articulos: ArticuloModelo[]; check: Check | null; alCopiar: (texto: string, conPiezas: boolean) => void; alCancelar: () => void
}) {
  const [modelos, setModelos] = useState<CheckDeOtro[] | { error: string } | null>(null)
  const [de, setDe] = useState('')
  const [conPiezas, setConPiezas] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  const clave = useRef(new ClaveGuardado())
  useEffect(() => {
    let vivo = true
    leerModelosConCheck(cliente).then((l) => { if (vivo) setModelos((l ?? []).filter((c) => c.modelo_id !== modeloId)) }).catch((e: Error) => { if (vivo) setModelos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, modeloId, vez])
  if (modelos === null) return <p className="suave">Cargando los modelos con check…</p>
  if ('error' in modelos) return <p className="error" role="alert">No se han podido leer los otros modelos: {modelos.error}</p>
  if (modelos.length === 0) return <p className="suave" role="status">Todavía no hay otro modelo con check.</p>
  const origen = modelos.find((m) => String(m.id) === de)
  const p = origen && previaCopia(origen.lineas, check?.lineas ?? [], articulos)
  const cuantas = p ? p.entran.length + (conPiezas ? p.faltan.length : 0) : 0
  const lista = (l: LineaModelo[]) => <ul>{l.map((x) => <li key={x.articulo_id}>{x.descripcion}{x.obligatorio ? ' · obligatorio' : ''}</li>)}</ul>

  async function copiar() {
    if (!origen || !p) return
    setOcupado(true); setError(null)
    const anadir = conPiezas && p.faltan.length > 0
    const r = await copiarCheckModelo(cliente, usuarioId, clave.current.para(`${origen.id}-${anadir}`), modeloId, origen.id, anadir)
    setOcupado(false)
    if (r.error) { if (esRechazoDefinitivo(r)) { clave.current.olvidar(); setVez((n) => n + 1) } setError(textoError(r)); return }
    clave.current.olvidar()
    alCopiar(`${cuantas === 1 ? 'Añadida 1 línea' : `Añadidas ${cuantas} líneas`} del check de ${origen.modelo}.`, anadir)
  }
  return (
    <div className="chkm-copiar" role="group" aria-label="Copiar el check de otro modelo">
      <label className="campo">Copiar el check de
        <select value={de} disabled={ocupado} onChange={(e) => { setDe(e.target.value); setConPiezas(false); setError(null) }}>
          <option value="">Elige un modelo…</option>
          {modelos.map((m) => <option key={m.id} value={m.id}>{m.modelo} ({m.lineas.length})</option>)}
        </select>
      </label>
      {p && (
        <>
          {p.entran.length > 0 && <div><strong>Se añade al check</strong>{lista(p.entran)}</div>}
          {p.faltan.length > 0 && (
            <div><strong>Este modelo no lo lleva entre sus piezas</strong>{lista(p.faltan)}
              <label className="chkm-obligatorio"><input type="checkbox" checked={conPiezas} disabled={ocupado} onChange={(e) => setConPiezas(e.target.checked)} /> Añadirlo también a las piezas de este modelo y al check</label>
              {conPiezas && <p className="suave pequeno">Si las coberturas del modelo estaban revisadas, habrá que volver a revisarlas. Guarda antes lo que tengas a medias en «Piezas y coberturas».</p>}
            </div>
          )}
          {p.estan.length > 0 && <p className="suave pequeno">Ya está en el check y no cambia: {p.estan.map((l) => l.descripcion).join(', ')}.</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton" disabled={ocupado || cuantas === 0} onClick={() => void copiar()}>{ocupado ? 'Copiando…' : cuantas === 1 ? 'Añadir 1 línea' : cuantas > 0 ? `Añadir ${cuantas} líneas` : 'Añadir'}</button>
        <button type="button" className="boton secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </div>
  )
}
