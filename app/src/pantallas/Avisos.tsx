// Pantalla de oficina: avisos (#114), las llamadas recibidas de clientes. Separada de «Llamadas»
// (confirmar visitas). Registrar, apuntar el envío de un presupuesto y cerrar con resolución: solo
// con las funciones de la base de datos, con su clave y el mismo criterio de reintento que los datos
// maestros (una clave por acción y la misma en sus reintentos).
import { TEXTO_RESPUESTA } from '../lib/avisosTrabajo'
import { CabeceraPantalla } from '../componentes/ui/CabeceraPantalla'
import { ListosParaEntregar } from '../componentes/ListosParaEntregar'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { Insignia, type TonoInsignia } from '../componentes/ui/Piezas'
import { hoyEnEspana } from '../lib/fechas'
import { TecnicoAlAbrir } from '../componentes/Tecnicos'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { useCatalogoCompleto } from '../lib/tiposTrabajo'
import type { CodigoTipo } from '../lib/nuevoTrabajo'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import {
  EFECTO_TIPO, TEXTO_TIPO, TIPOS_AVISO, TIPOS_EDITABLES, TIPO_TRABAJO_PROPUESTO, abreTrabajo, antiguedad, rechazoRegistrar, tipoTrabajoEnviado,
  tiposTrabajoAviso, trabajoDelAviso, buscarDestinos, cambiosAviso, cargarDestinos, cerrar, editar, leerAvisosAbiertos, leerAvisosCerrados,
  presupuestoEnviado, registrar, tipoYPlanEditables, validarAviso, validarEdicion,
  type Aviso, type BorradorEdicion, type Destino, type NuevoAviso as NuevoAvisoDatos, type TipoAviso,
} from '../lib/avisos'

