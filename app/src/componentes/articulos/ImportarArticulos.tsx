// Datos → Artículos → Importar (#545; 23/12/2026: admite Excel, enseña antes qué cambia y vuelve a leer nuestro respaldo). [C-PC]
// Los artículos de Líder van en una sola importación (todo o nada). Los que un respaldo trae como MANUAL se guardan después,
// uno a uno, con la función del alta a mano: por la importación dejarían de ser «pendientes de Líder».
// Desde el 24/12/2026, las familias y los grupos/modelos del fichero que no existen se enseñan y se crean solo si se confirman, antes que
// los artículos.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import {
  CAMPOS_IMPORTACION, columnaOrigen, columnasInternas, convertirFilas, euros, filaCabecera, guardarArticulo, importarArticulos, leerCatalogoEntero, leerTabla,
  reconocerColumnas, type Articulo, type ArticuloEntrada, type CampoImportacion, type Correspondencia,
} from '../../lib/articulos'
import { comparar, nombresCampos, repartir, type Cambio } from '../../lib/articulosRespaldo'
import { TEXTO, apartadosNuevos, buscadorApartados, conInternos, guardarApartado, leerApartados, limpiarNombre, problemasApartados, type Apartados, type ApartadoNuevo, type Que } from '../../lib/clasificacionArticulos'
import { FilaFicha } from '../ficha/PiezasFicha'
import { Insignia } from '../ui/Piezas'
import { BotonRespaldo } from './ExportarArticulos'
import { ApartadosDelFichero } from './ApartadosDelFichero'

