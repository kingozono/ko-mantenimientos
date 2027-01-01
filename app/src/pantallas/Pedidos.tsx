// Pedidos para el ERP (#118): preparar los pedidos de los planes elegidos en Vencimientos (líneas con
// el último precio como propuesta, editable) y lista de ficheros generados (descargar, marcar
// importado, retirar o confirmar la revisión si un trabajo cambió después). Solo funciones de la base
// de datos; sus mensajes de error se muestran tal cual.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { CargosPorRevisar } from '../componentes/CargosPorRevisar'
import { PreciosDelPlan } from '../componentes/PreciosPlan'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { hoyEnEspana } from '../lib/fechas'
import { TecnicoAlAbrir } from '../componentes/Tecnicos'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  DESCRIPCION_POR_DEFECTO, PAGINA_FICHEROS, TEXTO_ESTADO_FICHERO, aPedidos, cargarPreparacion, confirmarRevision, contenidoFichero,
  contenidoParaImportar, importeLinea, importeLineas, leerDesglose, nombreCopia, situacionTrabajo, textoCantidad, textoEuros, textoMotivo, textoPrecio,
  textoPrecioDe, totalPedido, trabajosDelFichero, type PedidoDelFichero,
  descargar, leerAfectados, leerFicheros, marcarImportado, preparar, retirar,
  type Afectado, type Fichero, type PedidoBorrador,
} from '../lib/pedidos'
import { leerPedidosPrevios, textoPedidoPrevio, type PedidoPrevio } from '../lib/pedidoParada'

const fechaCorta = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
type Borrador = { pedidos: PedidoBorrador[]; fecha: string; tecnico?: string }

// ============================================================================ preparar