export const TONO_TIPO: Record<TipoAviso, TonoInsignia> = {
  INCIDENCIA: 'error', PEDIDO_MANTENIMIENTO: 'aviso', REPARACION: 'info', PRESUPUESTO: 'neutra',
}
const fechaCorta = (d: string) => d.split('-').reverse().join('/')
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function Avisos({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const estado = params.get('estado') === 'cerrados' ? 'CERRADO' : 'ABIERTO'
  const tipo = (TIPOS_AVISO as string[]).includes(params.get('tipo') ?? '') ? params.get('tipo') as TipoAviso : null
  const nuevo = params.get('nuevo') === '1'
  const [lista, setLista] = useState<{ de: string; avisos: Aviso[]; hayMas?: boolean } | { de: string; error: string } | null>(null)
  const [trayendo, setTrayendo] = useState(false)
  const [errorMas, setErrorMas] = useState<string | null>(null)
  // Los cerrados se piden ya filtrados por tipo; los abiertos se leen todos y se filtran aquí.
  const de = estado === 'CERRADO' ? `CERRADO ${tipo ?? ''}` : 'ABIERTO'
  const [aviso, setAviso] = useState<{ texto: string; trabajoId: number | null } | null>(null)

  const leer = useCallback(() => {
    let vivo = true
    setErrorMas(null)
    ;(estado === 'CERRADO' ? leerAvisosCerrados(cliente, tipo) : leerAvisosAbiertos(cliente).then((avisos) => ({ avisos, hayMas: false })))
      .then((r) => { if (vivo) setLista({ de, ...r }) })
      .catch((e: Error) => { if (vivo) setLista({ de, error: e.message }) })
    return () => { vivo = false }
  }, [cliente, estado, tipo, de])
  useEffect(() => leer(), [leer])

  async function masAntiguos() {
    if (!lista || !('avisos' in lista) || trayendo) return
    setTrayendo(true); setErrorMas(null)
    try {
      const r = await leerAvisosCerrados(cliente, tipo, lista.avisos.length)
      setLista((l) => (l && 'avisos' in l && l.de === de
        ? { de, hayMas: r.hayMas, avisos: [...l.avisos, ...r.avisos.filter((a) => !l.avisos.some((x) => x.id === a.id))] } : l))
    } catch (e) { setErrorMas((e as Error).message) } finally { setTrayendo(false) }
  }

  const cambiar = (k: string, v: string | null) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v); else n.delete(k)
    setParams(n, { replace: true })
  }
  const visibles = lista && 'avisos' in lista && lista.de === de ? lista.avisos.filter((a) => !tipo || a.tipo === tipo)
    .sort((a, b) => Number(!!b.por_decidir_desde) - Number(!!a.por_decidir_desde)) : null

  return (
    <section className="avisos">
      <CabeceraPantalla etiqueta="Planificar" titulo="Avisos" sub="Lo que piden los clientes. Se cierran solos al entregar."
        acciones={!nuevo && <button onClick={() => { setAviso(null); cambiar('nuevo', '1') }}>Nuevo aviso</button>} />
      {aviso && (
        <p className="aviso-linea" role="status">
          {aviso.texto}
          {aviso.trabajoId != null && <> Trabajo: <Link className="mono" to={`/trabajos/${aviso.trabajoId}`}>{codigoTrabajo(aviso.trabajoId)}</Link>.</>}
        </p>
      )}
      {estado === 'ABIERTO' && !nuevo && <ListosParaEntregar cliente={cliente} />}
      {nuevo && (
        <NuevoAviso cliente={cliente} perfil={perfil} planInicial={params.get('plan')}
          alCancelar={() => { const n = new URLSearchParams(params); n.delete('nuevo'); n.delete('plan'); setParams(n, { replace: true }) }}
          alRegistrar={(texto, trabajoId) => {
            setAviso({ texto, trabajoId })
            const n = new URLSearchParams(params); n.delete('nuevo'); n.delete('plan'); n.delete('estado'); setParams(n, { replace: true })
            leer()
          }} />
      )}

      <div className="cp-linea">
        <nav className="pestanas" aria-label="Estado de los avisos">
          <Link to="/avisos" aria-current={estado === 'ABIERTO' ? 'page' : undefined}>Abiertos</Link>
          <Link to="/avisos?estado=cerrados" aria-current={estado === 'CERRADO' ? 'page' : undefined}>Cerrados</Link>
        </nav>
        <label className="campo filtro-tipo"><span>Tipo</span>
          <select value={tipo ?? ''} onChange={(e) => cambiar('tipo', e.target.value || null)}>
            <option value="">Todos</option>
            {TIPOS_AVISO.map((t) => <option key={t} value={t}>{TEXTO_TIPO[t]}</option>)}
          </select>
        </label>
      </div>
      {!lista || lista.de !== de ? <p className="suave">Cargando los avisos…</p>
        : 'error' in lista ? <p className="error" role="alert">No se han podido leer los avisos: {lista.error}</p>
        : visibles!.length === 0 ? <p>{`No hay avisos ${estado === 'ABIERTO' ? 'abiertos' : 'cerrados'}${tipo ? ' de este tipo' : ''}.`}
          {tipo && <>{' '}<button type="button" className="secundario" onClick={() => cambiar('tipo', null)}>Ver todos</button></>}</p>
        : (
          <ul className="lista-avisos">
            {visibles!.map((a) => <AvisoItem key={a.id} a={a} cliente={cliente} perfil={perfil} alCambiar={leer} />)}
          </ul>
        )}
      {lista && 'avisos' in lista && lista.de === de && lista.hayMas && (
        <p><button type="button" className="secundario" disabled={trayendo} onClick={() => void masAntiguos()}>{trayendo ? 'Cargando…' : 'Ver avisos más antiguos'}</button></p>
      )}
      {errorMas && <p className="error" role="alert">No se han podido leer los avisos más antiguos: {errorMas}</p>}
    </section>
  )
}