const POR_PAGINA = 50
const n0 = (n: number) => n.toLocaleString('es-ES')
const cuantos = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? uno : varios}`

type Fichero = { nombre: string; filas: string[][]; nota: string | null; numericas: number[] }
type Resultado = { nuevos: number; actualizados: number; sin_cambios: number }
/** Un guardado empezado: si se corta, al repetir sigue donde estaba, con las mismas claves (nada se duplica). */
type Proceso = {
  /** Las familias, antes que los grupos. */
  apartados: (ApartadoNuevo & { que: Que })[]
  /** El número de cada uno ya guardado, por su clave (con «familia» o «grupo» delante). */
  creadas: Record<string, number>
  /** Cambiar también la familia y el grupo de los que ya los tienen. */
  cambiarApartados: boolean
  lider: ArticuloEntrada[]; resultado: Resultado | null; manuales: ArticuloEntrada[]; hechos: number; rechazados: string[]
}

const QUE = ['familia', 'grupo'] as const
type Ajuste = { de: string; m: Record<string, { nombre?: string; padre?: string }>; confirmado: boolean }
const SIN_AJUSTE: Ajuste = { de: '', m: {}, confirmado: false }

/** Las columnas de grupo solo valen si la base ya los tiene: antes, la función de importar las rechazaría. */
const DE_GRUPO = new Set<CampoImportacion>(['grupo_codigo', 'grupo_nombre'])
function columnasDe(cabecera: string[], conGrupos: boolean): Correspondencia {
  const c = reconocerColumnas(cabecera)
  if (!conGrupos) for (const k of DE_GRUPO) delete c[k]
  return c
}

/** Lee el fichero mirando su contenido, no su nombre. El lector de Excel se carga solo entonces. */
async function leerFichero(f: File): Promise<Fichero> {
  const bytes = new Uint8Array(await f.arrayBuffer())
  const excel = await import('../../lib/excel')
  if (excel.tipoFichero(bytes) !== 'otro') {
    const r = excel.leerExcel(bytes)
    return { nombre: f.name, filas: r.filas, numericas: r.numericas, nota: r.hojas > 1 ? `El Excel tiene ${r.hojas} hojas: se ha leído la primera, «${r.hoja}».` : null }
  }
  // Líder y Excel en Windows suelen guardar en ANSI (windows-1252): si en UTF-8 salen caracteres rotos, se relee así.
  let t = new TextDecoder('utf-8').decode(bytes)
  if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(bytes)
  if (/\.xlsx?$/i.test(f.name) && (/^\s*</.test(t) || t.includes('\u0000') || !t.trim())) {
    throw new Error('El fichero no es un Excel que se pueda leer: ábrelo en Excel, guárdalo como «Libro de Excel (.xlsx)» y vuelve a elegirlo.')
  }
  const filas = leerTabla(t)
  if (!filas.length) throw new Error('El fichero está vacío o empieza por una línea en blanco.')
  return { nombre: f.name, filas, nota: null, numericas: [] }
}

export function ImportarArticulos({ cliente, perfil, existentes, apartadosHoy = null, alTerminar, alCancelar }: {
  /** null: la base aún no los tiene; la familia del fichero se guarda como texto y los grupos no se leen. */
  apartadosHoy?: Apartados
  cliente: SupabaseClient; perfil: Perfil; existentes: Articulo[]; alTerminar: (t: string) => void; alCancelar: () => void
}) {
  const [catalogo, setCatalogo] = useState(existentes)
  const [apartados, setApartados] = useState(apartadosHoy)
  // Lo que se cambia de las propuestas (nombre y de quién cuelga) y si están confirmadas. Se olvida si cambian las propuestas.
  const [ajustes, setAjustes] = useState<Record<Que, Ajuste>>({ familia: SIN_AJUSTE, grupo: SIN_AJUSTE })
  const [texto, setTexto] = useState('')
  // Lo puesto en la app no se pisa si no se pide (Director, 24/12/2026). Desmarcada con cada fichero.
  const [pideCambiar, setPideCambiar] = useState(false)
  const [fichero, setFichero] = useState<Fichero | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [errorFichero, setErrorFichero] = useState<string | null>(null)
  const [col, setCol] = useState<Correspondencia>({})
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [proceso, setProceso] = useState<Proceso | null>(null)
  const clave = useRef(new ClaveGuardado())
  const turno = useRef(0)
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])

  const { cabecera, datos, primera, reconocidas, origen, internos } = useMemo(() => {
    const tabla = fichero ? fichero.filas : leerTabla(texto)
    const i = filaCabecera(tabla)
    const cab = tabla[i] ?? [], filas = i < 0 ? [] : tabla.slice(i + 1)
    return { cabecera: cab, datos: filas, primera: i + 2, reconocidas: columnasDe(cab, !!apartados), origen: columnaOrigen(cab, filas), internos: columnasInternas(cab) }
  }, [texto, fichero, apartados])
  useEffect(() => { setCol(reconocidas) }, [reconocidas])
  const respaldo = origen != null
  // Un respaldo se recupera para dejarlo todo como estaba: ahí se cambian siempre.
  const cambiarApartados = !!apartados && (respaldo || pideCambiar)
  const faltan = CAMPOS_IMPORTACION.filter((c) => c.obligatorio && col[c.campo] == null)
  const faltaba = CAMPOS_IMPORTACION.some((c) => c.obligatorio && reconocidas[c.campo] == null)
  const lectura = useMemo(() => {
    if (faltan.length) return null
    const l = convertirFilas(datos, col, { primera, origen, internos })
    return { ...l, filas: conInternos(l.filas, apartados) }
  }, [datos, col, primera, origen, internos, apartados, faltan.length])
  const cambios = useMemo(() => (lectura && !lectura.errores.length ? comparar(lectura, catalogo, apartados, cambiarApartados) : null), [lectura, catalogo, apartados, cambiarApartados])
  const conSuyos = cambios?.filter((c) => c.suyos.length > 0 && !c.manual) ?? []
  const reparto = useMemo(() => (cambios ? repartir(cambios, catalogo, respaldo, !!apartados) : null), [cambios, catalogo, respaldo, apartados])
  const faltantes = useMemo(() => loQueFalta(reparto, catalogo, apartados, cambiarApartados), [reparto, catalogo, apartados, cambiarApartados])
  const nuevosDe = QUE.map((que) => {
    const de = JSON.stringify(faltantes[que].propuestas), suyo = ajustes[que].de === de ? ajustes[que] : { ...SIN_AJUSTE, de }
    const nuevas = faltantes[que].propuestas.map((x) => ({ ...x, ...suyo.m[x.clave] }))
    return { que, suyo, nuevas, dudas: faltantes[que].dudas, problemas: apartados ? problemasApartados(que, nuevas, apartados[que]) : new Map<string, string>() }
  })
  const hayDudas = nuevosDe.some((x) => x.dudas.length > 0)
  const faltaConfirmar = !proceso && nuevosDe.some((x) => x.nuevas.length > 0 && (!x.suyo.confirmado || x.problemas.size > 0))
  const sinColumna = lectura ? nombresCampos(lectura, false, !!apartados) : ''
  const porGuardar = reparto ? reparto.lider.length + reparto.manuales.length : 0
  const nuevos = cambios?.filter((c) => c.estado === 'nuevo').length ?? 0, cambian = cambios?.filter((c) => c.estado === 'cambia').length ?? 0
  const hayCambios = nuevos + cambian > 0
  const resumen = [nuevos && cuantos(nuevos, 'nuevo', 'nuevos'), cambian && cuantos(cambian, 'cambio', 'cambios')].filter(Boolean).join(' y ')
  const codigosNumero = fichero && col.codigo != null ? fichero.numericas[col.codigo] ?? 0 : 0
  const bloqueado = !!ocupado || !!proceso

  async function elegir(f: File | undefined) {
    if (!f) return
    const mio = ++turno.current
    setLeyendo(true); setErrorFichero(null); setAviso(null); setError(null); setFichero(null); setTexto(''); setPideCambiar(false)
    try {
      const leido = await leerFichero(f)
      if (mio === turno.current) setFichero(leido)
    } catch (e) {
      if (mio === turno.current) setErrorFichero((e as Error).message)
    } finally { if (mio === turno.current) setLeyendo(false) }
  }

  async function confirmar() {
    if (!reparto || !porGuardar || (!proceso && (faltaConfirmar || hayDudas))) return
    setError(null); setAviso(null)
    let p: Proceso | null = proceso
    if (!p) {
      let ahora: Articulo[], apartadosAhora: Apartados
      // Lo que se enseñó se comparó con el catálogo de hace un rato. Si mientras tanto ha cambiado algo de lo que trae el
      // fichero, no se guarda: se vuelve a enseñar.
      setOcupado('Comprobando…')
      try {
        ;[ahora, apartadosAhora] = await Promise.all([leerCatalogoEntero(cliente), leerApartados(cliente)])
        // Si en este rato se le ha cambiado el nombre a una, su número ya no vale: sale distinto y se vuelve a enseñar.
        const cambiosAhora = comparar({ ...lectura!, filas: conInternos(lectura!.filas, apartadosAhora) }, ahora, apartadosAhora, cambiarApartados)
        if (JSON.stringify(cambiosAhora) !== JSON.stringify(cambios)
          || JSON.stringify(loQueFalta(repartir(cambiosAhora, ahora, respaldo, !!apartadosAhora), ahora, apartadosAhora, cambiarApartados)) !== JSON.stringify(faltantes)) {
          setCatalogo(ahora); setApartados(apartadosAhora); setOcupado(null)
          setAviso('El catálogo ha cambiado mientras lo revisabas y no se ha guardado nada. Esto es lo que cambiaría ahora: míralo y vuelve a pulsar.')
          return
        }
      } catch (e) {
        setOcupado(null); setError(`No se ha podido comprobar el catálogo y no se ha guardado nada: ${(e as Error).message}`)
        return
      }
      // Con lo recién leído: lo que el fichero no trae de un pendiente de Líder se rellena con lo que hay ahora mismo.
      p = { ...repartir(cambios!, ahora, respaldo, !!apartadosAhora), apartados: nuevosDe.flatMap((x) => x.nuevas.map((y) => ({ ...y, que: x.que }))), creadas: {}, cambiarApartados, resultado: null, hechos: 0, rechazados: [] }
    }

    // Primero las familias y los grupos confirmados, cada familia después de la que cuelga; si no, la base rechazaría los artículos.
    for (const x of p.apartados) {
      const suya = `${x.que}:${x.clave}`
      if (p.creadas[suya] != null) continue
      setOcupado(`Guardando las familias y los grupos: ${Object.keys(p.creadas).length + 1} de ${p.apartados.length}…`)
      const encima = x.padre === '' ? null : p.creadas[`familia:${x.padre}`] ?? Number(x.padre)
      const datos = x.completa ? { id: x.completa.id, codigo: x.codigo }
        : { nombre: limpiarNombre(x.nombre), codigo: x.codigo, ...(x.que === 'familia' ? { familia_padre_id: encima } : { familia_id: encima }) }
      const r = await guardarApartado(cliente, perfil.id, x.que, clave.current.para(JSON.stringify([x.que, datos])), datos)
      if (r.error) {
        const hechas = Object.keys(p.creadas).length
        if (esRechazoDefinitivo(r)) {
          clave.current.olvidar(); setProceso(null)
          setApartados(await leerApartados(cliente).catch(() => apartados)) // lo que sí se ha creado ya no es nuevo
        } else setProceso(p)
        setOcupado(null)
        const motivo = textoError(r)
        setError(`${TEXTO[x.que].Uno} «${x.nombre || x.codigo}»: ${motivo}${/[.!?)]$/.test(motivo) ? '' : '.'} ${hechas ? `Ya se ha guardado: ${cuentaCreados(p)}. Ningún artículo.` : 'No se ha guardado ningún artículo.'}`)
        return
      }
      clave.current.olvidar()
      p = { ...p, creadas: { ...p.creadas, [suya]: Number(r.data) } }
    }

    if (p.lider.length && !p.resultado) {
      setOcupado('Importando…')
      const r = await importarArticulos(cliente, perfil.id, clave.current.para(JSON.stringify([p.lider, p.cambiarApartados])), p.lider, p.cambiarApartados)
      if (r.error) {
        // Rechazo claro: no se guardó nada. Sin respuesta segura: se conserva para repetir exactamente lo mismo.
        if (esRechazoDefinitivo(r)) {
          clave.current.olvidar(); setProceso(null)
          if (p.apartados.length) setApartados(await leerApartados(cliente).catch(() => apartados))
        } else setProceso(p)
        setOcupado(null); setError(textoError(r))
        return
      }
      clave.current.olvidar()
      p = { ...p, resultado: { nuevos: 0, actualizados: 0, sin_cambios: 0, ...(r.data as Partial<Resultado> | null) } }
    }
    while (p.hechos < p.manuales.length) {
      setOcupado(`Guardando los pendientes de Líder: ${p.hechos + 1} de ${p.manuales.length}…`)
      const a: ArticuloEntrada = p.manuales[p.hechos]
      const r = await guardarArticulo(cliente, perfil.id, clave.current.para(JSON.stringify(a)), a)
      if (r.error && !esRechazoDefinitivo(r)) {
        setProceso(p); setOcupado(null)
        setError(`${textoError(r)} ${p.resultado ? 'Lo de Líder ya está importado. ' : ''}De los pendientes de Líder ${p.hechos === 1 ? 'se ha guardado' : 'se han guardado'} ${p.hechos - p.rechazados.length} de ${p.manuales.length}; al volver a pulsar se sigue desde ahí.`)
        return
      }
      clave.current.olvidar()
      p = { ...p, hechos: p.hechos + 1, rechazados: r.error ? [...p.rechazados, `${a.codigo} (${textoError(r)})`] : p.rechazados }
    }
    setOcupado(null)
    terminar(p)
  }

  function terminar(p: Proceso) {
    const partes: string[] = []
    if (Object.keys(p.creadas).length) partes.push(`Guardado: ${cuentaCreados(p)}.`)
    if (p.resultado) partes.push(`Importados: ${p.resultado.nuevos} nuevos, ${p.resultado.actualizados} actualizados y ${p.resultado.sin_cambios} sin cambios.`)
    if (p.manuales.length) partes.push(`Pendientes de Líder guardados: ${p.hechos - p.rechazados.length} de ${p.manuales.length}.`)
    if (p.rechazados.length) partes.push(`No se han podido guardar: ${p.rechazados.slice(0, 10).join('; ')}${p.rechazados.length > 10 ? ` y ${p.rechazados.length - 10} más` : ''}.`)
    alTerminar(partes.join(' ') || 'No se ha confirmado el guardado: comprueba la lista.')
  }

  return (
    <section className="fv-tarjeta art-importar" aria-label="Importar artículos">
      <h2 ref={titulo} tabIndex={-1}>Importar de Líder</h2>
      <ol className="pasos-importar suave">
        <li>En Líder, exporta la lista de artículos a Excel o CSV.</li>
        <li>Elige aquí el fichero, o copia las celdas en Excel (con la cabecera) y pégalas.</li>
        <li>Revisa qué va a cambiar y confirma. Se dan de alta los nuevos y se actualizan los que cambian; no se borra ni se da de baja ninguno.</li>
      </ol>
      <fieldset className="art-entrada" disabled={bloqueado}>
        <label className="campo">Fichero de Excel (.xlsx) o CSV
          <input type="file" accept=".xlsx,.csv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void elegir(f) }} />
        </label>
        <label className="campo">O pega aquí lo copiado de Excel
          <textarea rows={3} value={texto} spellCheck={false}
            onChange={(e) => { turno.current++; setLeyendo(false); setFichero(null); setErrorFichero(null); setAviso(null); setError(null); setPideCambiar(false); setTexto(e.target.value) }} />
        </label>
      </fieldset>
      {leyendo && <p className="suave" role="status">Leyendo el fichero…</p>}
      {errorFichero && <FilaFicha tono="error" rol="alert">{errorFichero}</FilaFicha>}
      {fichero && <p className="art-fichero"><strong>{fichero.nombre}</strong>{fichero.nota && <span className="suave"> · {fichero.nota}</span>}</p>}
      {respaldo && (
        <FilaFicha tono="info">
          Es un respaldo de SAT-KO. Solo se guarda lo que haya cambiado; los que estaban pendientes de Líder siguen pendientes de Líder.
          Un respaldo no vacía datos: si hoy un artículo tiene un dato que en el respaldo está en blanco, se conserva el de hoy.{apartados && ' También repone la familia y el grupo que tenía cada uno.'}
        </FilaFicha>
      )}

      {cabecera.length > 0 && (
        <details className="art-columnas" key={cabecera.join('\t')} open={faltaba}>
          <summary>Columnas del fichero</summary>
          <fieldset className="columnas-importar" disabled={bloqueado}>
            <legend className="oculto-visual">Columnas</legend>
            {CAMPOS_IMPORTACION.filter((c) => apartados || !DE_GRUPO.has(c.campo)).map((c) => (
              <label key={c.campo} className="campo">
                {c.texto}{c.obligatorio ? ' *' : ''}
                <select value={col[c.campo] ?? ''} onChange={(e) => setCol({ ...col, [c.campo]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                  <option value="">{c.obligatorio ? 'Elige la columna' : 'No viene'}</option>
                  {cabecera.map((h, i) => <option key={i} value={i}>{h || `Columna ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
        </details>
      )}
      {cabecera.length > 0 && faltan.length > 0 && <FilaFicha tono="aviso" rol="status">Falta indicar la columna de: {faltan.map((c) => c.texto).join(' y ')}.</FilaFicha>}

      {lectura && lectura.errores.length > 0 && (
        <div className="error" role="alert">
          <p>{lectura.errores.length === 1 ? 'Hay 1 fila con problemas. Corrígela' : `Hay ${lectura.errores.length} filas con problemas. Corrígelas`} en el fichero y vuelve a cargarlo: no se importa nada hasta que esté bien.</p>
          <ul>{lectura.errores.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>
          {lectura.errores.length > 10 && <p>Y {lectura.errores.length - 10} más.</p>}
        </div>
      )}
      {codigosNumero > 0 && (
        <FilaFicha tono="aviso">
          En {codigosNumero === 1 ? '1 fila' : `${codigosNumero} filas`} el código viene como número, no como texto. Si en Líder empieza por ceros,
          el Excel los ha perdido: compruébalo antes de importar.
        </FilaFicha>
      )}
      {cambios && cambios.length > 0 && <QueCambia cambios={cambios} respaldo={respaldo} />}
      {lectura && cambios && cambios.length > 0 && (
        <p className="suave pequeno">
          El fichero trae: {nombresCampos(lectura, true)}.
          {sinColumna && <> Se conservan como están, porque no vienen: {sinColumna}.</>}
          {' '}Una celda vacía tampoco borra el dato guardado.
        </p>
      )}
      {cambios && !hayCambios && <FilaFicha tono="neutra" rol="status">{cambios.length ? 'Sin cambios: todo lo que trae el fichero está igual en el catálogo.' : 'El fichero no trae ningún artículo.'}</FilaFicha>}

      {apartados && !respaldo && conSuyos.length > 0 && !proceso && (
        <section className="fam-fichero" aria-label="Artículos que ya tienen familia o grupo">
          <h3>{conSuyos.length === 1 ? '1 artículo ya tiene otra familia u otro grupo' : `${n0(conSuyos.length)} artículos ya tienen otra familia u otro grupo`}</h3>
          <p className="suave">{pideCambiar ? 'Se cambiarán por los del fichero.' : 'Se quedan como están: el fichero solo los pone en los que no tienen.'}</p>
          <Paginado titulo="Ver las diferencias" lista={conSuyos} pintar={(c) => (
            <li key={c.codigo}>
              <span className="art-cambio-cab"><span className="art-codigo">{c.codigo}</span> <strong>{c.descripcion}</strong></span>
              <ul>{c.suyos.map((d) => <li key={d.clave}><span className="art-que">{d.texto}:</span> hoy <strong>{d.antes}</strong>, en el fichero <strong>{d.despues}</strong></li>)}</ul>
            </li>
          )} />
          <label className="filtro-casilla fam-si"><input type="checkbox" checked={pideCambiar} disabled={!!ocupado} onChange={(e) => setPideCambiar(e.target.checked)} /> Cambiar también la familia y el grupo de los artículos que ya los tienen</label>
        </section>
      )}
      {nuevosDe.map(({ que, suyo, nuevas, dudas, problemas }) => (
        <Fragment key={que}>
          {dudas.length > 0 && (
            <FilaFicha tono="error" rol="alert">
              Hay {que === 'familia' ? 'varias familias' : 'varios grupos/modelos'} que se llaman igual y el fichero no dice cuál: {dudas.map((d) => `«${d}»`).join(', ')}. Pon su código en el fichero y vuelve a cargarlo.
            </FilaFicha>
          )}
          {apartados && nuevas.length > 0 && !proceso && (
            <ApartadosDelFichero que={que} nuevas={nuevas} lista={apartados[que]} familias={apartados.familia} problemas={problemas} confirmadas={suyo.confirmado} ocupado={!!ocupado}
              alCambiar={(k, c) => setAjustes((x) => ({ ...x, [que]: { ...suyo, m: { ...suyo.m, [k]: { ...suyo.m[k], ...c } } } }))}
              alConfirmar={(confirmado) => setAjustes((x) => ({ ...x, [que]: { ...suyo, confirmado } }))} />
          )}
        </Fragment>
      ))}

      {aviso && <FilaFicha tono="aviso" rol="alert">{aviso}</FilaFicha>}
      {error && <FilaFicha tono="error" rol="alert">{error}</FilaFicha>}
      {catalogo.length > 0 && !proceso && (
        <div className="art-antes">
          <p>¿Quieres guardar antes cómo está hoy el catálogo?</p>
          <BotonRespaldo cliente={cliente} texto="Descargar respaldo antes de importar" />
        </div>
      )}
      <div className="art-acciones">
        {/* De Líder, aunque no cambie nada, se puede importar: queda anotado que hoy ha llegado. */}
        <button type="button" disabled={!!ocupado || leyendo || porGuardar === 0 || faltaConfirmar || (!proceso && hayDudas)} onClick={() => void confirmar()}>
          {ocupado ?? (proceso ? 'Volver a intentarlo' : hayCambios ? `Importar: ${resumen}` : porGuardar ? 'Anotar que ha llegado de Líder' : 'Importar')}
        </button>
        <button type="button" className="secundario" disabled={!!ocupado} onClick={() => (proceso ? terminar(proceso) : alCancelar())}>
          {proceso ? 'Dejarlo y ver la lista' : 'Cancelar'}
        </button>
      </div>
    </section>
  )
}

