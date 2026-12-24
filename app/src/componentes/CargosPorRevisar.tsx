// Pedidos → Cargos por revisar (#545; decisión del 20/12). Piezas que el técnico anotó como cambiadas y que la cobertura del
// trabajo no incluye, o cuya cobertura aún está sin revisar. La oficina las pasa al pedido del trabajo con el flujo normal de
// borradores y DEJA CONSTANCIA aquí de lo que hizo («ya está en el pedido» o «no se cobra», con el motivo): lo revisado sale
// de la lista, para no pasar el mismo cargo dos veces (P1-2 del dictamen del 20/12, 2.ª vuelta). Sin la base preparada, no aparece.
// Desde el 24/12/2026 salen también lo roto en el transporte (siempre, lo cubra o no la cobertura) y los viajes que pasan de los incluidos.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { euros, leerCargosPorRevisar, nombreCobertura, revisarCargo, type CargoPorRevisar } from '../lib/articulos'
import { TEXTO_CAUSA, TEXTO_TRANSPORTE, leerViajesDeMas, revisarViaje, textoAccionViaje, textoViajeDeMas, type ViajeDeMas } from '../lib/coberturas'

const enlaceTrabajo = (id: number) => `T-${String(id).padStart(5, '0')}`
const cob = (c: CargoPorRevisar) => (c.cobertura ? nombreCobertura(c.cobertura, c.catalogo?.nombre) : '')

function Situacion({ c }: { c: CargoPorRevisar }) {
  const causa = c.causa && c.causa !== 'DESGASTE' ? TEXTO_CAUSA[c.causa] : ''
  if (c.cargo === 'PENDIENTE_COBERTURA') return <><Insignia tono="aviso">Cobertura sin revisar{c.cobertura ? ` (${cob(c)})` : ''}: aún no se sabe si es cargo</Insignia>{causa && <span className="suave pequeno"> {causa}</span>}</>
  if (c.causa === 'TRANSPORTE') {
    return <><Insignia tono="aviso">Rotura en el transporte</Insignia>
      <span className="suave pequeno cargo-detalle">Falta decidir quién lo paga. Lo llevaba: {c.transporte_por ? TEXTO_TRANSPORTE[c.transporte_por] : 'no consta'}.{c.cobertura ? ` ${cob(c)} ${c.cubierta ? 'la cubre' : 'no la cubre'}.` : ' Sin cobertura.'}</span></>
  }
  return <><Insignia tono="info">Cargo{c.cobertura ? ` · fuera de ${cob(c)}` : ' · sin cobertura'}</Insignia>{causa && <span className="suave pequeno cargo-detalle">Causa: {causa.toLowerCase()}.</span>}</>
}

const cerrado = (c: CargoPorRevisar) => !!c.trabajo && c.trabajo.estado !== 'ABIERTO'

