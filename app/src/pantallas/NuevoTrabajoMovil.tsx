// «Nuevo trabajo» del técnico en el móvil (decisiones de administración del 21/12 y del 23/12/2026; guarda de verdad desde el 01/01/2027). [C-MÓVIL]
// CUATRO tipos, en este orden: Reparación, Diagnóstico, Instalación y Trabajo interno. El nombre sale del catálogo (trabajo_tipos), nunca
// de un texto escrito aquí (R6). «Diagnóstico» abre una Reparación (decisión 1 bis del 21/12) y lo dice en la descripción.
// Presupuesto, Incidencia (Expediente SAT) y el resto, en la oficina.
// Va por la cola del móvil (operación `trabajo_abrir`, la misma función que usa la oficina). El trabajo queda a nombre del técnico y «por
// confirmar» hasta que la oficina lo revisa (trabajos_por_confirmar, migración 20270101160000). Sin esa migración aplicada no se guarda
// nada y se dice: nunca simula éxito. No es `trabajos/nuevo` (la de la oficina).
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { buscarDestinos, cargarDestinos, type Destino } from '../lib/avisos'
import { useCola } from '../lib/cola/ProveedorCola'
import { nombreTipo, useCatalogoCompleto } from '../lib/tiposTrabajo'
import { nivelDetalle, textoEquipoNuevo, tipoPorCodigo, type CodigoTipo, type EquipoNuevo } from '../lib/nuevoTrabajo'
import { TABLA_POR_CONFIRMAR } from '../lib/porConfirmar'
import { useHayTabla } from '../lib/tablaNueva'
import { codigoTrabajo } from '../lib/trabajoCodigo'

/** Los cuatro tipos que abre el técnico, en este orden (decisión de administración del 23/12). `fase`: abre una Reparación en esa fase. */
export const TIPOS_TECNICO: { codigo: CodigoTipo; fase?: string }[] = [
  { codigo: 'REP' }, { codigo: 'DIA', fase: 'diagnóstico' }, { codigo: 'INS' }, { codigo: 'INT' },
]

export const TEXTO_PROXIMAMENTE = 'Próximamente: falta ponerlo en marcha en la oficina. Por ahora no se crea nada: si lo necesitas ya, pide a la oficina que lo abra.'
const SIN_PLAN = '-'
const MAX_TEXTO = 1000
const PREGUNTA: Partial<Record<CodigoTipo, string>> = {
  REP: '¿Qué le pasa?', DIA: '¿Qué hay que mirar?', INS: '¿Qué hay que instalar?', INT: '¿Qué hay que hacer?',
}
const nombreCentro = (d: Destino) => d.texto.replace(/^Centro (\S+) sin plan · /, '$1 · ')

