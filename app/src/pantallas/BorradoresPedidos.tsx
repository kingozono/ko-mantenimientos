// Borradores de pedidos (#162, pulido en #165): el técnico prepara referencias y cantidades de sus
// trabajos abiertos (asignados a él o sin asignar); oficina y administración ponen el precio y
// generan el pedido y el TXT. La base de datos impone el contrato (fn_pedido_borrador_*).
// #251: para el técnico se llama «Materiales y cargos» y cada trabajo muestra el estado real de su
// borrador (fn_pedido_borradores_estado): sin borrador guardado, guardado o pedido generado.
// Un borrador no es un presupuesto ni una factura. Repositorio público: sin datos.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { Insignia } from '../componentes/ui/Piezas'
import { hoyEnEspana } from '../lib/fechas'
import { rpcComoUsuario } from '../lib/cola/envio'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { DESCRIPCION_POR_DEFECTO, aCentesimas, aCentimos, textoCantidad, textoPrecio } from '../lib/pedidos'
import { PreciosDelPlan } from '../componentes/PreciosPlan'
import { ImporteLinea, TotalPedido } from './Pedidos'

type Centro = { nombre: string | null; poblacion: string | null; clientes: { nombre: string } | null }
type TrabajoLista = { id: number; plan_id: string; tipo: string | null; planes: { centros: Centro | null } | null }
type LineaBD = { referencia: string; descripcion: string; cantidad_centesimas: number; pvp_centimos: number | null }
type BorradorBD = { plan_id: string; revision: number; bloqueado: boolean; lineas: LineaBD[] }
type Linea = { referencia: string; descripcion: string; cantidad: string; precio: string }
const lineaNueva = (): Linea => ({ referencia: '', descripcion: DESCRIPCION_POR_DEFECTO, cantidad: '1', precio: '' })
const CAMBIADO = 'El borrador ha cambiado'

/** Textos del técnico (#251): prepara conceptos para que administración los revise. */
export const TITULO_TECNICO = 'Materiales y cargos'
export const SUB_TECNICO = 'Prepara referencias y cantidades para revisión de administración; no estás generando un pedido ni una factura.'

export type EstadoBorrador = 'SIN_BORRADOR' | 'GUARDADO' | 'GENERADO'
type FilaEstado = { trabajo_id: number; revision: number; bloqueado: boolean }
export const TEXTO_ESTADO: Record<EstadoBorrador, string> = {
  SIN_BORRADOR: 'Sin borrador guardado', GUARDADO: 'Borrador guardado', GENERADO: 'Pedido generado',
}
const TONO_ESTADO = { SIN_BORRADOR: 'neutra', GUARDADO: 'aviso', GENERADO: 'ok' } as const
const FILTROS: { valor: EstadoBorrador | null; texto: string }[] = [
  { valor: null, texto: 'Todos' }, { valor: 'GUARDADO', texto: 'Con borrador guardado' },
  { valor: 'SIN_BORRADOR', texto: 'Sin borrador' }, { valor: 'GENERADO', texto: 'Pedido generado' },
]

/** Estado del borrador según la base de datos. En un fichero vigente manda «Pedido generado». */
export function estadoBorrador(f: { revision: number; bloqueado: boolean }): EstadoBorrador {
  if (f.bloqueado) return 'GENERADO'
  return f.revision > 0 ? 'GUARDADO' : 'SIN_BORRADOR'
}

/** Lee los estados de una vez. Si la base de datos no los da (p. ej. sin la migración), null: no se infiere nada. */
async function leerEstados(cliente: SupabaseClient): Promise<Map<number, EstadoBorrador> | null> {
  const { data, error } = await cliente.rpc('fn_pedido_borradores_estado')
  if (error || !Array.isArray(data)) return null
  return new Map((data as FilaEstado[]).map((f) => [Number(f.trabajo_id), estadoBorrador(f)]))
}

/** «Cliente · centro, población» del trabajo, o '' si la base de datos no lo da. */
export function textoCentro(c: Centro | null | undefined): string {
  if (!c) return ''
  const centro = [c.nombre, c.poblacion].filter(Boolean).join(', ')
  return [c.clientes?.nombre, centro].filter(Boolean).join(' · ')
}

export function BorradoresPedidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const { trabajoId } = useParams()
  if (trabajoId) return <BorradorTrabajo key={trabajoId} cliente={cliente} perfil={perfil} id={Number(trabajoId)} />
  return <ListaBorradores cliente={cliente} perfil={perfil} />
}