type Falta = { propuestas: ApartadoNuevo[]; dudas: string[] }
/** Las familias y los grupos que faltan para lo que se va a guardar, y los nombres que podrían ser de varios. */
function loQueFalta(reparto: { lider: ArticuloEntrada[]; manuales: ArticuloEntrada[] } | null, catalogo: Articulo[], apartados: Apartados, cambiarApartados: boolean): Record<Que, Falta> {
  const de = (que: Que): Falta => {
    if (!reparto || !apartados) return { propuestas: [], dudas: [] }
    const hoy = new Map(catalogo.map((a) => [a.codigo, a[`${que}_id`]]))
    // Uno que ya tiene la suya no necesita la del fichero, si no se va a cambiar.
    const filas = [...reparto.lider.filter((f) => cambiarApartados || hoy.get(f.codigo) == null), ...reparto.manuales]
    const buscar = buscadorApartados(apartados[que]), dudas = new Set<string>()
    for (const f of filas) { const r = buscar(f[`${que}_codigo`], f[`${que}_nombre`], hoy.get(f.codigo), f[`${que}_id`]); if (r && 'varias' in r) dudas.add(f[`${que}_nombre`]!) }
    return { propuestas: apartadosNuevos(que, filas, apartados[que], (c) => hoy.get(c)), dudas: [...dudas] }
  }
  return { familia: de('familia'), grupo: de('grupo') }
}

