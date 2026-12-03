import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { hoyEnEspana } from '../lib/fechas'
import { ClaveGuardado } from '../lib/escritura'
import { aCentesimas, aCentimos, textoCantidad, textoPrecio } from '../lib/pedidos'

type TrabajoPedido = { id: number; plan_id: string }
type LineaBD = { referencia: string; descripcion: string; cantidad_centesimas: number; pvp_centimos: number | null }
type BorradorBD = { plan_id: string; revision: number; bloqueado: boolean; lineas: LineaBD[] }
type Linea = { referencia: string; descripcion: string; cantidad: string; precio: string }
const LINEA_VACIA: Linea = { referencia: '', descripcion: '', cantidad: '1', precio: '' }

export function BorradoresPedidos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const { trabajoId } = useParams()
  if (trabajoId) return <BorradorTrabajo key={trabajoId} cliente={cliente} perfil={perfil} id={Number(trabajoId)} />
  return <ListaBorradores cliente={cliente} perfil={perfil} />
}

function ListaBorradores({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [trabajos, setTrabajos] = useState<TrabajoPedido[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let vivo = true
    const consulta = cliente.from('trabajos').select('id, plan_id').eq('estado', 'ABIERTO').order('id', { ascending: false })
    if (perfil.rol === 'tecnico') consulta.or(`tecnico_id.is.null,tecnico_id.eq.${perfil.id}`)
    void consulta.then(({ data, error: fallo }) => {
      if (vivo && fallo) setError(fallo.message)
      else if (vivo) setTrabajos(data ?? [])
    })
    return () => { vivo = false }
  }, [cliente, perfil.id, perfil.rol])
  return (
    <section className="pedidos">
      <TituloSeccion etiqueta="Pedidos para Líder" titulo="Borradores de pedidos" />
      {perfil.rol !== 'tecnico' && <p><Link to="/pedidos">Ficheros de pedidos</Link></p>}
      {error ? <p role="alert">{error}</p> : trabajos === null ? <p>Cargando.</p> : trabajos.length === 0
        ? <p>No hay trabajos abiertos disponibles.</p>
        : <ul>{trabajos.map((t) => (
          <li key={t.id}><Link to={`/pedidos/borradores/${t.id}`}>Trabajo {t.id} · {t.plan_id}</Link></li>
        ))}</ul>}
    </section>
  )
}