function ListaBorradores({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const tecnico = perfil.rol === 'tecnico'
  const [params] = useSearchParams()
  const [trabajos, setTrabajos] = useState<TrabajoLista[] | null>(null)
  const [estados, setEstados] = useState<Map<number, EstadoBorrador> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let vivo = true
    // Al técnico la base de datos (RLS de trabajos) solo le da los suyos y los que no tienen técnico.
    void cliente.from('trabajos')
      .select('id, plan_id, tipo, planes(centros(nombre, poblacion, clientes(nombre)))')
      .eq('estado', 'ABIERTO').order('plan_id').then(({ data, error: fallo }) => {
      if (!vivo) return
      if (fallo) setError(fallo.message)
      else setTrabajos((data ?? []) as unknown as TrabajoLista[])
    })
    // El estado del borrador va aparte y en una sola lectura: si falla, la lista se ve igual, sin estado.
    void leerEstados(cliente).then((m) => { if (vivo) setEstados(m) })
    return () => { vivo = false }
  }, [cliente])

  const filtro = FILTROS.find((x) => x.valor === params.get('estado'))?.valor ?? null
  const estadoDe = (t: TrabajoLista) => estados?.get(t.id)
  const visibles = trabajos && estados && filtro ? trabajos.filter((t) => estadoDe(t) === filtro) : trabajos
  const cuenta = (v: EstadoBorrador | null) => (trabajos ?? []).filter((t) => v === null || estadoDe(t) === v).length

  return (
    <section className="pedidos borradores">
      {tecnico
        ? <TituloSeccion etiqueta="Para revisión de administración" titulo={TITULO_TECNICO} sub={SUB_TECNICO} />
        : <CabeceraPantalla volver={<Link to="/pedidos">← Ficheros de pedidos</Link>} titulo="Borradores de pedidos"
            sub="Trabajos abiertos: revisa las líneas, pon el precio y genera el pedido y el TXT. Un borrador no es un presupuesto." />}
      {tecnico && <p className="suave pequeno">Tus trabajos abiertos y los que no tienen técnico. El precio lo pone la oficina.</p>}
      {trabajos && trabajos.length > 0 && estados && (
        <nav className="pestanas" aria-label="Estado del borrador">
          {FILTROS.map((x) => (
            <Link key={x.texto} to={x.valor ? `/pedidos/borradores?estado=${x.valor}` : '/pedidos/borradores'} replace
              aria-current={filtro === x.valor ? 'page' : undefined}>{x.texto} ({cuenta(x.valor)})</Link>
          ))}
        </nav>
      )}
      {error ? <p className="error" role="alert">No se han podido leer los trabajos: {error}</p>
        : trabajos === null || visibles === null ? <p className="suave">Cargando…</p>
        : trabajos.length === 0 ? <p>No hay trabajos abiertos a tu alcance.</p>
        : visibles.length === 0 ? <p>No hay trabajos con ese estado.</p>
        : (
          <ul className="lista-borradores">
            {visibles.map((t) => {
              const donde = textoCentro(t.planes?.centros)
              const estado = estadoDe(t)
              return (
                <li key={t.id}>
                  <Link to={`/pedidos/borradores/${t.id}`}>
                    <span className="mono">{t.plan_id}</span>
                    {donde && <span> · {donde}</span>}
                  </Link>
                  <span className="suave pequeno">Trabajo {t.id}{t.tipo ? ` · ${t.tipo.toLowerCase()}` : ''}</span>
                  {estado && <Insignia tono={TONO_ESTADO[estado]}>{TEXTO_ESTADO[estado]}</Insignia>}
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
}

function BorradorTrabajo({ cliente, perfil, id }: { cliente: SupabaseClient; perfil: Perfil; id: number }) {
  const tecnico = perfil.rol === 'tecnico'
  const [recarga, setRecarga] = useState(0)
  const [borrador, setBorrador] = useState<BorradorBD>()
  const [lineas, setLineas] = useState<Linea[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [cambios, setCambios] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [fecha, setFecha] = useState(hoyEnEspana)
  // Guardar cambia el borrador (la revisión va en la huella); generar crea un fichero: bloquea.
  const claves = useRef({ guardar: new ClaveGuardado(), generar: new ClaveGuardado(undefined, { bloquear: true }) })

  useEffect(() => {
    let vivo = true
    void cliente.rpc('fn_pedido_borrador_abrir', { p_trabajo_id: id }).then(({ data, error: fallo }) => {
      if (!vivo) return
      if (fallo) { setError(fallo.message); return }
      const datos = data as BorradorBD
      setBorrador(datos)
      setCambios(false)
      setError('')
      setLineas(datos.lineas.length ? datos.lineas.map((l) => ({
        referencia: l.referencia, descripcion: l.descripcion ?? '', cantidad: textoCantidad(l.cantidad_centesimas),
        precio: l.pvp_centimos == null ? '' : textoPrecio(l.pvp_centimos),
      })) : [lineaNueva()])
    })
    return () => { vivo = false }
  }, [cliente, id, recarga])

  function editar(siguientes: Linea[]) {
    setCambios(true)
    setAviso('')
    setLineas(siguientes)
  }
  const cambiarLinea = (i: number, campo: keyof Linea, valor: string) =>
    editar(lineas.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)))

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (!borrador || ocupado) return
    const filas = lineas.map((l) => ({ referencia: l.referencia.trim(), descripcion: l.descripcion.trim(),
      cantidad_centesimas: aCentesimas(l.cantidad), pvp_centimos: tecnico ? null : aCentimos(l.precio) }))
    if (filas.some((l, i) => !l.referencia || l.cantidad_centesimas == null || l.cantidad_centesimas <= 0
      || (!tecnico && lineas[i].precio.trim() !== '' && l.pvp_centimos == null))) {
      setError('Cada línea necesita referencia y una cantidad mayor que 0; el precio, si lo pones, en euros (por ejemplo 12,50).')
      return
    }
    const clave = claves.current.guardar
    const k = clave.para(JSON.stringify([id, borrador.revision, filas]))
    setOcupado(true)
    setError('')
    setAviso('')
    const r = await rpcComoUsuario(cliente, perfil.id, 'fn_pedido_borrador_guardar', {
      p_clave: k, p_trabajo_id: id, p_revision: borrador.revision, p_lineas: filas,
    })
    setOcupado(false)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.olvidar()
      setError(textoError(r))
      return
    }
    clave.olvidar()
    setBorrador({ ...borrador, revision: Number(r.data) })
    setCambios(false)
    setAviso('Borrador guardado.')
  }

  async function generar() {
    if (!borrador || ocupado || tecnico || cambios || !fecha) return
    const clave = claves.current.generar
    let k: string
    try {
      k = clave.para(JSON.stringify([id, borrador.revision, fecha]))
    } catch (e) {
      if (e instanceof GuardadoPendiente) { setError(e.message); return }
      throw e
    }
    setOcupado(true)
    setError('')
    setAviso('')
    const r = await rpcComoUsuario(cliente, perfil.id, 'fn_pedido_borrador_generar', {
      p_clave: k, p_trabajo_id: id, p_revision: borrador.revision, p_fecha: fecha,
    })
    setOcupado(false)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.olvidar()
      setError(textoError(r))
      return
    }
    clave.olvidar()
    setBorrador({ ...borrador, bloqueado: true })
    setAviso('Pedido y TXT generados. Descárgalo en Ficheros de pedidos.')
  }

  const sinPrecio = lineas.filter((l) => aCentimos(l.precio) == null).length
  const pendienteGenerar = claves.current.generar.hayPendiente()

  return (
    <section className="pedidos borradores">
      {tecnico ? (
        <>
          <p><Link to="/pedidos/borradores">← {TITULO_TECNICO}</Link></p>
          <TituloSeccion etiqueta={TITULO_TECNICO} titulo={<span className="mono">{borrador?.plan_id ?? '…'}</span>} sub={`Trabajo ${id} · ${SUB_TECNICO}`} />
        </>
      ) : <CabeceraPantalla volver={<Link to="/pedidos/borradores">← Borradores de pedidos</Link>} titulo={<>Borrador · <span className="mono">{borrador?.plan_id ?? '…'}</span></>} sub={`Trabajo ${id}`} />}
      {borrador && !borrador.bloqueado && (
        <p><Insignia tono={TONO_ESTADO[estadoBorrador(borrador)]}>{TEXTO_ESTADO[estadoBorrador(borrador)]}</Insignia></p>
      )}
      {!borrador && !error && <p className="suave">Cargando…</p>}
      {borrador?.bloqueado && (
        <p><Insignia tono="ok" icono="pedido">En un fichero de pedidos</Insignia>{' '}
          <span className="suave">Ya no se puede cambiar. Para corregirlo, administración retira el fichero.</span></p>
      )}
      {borrador && (
        <form aria-label="Borrador de pedido" onSubmit={(ev) => void guardar(ev)}>
          <fieldset className="sin-marco" disabled={ocupado || borrador.bloqueado || pendienteGenerar}>
            {!tecnico && borrador.plan_id && !borrador.bloqueado && <PreciosDelPlan cliente={cliente} trabajoId={id} />}
            <table className="lineas-pedido">
              <thead><tr>
                <th>Referencia</th><th>Descripción</th><th className="num">Cantidad</th>
                {!tecnico && <th className="num">Precio neto unitario (€)</th>}
                {!tecnico && <th className="num">Importe</th>}
                <th><span className="solo-lector">Quitar</span></th>
              </tr></thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr key={i}>
                    <td><label><span className="etiqueta-movil" aria-hidden="true">Referencia</span>
                      <input aria-label={`Referencia, línea ${i + 1}`} value={l.referencia} autoCapitalize="characters"
                        onChange={(e) => cambiarLinea(i, 'referencia', e.target.value)} /></label></td>
                    <td><label><span className="etiqueta-movil" aria-hidden="true">Descripción</span>
                      <input aria-label={`Descripción, línea ${i + 1}`} value={l.descripcion}
                        onChange={(e) => cambiarLinea(i, 'descripcion', e.target.value)} /></label></td>
                    <td className="num"><label><span className="etiqueta-movil" aria-hidden="true">Cantidad</span>
                      <input aria-label={`Cantidad, línea ${i + 1}`} inputMode="decimal" value={l.cantidad}
                        onChange={(e) => cambiarLinea(i, 'cantidad', e.target.value)} /></label></td>
                    {!tecnico && (
                      <td className="num"><label><span className="etiqueta-movil" aria-hidden="true">Precio neto unitario (€)</span>
                        <input aria-label={`Precio neto unitario, línea ${i + 1}`} inputMode="decimal" value={l.precio}
                          onChange={(e) => cambiarLinea(i, 'precio', e.target.value)} /></label></td>
                    )}
                    {!tecnico && <ImporteLinea l={l} />}
                    <td>
                      <button type="button" className="secundario" disabled={lineas.length === 1}
                        onClick={() => editar(lineas.filter((_, j) => j !== i))}>Quitar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="botones">
              <button type="button" className="secundario" onClick={() => editar([...lineas, lineaNueva()])}>Añadir línea</button>
              <button type="submit">{ocupado ? 'Guardando…' : 'Guardar borrador'}</button>
              {!tecnico && <TotalPedido lineas={lineas} />}
            </div>
            {tecnico && <p className="suave pequeno">Si cambias la cantidad de una referencia, se conserva el precio que ya tuviera.</p>}
          </fieldset>

          {!tecnico && !borrador.bloqueado && (
            <fieldset className="bloque pedido">
              <legend>Generar el pedido y el TXT</legend>
              <label className="campo fecha-pedido">Fecha del pedido
                <input type="date" value={fecha} disabled={ocupado || pendienteGenerar} onChange={(e) => setFecha(e.target.value)} />
              </label>
              {borrador.revision === 0 || cambios ? <p className="suave pequeno">Guarda el borrador antes de generar.</p>
                : sinPrecio > 0 ? <p className="suave pequeno">{sinPrecio === 1 ? 'Falta el precio de 1 línea' : `Falta el precio de ${sinPrecio} líneas`}: ponlo y guarda.</p>
                : null}
              <div className="botones">
                <button type="button" disabled={ocupado || borrador.revision === 0 || cambios || sinPrecio > 0 || !fecha}
                  onClick={() => void generar()}>Generar pedido y fichero para Líder</button>
              </div>
            </fieldset>
          )}
        </form>
      )}
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          {error.startsWith(CAMBIADO) && (
            <button type="button" className="secundario" onClick={() => setRecarga((n) => n + 1)}>
              Volver a cargar (se pierden tus cambios sin guardar)
            </button>
          )}
        </div>
      )}
      {aviso && <p role="status">{aviso}</p>}
      {!tecnico && borrador?.bloqueado && <p><Link to="/pedidos">Ver ficheros de pedidos</Link></p>}
    </section>
  )
}