/** «2 familias y 1 grupo/modelo». */
function cuentaCreados(p: Proceso): string {
  return QUE.flatMap((q) => { const n = Object.keys(p.creadas).filter((k) => k.startsWith(`${q}:`)).length; return n ? [cuantos(n, TEXTO[q].uno, TEXTO[q].varios)] : [] }).join(' y ')
}

/** Qué va a cambiar: los recuentos y, debajo, cada cambio con su antes y su después. Los cambios de precio, los primeros. */
function QueCambia({ cambios, respaldo }: { cambios: Cambio[]; respaldo: boolean }) {
  const { nuevos, cambian, iguales, yaLider, parecidos } = useMemo(() => ({
    nuevos: cambios.filter((c) => c.estado === 'nuevo'),
    cambian: cambios.filter((c) => c.estado === 'cambia').sort((a, b) => Math.abs(b.precio ?? 0) - Math.abs(a.precio ?? 0)),
    iguales: cambios.filter((c) => c.estado === 'igual').length,
    yaLider: cambios.filter((c) => c.estado === 'ya_lider'),
    parecidos: cambios.filter((c) => c.parecido),
  }), [cambios])
  const precios = cambian.filter((c) => c.precio != null).length
  return (
    <div className="art-cambios">
      <h3>Qué va a cambiar</h3>
      <p className="oculto-visual" role="status">{cuantos(nuevos.length, 'nuevo', 'nuevos')}, {cambian.length} que cambian y {cuantos(iguales, 'igual', 'iguales')}.</p>
      <dl className="art-recuento">
        <div><dt>Nuevos</dt><dd>{nuevos.length}</dd></div>
        <div><dt>Cambian</dt><dd>{cambian.length}</dd></div>
        <div><dt>Cambian de precio</dt><dd>{precios}</dd></div>
        <div><dt>Iguales</dt><dd>{iguales}</dd></div>
      </dl>
      {parecidos.length > 0 && (
        <FilaFicha tono="aviso">
          {parecidos.length === 1 ? '1 artículo nuevo tiene' : `${parecidos.length} artículos nuevos tienen`} el mismo código que otro que ya está, salvo los ceros de delante
          ({parecidos.slice(0, 5).map((c) => `${c.codigo} y ${c.parecido}`).join('; ')}{parecidos.length > 5 ? '…' : ''}). Seguramente es el mismo: si importas así, quedará dos veces.
        </FilaFicha>
      )}
      {yaLider.length > 0 && (
        <FilaFicha tono="neutra">
          {yaLider.length === 1 ? '1 artículo estaba' : `${yaLider.length} artículos estaban`} pendiente{yaLider.length === 1 ? '' : 's'} de Líder en el respaldo y hoy ya {yaLider.length === 1 ? 'es' : 'son'} de Líder: no se {yaLider.length === 1 ? 'toca' : 'tocan'} ({yaLider.slice(0, 5).map((c) => c.codigo).join(', ')}{yaLider.length > 5 ? '…' : ''}).
        </FilaFicha>
      )}
      {respaldo && cambian.some((c) => !c.manual) && (
        <FilaFicha tono="aviso">Hay artículos de Líder que volverían a como están en este fichero. La próxima importación de Líder los dejará otra vez como estén en Líder.</FilaFicha>
      )}
      {cambian.length > 0 && (
        <Paginado titulo={`Cambian (${cambian.length})`} abierto lista={cambian} pintar={(c) => (
          <li key={c.codigo}>
            <span className="art-cambio-cab"><span className="art-codigo">{c.codigo}</span> <strong>{c.descripcion}</strong>{c.manual && <Insignia tono="aviso">Pendiente de Líder</Insignia>}</span>
            <ul>
              {c.diferencias.map((d) => (
                <li key={d.clave} className={d.clave === 'pvp_centimos' ? 'art-precio' : undefined}>
                  <span className="art-que">{d.texto}:</span> <span className="oculto-visual">antes</span> <span className="art-de">{d.antes}</span>
                  <span aria-hidden="true"> → </span><span className="oculto-visual">, después</span> <span className="art-a">{d.despues}</span>
                  {d.clave === 'pvp_centimos' && c.precio != null && <span className="art-sube"> {c.precio > 0 ? 'Sube' : 'Baja'} {euros(Math.abs(c.precio))}</span>}
                </li>
              ))}
            </ul>
          </li>
        )} />
      )}
      {nuevos.length > 0 && (
        <Paginado titulo={`Nuevos (${nuevos.length})`} abierto={cambian.length === 0} lista={nuevos} pintar={(c) => (
          <li key={c.codigo}>
            <span className="art-cambio-cab"><span className="art-codigo">{c.codigo}</span> <strong>{c.descripcion}</strong>{c.manual && <Insignia tono="aviso">Pendiente de Líder</Insignia>}</span>
            <span className="suave">{[c.fila.familia_nombre ?? c.fila.familia_codigo, c.fila.grupo_nombre ?? c.fila.grupo_codigo, c.fila.pvp_centimos == null ? 'Sin precio' : euros(c.fila.pvp_centimos)].filter(Boolean).join(' · ')}</span>
          </li>
        )} />
      )}
    </div>
  )
}

function Paginado({ titulo, abierto = false, lista, pintar }: { titulo: string; abierto?: boolean; lista: Cambio[]; pintar: (c: Cambio) => ReactNode }) {
  const [hasta, setHasta] = useState(POR_PAGINA)
  return (
    <details className="art-lista-cambios" open={abierto}>
      <summary>{titulo}</summary>
      <ul>{lista.slice(0, hasta).map(pintar)}</ul>
      {lista.length > hasta && <button type="button" className="secundario" onClick={() => setHasta(hasta + POR_PAGINA)}>Mostrar más ({lista.length - hasta})</button>}
    </details>
  )
}
