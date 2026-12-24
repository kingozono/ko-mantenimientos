// Justificantes de un trabajo (#320): uno por recogida o entrega, con firma del cliente o «Sin firma» y su motivo,
// la fecha y los equipos que acredita. Solo lo ven quienes ven el trabajo (técnico del trabajo, oficina y
// administración: RLS); la firma se descarga del depósito privado, sin enlaces públicos.
// También enseña los de este móvil que aún no han llegado (pendiente de envío / no enviado). Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useColaSiHay } from '../lib/cola/ProveedorCola'
import { TEXTO_ESTADO_FOTO } from '../lib/cola/tipos'
import { textoEnvio } from '../lib/entrega'

type EquipoJ = { id: number; equipo_id: number | null; modelo: string | null; numero_serie: string | null; cantidad: number
  /** #322: en una entrega, si es el mismo equipo recogido, un equivalente revisado o no consta. */
  entrega?: 'MISMO' | 'EQUIVALENTE' | 'SIN_CONSTANCIA'; recogido_equipo_id?: number | null }
type Justificante = { id: number; tipo: 'RECOGIDA' | 'ENTREGA'; fecha: string; firmado: boolean; ruta_storage: string | null
  motivo_sin_firma: string | null; cantidad_firmada: number; equipos: EquipoJ[]; operacion_clave: string
  /** Lo que vio el cliente al firmar (revisión de 7efbf50); vacío en justificantes sin esa lista. */
  equipos_vistos?: { texto: string; cantidad: number; equipo_id?: number | null }[]
  /** #322: lo que movió de verdad la recogida (su evento); null en entregas y en recogidas anteriores. */
  equipos_movidos?: { fila: number; equipo_id: number | null; cantidad: number }[] | null
  /** #322: qué acredita ese acto de firma (recogida: TRASLADO y, solo con la cláusula de renovación firmada, ENCARGO; entrega: DEVOLUCION). */
  acredita?: ('TRASLADO' | 'ENCARGO' | 'DEVOLUCION')[]
  /** #322: OPERACION (los equipos de esa operación) o SIN_DETALLE (recogida antigua: no consta qué movió). */
  detalle_equipos?: 'OPERACION' | 'SIN_DETALLE'
  /** 22/12/2026: medio de la entrega (EN_MANO o RECOGE_CLIENTE); null en recogidas, en entregas anteriores o sin la migración. */
  medio_entrega?: 'EN_MANO' | 'RECOGE_CLIENTE' | null }
/** 22/12/2026: envío por mensajería de una entrega (transporte de SALIDA por agencia nuestra). No lleva firma. */
type Envio = { id: number; estado: string; agencia: string | null; seguimiento: string | null; fecha_salida: string | null
  fecha_llegada: string | null; filas: number[] | null }
type Carga = { tipo: 'cargando' } | { tipo: 'sin_tabla' } | { tipo: 'error'; mensaje: string } | { tipo: 'ok'; lista: Justificante[] }

const COLUMNAS = 'id, tipo, fecha, firmado, ruta_storage, motivo_sin_firma, cantidad_firmada, equipos, equipos_vistos, equipos_movidos, acredita, detalle_equipos, operacion_clave'
const MEDIO = { EN_MANO: 'en mano', RECOGE_CLIENTE: 'lo recogió el cliente en el taller' } as const
const ESTADO_ENVIO: Record<string, string> = { EN_CAMINO: 'en camino', RECIBIDO: 'recibido por el cliente', PREVISTO: 'previsto' }

const TIPO = { RECOGIDA: 'Recogida', ENTREGA: 'Entrega' } as const
const fechaCorta = (f: string) => { const [a, m, d] = f.slice(0, 10).split('-'); return `${d}/${m}/${a}` }
const ENTREGA_LINEA = { MISMO: 'el mismo equipo recogido', EQUIVALENTE: 'equivalente revisado', SIN_CONSTANCIA: 'sin constancia del equipo recogido' } as const
const ACREDITA = { TRASLADO: 'traslado de los equipos', ENCARGO: 'encargo de renovación (texto aceptado)', DEVOLUCION: 'devolución' } as const
const textoEquipo = (e: EquipoJ) => `${e.modelo ?? (e.equipo_id ? 'Equipo' : 'Sin identificar')}${e.numero_serie ? ` · nº ${e.numero_serie}` : ''}${e.cantidad > 1 ? ` × ${e.cantidad}` : ''}${e.entrega ? ` (${ENTREGA_LINEA[e.entrega]})` : ''}`