export function CargosPorRevisar({ cliente, usuarioId }: { cliente: SupabaseClient; usuarioId: string }) {
  // undefined: leyendo · null: la base aún no lo tiene · lista · { error }: no se ha podido leer (P1-2: se ve y se reintenta)
  const [lista, setLista] = useState<CargoPorRevisar[] | null | undefined | { error: string }>(undefined)
  const [errorLectura, setErrorLectura] = useState<string | null>(null)
  const [pedidoLider, setPedidoLider] = useState<{ id: number; ref: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [noCobra, setNoCobra] = useState<{ id: number; nota: string } | null>(null)
  const [viajes, setViajes] = useState<ViajeDeMas[]>([])
  const [errorViajes, setErrorViajes] = useState<string | null>(null)
  const claves = useRef(new Map<number, ClaveGuardado>())
  // P1 residual (4.ª vuelta): un cargo cuya revisión ya confirmó la base no vuelve a salir como pendiente, aunque falle la relectura
  // o llegue una lectura anterior a la revisión. La base sigue impidiendo revisarlo dos veces.
  const resueltos = useRef(new Set<number>())
  const sinResueltos = (l: CargoPorRevisar[] | null) => l && l.filter((c) => !resueltos.current.has(Number(c.id)))
  const leer = useCallback(() => {
    let vivo = true
    leerCargosPorRevisar(cliente)
      .then((l) => { if (vivo) { setLista(sinResueltos(l)); setErrorLectura(null) } })
      .catch((e: Error) => { if (vivo) { setErrorLectura(e.message); setLista((prev) => Array.isArray(prev) ? prev : { error: e.message }) } })
    leerViajesDeMas(cliente).then((v) => { if (vivo) { setViajes(v ?? []); setErrorViajes(null) } }).catch((e: Error) => { if (vivo) setErrorViajes(e.message) })
    return () => { vivo = false }
  }, [cliente])
  useEffect(() => leer(), [leer])

  async function revisar(c: CargoPorRevisar, revision: 'EN_PEDIDO' | 'NO_SE_COBRA', nota: string | null) {
    const k = claves.current.get(c.id) ?? new ClaveGuardado()
    claves.current.set(c.id, k)
    setOcupado(c.id); setError(null)
    const r = await revisarCargo(cliente, usuarioId, k.para(JSON.stringify([revision, nota])), c.id, revision, nota)
    setOcupado(null)
    if (!r.error) {
      k.olvidar(); setNoCobra(null); setPedidoLider(null)
      resueltos.current.add(Number(c.id))
      setLista((prev) => Array.isArray(prev) ? prev.filter((x) => Number(x.id) !== Number(c.id)) : prev)
      leer(); return
    }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
  }

  if (lista && !Array.isArray(lista)) {
    return (
      <section className="bloque cargos-revisar" aria-label="Cargos por revisar">
        <h2>Cargos por revisar</h2>
        <p className="error" role="alert">No se han podido leer los cargos por revisar: {lista.error}{' '}
          <button type="button" className="enlace" onClick={() => leer()}>Reintentar</button></p>
      </section>
    )
  }
  if (!lista || (lista.length === 0 && !errorLectura && viajes.length === 0 && !errorViajes)) return null
  const pendientes = lista.filter((c) => c.cargo === 'PENDIENTE_COBERTURA').length
  return (
    <section className="bloque cargos-revisar" aria-label="Cargos por revisar">
      <h2>Cargos por revisar <Insignia tono="aviso">{lista.length + viajes.length}</Insignia></h2>
      <p className="suave pequeno">
        Piezas cambiadas que la cobertura no incluye{viajes.length > 0 ? ' y viajes que pasan de los incluidos' : ''}{pendientes > 0 ? ', y piezas cuya cobertura aún está sin revisar (todavía no se sabe si se cobran)' : ''}.
        {' '}Cuando pases un cargo al pedido del trabajo («Borradores de trabajos»), márcalo aquí «Ya está en el pedido»; si el trabajo ya está cerrado, pásalo a mano en Líder y anota la referencia del pedido. Si no se cobra, di por qué.
        Lo revisado sale de esta lista.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {errorLectura && (
        <p className="error pequeno" role="alert">No se ha podido actualizar la lista: {errorLectura}. Puede no estar al día.{' '}
          <button type="button" className="enlace" onClick={() => leer()}>Reintentar</button></p>
      )}
      {lista.length > 0 && <table className="lista">
        <thead><tr><th>Trabajo</th><th>Pieza</th><th className="num">Cantidad</th><th className="num">PVP</th><th>Situación</th><th>Revisión</th></tr></thead>
        <tbody>
          {lista.map((c) => (
            <tr key={c.id} aria-label={`Cargo ${c.articulo?.descripcion ?? c.id}`}>
              <td>{cerrado(c)
                ? <><Link to={`/trabajos/${c.trabajo_id}`}>T-{String(c.trabajo_id).padStart(5, '0')}</Link><br /><span className="suave pequeno">Trabajo cerrado: el cargo se pasa a mano en Líder</span></>
                : <Link to={`/pedidos/borradores/${c.trabajo_id}`}>T-{String(c.trabajo_id).padStart(5, '0')}</Link>}</td>
              <td>{c.articulo ? <><span className="mono">{c.articulo.codigo}</span> {c.articulo.descripcion}</> : '—'}</td>
              <td className="num">{c.cantidad}</td>
              <td className="num">{euros(c.articulo?.pvp_centimos)}</td>
              <td><span className="cargo-situacion"><Situacion c={c} /></span></td>
              <td>
                {noCobra?.id === c.id ? (
                  <span className="acciones">
                    <input aria-label="Por qué no se cobra" placeholder="Por qué no se cobra" value={noCobra.nota}
                      onChange={(e) => setNoCobra({ id: c.id, nota: e.target.value })} />
                    <button type="button" className="secundario pequeno" disabled={ocupado !== null || !noCobra.nota.trim()}
                      onClick={() => void revisar(c, 'NO_SE_COBRA', noCobra.nota.trim())}>Confirmar</button>
                    <button type="button" className="enlace pequeno" onClick={() => setNoCobra(null)}>Cancelar</button>
                  </span>
                ) : pedidoLider?.id === c.id ? (
                  <span className="acciones">
                    <input aria-label="Pedido de Líder" placeholder="Referencia del pedido en Líder" value={pedidoLider.ref}
                      onChange={(e) => setPedidoLider({ id: c.id, ref: e.target.value })} />
                    <button type="button" className="secundario pequeno" disabled={ocupado !== null || !pedidoLider.ref.trim()}
                      onClick={() => void revisar(c, 'EN_PEDIDO', pedidoLider.ref.trim())}>Confirmar</button>
                    <button type="button" className="enlace pequeno" onClick={() => setPedidoLider(null)}>Cancelar</button>
                  </span>
                ) : (
                  <span className="acciones">
                    <button type="button" className="secundario pequeno" disabled={ocupado !== null}
                      onClick={() => (cerrado(c) ? setPedidoLider({ id: c.id, ref: '' }) : void revisar(c, 'EN_PEDIDO', null))}>Ya está en el pedido</button>
                    <button type="button" className="secundario pequeno" disabled={ocupado !== null}
                      onClick={() => setNoCobra({ id: c.id, nota: '' })}>No se cobra</button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>}
      {errorViajes && <p className="error pequeno" role="alert">No se han podido leer los viajes de más: {errorViajes}{' '}
        <button type="button" className="enlace" onClick={() => leer()}>Reintentar</button></p>}
      {viajes.length > 0 && (
        <table className="lista">
          <thead><tr><th>Trabajo</th><th>Viaje</th><th>Situación</th><th>Revisión</th></tr></thead>
          <tbody>
            {viajes.map((v) => (
              <tr key={v.parada_id} aria-label={`Viaje de más ${enlaceTrabajo(v.trabajo_id)}`}>
                <td><Link to={v.trabajo_estado === 'ABIERTO' ? `/pedidos/borradores/${v.trabajo_id}` : `/trabajos/${v.trabajo_id}`}>{enlaceTrabajo(v.trabajo_id)}</Link></td>
                <td>{textoAccionViaje(v)} · {new Date(`${v.fecha}T12:00:00`).toLocaleDateString('es-ES')}</td>
                <td><span className="cargo-situacion"><Insignia tono="info">{textoViajeDeMas(v)}</Insignia><span className="suave pequeno cargo-detalle">{v.cobertura_nombre}. Si la visita se repitió por culpa nuestra, no se cobra.</span></span></td>
                <td><RevisarViaje cliente={cliente} usuarioId={usuarioId} viaje={v} alRevisar={() => { setViajes((x) => x.filter((y) => y.parada_id !== v.parada_id)); leer() }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** Lo mismo que con una pieza: ya está en el pedido (con la referencia, si el trabajo está cerrado) o no se cobra (con el motivo). */
function RevisarViaje({ cliente, usuarioId, viaje, alRevisar }: { cliente: SupabaseClient; usuarioId: string; viaje: ViajeDeMas; alRevisar: () => void }) {
  const [pide, setPide] = useState<'EN_PEDIDO' | 'NO_SE_COBRA' | null>(null)
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  async function enviar(revision: 'EN_PEDIDO' | 'NO_SE_COBRA', texto: string | null) {
    setOcupado(true); setError(null)
    const r = await revisarViaje(cliente, usuarioId, clave.current.para(JSON.stringify([revision, texto])), viaje.parada_id, revision, texto)
    setOcupado(false)
    if (!r.error) { clave.current.olvidar(); alRevisar(); return }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }
  const etiqueta = pide === 'EN_PEDIDO' ? 'Referencia del pedido en Líder' : 'Por qué no se cobra'
  return (
    <span className="acciones">
      {pide ? (
        <>
          <input aria-label={etiqueta} placeholder={etiqueta} value={nota} onChange={(e) => setNota(e.target.value)} />
          <button type="button" className="secundario pequeno" disabled={ocupado || !nota.trim()} onClick={() => void enviar(pide, nota.trim())}>Confirmar</button>
          <button type="button" className="enlace pequeno" onClick={() => { setPide(null); setNota('') }}>Cancelar</button>
        </>
      ) : (
        <>
          <button type="button" className="secundario pequeno" disabled={ocupado} onClick={() => (viaje.trabajo_estado === 'ABIERTO' ? void enviar('EN_PEDIDO', null) : setPide('EN_PEDIDO'))}>Ya está en el pedido</button>
          <button type="button" className="secundario pequeno" disabled={ocupado} onClick={() => setPide('NO_SE_COBRA')}>No se cobra</button>
        </>
      )}
      {error && <span className="error pequeno" role="alert">{error}</span>}
    </span>
  )
}