function BorradorTrabajo({ cliente, perfil, id }: { cliente: SupabaseClient; perfil: Perfil; id: number }) {
  const tecnico = perfil.rol === 'tecnico'
  const [borrador, setBorrador] = useState<BorradorBD>()
  const [lineas, setLineas] = useState<Linea[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [cambios, setCambios] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [fecha, setFecha] = useState(hoyEnEspana)
  const claves = useRef({ guardar: new ClaveGuardado(), generar: new ClaveGuardado() })

  useEffect(() => {
    let vivo = true
    void cliente.rpc('fn_pedido_borrador_abrir', { p_trabajo_id: id }).then(({ data, error: fallo }) => {
      if (!vivo) return
      if (fallo) { setError(fallo.message); return }
      const datos = data as BorradorBD
      setBorrador(datos)
      setLineas(datos.lineas.length ? datos.lineas.map((l) => ({
        referencia: l.referencia, descripcion: l.descripcion, cantidad: textoCantidad(l.cantidad_centesimas),
        precio: l.pvp_centimos == null ? '' : textoPrecio(l.pvp_centimos),
      })) : [LINEA_VACIA])
    })
    return () => { vivo = false }
  }, [cliente, id])

  function editar(siguientes: Linea[]) {
    setCambios(true)
    setLineas(siguientes)
  }

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (!borrador || ocupado) return
    const filas = lineas.map((l) => ({ referencia: l.referencia.trim(), descripcion: l.descripcion.trim(),
      cantidad_centesimas: aCentesimas(l.cantidad), pvp_centimos: tecnico ? null : aCentimos(l.precio) }))
    if (filas.some((l, i) => !l.referencia || l.cantidad_centesimas == null
      || (!tecnico && lineas[i].precio.trim() !== '' && l.pvp_centimos == null))) {
      setError('Comprueba la referencia, la cantidad y el precio si lo has introducido.')
      return
    }
    const clave = claves.current.guardar
    const k = clave.para(JSON.stringify([id, borrador.revision, filas]))
    setOcupado(true)
    setError('')
    setAviso('')
    const { data, error: fallo } = await cliente.rpc('fn_pedido_borrador_guardar', {
      p_clave: k, p_trabajo_id: id, p_revision: borrador.revision, p_lineas: filas,
    })
    setOcupado(false)
    if (fallo) { setError(fallo.message); return }
    clave.olvidar()
    setBorrador({ ...borrador, revision: Number(data) })
    setCambios(false)
    setAviso('Borrador guardado.')
  }

  async function generar() {
    if (!borrador || ocupado || tecnico || cambios || !fecha) return
    const clave = claves.current.generar
    const k = clave.para(JSON.stringify([id, borrador.revision, fecha]))
    setOcupado(true)
    setError('')
    setAviso('')
    const { error: fallo } = await cliente.rpc('fn_pedido_borrador_generar', {
      p_clave: k, p_trabajo_id: id, p_revision: borrador.revision, p_fecha: fecha,
    })
    setOcupado(false)
    if (fallo) { setError(fallo.message); return }
    clave.olvidar()
    setBorrador({ ...borrador, bloqueado: true })
    setAviso('TXT generado. Puedes descargarlo en Ficheros de pedidos.')
  }

  return (
    <section className="pedidos">
      <p><Link to="/pedidos/borradores">Borradores de pedidos</Link></p>
      <TituloSeccion etiqueta="Pedidos para Líder" titulo={`Trabajo ${id}`} sub={borrador?.plan_id} />
      {error && <p className="error" role="alert">{error}</p>}
      {aviso && <p role="status">{aviso}</p>}
      {!borrador && !error && <p>Cargando.</p>}
      {borrador && (
        <form aria-label="Borrador de pedido" onSubmit={(ev) => void guardar(ev)}>
          <fieldset disabled={ocupado || borrador.bloqueado}>
            {lineas.map((linea, i) => (
              <fieldset key={i}>
                <legend>Línea {i + 1}</legend>
                {(['referencia', 'descripcion', 'cantidad', ...(tecnico ? [] : ['precio'])] as (keyof Linea)[]).map((campo) => (
                  <label key={campo} className="campo">
                    {{ referencia: 'Referencia', descripcion: 'Descripción', cantidad: 'Cantidad', precio: 'Precio unitario (€)' }[campo]}
                    <input value={linea[campo]} onChange={(ev) =>
                      editar(lineas.map((l, j) => j === i ? { ...l, [campo]: ev.target.value } : l))} />
                  </label>
                ))}
                <button type="button" className="secundario" disabled={lineas.length < 2}
                  onClick={() => editar(lineas.filter((_, j) => j !== i))}>Quitar línea</button>
              </fieldset>
            ))}
            <div className="botones">
              <button type="button" className="secundario" onClick={() => editar([...lineas, LINEA_VACIA])}>Añadir línea</button>
              <button type="submit">Guardar borrador</button>
            </div>
            {!tecnico && borrador.revision > 0 && (
              <div className="botones">
                <label className="campo">Fecha del pedido<input type="date" value={fecha} onChange={(ev) => setFecha(ev.target.value)} /></label>
                <button type="button" disabled={cambios || !fecha}
                  onClick={() => void generar()}>Generar TXT</button>
              </div>
            )}
          </fieldset>
        </form>
      )}
      {!tecnico && borrador?.bloqueado && <p><Link to="/pedidos">Ver ficheros de pedidos</Link></p>}
    </section>
  )
}
