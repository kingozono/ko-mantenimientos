// Configurar → Datos → Artículos (#545): el catálogo de productos y servicios, su importador del fichero de Líder y
// el alta a mano de lo que aún no está en Líder. Oficina y Administración (la ruta es solo para oficina; la base de
// datos lo exige igualmente). El técnico elige artículos en otras pantallas; aquí no entra.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { Insignia } from '../componentes/ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  CAMPOS_IMPORTACION, aCentimos, aPorcentaje, convertirFilas, euros, guardarArticulo, importarArticulos, leerArticulos,
  leerTabla, reconocerColumnas, type Articulo, type Correspondencia,
} from '../lib/articulos'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2 } from '../componentes/ficha/PiezasFicha'

const MAX_LISTA = 150

export function Articulos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [lista, setLista] = useState<Articulo[] | null | { error: string } | undefined>(undefined)
  const [q, setQ] = useState('')
  const [modo, setModo] = useState<'lista' | 'importar' | 'nuevo'>('lista')
  const [editar, setEditar] = useState<Articulo | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const leer = () => {
    leerArticulos(cliente).then(setLista).catch((e: Error) => setLista({ error: e.message }))
  }
  useEffect(leer, [cliente])

  const encontrados = useMemo(() => {
    if (!Array.isArray(lista)) return []
    const t = q.trim().toLowerCase()
    return t ? lista.filter((a) => `${a.codigo} ${a.descripcion} ${a.familia_nombre ?? ''} ${a.familia_codigo ?? ''}`.toLowerCase().includes(t)) : lista
  }, [lista, q])
  const pendientes = Array.isArray(lista) ? lista.filter((a) => a.origen === 'MANUAL').length : 0

  const hecho = (texto: string) => { setAviso(texto); setModo('lista'); setEditar(null); leer() }

  return (
    <FichaV2>
      <CabeceraDatos activa="articulos" titulo="Artículos"
        sub="Productos y servicios de Líder. Se importan de Líder; lo nuevo se puede dar de alta aquí hasta que esté en Líder." />
      <section className="articulos">
      {aviso && <p className="ok" role="status">{aviso}</p>}

      {lista === undefined ? <p className="suave">Cargando…</p>
        : lista === null ? (
          <p className="suave" role="status">El catálogo de artículos todavía no está activado en la base de datos. Cuando se aplique, aparecerá aquí.</p>
        ) : 'error' in lista ? <p className="error" role="alert">No se han podido leer los artículos: {lista.error}</p>
        : modo === 'importar' ? <Importar cliente={cliente} perfil={perfil} existentes={lista} alTerminar={hecho} alCancelar={() => setModo('lista')} />
        : modo === 'nuevo' ? <FormArticulo cliente={cliente} perfil={perfil} actual={editar} existentes={lista} alTerminar={hecho}
            alCancelar={() => { setModo('lista'); setEditar(null) }} />
        : (
          <>
            <div className="datos-barra">
              <label className="campo">Buscar
                <input type="search" value={q} placeholder="Código, descripción o familia…" onChange={(e) => setQ(e.target.value)} />
              </label>
              <button type="button" className="boton" onClick={() => { setAviso(null); setModo('importar') }}>Importar de Líder</button>
              <button type="button" className="boton secundario" onClick={() => { setAviso(null); setEditar(null); setModo('nuevo') }}>Nuevo artículo</button>
            </div>
            <p className="suave pequeno" aria-live="polite">
              {lista.length === 0 ? 'Todavía no hay artículos: importa el fichero de Líder para empezar.'
                : `${encontrados.length > MAX_LISTA ? `Mostrando ${MAX_LISTA} de ${encontrados.length}` : `${encontrados.length} de ${lista.length}`} artículos`
                  + (pendientes ? ` · ${pendientes} pendientes de dar de alta en Líder` : '') + '.'}
            </p>
            {encontrados.length > 0 && (
              <table className="lista tabla-articulos">
                <thead><tr><th>Código</th><th>Descripción</th><th>Familia</th><th className="num">PVP</th><th className="num">IVA</th><th>Unidad</th></tr></thead>
                <tbody>
                  {encontrados.slice(0, MAX_LISTA).map((a) => (
                    <tr key={a.id} className={a.vigente ? undefined : 'apagada'}>
                      <td className="codigo">{a.codigo}</td>
                      <td>
                        {a.origen === 'MANUAL'
                          ? <button type="button" className="enlace" onClick={() => { setEditar(a); setModo('nuevo') }}>{a.descripcion}</button>
                          : a.descripcion}
                        {' '}{a.es_servicio && <Insignia tono="info">Servicio</Insignia>}
                        {!a.vigente && <Insignia tono="neutra">No vigente</Insignia>}
                        {a.origen === 'MANUAL' && <Insignia tono="aviso">Pendiente de Líder</Insignia>}
                      </td>
                      <td className="suave">{a.familia_nombre ?? a.familia_codigo ?? ''}</td>
                      <td className="num">{euros(a.pvp_centimos)}</td>
                      <td className="num">{a.iva_porcentaje == null ? '—' : `${a.iva_porcentaje} %`}</td>
                      <td>{a.unidad ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    </FichaV2>
  )
}

/** Importar: pegar lo copiado de Excel o elegir el fichero exportado de Líder (CSV o texto), revisar y confirmar. */
function Importar({ cliente, perfil, existentes, alTerminar, alCancelar }: {
  cliente: SupabaseClient; perfil: Perfil; existentes: Articulo[]; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const yaEstan = useMemo(() => new Set(existentes.map((a) => a.codigo)), [existentes])
  const [texto, setTexto] = useState('')
  const [col, setCol] = useState<Correspondencia>({})
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  const tabla = useMemo(() => leerTabla(texto), [texto])
  const cabecera = tabla[0] ?? []
  useEffect(() => { setCol(reconocerColumnas(tabla[0] ?? [])) }, [tabla])
  const faltan = CAMPOS_IMPORTACION.filter((c) => c.obligatorio && col[c.campo] == null)
  const lectura = useMemo(() => (faltan.length ? null : convertirFilas(tabla.slice(1), col)), [tabla, col, faltan.length])

  async function leerFichero(f: File | undefined) {
    if (!f) return
    // Líder y Excel en Windows suelen guardar en ANSI (windows-1252): si en UTF-8 salen caracteres rotos, se relee así.
    const buf = await f.arrayBuffer()
    let t = new TextDecoder('utf-8').decode(buf)
    if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf)
    setTexto(t)
  }

  async function confirmar() {
    if (!lectura || lectura.errores.length || !lectura.filas.length) return
    setOcupado(true); setError(null)
    const r = await importarArticulos(cliente, perfil.id, clave.current.para(JSON.stringify(lectura.filas)), lectura.filas)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      const d = (r.data ?? {}) as { nuevos?: number; actualizados?: number; sin_cambios?: number }
      alTerminar(`Importados: ${d.nuevos ?? 0} nuevos, ${d.actualizados ?? 0} actualizados y ${d.sin_cambios ?? 0} sin cambios.`)
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <div className="importar-articulos" aria-label="Importar artículos de Líder">
      <h2>Importar de Líder</h2>
      <ol className="pasos-importar suave">
        <li>En Líder, exporta la lista de artículos a Excel o CSV.</li>
        <li>Elige aquí el fichero CSV, o abre el Excel, selecciónalo todo con la cabecera, cópialo y pégalo abajo.</li>
        <li>Revisa las columnas y confirma. Se dan de alta los nuevos y se actualizan los que cambian; no se borra ninguno.</li>
      </ol>
      <div className="fila-importar">
        <label className="campo">Fichero CSV o de texto
          <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => void leerFichero(e.target.files?.[0])} />
        </label>
      </div>
      <label className="campo">O pega aquí lo copiado de Excel
        <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} />
      </label>

      {cabecera.length > 0 && (
        <fieldset className="columnas-importar">
          <legend>Columnas</legend>
          {CAMPOS_IMPORTACION.map((c) => (
            <label key={c.campo} className="campo">
              {c.texto}{c.obligatorio ? ' *' : ''}
              <select value={col[c.campo] ?? ''} onChange={(e) => setCol({ ...col, [c.campo]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                <option value="">{c.obligatorio ? 'Elige la columna' : 'No viene'}</option>
                {cabecera.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
              </select>
            </label>
          ))}
        </fieldset>
      )}

      {cabecera.length > 0 && faltan.length > 0 && (
        <p className="aviso" role="status">Falta indicar la columna de: {faltan.map((c) => c.texto).join(' y ')}.</p>
      )}
      {lectura && (
        <div aria-live="polite">
          <p>{lectura.filas.length} artículos listos para importar
            {lectura.filas.length > 0 && ` (${lectura.filas.filter((a) => !yaEstan.has(a.codigo)).length} nuevos y ${lectura.filas.filter((a) => yaEstan.has(a.codigo)).length} que ya están)`}.</p>
          <p className="suave pequeno">
            Se actualizan: {CAMPOS_IMPORTACION.filter((c) => lectura.columnas.includes(c.campo)).map((c) => c.texto).join(', ')}.
            {CAMPOS_IMPORTACION.some((c) => !lectura.columnas.includes(c.campo)) && <> Se conservan como están, porque no vienen: {CAMPOS_IMPORTACION.filter((c) => !lectura.columnas.includes(c.campo)).map((c) => c.texto).join(', ')}.</>}
            {' '}Una celda vacía tampoco borra el dato guardado.
          </p>
          {lectura.errores.length > 0 && (
            <div className="error" role="alert">
              <p>Hay {lectura.errores.length} filas con problemas. Corrígelas en el fichero y vuelve a cargarlo: no se importa nada hasta que estén bien.</p>
              <ul>{lectura.errores.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>
              {lectura.errores.length > 10 && <p>Y {lectura.errores.length - 10} más.</p>}
            </div>
          )}
          {lectura.filas.length > 0 && (
            <table className="lista tabla-articulos vista-previa">
              <caption className="suave pequeno">Primeras filas, tal como se van a guardar</caption>
              <thead><tr><th>Código</th><th>Descripción</th><th className="num">PVP</th><th className="num">IVA</th><th>Servicio</th><th>Vigente</th><th>Unidad</th></tr></thead>
              <tbody>
                {lectura.filas.slice(0, 5).map((a) => {
                  const nada = yaEstan.has(a.codigo) ? <span className="suave">se conserva</span> : '—'
                  return (
                    <tr key={a.codigo}>
                      <td className="codigo">{a.codigo}</td><td>{a.descripcion}</td>
                      <td className="num">{'pvp_centimos' in a ? euros(a.pvp_centimos) : nada}</td>
                      <td className="num">{'iva_porcentaje' in a ? `${a.iva_porcentaje} %` : nada}</td>
                      <td>{'es_servicio' in a ? (a.es_servicio ? 'Sí' : 'No') : nada}</td>
                      <td>{'vigente' in a ? (a.vigente ? 'Sí' : 'No') : yaEstan.has(a.codigo) ? nada : 'Sí'}</td>
                      <td>{a.unidad ?? nada}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="button" className="boton" disabled={ocupado || !lectura || lectura.errores.length > 0 || lectura.filas.length === 0}
          onClick={() => void confirmar()}>{ocupado ? 'Importando…' : `Importar ${lectura?.filas.length ?? 0} artículos`}</button>
        <button type="button" className="boton secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

/** Alta a mano (o cambio de uno dado de alta a mano). Queda «pendiente de Líder» hasta que llegue en una importación. */
function FormArticulo({ cliente, perfil, actual, existentes, alTerminar, alCancelar }: {
  cliente: SupabaseClient; perfil: Perfil; actual: Articulo | null; existentes: Articulo[]; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const [codigo, setCodigo] = useState(actual?.codigo ?? '')
  const [descripcion, setDescripcion] = useState(actual?.descripcion ?? '')
  const [pvp, setPvp] = useState(actual?.pvp_centimos == null ? '' : (actual.pvp_centimos / 100).toFixed(2).replace('.', ','))
  const [iva, setIva] = useState(actual?.iva_porcentaje == null ? '21' : String(actual.iva_porcentaje))
  const [servicio, setServicio] = useState(actual?.es_servicio ?? false)
  const [unidad, setUnidad] = useState(actual?.unidad ?? '')
  const [familia, setFamilia] = useState(actual?.familia_nombre ?? '')
  const [vigente, setVigente] = useState(actual?.vigente ?? true)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())

  const cod = codigo.trim()
  const choca = !actual && existentes.find((a) => a.codigo === cod)
  const pvpC = aCentimos(pvp), ivaP = aPorcentaje(iva)
  const mal = !cod || !descripcion.trim() || Number.isNaN(pvpC) || Number.isNaN(ivaP) || !!choca

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (mal) return
    const datos = { codigo: cod, descripcion: descripcion.trim(), pvp_centimos: pvpC, iva_porcentaje: ivaP, es_servicio: servicio,
      vigente, unidad: unidad.trim() || null, familia_nombre: familia.trim() || null, familia_codigo: actual?.familia_codigo ?? null }
    setOcupado(true); setError(null)
    const r = await guardarArticulo(cliente, perfil.id, clave.current.para(JSON.stringify(datos)), datos)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alTerminar(actual ? `Guardado el artículo ${cod}.` : `Dado de alta el artículo ${cod}, pendiente de darlo de alta en Líder.`); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  return (
    <form className="form-dato form-articulo" onSubmit={(e) => void enviar(e)} aria-label={actual ? 'Cambiar artículo' : 'Nuevo artículo'}>
      <h2>{actual ? `Artículo ${actual.codigo}` : 'Nuevo artículo'}</h2>
      <p className="suave pequeno">Queda como «pendiente de Líder». Cuando se dé de alta en Líder con el mismo código y se importe, pasará a ser de Líder.</p>
      <fieldset disabled={ocupado}>
        <label className="campo">Código *
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} disabled={!!actual} required spellCheck={false} />
        </label>
        {choca && <p className="error" role="alert">Ya existe el artículo {choca.codigo}: {choca.descripcion}.</p>}
        <label className="campo">Descripción *<input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} required /></label>
        <label className="campo">Precio de venta (€)<input inputMode="decimal" value={pvp} onChange={(e) => setPvp(e.target.value)} placeholder="0,00" /></label>
        {Number.isNaN(pvpC) && <p className="error">El precio no se entiende.</p>}
        <label className="campo">IVA (%)<input inputMode="decimal" value={iva} onChange={(e) => setIva(e.target.value)} /></label>
        {Number.isNaN(ivaP) && <p className="error">El IVA no se entiende.</p>}
        <label className="campo">Unidad<input value={unidad} onChange={(e) => setUnidad(e.target.value)} placeholder="Unidades, horas…" /></label>
        <label className="campo">Familia<input value={familia} onChange={(e) => setFamilia(e.target.value)} /></label>
        <label className="filtro-casilla"><input type="checkbox" checked={servicio} onChange={(e) => setServicio(e.target.checked)} /> Es un servicio (mano de obra, desplazamiento…)</label>
        <label className="filtro-casilla"><input type="checkbox" checked={vigente} onChange={(e) => setVigente(e.target.checked)} /> Vigente</label>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="acciones">
        <button type="submit" className="boton" disabled={ocupado || mal}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="boton secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
