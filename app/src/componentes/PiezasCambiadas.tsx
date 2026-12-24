// Piezas cambiadas en un equipo del trabajo (#545; permiso del técnico aprobado el 20/12/2026). Se despliega bajo cada
// equipo al cerrar el mantenimiento: salen las piezas de su modelo; el técnico marca las que ha cambiado y cuántas. Lo que
// la cobertura del trabajo no incluye queda como cargo para que la oficina lo pase al pedido («Cargos por revisar»).
// Con las causas ya en la base (24/12/2026) va por la cola del móvil: se anota también sin conexión si las piezas se vieron antes con ella.
// Sin ellas, va en línea como antes y sin conexión lo dice.
// Sin la función en la base, o sin modelo ni escandallo, no se enseña nada que confunda.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from './ui/Piezas'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { leerOpcionesPiezas, marcarPieza, nombreCobertura, quitarPieza, type OpcionPieza } from '../lib/articulos'
import { AYUDA_CAUSA, TEXTO_CAUSA, TEXTO_TRANSPORTE, type Causa, type TransportePor } from '../lib/coberturas'
import { useColaSiHay } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO, type Anotacion } from '../lib/cola/tipos'
import { guardarCopiaPiezas, leerCopiaPiezas } from '../lib/copiaPiezas'

const sinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m)
  || (typeof navigator !== 'undefined' && navigator.onLine === false)

const TEXTO_CARGO: Record<NonNullable<OpcionPieza['cargo']>, { texto: string; tono: 'ok' | 'info' | 'aviso' }> = {
  SIN_CARGO: { texto: 'Cubierta', tono: 'ok' },
  POR_REVISAR: { texto: 'Cargo (lo revisa la oficina)', tono: 'info' },
  PENDIENTE_COBERTURA: { texto: 'Pendiente de cobertura', tono: 'aviso' },
}

type Motivo = { causa: Causa; por: TransportePor | '' }
const DESGASTE: Motivo = { causa: 'DESGASTE', por: '' }
const textoMotivo = (causa?: Causa | null, por?: TransportePor | null) => (causa && causa !== 'DESGASTE' ? `${TEXTO_CAUSA[causa]}${por ? ` · lo llevaba: ${TEXTO_TRANSPORTE[por]}` : ''}` : '')

/** Lo que pasaría al anotarla con esa causa. La base decide de verdad al recibirla. */
function textoSiSeAnota(o: OpcionPieza, causa: Causa): string {
  if (o.cubierta === null) return 'Cobertura sin revisar: se anota, sin cargo por ahora'
  if (causa === 'TRANSPORTE') return 'Rota en el transporte: la revisa la oficina'
  if (causa === 'MAL_USO' && o.cubierta && o.causas_fuera?.includes('MAL_USO')) return 'No cubierta: la revisa la oficina'
  const cubierta = o.causas_fuera && o.cobertura ? !o.causas_fuera.includes(causa) : o.cubierta
  return cubierta ? 'Cubierta' : 'Sería cargo'
}

type EnCola = { operacion: string; estado: Anotacion['estado']; args: Record<string, unknown>; clave: string; error?: string }

