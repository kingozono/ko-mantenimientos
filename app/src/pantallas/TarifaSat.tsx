// Configurar → Datos → Tarifa SAT (administración, 24/12/2026): cuánto cuesta el servicio por modelo, tipo de servicio y cobertura, desde una fecha;
// los precios sin modelo; los modelos que comparten precio y los precios pactados de todos los planes. La oficina lo ve; solo lo cambia administración. Una
// casilla vacía es «sin precio». Se edita en la tabla o con un Excel, que enseña antes lo que va a cambiar. [C-PC]
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { hoyEnEspana } from '../lib/fechas'
import { euros } from '../lib/articulos'
import { descargarExcel } from '../lib/articulosRespaldo'
import { normalizarNombre } from '../lib/clasificacionArticulos'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  cambiosDeCasillas, claveCasilla, columnasCobertura, conceptosTarifa, destinos, excelPactados, excelTarifa, guardarConcepto, guardarGrupoTarifa, guardarPactados, guardarTarifa,
  indicePrecios, leerExcelPactados, leerExcelTarifa, leerPreciosPlan, leerTarifa, textoPrecioTarifa, type Destino, type GrupoTarifa, type PrecioPlan, type TablaExcel, type Tarifa,
} from '../lib/tarifa'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { claseConfirmaPeligro } from '../componentes/ui/BotonPeligro'