export function PrepararPedidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params] = useSearchParams()
  const planes = [...new Set((params.get('planes') ?? '').split(',').map((x) => x.trim()).filter(Boolean))]
  // Una preparación sin confirmar (se perdió la respuesta) se recupera al volver: misma clave, no se
  // duplica. Mientras siga sin confirmar, el formulario queda fijo: solo se puede repetir ese envío.
  const [clave] = useState(() => new ClaveGuardado<Borrador>(`ko-mto-pedidos:${perfil.id}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  const [pedidos, setPedidos] = useState<PedidoBorrador[] | null>(pendiente?.pedidos ?? null)
  const [fecha, setFecha] = useState(pendiente?.fecha ?? hoyEnEspana())
  // #306: técnico para los trabajos que se abren (vacío = automático, según cada plan).
  const [tecnico, setTecnico] = useState(pendiente?.tecnico ?? '')
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const [carga, setCarga] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<{ nombre: string; n: number; motivo: string | null; trabajos: number[] } | null>(null)
  const clavePlanes = planes.join(',')
  // PC-S: planes cuyo trabajo abierto ya tiene un pedido generado (como «Pedido hecho» en la salida). Solo se avisa:
  // decide la persona con «Quitar este plan». null = aún sin leer; 'error' = no se pudo comprobar.
  const [otraVez, setOtraVez] = useState(0)   // volver a comprobar los pedidos previos
  const [previos, setPrevios] = useState<Map<string, PedidoPrevio> | 'error' | null>(null)
  useEffect(() => {
    if (sinConfirmar || !clavePlanes) { setPrevios(null); return }
    let vivo = true
    setPrevios(null)
    leerPedidosPrevios(cliente, clavePlanes.split(','))
      .then((m) => { if (vivo) setPrevios(m) })
      .catch(() => { if (vivo) setPrevios('error') })
    return () => { vivo = false }
  }, [cliente, clavePlanes, sinConfirmar, otraVez])
  // Auditoría G03: sin saber si ya tienen pedido no se genera (la base no avisa de un mantenimiento cerrado hace poco).
  const sinComprobar = !sinConfirmar && !(previos instanceof Map)
  const previoDe = (plan: string) => (previos instanceof Map ? previos.get(plan) ?? null : null)
  const conPedido = pedidos && previos instanceof Map ? pedidos.filter((p) => previos.has(p.plan_id)).length : 0

  // 30/12: con el mantenimiento ya cerrado la base sí dejaría repetir (abriría otro): no basta con avisar, hay que decirlo.
  const repetidos = pedidos && previos instanceof Map ? pedidos.filter((p) => previos.get(p.plan_id)?.cerrado).length : 0
  const [repetir, setRepetir] = useState(false)

  const leer = useCallback(() => {
    let vivo = true
    setCarga(null)
    cargarPreparacion(cliente, clavePlanes ? clavePlanes.split(',') : [])
      .then((p) => { if (vivo) setPedidos(p) })
      .catch((e: Error) => { if (vivo) setCarga(e.message) })
    return () => { vivo = false }
  }, [cliente, clavePlanes])
  useEffect(() => { if (!sinConfirmar) return leer() }, [leer, sinConfirmar])

  const cambiar = (i: number, f: (p: PedidoBorrador) => PedidoBorrador) =>
    setPedidos((ps) => ps && ps.map((p, j) => (j === i ? f(p) : p)))
  const cambiarLinea = (i: number, k: number, campo: 'referencia' | 'descripcion' | 'cantidad' | 'precio', v: string) =>
    cambiar(i, (p) => ({ ...p, lineas: p.lineas.map((l, m) => (m === k
      ? { ...l, [campo]: v, ...(campo === 'precio' || campo === 'referencia' ? { precioDe: null, aviso: null } : {}) } : l)) }))

  async function generar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    if (!pedidos) return
    if (sinComprobar) { setError('Aún no se sabe si estos planes ya tienen pedido: espera a que termine la comprobación o repítela.'); return }
    if (repetidos > 0 && !repetir && !sinConfirmar) { setError('Hay planes con el pedido ya hecho en un mantenimiento cerrado hace poco: quítalos o marca que quieres pedirlos otra vez.'); return }
    const r1 = aPedidos(pedidos)
    if ('error' in r1) { setError(r1.error); return }
    const r0 = tecnico ? { pedidos: r1.pedidos.map((p) => ({ ...p, tecnico_id: tecnico })) } : r1
    if (!fecha) { setError('Falta la fecha del pedido.'); return }
    let k: string
    try {
      k = clave.para(JSON.stringify([r0.pedidos, fecha]), { pedidos, fecha, ...(tecnico ? { tecnico } : {}) })
    } catch (e) {
      if (e instanceof GuardadoPendiente) { setSinConfirmar(true); setError(e.message); return }
      throw e
    }
    setOcupado(true)
    const r = await preparar(cliente, perfil.id, k, r0.pedidos, fecha)
    setOcupado(false)
    const fila = Array.isArray(r.data) ? r.data[0] as { fichero_id: number; nombre_fichero: string; contenido: unknown } | undefined : undefined
    if (!r.error && fila) {
      clave.olvidar()
      setSinConfirmar(false)
      // Un reintento devuelve los bytes guardados aunque, entretanto, el fichero se haya importado,
      // retirado o afectado: antes de descargarlo para importar se comprueba que sigue vigente.
      let motivo: string | null = null
      try {
        const v = await contenidoParaImportar(cliente, fila.fichero_id)
        if ('bytes' in v) descargar(fila.nombre_fichero, v.bytes)
        else motivo = v.motivo
      } catch (e) {
        motivo = `No se ha podido comprobar si sigue vigente (${(e as Error).message}). Descárgalo desde la lista.`
      }
      const trabajos = await trabajosDelFichero(cliente, fila.fichero_id).catch(() => [])
      setHecho({ nombre: fila.nombre_fichero, n: pedidos.length, motivo, trabajos })
      return
    }
    if (r.error && esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
    setError(r.error ? textoError(r) : 'La base de datos no ha devuelto el fichero.')
  }

  if (hecho) {
    return (
      <section className="pedidos">
        <TituloSeccion etiqueta="Pedidos para el ERP" titulo="Fichero generado" />
        <p className="aviso-linea" role="status">
          {hecho.n === 1 ? 'Se ha abierto 1 trabajo' : `Se han abierto ${hecho.n} trabajos`} y se ha generado {hecho.nombre}.
          {hecho.motivo ? '' : ' Si no se ha descargado, descárgalo desde la lista.'}
        </p>
        {hecho.motivo && <p className="error" role="alert">No se ha descargado para importar: {hecho.motivo}</p>}
        {hecho.trabajos.length > 0 && <DesgloseFichero cliente={cliente} trabajoIds={hecho.trabajos} desplegado />}
        <p><Link className="boton" to="/pedidos">Ver ficheros de pedidos</Link> <Link className="boton secundario" to="/vencimientos">Volver a vencimientos</Link></p>
      </section>
    )
  }

  return (
    <section className="pedidos">
      <p className="suave pequeno"><Link to="/vencimientos">← Vencimientos</Link></p>
      <TituloSeccion etiqueta="Pedidos para el ERP" titulo="Preparar pedidos"
        sub="Un pedido por plan: se abre su trabajo y se genera el fichero para importar en el ERP. El precio propuesto es neto: el pactado con el cliente; si no hay, el de la tarifa SAT; y si no, el último cobrado (con su descuento ya hecho). Debajo de cada precio dice de dónde sale y se puede cambiar." />
      {sinConfirmar && (
        <p className="aviso-linea" role="status">
          Hay una preparación sin confirmar (no llegó la respuesta). Los datos quedan fijos hasta saber si se hizo:
          pulsa «Comprobar y generar». Si ya se hizo, no se repetirá y se descargará el mismo fichero.
        </p>
      )}
      {carga && <p className="error" role="alert">No se han podido leer los planes: {carga}</p>}
      {!carga && pedidos === null && <p className="suave">Cargando los planes y sus últimos precios…</p>}
      {pedidos && pedidos.length === 0 && (
        <p>No hay planes elegidos. Elígelos en <Link to="/vencimientos">Vencimientos</Link> con su casilla.</p>
      )}
      {pedidos && pedidos.length > 0 && (
        <form onSubmit={(ev) => void generar(ev)} aria-label="Preparar pedidos">
          <fieldset className="sin-marco" disabled={sinConfirmar || ocupado}>
          {previos === 'error' && (
            <p className="aviso-linea" role="alert">No se ha podido comprobar si algún plan ya tiene pedido, y sin saberlo no se genera.{' '}
              <button type="button" className="secundario" onClick={() => { setError(null); setOtraVez((n) => n + 1) }}>Volver a comprobar</button></p>
          )}
          {conPedido > 0 && (
            <div className="aviso-pedido-previo" role="status">
              <p><strong>{conPedido === 1 ? '1 plan ya tiene pedido' : `${conPedido} planes ya tienen pedido`}</strong> (marcados en ámbar). Si los generas otra vez, el pedido se duplica en el ERP.</p>
              <button type="button" className="secundario" onClick={() => setPedidos((ps) => ps && ps.filter((p) => !previoDe(p.plan_id)))}>Quitar los que ya tienen pedido</button>
              {repetidos > 0 && <label className="repetir-pedido"><input type="checkbox" checked={repetir} onChange={(e) => setRepetir(e.target.checked)} /> Quiero abrir otro mantenimiento y pedirlos otra vez</label>}
            </div>
          )}
          <label className="campo fecha-pedido">Fecha del pedido
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </label>
          {pedidos.map((p, i) => (
            <fieldset key={p.plan_id} className={`bloque pedido${previoDe(p.plan_id) ? ' ya-pedido' : ''}`} aria-label={`Pedido ${p.plan_id}`}>
              <legend><span className="mono">{p.plan_id}</span> · {p.titulo || '—'}</legend>
              {previoDe(p.plan_id) && <p className="aviso-ya-pedido">{textoPedidoPrevio(previoDe(p.plan_id)!)}</p>}
              <p className="suave pequeno">
                {p.equipos != null ? `${p.equipos} ${p.equipos === 1 ? 'equipo previsto' : 'equipos previstos'}. ` : 'Sin cantidad prevista. '}
                {p.propuesta === 'PLAN' ? 'Artículos y cantidades del último pedido del plan; debajo de cada precio, de dónde sale. Revísalos.'
                  : p.propuesta === 'CLIENTE' ? 'El plan nunca tuvo pedido: artículos que ha pedido el cliente. Pon la cantidad y quita las líneas que no van.'
                  : 'Sin pedidos anteriores del cliente: pon la referencia y revisa la cantidad y el precio.'}
              </p>
              <PreciosDelPlan cliente={cliente} planId={p.plan_id} />
              <div className="referencias-pedido">
                {/* #316 (opción A): S/Referencia = ID del plan (decisión del 01/12/2026); se ve, pero no se cambia. */}
                <label className="campo su-referencia">Su referencia
                  <input value={p.plan_id} readOnly aria-readonly="true" title="Va siempre el ID del plan" />
                </label>
                <label className="campo su-pedido">Su pedido (opcional)
                  <input value={p.su_pedido} placeholder={`SAT ${fecha.slice(0, 4)}`} onChange={(e) => cambiar(i, (x) => ({ ...x, su_pedido: e.target.value }))} />
                </label>
              </div>
              <table className="lineas-pedido">
                <thead><tr><th>Referencia</th><th>Descripción</th><th className="num">Cantidad</th><th className="num">Precio neto unitario (€)</th><th className="num">Importe</th><th><span className="solo-lector">Quitar</span></th></tr></thead>
                <tbody>
                  {p.lineas.map((l, k) => (
                    <tr key={k}>
                      <td><label><span className="etiqueta-movil" aria-hidden="true">Referencia</span><input aria-label={`Referencia, línea ${k + 1}`} value={l.referencia} onChange={(e) => cambiarLinea(i, k, 'referencia', e.target.value)} /></label></td>
                      <td><label><span className="etiqueta-movil" aria-hidden="true">Descripción</span><input aria-label={`Descripción, línea ${k + 1}`} value={l.descripcion} onChange={(e) => cambiarLinea(i, k, 'descripcion', e.target.value)} /></label></td>
                      <td className="num"><label><span className="etiqueta-movil" aria-hidden="true">Cantidad</span><input aria-label={`Cantidad, línea ${k + 1}`} inputMode="decimal" value={l.cantidad} onChange={(e) => cambiarLinea(i, k, 'cantidad', e.target.value)} /></label></td>
                      <td className="num"><label><span className="etiqueta-movil" aria-hidden="true">Precio neto unitario (€)</span><input aria-label={`Precio neto unitario, línea ${k + 1}`} inputMode="decimal" value={l.precio} onChange={(e) => cambiarLinea(i, k, 'precio', e.target.value)} /></label>
                        {l.precioDe && <span className="precio-de">{textoPrecioDe(l.precioDe, fechaCorta)}</span>}
                        {l.aviso && <span className="precio-de precio-aviso" role="note">{l.aviso}</span>}
                      </td>
                      <ImporteLinea l={l} />
                      <td>
                        <button type="button" className="quitar-linea" disabled={p.lineas.length === 1}
                          aria-label={`Quitar la línea ${k + 1}`} title="Quitar esta línea"
                          onClick={() => cambiar(i, (x) => ({ ...x, lineas: x.lineas.filter((_, m) => m !== k) }))}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="botones">
                <button type="button" className="secundario"
                  onClick={() => cambiar(i, (x) => ({ ...x, lineas: [...x.lineas, { referencia: '', descripcion: DESCRIPCION_POR_DEFECTO, cantidad: '1', precio: '' }] }))}>
                  Añadir línea
                </button>
                <button type="button" className="secundario" onClick={() => setPedidos((ps) => ps && ps.filter((_, j) => j !== i))}>Quitar este plan</button>
                <TotalPedido lineas={p.lineas} />
              </div>
            </fieldset>
          ))}
          </fieldset>
          <TecnicoAlAbrir cliente={cliente} planId={pedidos.length === 1 ? pedidos[0].plan_id : null} valor={tecnico} cambiar={setTecnico}
            deshabilitado={sinConfirmar || ocupado} />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="botones">
            {pedidos.length > 1 && <TotalPedido etiqueta={`Total de los ${pedidos.length} pedidos`} lineas={pedidos.flatMap((p) => p.lineas)} />}
            <button type="submit" disabled={ocupado || sinComprobar}>
              {ocupado ? 'Generando…' : previos === null && sinComprobar ? 'Comprobando si ya tienen pedido…' : sinConfirmar ? 'Comprobar y generar' : `Abrir trabajos y generar TXT (${pedidos.length})`}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

/** Cantidad × precio de una línea; «—» mientras falte alguno. */
export function ImporteLinea({ l }: { l: { cantidad: string; precio: string } }) {
  const c = importeLinea(l)
  return <td className="num importe-linea"><span className="etiqueta-movil" aria-hidden="true">Importe</span><span>{c == null ? '—' : textoEuros(c)}</span></td>
}

/** Importe total del pedido, a la derecha de «Añadir línea» y «Quitar este plan», bajo la columna del precio. */
export function TotalPedido({ lineas, etiqueta = 'Importe total' }: { lineas: { cantidad: string; precio: string }[]; etiqueta?: string }) {
  const { centimos, incompletas } = totalPedido(lineas)
  return (
    <p className="total-pedido" aria-live="polite">
      <span className="total-pedido-etiqueta">{etiqueta}</span>{' '}
      <strong className="total-pedido-cifra">{textoEuros(centimos)}</strong>
      {incompletas > 0 && (
        <span className="total-pedido-falta">
          {incompletas === 1 ? 'Falta 1 línea por completar' : `Faltan ${incompletas} líneas por completar`} (cantidad o precio)
        </span>
      )}
    </p>
  )
}

// ============================================================================ ficheros

const TONO_TRABAJO: Record<PedidoDelFichero['estado'], TonoInsignia> = { ABIERTO: 'aviso', CERRADO: 'ok', ANULADO: 'neutra' }

/** Desglose de un fichero: cada pedido con su plan, «Su pedido», líneas, importe y en qué está su trabajo. */
function DesgloseFichero({ cliente, trabajoIds, desplegado = false }: { cliente: SupabaseClient; trabajoIds: number[]; desplegado?: boolean }) {
  const [abierto, setAbierto] = useState(desplegado)
  const [datos, setDatos] = useState<PedidoDelFichero[] | { error: string } | null>(null)
  const n = trabajoIds.length
  const clave = trabajoIds.join(',')
  useEffect(() => {
    if (!abierto) return
    let vivo = true
    setDatos(null)
    leerDesglose(cliente, clave.split(',').map(Number))
      .then((d) => { if (vivo) setDatos(d) })
      .catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [abierto, cliente, clave])

  return (
    <div className="desglose-fichero">
      <button type="button" className="enlace-boton" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
        {abierto ? 'Ocultar el desglose' : n === 1 ? 'Ver el pedido y su situación' : `Ver los ${n} pedidos y su situación`}
      </button>
      {abierto && datos === null && <p className="suave pequeno">Cargando…</p>}
      {abierto && datos && 'error' in datos && <p className="error pequeno" role="alert">No se ha podido leer el desglose: {datos.error}</p>}
      {abierto && Array.isArray(datos) && (
        <ul className="pedidos-del-fichero">
          {datos.map((p) => (
            <li key={p.trabajo_id} aria-label={`Pedido ${p.plan_id}`}>
              <div className="fichero-cabeza">
                <Link className="mono" to={`/planes/${p.plan_id}`}>{p.plan_id}</Link>
                <span>{p.titulo || '—'}</span>
                <Insignia tono={TONO_TRABAJO[p.estado]}>{situacionTrabajo(p)}</Insignia>
                {p.lineas.length > 0 && <span className="pedido-importe"><span className="solo-lector">Importe total </span>{textoEuros(importeLineas(p.lineas))}</span>}
              </div>
              <div className="suave pequeno">
                Su pedido: {p.su_pedido || 'SAT'} · trabajo abierto el {fechaCorta(p.abierto_en)}
                {p.cerrado_en ? ` · cerrado el ${fechaCorta(p.cerrado_en)}` : ''}
              </div>
              {p.lineas.length > 0 ? (
                <table className="lineas-guardadas">
                  <thead className="solo-lector"><tr><th>Referencia</th><th>Descripción</th><th className="num">Cantidad</th><th className="num">Precio neto unitario</th><th className="num">Importe</th></tr></thead>
                  <tbody>
                    {p.lineas.map((l, k) => (
                      <tr key={k}>
                        <td className="mono">{l.referencia}</td><td>{l.descripcion}</td>
                        <td className="num">{textoCantidad(l.cantidad_centesimas)}</td>
                        <td className="num">{textoPrecio(l.pvp_centimos)} €</td>
                        <td className="num">{textoEuros(Math.round((l.cantidad_centesimas * l.pvp_centimos) / 100))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="suave pequeno">Sin líneas guardadas.</p>}
            </li>
          ))}
          {datos.length > 1 && (
            <li className="total-fichero">
              Total del fichero: <strong>{textoEuros(datos.filter((p) => p.estado !== 'ANULADO').reduce((s, p) => s + importeLineas(p.lineas), 0))}</strong>
              {datos.some((p) => p.estado === 'ANULADO') && <span className="suave pequeno"> (sin los trabajos anulados)</span>}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

const TONO_FICHERO: Record<Fichero['estado'], TonoInsignia> = { GENERADO: 'aviso', IMPORTADO_LIDER: 'ok', ANULADO: 'neutra' }

export function Pedidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [datos, setDatos] = useState<{ ficheros: Fichero[]; afectados: Afectado[]; hayMas: boolean } | { error: string } | null>(null)
  // Los pendientes y los afectados salen siempre; de los demás, los más recientes (y «ver más»).
  const [limite, setLimite] = useState(PAGINA_FICHEROS)
  const leer = useCallback(() => {
    let vivo = true
    leerAfectados(cliente)
      .then(async (afectados) => {
        const { ficheros, hayMas } = await leerFicheros(cliente, [...new Set(afectados.map((a) => a.fichero_id))], limite)
        if (vivo) setDatos({ ficheros, afectados, hayMas })
      })
      .catch((e: Error) => { if (vivo) setDatos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, limite])
  useEffect(() => leer(), [leer])

  const lista = datos && 'ficheros' in datos ? datos : null
  // Si al descargar resulta que otra sesión lo retiró o importó, el fichero cambia de apartado: el porqué se dice arriba.
  const [noDescargado, setNoDescargado] = useState<{ id: number; motivo: string } | null>(null)
  const movido = noDescargado && lista?.ficheros.find((f) => f.id === noDescargado.id && f.estado !== 'GENERADO')
  const cambiosDe = (f: Fichero) => lista?.afectados.filter((a) => a.fichero_id === f.id) ?? []
  const pendientes = lista?.ficheros.filter((f) => f.estado === 'GENERADO') ?? []
  const porRevisar = lista?.ficheros.filter((f) => f.estado !== 'GENERADO' && cambiosDe(f).length > 0) ?? []
  const resto = lista?.ficheros.filter((f) => f.estado !== 'GENERADO' && cambiosDe(f).length === 0) ?? []
  // Las cifras, solo de lo que de verdad se puede importar (un fichero sustituido o con avisos no se importa).
  const importables = pendientes.filter((f) => f.importable)
  const nPedidos = importables.reduce((s, f) => s + (f.trabajo_ids?.length ?? 0), 0)
  const conImporte = importables.every((f) => f.importe != null)
  const bloque = (titulo: string, etiqueta: string, ficheros: Fichero[], nota?: string) => ficheros.length > 0 && (
    <section className="ficheros-bloque" aria-label={etiqueta}>
      <h2>{titulo} <span className="suave">{ficheros.length}</span></h2>
      {nota && <p className="suave pequeno">{nota}</p>}
      <ul className="lista-ficheros">
        {ficheros.map((f) => <FicheroItem key={f.id} f={f} cliente={cliente} perfil={perfil} alCambiar={(motivo) => { setNoDescargado(motivo ? { id: f.id, motivo } : null); leer() }} cambios={cambiosDe(f)} />)}
      </ul>
    </section>
  )

  return (
    <section className="pedidos fv pf">
      <header className="fv-cabecera">
        <div className="fv-cabecera-arriba">
          <div>
            <p className="fv-etiqueta">Facturar</p>
            <div className="fv-titulo"><h1>Ficheros de pedidos</h1></div>
            <p className="fv-secundaria">Se importan a mano en el ERP. Marca cada fichero como importado cuando lo hayas hecho.</p>
          </div>
          <div className="pf-acciones">
            <Link className="boton secundario" to="/pedidos/borradores">Borradores de trabajos</Link>
            <Link className="boton secundario" to="/vencimientos">Preparar desde Planes SAT</Link>
          </div>
        </div>
        {lista && (
          <dl className="pf-cifras" aria-label="Resumen de pedidos">
            <div><dt>Importe por importar</dt><dd>{conImporte ? textoEuros(importables.reduce((s, f) => s + (f.importe ?? 0), 0)) : '—'}</dd></div>
            <div><dt>Pedidos por importar</dt><dd>{nPedidos}</dd></div>
            <div className={porRevisar.length > 0 ? 'pf-alerta' : undefined}><dt>Por revisar en el ERP</dt><dd>{porRevisar.length}</dd></div>
          </dl>
        )}
      </header>
      {movido && noDescargado && <p className="error" role="alert">No se ha descargado {movido.nombre_fichero}: {noDescargado.motivo}</p>}
      <CargosPorRevisar cliente={cliente} usuarioId={perfil.id} />
      {datos === null ? <p className="suave">Cargando…</p>
        : 'error' in datos ? <p className="error" role="alert">No se han podido leer los ficheros: {datos.error}</p>
        : (
          <>
            {datos.ficheros.length === 0 && <p>Aún no hay ficheros de pedidos.</p>}
            {bloque('Pendientes de importar', 'Pendientes de importar', pendientes)}
            {bloque('Por revisar en el ERP', 'Pedidos afectados', porRevisar, 'Cambiaron después de importarlos. Corrige el pedido en el ERP y confirma la revisión.')}
            {bloque('Importados y retirados', 'Importados y retirados', resto)}
            {datos.hayMas && (
              <p><button className="secundario" onClick={() => setLimite((n) => n + PAGINA_FICHEROS)}>Ver ficheros más antiguos</button></p>
            )}
          </>
        )}
    </section>
  )
}

function FicheroItem({ f, cliente, perfil, alCambiar, cambios }: {
  f: Fichero; cliente: SupabaseClient; perfil: Perfil; alCambiar: (motivo?: string) => void; cambios: Afectado[]
}) {
  const afectado = cambios[0] ?? null
  const admin = perfil.rol === 'administracion'
  const [modo, setModo] = useState<'retirar' | 'revisar' | null>(null)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const claves = useRef({ importado: new ClaveGuardado(), retirar: new ClaveGuardado(), revisar: new ClaveGuardado() })

  async function hacer(cual: 'importado' | 'retirar' | 'revisar', huella: unknown[], llamar: (clave: string) => ReturnType<typeof retirar>) {
    setOcupado(true)
    setError(null)
    const k = claves.current[cual]
    const r = await llamar(k.para(JSON.stringify(huella)))
    setOcupado(false)
    if (!r.error) { k.olvidar(); setModo(null); setTexto(''); alCambiar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
  }

  // Si se puede importar lo dice la base de datos (v_pedidos_ficheros_importables), no la pantalla.
  const vale = f.importable
  /** Para importar: se comprueba en la base de datos que sigue siendo válido justo antes. */
  async function bajarParaImportar() {
    setError(null)
    try {
      const r = await contenidoParaImportar(cliente, f.id)
      if ('bytes' in r) descargar(f.nombre_fichero, r.bytes)
      else { setError(r.motivo); alCambiar(r.motivo) }
    } catch (e) {
      setError((e as Error).message)
    }
  }
  /** Copia de consulta de un fichero retirado, importado o afectado: con otro nombre, no para importar. */
  async function bajarCopia() {
    setError(null)
    try {
      const b = await contenidoFichero(cliente, f.id)
      if (b) descargar(nombreCopia(f.nombre_fichero), b)
      else setError('El fichero no tiene contenido guardado.')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const n = f.trabajo_ids?.length ?? 0
  return (
    <li className="fichero" aria-label={`Fichero ${f.nombre_fichero}`}>
      <div className="fichero-arriba">
        <div>
          <div className="fichero-cabeza">
            <strong>{n === 1 ? (f.planes?.length ? `Pedido del plan ${f.planes[0]}` : '1 pedido') : `${n} pedidos`}</strong>
            <Insignia tono={TONO_FICHERO[f.estado]}>{TEXTO_ESTADO_FICHERO[f.estado]}</Insignia>
            {afectado && <Insignia tono="error">{afectado.accion}</Insignia>}
            {f.motivo === 'SUSTITUIDO' && <Insignia tono="neutra">Sustituido, no importar</Insignia>}
          </div>
          <p className="suave pequeno">
            Generado el {fechaHora(f.generado_en)}{f.importado_en ? ` · importado el ${fechaHora(f.importado_en)}` : ''} · <span className="mono">{f.nombre_fichero}</span>
          </p>
        </div>
        {f.importe != null && <p className="fichero-importe"><span className="solo-lector">Importe </span>{textoEuros(f.importe)}</p>}
      </div>
      {cambios.length > 0 && (
        <ul className="fichero-cambios" aria-label="Qué ha cambiado">
          {cambios.map((a) => (
            <li key={`${a.trabajo_id}:${a.cambio}`}>
              Trabajo {a.trabajo_id} (<Link className="mono" to={`/planes/${a.plan_id}`}>{a.plan_id}</Link>): {a.cambio.toLowerCase()}{a.motivo ? ` (${a.motivo})` : ''}
            </li>
          ))}
        </ul>
      )}
      {f.estado === 'GENERADO' && afectado && (
        <p className="error pequeno">No importes este fichero: {afectado.accion.toLowerCase()}.</p>
      )}
      {f.motivo === 'SUSTITUIDO' && (
        <p className="error pequeno">Sustituido por {f.sustituido_por}: no lo importes (importa el nuevo).</p>
      )}
      {f.estado === 'GENERADO' && f.motivo === 'CON_AVISOS' && !afectado && (
        <p className="error pequeno">{textoMotivo(f)}</p>
      )}
      {modo === null && (
        <div className="botones">
          {vale
            ? <button className="secundario" onClick={() => void bajarParaImportar()}>Descargar para importar</button>
            : <button className="secundario" onClick={() => void bajarCopia()}>Descargar copia (no importar)</button>}
          {admin && f.estado === 'GENERADO' && (
            <button disabled={ocupado} onClick={() => void hacer('importado', [f.id], (c) => marcarImportado(cliente, perfil.id, c, f.id))}>
              Marcar importado en el ERP
            </button>
          )}
          {admin && f.estado === 'GENERADO' && <button className="secundario" disabled={ocupado} onClick={() => setModo('retirar')}>Retirar</button>}
          {admin && f.estado === 'IMPORTADO_LIDER' && afectado && (
            <button className="secundario" disabled={ocupado} onClick={() => setModo('revisar')}>Confirmar revisión en el ERP</button>
          )}
        </div>
      )}
      {modo !== null && (
        <form aria-label={modo === 'retirar' ? 'Retirar fichero' : 'Confirmar revisión'} className="form-fichero"
          onSubmit={(ev) => {
            ev.preventDefault()
            const t = texto.trim()
            if (!t) return
            if (modo === 'retirar') void hacer('retirar', [f.id, t], (c) => retirar(cliente, perfil.id, c, f.id, t))
            else void hacer('revisar', [f.id, t], (c) => confirmarRevision(cliente, perfil.id, c, f.id, t))
          }}>
          <label className="campo">{modo === 'retirar' ? 'Motivo (obligatorio)' : 'Qué se hizo en el ERP (obligatorio)'}
            <input value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado || !texto.trim()}>{modo === 'retirar' ? 'Retirar' : 'Confirmar'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => { setModo(null); setTexto('') }}>Cancelar</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {n > 0 && <DesgloseFichero cliente={cliente} trabajoIds={f.trabajo_ids} desplegado={vale} />}
    </li>
  )
}

/** Barra de Vencimientos: con los planes elegidos, preparar una salida o sus pedidos. */
export function BotonPrepararPedidos({ planes, alLimpiar, otras }: { planes: string[]; alLimpiar: () => void; otras?: ReactNode }) {
  const navegar = useNavigate()
  if (planes.length === 0) return null
  return (
    <div className="barra-pedidos" role="region" aria-label="Planes elegidos">
      <span>{planes.length === 1 ? '1 plan elegido' : `${planes.length} planes elegidos`}</span>
      <button onClick={() => navegar(`/salidas/nueva?planes=${encodeURIComponent(planes.join(','))}`)}>
        Preparar salida ({planes.length})
      </button>
      <button onClick={() => navegar(`/pedidos/preparar?planes=${encodeURIComponent(planes.join(','))}`)}>
        Preparar pedidos ({planes.length})
      </button>
      {otras}
      <button className="secundario" onClick={alLimpiar}>Quitar la selección</button>
    </div>
  )
}