export function NuevoTrabajoMovil({ cliente }: { cliente: SupabaseClient }) {
  const { tipos } = useCatalogoCompleto(cliente)
  const { anotar, anotaciones } = useCola()
  const disponible = useHayTabla(cliente, TABLA_POR_CONFIRMAR, 'trabajo_id')
  const [codigo, setCodigo] = useState<CodigoTipo | null>(null)
  const [destinos, setDestinos] = useState<Destino[] | { error: string } | null>(null)
  const [busca, setBusca] = useState('')
  const [centro, setCentro] = useState<Destino | null>(null)
  const [plan, setPlan] = useState('')                          // '': sin elegir; SIN_PLAN: sin plan
  const [equipos, setEquipos] = useState<EquipoNuevo[] | null>(null)
  const [marcados, setMarcados] = useState<number[]>([])
  const [otros, setOtros] = useState('1')                       // equipos sin identificar
  const [descripcion, setDescripcion] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** La anotación del trabajo recién abierto: la pantalla dice si se ha enviado, si espera cobertura o si no se ha aplicado. */
  const [hecho, setHecho] = useState<string | null>(null)
  const [vez, setVez] = useState(0)

  const nombreDe = (c: CodigoTipo) => tipos.find((t) => t.codigo === c)?.nombre ?? nombreTipo(c)
  const reparacion = nombreDe('REP')
  const conCentro = codigo !== null && codigo !== 'INT'
  const conEquipos = codigo === 'REP' || codigo === 'DIA'

  const pedirDestinos = disponible === true && conCentro
  useEffect(() => {
    if (!pedirDestinos || Array.isArray(destinos)) return
    let vivo = true
    cargarDestinos(cliente).then((d) => { if (vivo) setDestinos(d) }).catch((e: Error) => { if (vivo) setDestinos({ error: e.message }) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, pedirDestinos, vez])
  const encontrados = useMemo(() => (Array.isArray(destinos)
    ? buscarDestinos(destinos.filter((d) => d.plan_id === null && d.centroActivo !== false), busca, 8) : []), [destinos, busca])
  const planes = useMemo(() => (Array.isArray(destinos) && centro
    ? destinos.filter((d) => d.plan_id !== null && d.centro_id === centro.centro_id && d.activo !== false).map((d) => d.plan_id!) : []), [destinos, centro])

  const centroId = centro?.centro_id ?? null
  useEffect(() => {
    setEquipos(null); setMarcados([])
    if (centroId === null || !conEquipos) return
    let vivo = true
    void cliente.from('equipos').select('id, modelo, numero_serie').eq('centro_id', centroId).eq('activo', true).order('id').limit(200)
      .then(({ data, error: e }) => { if (vivo && !e) setEquipos((data ?? []) as EquipoNuevo[]) })
    return () => { vivo = false }
  }, [cliente, centroId, conEquipos])

  /** Reparación y diagnóstico: el plan del centro si solo hay uno. Una instalación va sin plan salvo que se elija. */
  const planPropuesto = planes.length === 0 || codigo === 'INS' ? SIN_PLAN : planes.length === 1 ? planes[0] : ''
  const planElegido = plan || planPropuesto
  const elegirTipo = (c: CodigoTipo) => { setCodigo(codigo === c ? null : c); setPlan(''); setError(null) }
  const elegirCentro = (d: Destino | null) => { setCentro(d); setPlan(''); setBusca(''); setOtros('1'); setError(null) }
  const marcar = (id: number) => {
    const n = marcados.includes(id) ? marcados.filter((x) => x !== id) : [...marcados, id]
    setMarcados(n)
    // Por defecto, un equipo sin identificar mientras no se marca ninguno; al marcar el primero, ninguno más.
    if (marcados.length === 0 && n.length > 0 && otros === '1') setOtros('0')
    if (n.length === 0 && otros === '0') setOtros('1')
  }

  async function crear(ev: FormEvent) {
    ev.preventDefault()
    if (!codigo || disponible !== true || ocupado) return
    const texto = descripcion.trim()
    const sueltos = Number(otros || '0')
    if (conCentro && !centro) { setError('Elige el centro.'); return }
    if (conCentro && !planElegido) { setError('Elige el plan, o «Sin plan».'); return }
    if (conCentro && (!Number.isInteger(sueltos) || sueltos < 0 || sueltos > 200)) { setError('El número de equipos no vale.'); return }
    const total = conCentro ? marcados.length + sueltos : 0
    if (conCentro && total < 1) { setError('Marca un equipo o indica cuántos son.'); return }
    if (!texto) { setError('Escribe qué pasa: la oficina lo necesita para confirmarlo.'); return }
    const plan_id = conCentro && planElegido !== SIN_PLAN ? planElegido : null
    const abre: CodigoTipo = codigo === 'DIA' ? 'REP' : codigo
    setOcupado(true)
    setError(null)
    try {
      const clave = await anotar('trabajo_abrir', {
        plan_id, tipo: (tipoPorCodigo(abre, tipos) ?? tipoPorCodigo(abre)!).tipo_valor,
        nivel_detalle: conCentro ? nivelDetalle(total, marcados.length) : 'SIN_CANTIDAD', cantidad: conCentro ? total : null,
        descripcion: codigo === 'DIA' ? `Diagnóstico: ${texto}` : texto,
        equipos: conCentro ? [...marcados].sort((a, b) => a - b) : [], centro_id: conCentro && !plan_id ? centro!.centro_id : null,
      }, `Nuevo trabajo · ${nombreDe(codigo)}${centro && conCentro ? ` · ${nombreCentro(centro)}` : ''}`)
      setHecho(clave)
    } catch (e) { setError((e as Error).message) } finally { setOcupado(false) }
  }
  const otra = () => { setHecho(null); setCodigo(null); elegirCentro(null); setDescripcion('') }

  const anotacion = hecho ? anotaciones.find((a) => a.clave === hecho) : undefined
  if (hecho) {
    const rechazada = anotacion?.estado === 'RECHAZADA'
    const id = anotacion?.estado === 'REGISTRADA' ? Number(anotacion.resultado) : null
    return (
      <section className="nuevo-movil">
        <p className="nm-volver"><Link to="/mis-trabajos">← Mis trabajos</Link></p>
        <h1>Nuevo trabajo</h1>
        {rechazada ? <p className="error" role="alert">No se ha abierto el trabajo: {anotacion?.ultimo_error ?? 'el servidor no lo ha aceptado'}</p>
          : id ? <p className="nm-hecho" role="status"><strong>Abierto: {codigoTrabajo(id)}.</strong> Está a tu nombre. La oficina lo confirmará; mientras, puedes trabajar en él.</p>
          : <p className="nm-hecho" role="status"><strong>Anotado en este móvil.</strong> Se envía solo en cuanto haya cobertura. Después saldrá en «Mis trabajos».</p>}
        <div className="nm-pie">
          {rechazada ? <button type="button" className="nm-crear" onClick={() => setHecho(null)}>Corregirlo</button>
            : <Link className="boton nm-crear" to="/mis-trabajos">Ir a Mis trabajos</Link>}
          <button type="button" className="secundario nm-crear" onClick={otra}>Abrir otro trabajo</button>
        </div>
      </section>
    )
  }

  return (
    <section className="nuevo-movil">
      <p className="nm-volver"><Link to="/mis-trabajos">← Mis trabajos</Link></p>
      <h1>Nuevo trabajo</h1>
      <p className="suave">Quedará a tu nombre y la oficina lo confirmará.</p>

      {disponible === false && (
        <p className="nm-aviso" role="note">
          <strong>Todavía no se pueden abrir trabajos desde el móvil.</strong> Puedes ver los tipos que tendrás, pero no se guarda nada.
        </p>
      )}

      <section aria-labelledby="nm-tipos">
        <h2 id="nm-tipos" className="nm-titulo">Tipo de trabajo</h2>
        <div className="nm-destacados" role="group" aria-label="Tipos de trabajo">
          {TIPOS_TECNICO.map((d) => (
            <button key={d.codigo} type="button" className="nm-tipo nm-destacado" aria-pressed={codigo === d.codigo} data-tipo={d.codigo}
              onClick={() => elegirTipo(d.codigo)}>
              <span className="nm-icono"><IconoTipoTrabajo codigo={d.codigo} /></span>
              <strong>{nombreDe(d.codigo)}</strong>
              {d.fase && <span className="nm-nota">Abre una {reparacion} en fase de {d.fase}</span>}
            </button>
          ))}
        </div>
      </section>

      <form className="nm-datos" onSubmit={(e) => void crear(e)} aria-label="Datos del trabajo">
        {disponible === true && codigo && (
          <>
            {conCentro && (centro ? (
              <div className="nm-centro">
                <span><span className="nm-titulo">Centro</span><strong>{nombreCentro(centro)}</strong></span>
                <button type="button" className="secundario" onClick={() => elegirCentro(null)}>Cambiar</button>
              </div>
            ) : (
              <div className="nm-buscar">
                <label className="campo">Cliente o centro
                  <input type="search" value={busca} autoComplete="off" placeholder="Nombre, código o localidad" onChange={(e) => setBusca(e.target.value)} />
                </label>
                {destinos === null ? <p className="suave pequeno">Cargando los centros…</p>
                  : !Array.isArray(destinos) ? (
                    <p className="aviso-linea" role="status">No se han podido leer los centros: hace falta cobertura.
                      {' '}<button type="button" className="secundario" onClick={() => { setDestinos(null); setVez((n) => n + 1) }}>Reintentar</button></p>
                  ) : busca.trim() === '' ? null
                  : encontrados.length === 0 ? <p className="suave pequeno">Ningún centro coincide. Si es un cliente nuevo, lo da de alta la oficina.</p>
                  : <ul className="nm-resultados">{encontrados.map((d) => (
                    <li key={d.centro_id}><button type="button" className="secundario" onClick={() => elegirCentro(d)}>{nombreCentro(d)}</button></li>
                  ))}</ul>}
              </div>
            ))}
            {conCentro && centro && (
              <>
                {planes.length > 0 && (
                  <label className="campo">Plan de mantenimiento
                    <select value={planElegido} onChange={(e) => setPlan(e.target.value)}>
                      {planElegido === '' && <option value="">Elige…</option>}
                      {planes.map((p) => <option key={p} value={p}>{p}</option>)}
                      <option value={SIN_PLAN}>Sin plan</option>
                    </select>
                  </label>
                )}
                {conEquipos && equipos && equipos.length > 0 && (
                  <fieldset className="campo nm-equipos">
                    <legend>¿Qué equipos?</legend>
                    {equipos.map((e) => (
                      <label key={e.id}><input type="checkbox" checked={marcados.includes(e.id)} onChange={() => marcar(e.id)} /> {textoEquipoNuevo(e)}</label>
                    ))}
                  </fieldset>
                )}
                <label className="campo">{conEquipos && equipos && equipos.length > 0 ? 'Otros equipos que no están en la lista' : '¿Cuántos equipos?'}
                  <input type="number" inputMode="numeric" min={0} max={200} value={otros} onChange={(e) => setOtros(e.target.value)} />
                </label>
              </>
            )}
            {(!conCentro || centro) && (
              <label className="campo">{PREGUNTA[codigo] ?? 'Descripción'}
                <textarea rows={3} maxLength={MAX_TEXTO} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
              </label>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="nm-pie">
          {/* Una sola acción principal. Sin la parte de la base, desactivada y con el motivo: nunca simula que se ha creado. */}
          <button type="submit" className="nm-crear" disabled={disponible !== true || ocupado || !codigo || (conCentro && !centro)}
            aria-describedby={disponible === false ? 'nm-proximamente' : undefined}>{ocupado ? 'Guardando…' : 'Crear trabajo'}</button>
          {disponible === false && <p id="nm-proximamente" className="nm-proximamente">{TEXTO_PROXIMAMENTE}</p>}
        </div>
      </form>
    </section>
  )
}