const VISTAS = [['precios', 'Precios'], ['grupos', 'Modelos que comparten precio'], ['pactados', 'Precios pactados']] as const
type Vista = (typeof VISTAS)[number][0]
const dia = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES')
const cuantos = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? uno : varios}`
const enTexto = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','))

export function TarifaSat({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const admin = perfil.rol === 'administracion', hoy = hoyEnEspana()
  const [params] = useSearchParams()
  const vista: Vista = VISTAS.find(([v]) => v === params.get('ver'))?.[0] ?? 'precios'
  const [fecha, setFecha] = useState(hoy)
  const [lectura, setLectura] = useState<Tarifa | null | { error: string } | undefined>(undefined)
  const [aviso, setAviso] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    leerTarifa(cliente, fecha).then((t) => { if (vivo) setLectura(t) }).catch((e: Error) => { if (vivo) setLectura({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, fecha, vez])
  const hecho = (t: string) => { setAviso(t); setVez((v) => v + 1) }
  return (
    <FichaV2>
      <CabeceraDatos activa="tarifa-sat" titulo="Tarifa SAT"
        sub={`Precio neto por equipo, según el modelo, el tipo de servicio y la cobertura. El desplazamiento va incluido.${admin ? '' : ' Solo la cambia administración.'}`} />
      {aviso && <FilaFicha tono="info" rol="status">{aviso}</FilaFicha>}
      {lectura === undefined ? <p className="suave">Cargando…</p>
        : lectura === null ? <FilaFicha tono="neutra" rol="status">La tarifa todavía no está en la base de datos. Mientras tanto, los pedidos siguen proponiendo el último precio cobrado.</FilaFicha>
        : 'error' in lectura ? (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={() => { setLectura(undefined); setVez((v) => v + 1) }}>Reintentar</button>}>
            No se ha podido leer la tarifa: {lectura.error}
          </FilaFicha>
        ) : (
          <>
            <nav className="pestanas tar-vistas" aria-label="Partes de la tarifa">
              {VISTAS.map(([v, texto]) => <Link key={v} to={v === 'precios' ? '/datos/tarifa-sat' : `/datos/tarifa-sat?ver=${v}`} aria-current={v === vista ? 'page' : undefined} onClick={() => setAviso(null)}>{texto}</Link>)}
            </nav>
            {vista === 'precios' ? <Precios key={`${fecha}-${vez}`} cliente={cliente} perfil={perfil} tarifa={lectura} admin={admin} hoy={hoy} alCambiarFecha={setFecha} alGuardar={hecho} />
              : vista === 'grupos' ? <Grupos key={vez} cliente={cliente} perfil={perfil} tarifa={lectura} admin={admin} alGuardar={hecho} />
              : <Pactados key={vez} cliente={cliente} perfil={perfil} admin={admin} alGuardar={hecho} />}
          </>
        )}
    </FichaV2>
  )
}

/** Clave de operación y error de un guardado. */
function useGuardar() {
  const clave = useRef(new ClaveGuardado())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guardar = async (huella: unknown, f: (clave: string) => ReturnType<typeof guardarTarifa>, pedidos?: number): Promise<boolean> => {
    setOcupado(true); setError(null)
    const r = await f(clave.current.para(JSON.stringify(huella)))
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      if (pedidos == null || typeof r.data !== 'number' || r.data >= pedidos) return true
      setError(`Se han guardado ${r.data} de ${pedidos}: las notas sin precio pactado necesitan que se actualice la base de datos.`)
      return false
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
    return false
  }
  return { ocupado, error, setError, guardar }
}

async function descargarTabla(nombre: string, hoja: string, t: TablaExcel) {
  const { escribirExcel } = await import('../lib/excel')
  const [d, h] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).split(' ')
  descargarExcel(`SAT-KO_${nombre}_${d}_${h.slice(0, 5).replace(':', '')}.xlsx`, escribirExcel(hoja, t.columnas, t.filas))
}

/** Exportar, y elegir un Excel para importarlo. Lo que se hace con las filas lo decide quien lo usa. */
function BotonesExcel({ exportar, alLeer, admin }: { exportar: () => Promise<void>; alLeer: (filas: string[][]) => void; admin: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  async function elegir(f: File | undefined) {
    if (!f) return
    setError(null)
    try { const { leerExcel } = await import('../lib/excel'); alLeer(leerExcel(new Uint8Array(await f.arrayBuffer())).filas) } catch (e) { setError((e as Error).message) }
    if (entrada.current) entrada.current.value = ''
  }
  return (
    <div className="tar-excel">
      <button type="button" className="secundario" onClick={() => { setError(null); exportar().catch((e: Error) => setError(`No se ha podido exportar: ${e.message}`)) }}>Exportar a Excel</button>
      {admin && <button type="button" className="secundario" onClick={() => entrada.current?.click()}>Importar de Excel</button>}
      {admin && <input ref={entrada} type="file" hidden aria-label="Fichero de Excel" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => void elegir(e.target.files?.[0])} />}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

function ErroresFichero({ errores }: { errores: string[] }) {
  if (errores.length === 0) return null
  return (
    <div role="alert" className="error tar-errores"><p>{errores.length === 1 ? 'Hay algo que corregir' : `Hay ${errores.length} cosas que corregir`} en el Excel. No se guarda nada hasta entonces:</p>
      <ul>{errores.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul>{errores.length > 20 && <p>Y {errores.length - 20} más.</p>}</div>
  )
}

function Precios({ cliente, perfil, tarifa, admin, hoy, alCambiarFecha, alGuardar }: {
  cliente: SupabaseClient; perfil: Perfil; tarifa: Tarifa; admin: boolean; hoy: string; alCambiarFecha: (f: string) => void; alGuardar: (t: string) => void
}) {
  const [tipo, setTipo] = useState(tarifa.tipos[0]?.codigo ?? '')
  const [buscar, setBuscar] = useState('')
  const [textos, setTextos] = useState<Map<string, string>>(new Map())
  const [delFichero, setDelFichero] = useState<string[] | null>(null)
  const [nuevo, setNuevo] = useState<string | null>(null)
  const g = useGuardar()
  const indice = indicePrecios(tarifa), cobs = columnasCobertura(tarifa)
  const { cambios, errores } = cambiosDeCasillas(tarifa, textos)
  const filas = destinos(tarifa).filter((d) => normalizarNombre([d.nombre, ...d.modelos].join(' ')).includes(normalizarNombre(buscar)))
  const poner = (clave: string, v: string) => { const m = new Map(textos); m.set(clave, v); setTextos(m) }
  const sinTocar = textos.size === 0 && delFichero === null

  const casilla = (d: Destino, t: string | null, c: string | null, titulo: string) => {
    const clave = claveCasilla(d.clave, t, c), p = indice.get(clave)
    const luego = p?.proximo_desde && <span className="suave pequeno tar-luego">{textoPrecioTarifa(p.proximo_centimos)} desde el {dia(p.proximo_desde)}</span>
    if (!admin) return <>{p?.precio_centimos == null ? <span className="suave">Sin precio</span> : euros(p.precio_centimos)}{luego}</>
    const cambiada = cambios.some((x) => x.clave === clave)
    return <><input className={cambiada ? 'cambiada' : undefined} inputMode="decimal" aria-label={`${d.nombre}: ${titulo}`} placeholder="Sin precio" disabled={g.ocupado} value={textos.get(clave) ?? enTexto(p?.precio_centimos)}
      onChange={(e) => poner(clave, e.target.value)} />{luego}</>
  }
  async function guardar() {
    const datos = cambios.map((c) => c.cambio)
    if (await g.guardar([tarifa.fecha, datos], (k) => guardarTarifa(cliente, perfil.id, k, tarifa.fecha, datos))) {
      alGuardar(`${cuantos(datos.length, 'precio guardado', 'precios guardados')}, desde el ${dia(tarifa.fecha)}. Los pedidos y los trabajos anteriores no cambian.`)
    }
  }
  return (
    <section className="fv-tarjeta tar-precios" aria-label="Precios de la tarifa">
      <div className="tar-barra">
        <label className="campo">Tipo de servicio<select value={tipo} onChange={(e) => setTipo(e.target.value)}>{tarifa.tipos.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre}</option>)}</select></label>
        <label className="campo">{admin ? 'Los precios valen desde el' : 'Precios del día'}<input type="date" min={hoy} value={tarifa.fecha} disabled={!sinTocar || g.ocupado} title={sinTocar ? undefined : 'Guarda o descarta antes los cambios'} onChange={(e) => { if (e.target.value >= hoy) alCambiarFecha(e.target.value) }} /></label>
        <label className="campo">Buscar modelo<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Modelo o grupo" /></label>
        <BotonesExcel admin={admin} exportar={() => descargarTabla('Tarifa_SAT', 'Tarifa SAT', excelTarifa(tarifa))}
          alLeer={(f) => { const r = leerExcelTarifa(tarifa, f); setTextos(r.textos); setDelFichero(r.errores); g.setError(null) }} />
      </div>

      {delFichero !== null && (
        <section className="tar-previa" aria-label="Lo que cambia con el Excel">
          <h2>{cambios.length === 0 ? 'El Excel no cambia ningún precio' : `El Excel cambia ${cuantos(cambios.length, 'precio', 'precios')}`}</h2>
          <ErroresFichero errores={[...delFichero, ...errores]} />
          {cambios.length > 0 && <TablaCambios filas={cambios.map((c) => ({ clave: c.clave, que: c.nombre, detalle: c.detalle, antes: c.cambio.antes, despues: c.cambio.precio_centimos }))} />}
        </section>
      )}
      {delFichero === null && errores.map((e) => <p key={e} className="error pequeno">{e}</p>)}
      {g.error && <p className="error" role="alert">{g.error}</p>}
      {admin && !sinTocar && (
        <div className="ts-botones tar-guardar">
          <button type="button" disabled={g.ocupado || cambios.length === 0 || errores.length > 0 || (delFichero?.length ?? 0) > 0} onClick={() => void guardar()}>
            {g.ocupado ? 'Guardando…' : cambios.length === 0 ? 'Nada que guardar' : `Guardar ${cuantos(cambios.length, 'precio', 'precios')} desde el ${dia(tarifa.fecha)}`}</button>
          <button type="button" className="secundario" disabled={g.ocupado} onClick={() => { setTextos(new Map()); setDelFichero(null); g.setError(null) }}>Descartar</button>
        </div>
      )}

      {tarifa.tipos.length === 0 || filas.length === 0 ? <p className="suave">{buscar ? 'Ningún modelo se llama así.' : 'Todavía no hay modelos o tipos de servicio.'}</p> : (
        <table className="tar-tabla">
          <thead><tr><th scope="col">Modelo</th>{cobs.map((c) => <th key={c.codigo ?? ''} scope="col">{c.nombre}</th>)}</tr></thead>
          <tbody>
            {filas.map((d) => (
              <tr key={d.clave}>
                <th scope="row">{d.nombre}{d.que === 'grupo' && <span className="suave pequeno tar-modelos">{d.modelos.length ? d.modelos.join(', ') : 'Grupo sin modelos'}</span>}</th>
                {cobs.map((c) => <td key={c.codigo ?? ''} data-titulo={c.nombre}><span>{casilla(d, tipo, c.codigo, c.nombre)}</span></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Precios sin modelo</h2>
      <table className="tar-tabla tar-sueltos">
        <thead><tr><th scope="col">Concepto</th><th scope="col">Precio</th></tr></thead>
        <tbody>{conceptosTarifa(tarifa).map((d) => <tr key={d.clave}><th scope="row">{d.nombre}</th><td data-titulo="Precio"><span>{casilla(d, null, null, 'precio')}</span></td></tr>)}</tbody>
      </table>
      {admin && (nuevo === null ? <button type="button" className="secundario cob-anadir" disabled={!sinTocar} title={sinTocar ? undefined : 'Guarda o descarta antes los cambios'} onClick={() => setNuevo('')}>Añadir concepto</button> : (
        <form className="tar-barra" aria-label="Nuevo concepto" onSubmit={(e) => { e.preventDefault(); const n = nuevo.trim(); if (n) void g.guardar(['concepto', n], (k) => guardarConcepto(cliente, perfil.id, k, { nombre: n })).then((ok) => { if (ok) alGuardar(`Añadido «${n}». Ya se le puede poner precio.`) }) }}>
          <label className="campo">Nombre del concepto<input value={nuevo} maxLength={80} autoFocus onChange={(e) => setNuevo(e.target.value)} /></label>
          <button type="submit" disabled={g.ocupado || !nuevo.trim()}>Añadir</button><button type="button" className="secundario" onClick={() => setNuevo(null)}>Cancelar</button>
        </form>
      ))}
    </section>
  )
}

type FilaCambio = { clave: string; que: string; detalle: string; antes: number | null; despues: number | null }
function TablaCambios({ filas }: { filas: FilaCambio[] }) {
  const quita = filas.filter((f) => f.despues == null).length
  return (
    <>
      {quita > 0 && <p className="aviso-linea" role="status">{cuantos(quita, 'precio se queda vacío', 'precios se quedan vacíos')}: revísalo antes de guardar.</p>}
      <table className="tar-tabla tar-cambios">
        <thead><tr><th scope="col">Qué</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
        <tbody>
          {filas.slice(0, 200).map((f) => (
            <tr key={f.clave}><th scope="row">{f.que}<span className="suave pequeno tar-modelos">{f.detalle}</span></th>
              <td data-titulo="Antes"><span>{textoPrecioTarifa(f.antes)}</span></td><td data-titulo="Después"><strong>{textoPrecioTarifa(f.despues)}</strong></td></tr>
          ))}
        </tbody>
      </table>
      {filas.length > 200 && <p className="suave">Y {filas.length - 200} más.</p>}
    </>
  )
}

function Grupos({ cliente, perfil, tarifa, admin, alGuardar }: { cliente: SupabaseClient; perfil: Perfil; tarifa: Tarifa; admin: boolean; alGuardar: (t: string) => void }) {
  const [abierto, setAbierto] = useState<GrupoTarifa | 'nuevo' | null>(null)
  if (abierto) return <FormGrupo cliente={cliente} perfil={perfil} tarifa={tarifa} actual={abierto === 'nuevo' ? null : abierto} alCancelar={() => setAbierto(null)} alGuardar={alGuardar} />
  return (
    <section className="fv-tarjeta tar-precios" aria-label="Modelos que comparten precio">
      <p className="suave">Por ejemplo, los colores de un mismo modelo. Un modelo que está en un grupo toma los precios del grupo.</p>
      {tarifa.grupos.length === 0 ? <p className="suave">Todavía no hay ninguno.</p> : (
        <ul className="tar-grupos">
          {tarifa.grupos.map((x) => {
            const suyos = tarifa.modelos.filter((m) => m.tarifa_grupo_id === x.id)
            return (
              <li key={x.id}><div><strong>{x.nombre}</strong>{!x.activo && <span className="suave"> (desactivado)</span>}<p className="suave pequeno">{suyos.length ? suyos.map((m) => m.nombre).join(', ') : 'Sin modelos'}</p></div>
                {admin && <button type="button" className="secundario" aria-label={`Editar ${x.nombre}`} onClick={() => setAbierto(x)}>Editar</button>}</li>
            )
          })}
        </ul>
      )}
      {admin && <button type="button" className="cob-anadir" onClick={() => setAbierto('nuevo')}>Nuevo grupo</button>}
    </section>
  )
}

function FormGrupo({ cliente, perfil, tarifa, actual, alCancelar, alGuardar }: { cliente: SupabaseClient; perfil: Perfil; tarifa: Tarifa; actual: GrupoTarifa | null; alCancelar: () => void; alGuardar: (t: string) => void }) {
  const [nombre, setNombre] = useState(actual?.nombre ?? '')
  const [activo, setActivo] = useState(actual?.activo ?? true)
  const [elegidos, setElegidos] = useState(() => new Set(tarifa.modelos.filter((m) => actual && m.tarifa_grupo_id === actual.id).map((m) => m.id)))
  const g = useGuardar()
  const nombreGrupo = new Map(tarifa.grupos.map((x) => [x.id, x.nombre]))
  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (!nombre.trim()) { g.setError('Ponle un nombre.'); return }
    const grupo = { ...(actual ? { id: actual.id, activo } : {}), nombre: nombre.trim(), modelos: activo ? [...elegidos] : [] }
    if (await g.guardar(grupo, (k) => guardarGrupoTarifa(cliente, perfil.id, k, grupo))) alGuardar(`Guardado «${nombre.trim()}».`)
  }
  return (
    <form className="fv-tarjeta tar-precios" aria-label={actual ? 'Cambiar grupo' : 'Nuevo grupo'} onSubmit={(e) => void enviar(e)}>
      <h2>{actual ? actual.nombre : 'Nuevo grupo de modelos'}</h2>
      <label className="campo tar-nombre">Nombre *<input value={nombre} maxLength={80} required disabled={g.ocupado} onChange={(e) => setNombre(e.target.value)} /></label>
      <fieldset className="tar-elegir" disabled={g.ocupado || !activo}>
        <legend>Modelos que comparten precio</legend>
        {tarifa.modelos.map((m) => {
          const otro = m.tarifa_grupo_id != null && m.tarifa_grupo_id !== actual?.id
          return <label key={m.id} className="filtro-casilla"><input type="checkbox" checked={elegidos.has(m.id)} disabled={otro} onChange={(e) => { const s = new Set(elegidos); if (e.target.checked) s.add(m.id); else s.delete(m.id); setElegidos(s) }} />
            <span>{m.nombre}{otro && <span className="suave pequeno"> · en {nombreGrupo.get(m.tarifa_grupo_id!) ?? 'otro grupo'}</span>}</span></label>
        })}
      </fieldset>
      {actual && <label className="filtro-casilla"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>}
      <p className="suave pequeno">Al entrar en el grupo, un modelo deja de usar los precios suyos que tuviera. Al salir, vuelve a usarlos.</p>
      {actual?.activo && !activo && <p className="aviso-linea" role="status">Al guardar, sus modelos salen del grupo y vuelven a sus propios precios.</p>}
      {g.error && <p className="error" role="alert">{g.error}</p>}
      <div className="ts-botones"><button type="submit" className={actual?.activo && !activo ? claseConfirmaPeligro : undefined} disabled={g.ocupado}>{g.ocupado ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="secundario" disabled={g.ocupado} onClick={alCancelar}>Cancelar</button></div>
    </form>
  )
}

function Pactados({ cliente, perfil, admin, alGuardar }: { cliente: SupabaseClient; perfil: Perfil; admin: boolean; alGuardar: (t: string) => void }) {
  const [lista, setLista] = useState<PrecioPlan[] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [solo, setSolo] = useState(true)
  const [buscar, setBuscar] = useState('')
  const [previa, setPrevia] = useState<ReturnType<typeof leerExcelPactados> | null>(null)
  const g = useGuardar()
  const leer = useCallback(() => { let vivo = true; leerPreciosPlan(cliente).then((l) => { if (vivo) setLista(l) }).catch((e: Error) => { if (vivo) setError(e.message) }); return () => { vivo = false } }, [cliente])
  useEffect(() => leer(), [leer])
  const envolver = (x: ReactNode) => <section className="fv-tarjeta tar-precios" aria-label="Precios pactados">{x}</section>
  if (error) return envolver(<p className="error" role="alert">No se han podido leer los precios pactados: {error}</p>)
  if (!lista) return envolver(<p className="suave">Cargando…</p>)
  const filas = lista.filter((p) => (!solo || p.pactado_centimos != null || p.pactado_nota != null) && normalizarNombre(`${p.plan_id} ${p.cliente ?? ''} ${p.centro ?? ''} ${p.modelo}`).includes(normalizarNombre(buscar)))
  async function guardar() {
    const datos = previa!.cambios.map((c) => c.cambio)
    if (await g.guardar(datos, (k) => guardarPactados(cliente, perfil.id, k, datos), datos.length)) alGuardar(`${cuantos(datos.length, 'precio pactado guardado', 'precios pactados guardados')}.`)
  }
  return envolver(
    <>
      <p className="suave">El precio pactado con un cliente manda sobre la tarifa. Uno a uno se {admin ? 'pone' : 've'} en la ficha del plan{admin ? '; muchos a la vez, con el Excel: salen todos los planes activos y sus modelos' : ''}.</p>
      <div className="tar-barra">
        <label className="campo">Buscar<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Plan, cliente o modelo" /></label>
        <label className="filtro-casilla"><input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Solo los pactados</label>
        <BotonesExcel admin={admin} exportar={() => descargarTabla('Precios_pactados', 'Precios pactados', excelPactados(lista))} alLeer={(f) => { g.setError(null); setPrevia(leerExcelPactados(lista, f)) }} />
      </div>
      {previa && (
        <section className="tar-previa" aria-label="Lo que cambia con el Excel">
          <h2>{previa.cambios.length === 0 ? 'El Excel no cambia ningún precio' : `El Excel cambia ${cuantos(previa.cambios.length, 'precio pactado', 'precios pactados')}`}</h2>
          <ErroresFichero errores={previa.errores} />
          {previa.cambios.length > 0 && <TablaCambios filas={previa.cambios.map((c) => ({ clave: `${c.plan}|${c.modelo}`, que: `${c.plan} · ${c.modelo}`, detalle: `Tarifa: ${textoPrecioTarifa(c.tarifa)}`, antes: c.antes, despues: c.cambio.precio_centimos }))} />}
          {g.error && <p className="error" role="alert">{g.error}</p>}
          <div className="ts-botones"><button type="button" disabled={g.ocupado || previa.errores.length > 0 || previa.cambios.length === 0} onClick={() => void guardar()}>{g.ocupado ? 'Guardando…' : `Guardar ${cuantos(previa.cambios.length, 'precio', 'precios')}`}</button>
            <button type="button" className="secundario" disabled={g.ocupado} onClick={() => setPrevia(null)}>Descartar</button></div>
        </section>
      )}
      {filas.length === 0 ? <p className="suave">{solo && !buscar ? 'Todavía no hay ningún precio pactado.' : 'Nada con esos filtros.'}</p> : (
        <table className="tar-tabla">
          <thead><tr><th scope="col">Plan y modelo</th><th scope="col">Equipos</th><th scope="col">Tarifa</th><th scope="col">Pactado</th></tr></thead>
          <tbody>
            {filas.slice(0, 200).map((p) => (
              <tr key={`${p.plan_id}|${p.modelo_id}`}>
                <th scope="row"><Link to={`/datos/planes/${encodeURIComponent(p.plan_id)}`}>{p.plan_id}</Link> · {p.modelo}<span className="suave pequeno tar-modelos">{[p.cliente, p.centro].filter(Boolean).join(' · ')}</span></th>
                <td data-titulo="Equipos">{p.equipos}</td><td data-titulo="Tarifa">{textoPrecioTarifa(p.tarifa_centimos)}</td>
                <td data-titulo="Pactado"><span>{p.pactado_centimos == null ? <span className="suave">no</span> : <strong>{euros(p.pactado_centimos)}</strong>}{p.pactado_nota && <span className="pequeno tar-luego">{p.pactado_nota}</span>}{p.pactado_en && <span className="suave pequeno tar-luego">{new Date(p.pactado_en).toLocaleDateString('es-ES')}{p.pactado_por && `, ${p.pactado_por}`}</span>}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {filas.length > 200 && <p className="suave">Se ven 200 de {filas.length}: busca o usa el Excel para verlos todos.</p>}
    </>)
}