/** Un aviso de la lista, con sus acciones si está abierto. */
export function AvisoItem({ a, cliente, perfil, alCambiar, sinPlan = false }: {
  a: Aviso; cliente: SupabaseClient; perfil: Perfil; alCambiar: () => void; sinPlan?: boolean
}) {
  const [modo, setModo] = useState<'cerrar' | 'presupuesto' | 'editar' | null>(null)
  // #299: oficina y administración corrigen un aviso (textos siempre; tipo y plan solo abierto y no en reparación).
  const puedeEditar = perfil.rol === 'oficina' || perfil.rol === 'administracion'
  const [texto, setTexto] = useState('')
  const [fecha, setFecha] = useState(hoyEnEspana())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const claves = useRef({ cerrar: new ClaveGuardado(), presupuesto: new ClaveGuardado(), editar: new ClaveGuardado() })

  async function hacer(cual: 'cerrar' | 'presupuesto' | 'editar', huella: unknown[],
    llamar: (clave: string) => ReturnType<typeof cerrar>) {
    setOcupado(true)
    setError(null)
    const k = claves.current[cual]
    const r = await llamar(k.para(JSON.stringify(huella)))
    setOcupado(false)
    if (!r.error) { k.olvidar(); setModo(null); setTexto(''); alCambiar(); return }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
    if (/ya está cerrado/i.test(r.error.message ?? '')) alCambiar()        // lo cerró otra persona
  }

  const enviarCierre = (ev: FormEvent) => {
    ev.preventDefault()
    const res = texto.trim()
    if (!res) return
    void hacer('cerrar', [a.id, res], (clave) => cerrar(cliente, perfil.id, clave, a.id, res))
  }
  const enviarPresupuesto = (ev: FormEvent) => {
    ev.preventDefault()
    if (!fecha) return
    void hacer('presupuesto', [a.id, fecha], (clave) => presupuestoEnviado(cliente, perfil.id, clave, a.id, fecha))
  }

  // Con plan, su número ya lleva el cliente y el centro; sin plan, el código se dice aparte.
  const donde = [a.cliente, a.centro, a.poblacion, a.plan_id ? null : `${a.cliente_codigo}-${a.centro_numero}`].filter(Boolean).join(' · ')
  return (
    <li className={`tarjeta-aviso tipo-${a.tipo.toLowerCase()}`} aria-label={`Aviso ${a.id}`}>
      <div className="aviso-cabeza">
        <Insignia tono={TONO_TIPO[a.tipo]}>{TEXTO_TIPO[a.tipo]}</Insignia>
        {a.estado === 'ABIERTO' && a.por_decidir_desde && <Insignia tono="aviso">Por decidir</Insignia>}
        <span className="suave pequeno">
          {a.estado === 'ABIERTO' ? `Recibido ${antiguedad(a.dias_abierto)}` : `Cerrado el ${fechaHora(a.cerrado_en ?? a.recibido_en)}`}
          {' · '}{fechaHora(a.recibido_en)}
        </span>
      </div>
      <p className="aviso-descripcion">{a.descripcion}</p>
      {!sinPlan && (
        <div className="aviso-donde">
          <span>{donde}</span>{' · '}{a.plan_id ? <Link className="mono" to={`/planes/${a.plan_id}`}>{a.plan_id}</Link> : <span className="suave">Sin plan</span>}
        </div>
      )}
      <div className="suave pequeno">
        {[a.quien_llama && `Llamó ${a.quien_llama}`, a.telefono].filter(Boolean).join(' · ') || 'Sin datos de quien llamó'}
        {a.trabajo_id != null && <> · Trabajo <Link className="mono" to={`/trabajos/${a.trabajo_id}`}>{codigoTrabajo(a.trabajo_id)}</Link></>}
        {a.tipo === 'PRESUPUESTO' && <> · {a.presupuesto_enviado_en ? `Presupuesto enviado el ${fechaCorta(a.presupuesto_enviado_en)}` : 'Presupuesto sin enviar'}</>}
      </div>
      {a.estado === 'ABIERTO' && a.respuesta && <p className="aviso-resolucion"><strong>El técnico dice:</strong> {TEXTO_RESPUESTA[a.respuesta]}{a.respuesta_nota ? `. ${a.respuesta_nota}` : ''}</p>}
      {a.estado === 'ABIERTO' && a.enganchado !== undefined && a.trabajo_id != null && a.tipo !== 'PRESUPUESTO' && (
        <p className="suave pequeno">{!a.por_decidir_desde ? 'Se cerrará solo al entregar los equipos de ese trabajo.'
          : a.respuesta === 'SIGUE' ? 'Los equipos ya están entregados y el fallo sigue. Abre otro trabajo (el aviso pasa a él) o cierra el aviso.'
          : 'El trabajo ya está entregado y nadie ha dicho si está resuelto. Ciérralo con lo que sepas, o abre otro trabajo.'}</p>
      )}
      {a.estado === 'CERRADO' && a.resolucion && <p className="aviso-resolucion"><strong>Resolución:</strong> {a.resolucion}</p>}

      {a.estado === 'CERRADO' && modo === null && puedeEditar && (
        <div className="botones">
          <button className="secundario discreto" aria-label={`Editar aviso ${a.id}`} onClick={() => { setError(null); setModo('editar') }}>Editar</button>
        </div>
      )}
      {a.estado === 'ABIERTO' && modo === null && (
        <div className="botones">
          {a.tipo === 'PRESUPUESTO' && (
            <button className="secundario" onClick={() => { setError(null); setModo('presupuesto') }}>
              {a.presupuesto_enviado_en ? 'Cambiar fecha de envío' : 'Presupuesto enviado'}
            </button>
          )}
          {a.plan_id && a.tipo !== 'PEDIDO_MANTENIMIENTO' && (
            <Link className="boton secundario" to={`/salidas/nueva?aviso=${a.id}`} title="Abre una salida nueva con este aviso ya añadido">Preparar salida</Link>
          )}
          {a.tipo === 'PRESUPUESTO' && a.presupuesto_enviado_en && (
            <>
              <button className="secundario" onClick={() => { setError(null); setTexto('Presupuesto aceptado.'); setModo('cerrar') }}>Aceptado</button>
              <button className="secundario" onClick={() => { setError(null); setTexto('Presupuesto rechazado.'); setModo('cerrar') }}>Rechazado</button>
            </>
          )}
          <button className="secundario" onClick={() => { setError(null); setTexto(''); setModo('cerrar') }}>Cerrar aviso</button>
          {puedeEditar && <button className="secundario discreto" aria-label={`Editar aviso ${a.id}`} onClick={() => { setError(null); setModo('editar') }}>Editar</button>}
        </div>
      )}
      {modo === 'cerrar' && (
        <form onSubmit={enviarCierre} aria-label="Cerrar aviso" className="form-aviso">
          <label className="campo">Resolución (obligatoria)
            <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          {(a.tipo === 'INCIDENCIA' || a.tipo === 'PEDIDO_MANTENIMIENTO') &&
            <p className="suave pequeno">Al cerrarlo, el plan deja de estar en P1 por este aviso.</p>}
          <div className="botones">
            <button type="submit" disabled={ocupado || !texto.trim()}>{ocupado ? 'Cerrando…' : 'Cerrar aviso'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {modo === 'presupuesto' && (
        <form onSubmit={enviarPresupuesto} aria-label="Presupuesto enviado" className="form-aviso">
          <label className="campo">Fecha de envío
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <div className="botones">
            <button type="submit" disabled={ocupado || !fecha}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </form>
      )}
      {modo === 'editar' && (
        <EditarAviso a={a} cliente={cliente} ocupado={ocupado} error={error}
          alCancelar={() => { setError(null); setModo(null) }}
          alGuardar={(b) => {
            const mal = validarEdicion(a, b)
            if (mal) { setError(mal); return }
            const c = cambiosAviso(a, b)
            void hacer('editar', [a.id, c], (clave) => editar(cliente, perfil.id, clave, a.id, c))
          }} />
      )}
      {error && modo !== 'editar' && <p className="error" role="alert">{error}</p>}
    </li>
  )
}

/** Alta de un aviso: buscar plan o centro, tipo, quién llama, teléfono y descripción. */
type BorradorAviso = NuevoAvisoDatos

function NuevoAviso({ cliente, perfil, planInicial, alCancelar, alRegistrar }: {
  cliente: SupabaseClient; perfil: Perfil; planInicial: string | null; alCancelar: () => void
  alRegistrar: (texto: string, trabajoId: number | null) => void
}) {
  // Un aviso sin confirmar (se perdió la respuesta) conserva su clave y su borrador por cuenta: al
  // volver a abrir el formulario se recupera y el reintento no registra el aviso dos veces. Mientras
  // siga sin confirmar, el formulario queda fijo: solo se puede repetir el mismo envío (cambiar una
  // errata antes crearía un segundo aviso con otra clave).
  const [clave] = useState(() => new ClaveGuardado<BorradorAviso>(`ko-mto-aviso:${perfil.id}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  const [destinos, setDestinos] = useState<Destino[] | { error: string } | null>(null)
  const [busca, setBusca] = useState(planInicial ?? '')
  const [destino, setDestino] = useState<Destino | null>(pendiente?.destino ?? null)
  const [tipo, setTipo] = useState<TipoAviso | ''>(pendiente?.tipo ?? '')
  const [quien, setQuien] = useState(pendiente?.quien_llama ?? '')
  const [telefono, setTelefono] = useState(pendiente?.telefono ?? '')
  const [descripcion, setDescripcion] = useState(pendiente?.descripcion ?? '')
  const [tecnicoElegido, setTecnicoElegido] = useState(pendiente?.tecnico_id ?? '')
  // H5: tipo de trabajo que se abre con el aviso ('' = no abrir; en una reparación siempre hay uno, REP de entrada).
  const [tipoTrabajo, setTipoTrabajo] = useState<CodigoTipo | ''>(pendiente?.tipo_trabajo ?? (pendiente?.tipo === 'REPARACION' ? 'REP' : ''))
  /** 01/01/2027: resuelto en la propia llamada (null: no). */
  const [resuelto, setResuelto] = useState<string | null>(pendiente?.resuelto ?? null)
  const { tipos: catalogo } = useCatalogoCompleto(cliente)
  const tiposPosibles = useMemo(() => tiposTrabajoAviso(catalogo, !!destino?.plan_id), [catalogo, destino])
  /** El propuesto para ese tipo de aviso si se puede abrir sobre el destino; si no, el primero posible. */
  const propuesto = (t: TipoAviso | ''): CodigoTipo | '' => {
    if (!t) return ''
    const p = TIPO_TRABAJO_PROPUESTO[t]
    return tiposPosibles.some((x) => x.codigo === p) ? p : (tiposPosibles[0]?.codigo ?? p)
  }
  const cambiarTipo = (t: TipoAviso | '') => {
    setTipo(t)
    setTipoTrabajo(t === 'REPARACION' ? 'REP' : '')
    if (t === 'REPARACION') setResuelto(null)
  }
  const abre = !!tipo && abreTrabajo({ tipo, tipo_trabajo: tipoTrabajo || null })
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    cargarDestinos(cliente).then((d) => {
      if (!vivo) return
      setDestinos(d)
      if (planInicial && !pendiente) setDestino(d.find((x) => x.plan_id === planInicial) ?? null)
    }).catch((e: Error) => { if (vivo) setDestinos({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, planInicial])

  const encontrados = useMemo(() => (Array.isArray(destinos) ? buscarDestinos(destinos, busca) : []), [destinos, busca])

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    // Sin confirmar: se repite EXACTAMENTE el envío pendiente (el formulario está fijo).
    const datos = sinConfirmar && pendiente ? pendiente
      : { tipo: tipo || undefined, destino: destino ?? undefined, quien_llama: quien, telefono, descripcion, tecnico_id: tecnicoElegido || null,
          tipo_trabajo: resuelto !== null ? null : tipoTrabajo || null, resuelto }
    const mal = validarAviso(datos)
    if (mal || !datos.tipo || !datos.destino) { setError(mal); return }
    const tipoTrabajoDatos = datos.tipo_trabajo ?? (datos.tipo === 'REPARACION' ? 'REP' : null)
    const a: NuevoAvisoDatos = { tipo: datos.tipo, destino: datos.destino, quien_llama: datos.quien_llama, telefono: datos.telefono, descripcion: datos.descripcion,
      ...(datos.resuelto != null ? { resuelto: datos.resuelto.trim() } : {}),
      tipo_trabajo: tipoTrabajoDatos,
      tecnico_id: abreTrabajo({ tipo: datos.tipo, tipo_trabajo: tipoTrabajoDatos }) ? datos.tecnico_id ?? null : null }
    // Sin técnico ni tipo de trabajo elegidos, la huella es la de siempre: un aviso pendiente de antes de #306 (o de H5) se recupera con su clave.
    const enviado = tipoTrabajoEnviado(a)
    const huella = JSON.stringify([a.tipo, a.destino.plan_id, a.destino.centro_id, a.quien_llama.trim(), a.telefono.trim(), a.descripcion.trim(),
      ...(a.tecnico_id ? [a.tecnico_id] : []), ...(enviado ? [`tipo_trabajo:${enviado}`] : []),
      ...(a.resuelto != null ? [`resuelto:${a.resuelto}`] : [])])
    let k: string
    try {
      k = clave.para(huella, a)
    } catch (e) {
      if (e instanceof GuardadoPendiente) { setSinConfirmar(true); setError(e.message); return }
      throw e
    }
    setOcupado(true)
    const r = await registrar(cliente, perfil.id, k, a)
    if (!r.error) {
      // H5: el aviso queda enlazado al trabajo que abrió (avisos.trabajo_id); se lee para enlazarlo como T-nnnnn. Mientras se lee,
      // el formulario sigue «ocupado» y la clave sigue guardada: otro clic en ese intervalo no puede registrar un segundo aviso.
      const avisoId = Number(r.data)
      const cual = `${TEXTO_TIPO[a.tipo]} · ${a.destino.plan_id ?? a.destino.texto}`
      if (a.resuelto != null) {
        // Resuelto en la llamada: se cierra seguido. Si eso falla, el aviso ya está anotado y se cierra desde la lista.
        const c = await cerrar(cliente, perfil.id, crypto.randomUUID(), avisoId, a.resuelto)
        clave.olvidar()
        alRegistrar(c.error ? `Aviso registrado (${cual}), pero no se ha podido cerrar: ${textoError(c)} Ciérralo en la lista.` : `Aviso registrado y cerrado: ${cual}.`, null)
        return
      }
      // También sin abrir trabajo: si el plan ya tenía uno en marcha, la base engancha el aviso a él.
      const trabajoId = Number.isInteger(avisoId) ? await trabajoDelAviso(cliente, avisoId) : null
      clave.olvidar()
      alRegistrar(`Aviso registrado: ${cual}.`, trabajoId)
      return
    }
    setOcupado(false)
    // Rechazo seguro propio del registro (servidor sin la función con tipo de trabajo, o un segundo mantenimiento abierto en el plan).
    const rechazo = rechazoRegistrar(r)
    if (rechazo) { clave.olvidar(); setSinConfirmar(false); setError(rechazo); return }
    if (esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
    setError(textoError(r))
  }

  return (
    <div className="bloque nuevo-aviso">
      <h2>Nuevo aviso</h2>
      {sinConfirmar && (
        <p className="aviso-linea" role="status">
          Hay un aviso sin confirmar con estos datos (no llegó la respuesta). Los datos quedan fijos hasta saber si se registró:
          pulsa «Comprobar y registrar». Si ya se registró, no se repetirá; después podrás cerrarlo o registrar otro.
        </p>
      )}
      <form onSubmit={(ev) => void guardar(ev)} aria-label="Nuevo aviso" className="form-aviso">
        <fieldset className="sin-marco" disabled={sinConfirmar || ocupado}>
        {destino ? (
          <p className="destino-elegido">
            <span><strong>Para:</strong> {destino.texto}</span>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setDestino(null)}>Cambiar</button>
          </p>
        ) : (
          <fieldset className="campo">
            <legend>Plan o cliente (obligatorio)</legend>
            <input type="search" aria-label="Buscar plan o cliente" value={busca} placeholder="ID del plan, cliente, centro o población"
              onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
            {destinos === null ? <p className="suave pequeno">Cargando planes y centros…</p>
              : 'error' in destinos ? <p className="error">No se han podido leer los planes: {destinos.error}</p>
              : busca.trim() && encontrados.length === 0 ? <p className="suave pequeno">Ninguno coincide.</p>
              : (
                <ul className="destinos">
                  {encontrados.map((d) => (
                    <li key={`${d.plan_id ?? 'c'}:${d.centro_id}`}>
                      <button type="button" className="secundario" onClick={() => setDestino(d)}>{d.texto}</button>
                    </li>
                  ))}
                </ul>
              )}
          </fieldset>
        )}
        <label className="campo">Tipo (obligatorio)
          <select value={tipo} onChange={(e) => cambiarTipo(e.target.value as TipoAviso | '')}>
            <option value="">Elige…</option>
            {TIPOS_AVISO.map((t) => <option key={t} value={t}>{TEXTO_TIPO[t]}</option>)}
          </select>
        </label>
        {tipo && <p className="suave pequeno">{EFECTO_TIPO[tipo]}</p>}
        {tipo && tipo !== 'REPARACION' && destino && (
          <>
            <label className="filtro-casilla">
              <input type="checkbox" checked={resuelto !== null} onChange={(e) => { setResuelto(e.target.checked ? '' : null); if (e.target.checked) setTipoTrabajo('') }} />
              {' '}Resuelto en la llamada
            </label>
            {resuelto !== null && (
              <label className="campo">Cómo se ha resuelto (obligatorio)
                <textarea rows={2} value={resuelto} onChange={(e) => setResuelto(e.target.value)} />
              </label>
            )}
          </>
        )}
        {tipo && destino && resuelto === null && (
          <fieldset className="campo abrir-trabajo">
            <legend>Abrir trabajo</legend>
            {tipo === 'REPARACION' ? (
              <p className="suave pequeno">Una reparación siempre abre un trabajo. Elige de qué tipo (de entrada, Reparación).</p>
            ) : (
              <label className="filtro-casilla">
                <input type="checkbox" checked={!!tipoTrabajo}
                  onChange={(e) => setTipoTrabajo(e.target.checked ? propuesto(tipo) : '')} />
                {' '}Abrir un trabajo con este aviso
              </label>
            )}
            {abre && (
              <label className="campo">Tipo de trabajo que se abre
                <select value={tipoTrabajo} onChange={(e) => setTipoTrabajo(e.target.value as CodigoTipo)}>
                  {tipoTrabajo && !tiposPosibles.some((t) => t.codigo === tipoTrabajo) && (
                    <option value={tipoTrabajo}>{catalogo.find((t) => t.codigo === tipoTrabajo)?.nombre ?? tipoTrabajo} (no encaja con el destino)</option>
                  )}
                  {tiposPosibles.map((t) => (
                    <option key={t.codigo} value={t.codigo}>{t.nombre}{t.codigo === TIPO_TRABAJO_PROPUESTO[tipo] ? ' (propuesto)' : ''}</option>
                  ))}
                </select>
              </label>
            )}
            <p className="suave pequeno">
              {abre ? 'Al registrar el aviso se abre el trabajo y el aviso queda enlazado a él (T-nnnnn). Pulsar dos veces no abre dos trabajos.'
                : 'Sin marcar, solo se apunta el aviso; el trabajo se puede abrir después desde «Trabajos».'}
            </p>
          </fieldset>
        )}
        {abre && destino?.plan_id && (
          <TecnicoAlAbrir cliente={cliente} planId={destino.plan_id} valor={tecnicoElegido} cambiar={setTecnicoElegido} deshabilitado={sinConfirmar} />
        )}
        <div className="fila-campos">
          <label className="campo">Quién llama
            <input value={quien} onChange={(e) => setQuien(e.target.value)} autoComplete="off" />
          </label>
          <label className="campo">Teléfono
            <input type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} autoComplete="off" />
          </label>
        </div>
        <label className="campo">Descripción (obligatoria)
          <textarea rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="botones">
          <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : sinConfirmar ? 'Comprobar y registrar' : 'Registrar aviso'}</button>
          <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
        </div>
      </form>
    </div>
  )
}

/** #299: corregir un aviso. Tipo y plan solo con el aviso abierto y nunca en una reparación. */
function EditarAviso({ a, cliente, ocupado, error, alCancelar, alGuardar }: {
  a: Aviso; cliente: SupabaseClient; ocupado: boolean; error: string | null
  alCancelar: () => void; alGuardar: (b: BorradorEdicion) => void
}) {
  const conTipo = tipoYPlanEditables(a)
  const [b, setB] = useState<BorradorEdicion>({
    tipo: a.tipo, destino: { plan_id: a.plan_id, centro_id: a.centro_id }, quien_llama: a.quien_llama ?? '',
    telefono: a.telefono ?? '', descripcion: a.descripcion, resolucion: a.resolucion ?? '',
  })
  const [textoDestino, setTextoDestino] = useState(a.plan_id ?? `${a.cliente_codigo}-${a.centro_numero} · ${[a.cliente, a.centro].filter(Boolean).join(' · ')}`)
  const [eligiendo, setEligiendo] = useState(false)
  const [destinos, setDestinos] = useState<Destino[] | { error: string } | null>(null)
  const [busca, setBusca] = useState('')
  useEffect(() => {
    if (!eligiendo || destinos) return
    let vivo = true
    cargarDestinos(cliente).then((d) => { if (vivo) setDestinos(d) }).catch((e: Error) => { if (vivo) setDestinos({ error: e.message }) })
    return () => { vivo = false }
  }, [eligiendo, destinos, cliente])
  const encontrados = useMemo(() => (Array.isArray(destinos) ? buscarDestinos(destinos, busca) : []), [destinos, busca])
  const pon = (c: Partial<BorradorEdicion>) => setB((x) => ({ ...x, ...c }))
  const sinCambios = Object.keys(cambiosAviso(a, b)).length === 0

  return (
    <form className="form-aviso" aria-label={`Editar aviso ${a.id}`} onSubmit={(ev) => { ev.preventDefault(); alGuardar(b) }}>
      <fieldset className="sin-marco" disabled={ocupado}>
        {conTipo ? (
          <>
            <label className="campo">Tipo
              <select value={b.tipo} onChange={(e) => pon({ tipo: e.target.value as TipoAviso })}>
                {TIPOS_EDITABLES.map((t) => <option key={t} value={t}>{TEXTO_TIPO[t]}</option>)}
              </select>
            </label>
            {b.tipo !== a.tipo && <p className="suave pequeno">{EFECTO_TIPO[b.tipo]}</p>}
            {eligiendo ? (
              <fieldset className="campo">
                <legend>Plan o cliente</legend>
                <input type="search" aria-label="Buscar plan o cliente" value={busca} placeholder="ID del plan, cliente, centro o población"
                  onChange={(e) => setBusca(e.target.value)} autoComplete="off" />
                {destinos === null ? <p className="suave pequeno">Cargando planes y centros…</p>
                  : 'error' in destinos ? <p className="error">No se han podido leer los planes: {destinos.error}</p>
                  : busca.trim() && encontrados.length === 0 ? <p className="suave pequeno">Ninguno coincide.</p>
                  : (
                    <ul className="destinos">
                      {encontrados.map((d) => (
                        <li key={`${d.plan_id ?? 'c'}:${d.centro_id}`}>
                          <button type="button" className="secundario"
                                  onClick={() => { pon({ destino: { plan_id: d.plan_id, centro_id: d.centro_id } }); setTextoDestino(d.texto); setEligiendo(false) }}>{d.texto}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                <button type="button" className="secundario" onClick={() => setEligiendo(false)}>Dejar el que estaba</button>
              </fieldset>
            ) : (
              <p className="destino-elegido">
                <span><strong>Para:</strong> {textoDestino}</span>
                <button type="button" className="secundario" onClick={() => setEligiendo(true)}>Cambiar plan</button>
              </p>
            )}
          </>
        ) : (
          <p className="suave pequeno">
            {a.estado === 'CERRADO' ? 'Aviso cerrado: se corrigen los datos y la resolución; el tipo y el plan ya no cambian.'
              : a.tipo === 'REPARACION' ? 'Una reparación no cambia de tipo ni de plan: ya abrió su trabajo. Si está mal, ciérrala y gestiona el trabajo.'
              : 'Este aviso ya abrió un trabajo: no cambia de tipo ni de plan. Si está mal, ciérralo y gestiona el trabajo.'}
          </p>
        )}
        <div className="fila-campos">
          <label className="campo">Quién llama
            <input value={b.quien_llama} onChange={(e) => pon({ quien_llama: e.target.value })} autoComplete="off" />
          </label>
          <label className="campo">Teléfono
            <input type="tel" value={b.telefono} onChange={(e) => pon({ telefono: e.target.value })} autoComplete="off" />
          </label>
        </div>
        <label className="campo">Descripción (obligatoria)
          <textarea rows={3} value={b.descripcion} onChange={(e) => pon({ descripcion: e.target.value })} />
        </label>
        {a.estado === 'CERRADO' && (
          <label className="campo">Resolución (obligatoria)
            <textarea rows={2} value={b.resolucion} onChange={(e) => pon({ resolucion: e.target.value })} />
          </label>
        )}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="botones">
        <button type="submit" disabled={ocupado || sinCambios}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={alCancelar}>Cancelar</button>
      </div>
    </form>
  )
}