export function PiezasCambiadas({ cliente, usuarioId, trabajoEquipoId, nombreEquipo, puede }: {
  cliente: SupabaseClient; usuarioId: string; trabajoEquipoId: number; nombreEquipo: string; puede: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  // undefined: leyendo · null: la base aún no tiene la función · lista · { error }: no se ha podido leer (P1-2: se ve y se reintenta)
  const [opciones, setOpciones] = useState<OpcionPieza[] | null | undefined | { error: string } | { sinRed: true }>(undefined)
  const [errorLectura, setErrorLectura] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cantidades, setCantidades] = useState<Record<number, number>>({})
  const claves = useRef(new Map<string, ClaveGuardado>())
  const [motivos, setMotivos] = useState<Record<number, Motivo>>({})
  const cola = useColaSiHay()
  // Lo anotado desde este móvil que la última lectura todavía no trae. Al empezar una lectura se apunta qué estaba ya confirmado.
  const mias: EnCola[] = (cola?.anotaciones ?? []).filter((a) => (a.operacion === 'trabajo_pieza_marcar' || a.operacion === 'trabajo_pieza_quitar')
    && Number(a.args.trabajo_equipo_id) === trabajoEquipoId).sort((a, b) => a.orden - b.orden).map((a) => ({ operacion: a.operacion, estado: a.estado, args: a.args, clave: a.clave, error: a.ultimo_error }))
  const registradas = mias.filter((a) => a.estado === 'REGISTRADA').map((a) => a.clave).join(' ')
  const confirmadas = useRef(''); useEffect(() => { confirmadas.current = registradas }, [registradas])
  const [reflejadas, setReflejadas] = useState<Set<string>>(new Set())

  const ultima = useRef<typeof opciones>(undefined)
  useEffect(() => { ultima.current = opciones }, [opciones])
  // 4.ª vuelta, respuestas antiguas: cada lectura lleva su número. Solo la última lectura pedida puede cambiar la lista o
  // quitar el aviso; una lectura empezada antes de otra (o antes de una anotación confirmada) se descarta al llegar.
  const generacion = useRef(0)
  const leer = useCallback(() => {
    const mia = ++generacion.current
    const vigente = () => mia === generacion.current
    const incluidas = new Set(confirmadas.current.split(' '))
    leerOpcionesPiezas(cliente, trabajoEquipoId)
      .then((o) => {
        if (!vigente()) return
        setOpciones(o); setErrorLectura(null); setReflejadas(incluidas)
        if (o?.some((x) => x.causas_fuera)) guardarCopiaPiezas(usuarioId, trabajoEquipoId, o)
      })
      // Si ya había una lista, se conserva y se avisa de que puede no estar al día; si no, se enseña el error.
      .catch((e: Error) => {
        if (!vigente()) return
        // Sin cobertura no es un fallo del servidor: se dice sin alarmar y se vuelve a leer sola al recuperar la conexión.
        if (sinRed(e.message)) {
          // P1 residual (4.ª vuelta): si había lista, se conserva pero se dice expresamente que puede no estar al día.
          if (Array.isArray(ultima.current)) { setErrorLectura('sin conexión'); return }
          const copia = leerCopiaPiezas(usuarioId, trabajoEquipoId)
          if (copia) { setOpciones(copia); setErrorLectura('sin conexión') } else setOpciones({ sinRed: true })
          return
        }
        setErrorLectura(e.message); setOpciones((prev) => Array.isArray(prev) ? prev : { error: e.message })
      })
  }, [cliente, trabajoEquipoId, usuarioId])
  useEffect(() => { leer() }, [leer])
  // Cuando el servidor confirma algo de este equipo, se vuelve a leer: el cargo lo dice él.
  useEffect(() => { if (registradas) leer() }, [registradas, leer])
  useEffect(() => {
    const alVolver = () => leer()
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [leer])

  if (opciones && !Array.isArray(opciones) && 'sinRed' in opciones) {
    return <p className="suave pequeno piezas-cambiadas" role="status">Piezas cambiadas: sin conexión. Se verán y se podrán anotar con cobertura.</p>
  }
  if (opciones && !Array.isArray(opciones)) {
    return (
      <div className="piezas-cambiadas">
        <p className="error pequeno" role="alert">No se han podido leer las piezas de {nombreEquipo}: {opciones.error}{' '}
          <button type="button" className="enlace" onClick={leer}>Reintentar</button></p>
      </div>
    )
  }
  if (opciones === undefined || opciones === null || opciones.length === 0) return null
  const conCausa = opciones.some((o) => o.causas_fuera)
  const porCola = conCausa && cola !== null
  // Encima de lo leído, lo que está en camino.
  const vista = opciones.map((leida): OpcionPieza & { enCola?: EnCola } => {
    const suyas = porCola ? mias.filter((a) => Number(a.args.articulo_id) === Number(leida.articulo_id) && (a.estado === 'PENDIENTE' || (a.estado === 'REGISTRADA' && !reflejadas.has(a.clave)))) : []
    const a = suyas[suyas.length - 1]
    if (!a) return leida
    return a.operacion === 'trabajo_pieza_quitar' ? { ...leida, anotada_id: null, anotada_cantidad: null, cargo: null, anotada_causa: null, anotada_transporte_por: null }
      : { ...leida, anotada_id: -1, anotada_cantidad: Number(a.args.cantidad) || 1, cargo: null, anotada_causa: (a.args.causa as Causa) ?? 'DESGASTE',
        anotada_transporte_por: (a.args.transporte_por as TransportePor) ?? null, enCola: a }
  })
  const noAplicadas = porCola ? mias.filter((a) => a.estado === 'RECHAZADA' || a.estado === 'CONFLICTO') : []
  const anotadas = vista.filter((o) => o.anotada_id != null)
  const cobertura = opciones[0].cobertura
  const nombre = (a: EnCola) => opciones.find((o) => Number(o.articulo_id) === Number(a.args.articulo_id))?.descripcion ?? 'una pieza'

  async function cambiar(o: OpcionPieza, marcar: boolean) {
    const motivo = motivos[o.articulo_id] ?? DESGASTE
    if (marcar && motivo.causa === 'TRANSPORTE' && !motivo.por) { setError(`Di quién llevaba el equipo cuando se rompió ${o.descripcion}.`); return }
    const causa = conCausa ? { causa: motivo.causa, ...(motivo.causa === 'TRANSPORTE' ? { transporte_por: motivo.por as TransportePor } : {}) } : null
    if (porCola) {
      setOcupado(o.articulo_id); setError(null)
      const base = { trabajo_equipo_id: trabajoEquipoId, articulo_id: o.articulo_id }
      try {
        if (marcar) await cola!.anotar('trabajo_pieza_marcar', { ...base, cantidad: cantidades[o.articulo_id] ?? o.cantidad_habitual, ...causa }, `Pieza cambiada · ${o.descripcion} · ${nombreEquipo}`)
        else await cola!.anotar('trabajo_pieza_quitar', base, `Pieza quitada · ${o.descripcion} · ${nombreEquipo}`)
      } catch (e) { setError((e as Error).message) } finally { setOcupado(null) }
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setError('Sin conexión: las piezas se anotan con cobertura.'); return }
    const cantidad = cantidades[o.articulo_id] ?? o.cantidad_habitual
    const k = `${o.articulo_id}-${marcar ? `m${cantidad}${JSON.stringify(causa)}` : 'q'}`
    const c = claves.current.get(k) ?? new ClaveGuardado()
    claves.current.set(k, c)
    setOcupado(o.articulo_id); setError(null)
    const r = marcar
      ? await marcarPieza(cliente, usuarioId, c.para(String(cantidad)), trabajoEquipoId, o.articulo_id, cantidad, causa)
      : await quitarPieza(cliente, usuarioId, c.para(String(o.anotada_id)), o.anotada_id!)
    setOcupado(null)
    if (!r.error) {
      c.olvidar()
      generacion.current++ // invalida cualquier lectura en curso, anterior a esta confirmación
      // P1 residual: lo que la base ya confirmó se refleja aunque falle la relectura (el cargo exacto lo dirá la lista al releer).
      setOpciones((prev) => Array.isArray(prev) ? prev.map((x) => x.articulo_id !== o.articulo_id ? x
        : marcar ? { ...x, anotada_id: Number((r as { data?: unknown }).data) || -1, anotada_cantidad: cantidad, cargo: null, anotada_causa: causa?.causa ?? null }
          : { ...x, anotada_id: null, anotada_cantidad: null, cargo: null }) : prev)
      leer(); return
    }
    if (esRechazoDefinitivo(r)) c.olvidar()
    setError(textoError(r))
  }

  return (
    <div className="piezas-cambiadas">
      <button type="button" className="enlace" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        Piezas cambiadas{anotadas.length > 0 ? ` (${anotadas.length})` : ''}
      </button>
      {abierto && (
        <div className="panel-piezas" aria-label={`Piezas cambiadas de ${nombreEquipo}`}>
          <p className="suave pequeno">{cobertura ? `Este trabajo tiene ${nombreCobertura(cobertura, opciones[0].cobertura_nombre)}.` : 'Este trabajo no tiene cobertura: lo que cambies es cargo.'} Marca solo lo que has cambiado.</p>
          <ul>
            {vista.map((o) => {
              const motivo = motivos[o.articulo_id] ?? DESGASTE
              const poner = (m: Motivo) => { setMotivos({ ...motivos, [o.articulo_id]: m }); setError(null) }
              return (
              <li key={o.articulo_id}>
                <label className="filtro-casilla">
                  <input type="checkbox" checked={o.anotada_id != null} disabled={!puede || ocupado !== null}
                    onChange={(e) => void cambiar(o, e.target.checked)} />
                  <span>{o.descripcion}{o.anotada_id != null && o.anotada_cantidad ? ` × ${o.anotada_cantidad}` : ''}
                    {o.en_escandallo === false && <span className="suave pequeno"> (ya no está en el modelo)</span>}
                    {o.anotada_id != null && textoMotivo(o.anotada_causa, o.anotada_transporte_por) && <span className="suave pequeno pieza-motivo">{textoMotivo(o.anotada_causa, o.anotada_transporte_por)}</span>}</span>
                </label>
                {o.anotada_id == null && (   /* P1-3: la cantidad real se puede cambiar siempre, también si lo habitual es 1 */
                  <label className="cantidad-pieza">Cuántas
                    <input type="number" min={1} max={999} value={cantidades[o.articulo_id] ?? o.cantidad_habitual} disabled={!puede || ocupado !== null}
                      aria-label={`Cuántas ${o.descripcion}`}
                      onChange={(e) => setCantidades({ ...cantidades, [o.articulo_id]: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                  </label>
                )}
                {conCausa && o.anotada_id == null && (
                  <label className="cantidad-pieza">Por qué
                    <select value={motivo.causa} disabled={!puede || ocupado !== null} aria-label={`Por qué se cambia ${o.descripcion}`}
                      onChange={(e) => poner({ causa: e.target.value as Causa, por: '' })}>
                      {(o.causas ?? ['DESGASTE']).map((c) => <option key={c} value={c}>{TEXTO_CAUSA[c]}</option>)}
                    </select>
                  </label>
                )}
                {conCausa && o.anotada_id == null && AYUDA_CAUSA[motivo.causa] && <p className="causa-ayuda" role="status">{AYUDA_CAUSA[motivo.causa]}</p>}
                {conCausa && o.anotada_id == null && motivo.causa === 'TRANSPORTE' && (
                  <label className="cantidad-pieza">Quién lo llevaba
                    <select value={motivo.por} disabled={!puede || ocupado !== null} aria-label={`Quién llevaba el equipo cuando se rompió ${o.descripcion}`}
                      onChange={(e) => poner({ causa: 'TRANSPORTE', por: e.target.value as TransportePor })}>
                      <option value="" disabled>Elige…</option>
                      {(Object.keys(TEXTO_TRANSPORTE) as TransportePor[]).map((p) => <option key={p} value={p}>{TEXTO_TRANSPORTE[p]}</option>)}
                    </select>
                  </label>
                )}
                {o.enCola ? <Insignia tono="neutra">{`Anotada · ${TEXTO_ESTADO[o.enCola.estado].toLowerCase()}`}</Insignia>
                  : o.anotada_id != null && !o.cargo ? <Insignia tono="neutra">Anotada</Insignia>
                  : o.anotada_id != null && o.cargo
                  ? <Insignia tono={TEXTO_CARGO[o.cargo].tono}>{o.anotada_causa === 'TRANSPORTE' && o.cargo === 'POR_REVISAR' ? 'La revisa la oficina' : TEXTO_CARGO[o.cargo].texto}</Insignia>
                  : <span className="suave pequeno">{textoSiSeAnota(o, motivo.causa)}</span>}
              </li>
              )
            })}
          </ul>
          {noAplicadas.map((a) => (
            <p key={a.clave} className="error pequeno">{a.estado === 'CONFLICTO' ? `La oficina revisará lo anotado de ${nombre(a)}: el trabajo cambió mientras tanto.` : `No se aplicó lo anotado de ${nombre(a)}: ${a.error ?? 'el servidor lo rechazó'}`}</p>
          ))}
          {errorLectura && (
            <p className="error pequeno" role="alert">No se ha podido actualizar la lista: {errorLectura}. Puede no estar al día.{' '}
              <button type="button" className="enlace" onClick={leer}>Reintentar</button>{porCola && ' Lo que anotes se envía solo al volver la conexión.'}</p>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