export function JustificantesTrabajo({ cliente, trabajoId, conEnvios = false }: {
  cliente: SupabaseClient; trabajoId: number
  /** En la entrega: también los envíos por mensajería (sin firma: «Enviado por mensajería · agencia · nº»). */
  conEnvios?: boolean
}) {
  const cola = useColaSiHay()
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [envios, setEnvios] = useState<Envio[]>([])
  const [firmas, setFirmas] = useState<Record<number, string | { error: string }>>({})

  const leer = useCallback(() => {
    let vivo = true
    setCarga({ tipo: 'cargando' })
    // Con el medio de la entrega; si la base aún no tiene la columna (migración sin aplicar), sin él.
    const consulta = (cols: string) => cliente.from('justificantes').select(cols).eq('trabajo_id', trabajoId).order('id')
    Promise.resolve(consulta(`${COLUMNAS}, medio_entrega`))
      .then((r) => r.error && (r.error.code === '42703' || /medio_entrega/.test(r.error.message)) ? consulta(COLUMNAS) : r)
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) {
          // Sin la migración aplicada todavía: no hay justificantes que enseñar, sin alarma.
          if (/PGRST205|42P01/.test(`${error.code ?? ''}`) || /does not exist|could not find the table/i.test(error.message)) setCarga({ tipo: 'sin_tabla' })
          else setCarga({ tipo: 'error', mensaje: error.message })
          return
        }
        setCarga({ tipo: 'ok', lista: (data ?? []) as unknown as Justificante[] })
      }, (e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    // Envíos por mensajería del trabajo: solo informan; si no se pueden leer, no se enseñan (sin alarma).
    if (conEnvios) {
      Promise.resolve(cliente.from('transportes').select('id, estado, agencia, seguimiento, fecha_salida, fecha_llegada, filas')
        .eq('trabajo_id', trabajoId).eq('sentido', 'SALIDA').eq('medio', 'AGENCIA_NUESTRA').eq('contenido', 'EQUIPOS').order('id'))
        .then(({ data, error }) => { if (vivo) setEnvios(error ? [] : ((data ?? []) as Envio[]).filter((e) => e.estado !== 'ANULADO')) },
          () => { if (vivo) setEnvios([]) })
    }
    return () => { vivo = false }
  }, [cliente, trabajoId, conEnvios])
  // Cuando un justificante de este móvil llega al servidor, se vuelve a leer la lista (pasa de «en este móvil» a registrado).
  const llegados = (cola?.anotaciones ?? []).filter((a) => (a.operacion === 'justificante_registrar'
    || (conEnvios && a.operacion === 'trabajo_entregar' && a.args.medio === 'MENSAJERIA'))
    && Number(a.args.trabajo_id) === trabajoId && a.estado === 'REGISTRADA').length
  useEffect(() => leer(), [leer, llegados])

  // Las URL de las firmas descargadas se liberan al salir.
  const urls = useRef<string[]>([])
  useEffect(() => () => { urls.current.forEach((u) => URL.revokeObjectURL?.(u)) }, [])

  async function verFirma(j: Justificante) {
    if (!j.ruta_storage) return
    const { data, error } = await cliente.storage.from('firmas').download(j.ruta_storage)
    if (error || !data) { setFirmas((f) => ({ ...f, [j.id]: { error: error?.message ?? 'No se ha podido descargar' } })); return }
    const url = URL.createObjectURL(data)
    urls.current.push(url)
    setFirmas((f) => ({ ...f, [j.id]: url }))
  }

  const enServidor = carga.tipo === 'ok' ? new Set(carga.lista.map((j) => j.operacion_clave)) : new Set<string>()
  const locales = (cola?.anotaciones ?? []).filter((a) => a.operacion === 'justificante_registrar'
    && Number(a.args.trabajo_id) === trabajoId && a.estado !== 'REGISTRADA' && !enServidor.has(String(a.args.operacion)))

  if (carga.tipo === 'sin_tabla' && locales.length === 0 && envios.length === 0) return null
  return (
    <section className="bloque justificantes" aria-labelledby={`justificantes-${trabajoId}`}>
      <h2 id={`justificantes-${trabajoId}`}>Justificantes</h2>
      {locales.length > 0 && (
        <ul className="lista-justificantes" aria-label="Justificantes en este móvil">
          {locales.map((a) => (
            <li key={a.clave}>
              <strong>{a.args.tipo === 'ENTREGA' ? 'Entrega' : 'Recogida'}</strong> · {a.args.firmado ? 'firmado' : `sin firma (${String(a.args.motivo ?? '')})`}
              {' '}<span className={`insignia ${a.estado === 'RECHAZADA' ? 'insignia-error' : 'insignia-aviso'}`}>{TEXTO_ESTADO_FOTO[a.estado]}</span>
              {a.estado === 'RECHAZADA' && a.ultimo_error && <div className="error pequeno">{a.ultimo_error}</div>}
            </li>
          ))}
        </ul>
      )}
      {carga.tipo === 'cargando' && <p className="suave">Cargando…</p>}
      {carga.tipo === 'error' && (
        <p className="error" role="alert">No se han podido leer los justificantes: {carga.mensaje}{' '}
          <button type="button" className="secundario" onClick={() => leer()}>Reintentar</button></p>
      )}
      {envios.length > 0 && (
        <ul className="lista-justificantes" aria-label="Envíos por mensajería">
          {envios.map((e) => (
            <li key={`envio-${e.id}`}>
              <strong>Entrega{e.fecha_salida ? ` del ${fechaCorta(e.fecha_salida)}` : ''}</strong> · {textoEnvio(e.agencia, e.seguimiento)}
              <div className="suave pequeno">Sin firma: se da por entregado al dárselo a la agencia. Envío {ESTADO_ENVIO[e.estado] ?? e.estado.toLowerCase()}
                {e.fecha_llegada ? ` (${fechaCorta(e.fecha_llegada)})` : ''} · {e.filas?.length ?? 0} {(e.filas?.length ?? 0) === 1 ? 'línea' : 'líneas'} de equipos.</div>
            </li>
          ))}
        </ul>
      )}
      {carga.tipo === 'ok' && carga.lista.length === 0 && locales.length === 0 && envios.length === 0 && <p className="suave">Todavía no hay justificantes de este trabajo.</p>}
      {carga.tipo === 'ok' && carga.lista.length > 0 && (
        <ul className="lista-justificantes" aria-label="Justificantes registrados">
          {carga.lista.map((j) => {
            // #322 (dictamen R13 sobre f517ffe): en una recogida se compara con lo que movió de verdad (su evento);
            // si no consta (recogidas anteriores, entregas), con el registro. Solo informa: no bloquea nada.
            const movidos = Array.isArray(j.equipos_movidos) && j.equipos_movidos.length > 0 ? j.equipos_movidos : null
            const suma = movidos ? movidos.reduce((s, e) => s + (e.cantidad ?? 1), 0) : j.equipos.reduce((s, e) => s + (e.cantidad ?? 1), 0)
            const firma = firmas[j.id]
            return (
              <li key={j.id}>
                <strong>{TIPO[j.tipo]} del {fechaCorta(j.fecha)}</strong>{j.medio_entrega ? ` (${MEDIO[j.medio_entrega]})` : ''} · {j.firmado ? 'firmado por el cliente' : <>sin firma: {j.motivo_sin_firma}</>}
                {j.acredita && j.acredita.length > 0 && (
                  <div className="suave pequeno">Acredita: {j.acredita.map((a) => ACREDITA[a]).join(' y ')}</div>
                )}
                {!j.firmado && (
                  <div className="suave pequeno">Sin firma: deja constancia del movimiento y del motivo; no acredita autorización ni encargo.</div>
                )}
                {j.equipos_vistos && j.equipos_vistos.length > 0 && (
                  <div className="pequeno">Lo que vio el cliente: {j.equipos_vistos.map((v) => `${v.texto}${v.cantidad > 1 ? ` × ${v.cantidad}` : ''}`).join('; ')}</div>
                )}
                {j.detalle_equipos === 'SIN_DETALLE'
                  ? <div className="suave pequeno">Recogida anterior sin detalle: no consta qué equipos movió (no se atribuyen los del plan).</div>
                  : <div className="suave pequeno">{j.equipos_vistos?.length ? 'En el registro: ' : ''}{j.equipos.map(textoEquipo).join('; ') || 'Sin equipos'}</div>}
                {movidos && (
                  <div className="suave pequeno">Movido en esta recogida: {movidos.reduce((s, e) => s + (e.cantidad ?? 1), 0)} {movidos.reduce((s, e) => s + (e.cantidad ?? 1), 0) === 1 ? 'unidad' : 'unidades'}</div>
                )}
                {(() => {
                  // Identidad (revisión de 5bfaf38): los equipos identificados que vio el cliente frente a los del registro.
                  const vistos = new Set((j.equipos_vistos ?? []).map((v) => v.equipo_id).filter((x): x is number => x != null))
                  // #322 (P1 de R13 sobre ab71893): en una recogida con lo que movió de verdad (su evento), la identidad se compara
                  // con eso, como la cantidad; la copia de filas puede seguir «sin identificar» aunque el equipo sí se recogiera.
                  const registro = new Set((movidos ?? j.equipos).map((e) => e.equipo_id).filter((x): x is number => x != null))
                  // Un equipo identificado que vio el cliente y no está en el registro = sustitución. (Que el registro tenga
                  // además equipos identificados después, de los que el cliente vio «sin identificar», es normal.)
                  const distintos = [...vistos].some((x) => !registro.has(x))
                  return distintos ? <p className="aviso-linea pequeno">Para información: los equipos identificados del registro no son los mismos que vio el cliente al firmar (por ejemplo, se entregó un equipo revisado equivalente).</p> : null
                })()}
                {j.detalle_equipos !== 'SIN_DETALLE' && suma !== j.cantidad_firmada && (
                  <p className="aviso-linea pequeno">El cliente vio {j.cantidad_firmada} {j.cantidad_firmada === 1 ? 'equipo' : 'equipos'}; {movidos ? `la recogida movió ${suma}` : `constan ${suma} en el registro`}.</p>
                )}
                {j.firmado && (firma == null
                  ? <button type="button" className="secundario" onClick={() => void verFirma(j)}>Ver firma</button>
                  : typeof firma === 'string'
                    ? <img className="firma-imagen" src={firma} alt={`Firma del cliente · ${TIPO[j.tipo].toLowerCase()} del ${fechaCorta(j.fecha)}`} />
                    : <p className="error pequeno" role="alert">No se ha podido ver la firma: {firma.error}</p>)}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
