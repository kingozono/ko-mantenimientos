// Ficha de un dato maestro (#109): datos, alta y cambio (solo administración), registros que cuelgan
// de él, propuestas de corrección (centros) e historial de altas y cambios.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import { CampoDato } from '../componentes/CampoDato'
import { NotasCentroBloque } from '../componentes/NotasCentro'
import { PlanosCentro } from '../componentes/PlanosCentro'
import { ConfiguracionEquipo } from '../componentes/ConfiguracionEquipo'
import { FotosEquipo } from '../componentes/FotosEquipo'
import { TrabajosDelPlan } from '../componentes/TrabajosDelPlan'
import { PiezasModelo } from '../componentes/PiezasModelo'
import { CoberturaPlan } from '../componentes/CoberturaPlan'
import { PlanesCentro } from '../componentes/PlanesCentro'
import {
  CAMPOS_CORRECCION, DEF, ETIQUETA_CORRECCION, aTexto, camposDe, crear, datosAlta, diferencias, editar, inicioAlta,
  anidado, esCambioAjeno, esTabla, leerHijos, leerHistorial, leerPropuestas, textoBaja, leerRegistro, listar, mostrar, proponer,
  type Campo, type CampoCorreccion, type EntradaHistorial, type Fila, type Tabla,
  siguienteNumeroCentro,
} from '../lib/datosMaestros'
import { ClaveGuardado, GuardadoPendiente, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { codigoPropuesto } from '../lib/zonasArbol'
import { camposConZonaDependiente } from '../lib/zonasCentro'

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const textosDe = (tabla: Tabla, fila: Fila, alta = false) =>
  Object.fromEntries(camposDe(tabla, alta).map((c) => [c.nombre, aTexto(c, fila[c.nombre])]))

export function DatoFicha({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const { tabla, registro } = useParams()
  if (!esTabla(tabla) || !registro) return <section><h1>Dato no válido</h1><p><Link to="/datos">Volver a los datos</Link></p></section>
  // Una ficha por usuario y registro: al cambiar de registro (o de cuenta) no quedan borradores.
  return <Ficha key={`${perfil.id}:${tabla}:${registro}`} cliente={cliente} perfil={perfil} tabla={tabla} registro={registro} />
}

type Carga = { tipo: 'cargando' } | { tipo: 'no_existe' } | { tipo: 'error'; mensaje: string } | { tipo: 'ok'; fila: Fila }

/** En equipos, el campo «Modelo» sugiere los modelos activos del catálogo (#152). */
function useCamposConModelos(cliente: SupabaseClient, tabla: Tabla, base: Campo[]): Campo[] {
  const [modelos, setModelos] = useState<string[]>([])
  useEffect(() => {
    if (tabla !== 'equipos') return
    let vivo = true
    listar(cliente, 'modelos_equipos')
      .then((f) => { if (vivo) setModelos(f.filter((m) => m.activo !== false).map((m) => String(m.nombre))) })
      .catch(() => { /* sin sugerencias se escribe igual */ })
    return () => { vivo = false }
  }, [cliente, tabla])
  return modelos.length ? base.map((c) => (c.nombre === 'modelo' ? { ...c, sugerencias: modelos } : c)) : base
}

/**
 * En centros, el campo «Zona» es un desplegable que depende del código postal (#518): aquí se cargan
 * las zonas (son pocas) y la regla de cuáles se ofrecen vive en `lib/zonasCentro`.
 */
function useZonas(cliente: SupabaseClient, tabla: Tabla): Fila[] {
  const [zonas, setZonas] = useState<Fila[]>([])
  useEffect(() => {
    if (tabla !== 'centros') return
    let vivo = true
    listar(cliente, 'zonas')
      .then((f) => { if (vivo) setZonas(f) })
      .catch(() => { /* sin zonas el campo se queda como estaba */ })
    return () => { vivo = false }
  }, [cliente, tabla])
  return zonas
}

function Ficha({ cliente, perfil, tabla, registro }: { cliente: SupabaseClient; perfil: Perfil; tabla: Tabla; registro: string }) {
  const admin = perfil.rol === 'administracion'
  const def = DEF[tabla]
  const campos = useCamposConModelos(cliente, tabla, camposDe(tabla, false))
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  const [textos, setTextos] = useState<Record<string, string>>({})
  // 22/12 (administración): tras dar de alta un cliente, su ficha lo dice y ofrece añadir sus centros debajo.
  const estadoNav = useLocation().state as { aviso?: unknown } | null
  const [aviso, setAviso] = useState<string | null>(() => (typeof estadoNav?.aviso === 'string' ? estadoNav.aviso : null))
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [historial, setHistorial] = useState<EntradaHistorial[] | null>(null)
  const [hijos, setHijos] = useState<{ tabla: Tabla; filas: Fila[] }[]>([])
  // #323: en la ficha de un plan, los equipos de su centro (con alta directa).
  const [equiposCentro, setEquiposCentro] = useState<Fila[]>([])
  const [pendientes, setPendientes] = useState(0)
  const clave = useRef(new ClaveGuardado())
  const zonas = useZonas(cliente, tabla)
  const camposVista = useMemo(
    () => camposConZonaDependiente(campos, zonas, textos.codigo_postal ?? '', textos.zona_codigo ?? '', textos.provincia ?? ''),
    [campos, zonas, textos.codigo_postal, textos.zona_codigo, textos.provincia])

  // Lee el registro y deja el formulario con sus valores: son los «antes» que se mandarán al guardar.
  const leer = useCallback(async () => {
    try {
      const fila = await leerRegistro(cliente, tabla, registro)
      if (!fila) { setCarga({ tipo: 'no_existe' }); return }
      setCarga({ tipo: 'ok', fila })
      setTextos(textosDe(tabla, fila))
      if (tabla === 'planes' && fila.centro_id != null) {
        leerHijos(cliente, 'centros', String(fila.centro_id))
          .then((h) => setEquiposCentro(h.find((x) => x.tabla === 'equipos')?.filas ?? []))
          .catch(() => setEquiposCentro([]))
      }
    } catch (e) {
      setCarga({ tipo: 'error', mensaje: (e as Error).message })
    }
    leerHistorial(cliente, tabla, registro).then(setHistorial).catch(() => setHistorial([]))
    leerHijos(cliente, tabla, registro).then(setHijos).catch(() => setHijos([]))
    if (tabla === 'centros') leerPropuestas(cliente, Number(registro)).then((p) => setPendientes(p.length)).catch(() => setPendientes(0))
  }, [cliente, tabla, registro])
  useEffect(() => { void leer() }, [leer])
  // Tras el alta de un centro desde la ficha del cliente: solo se releen los centros (lo que se esté
  // escribiendo en los datos del cliente no se pierde).
  const releerHijos = useCallback(() => leerHijos(cliente, tabla, registro).then(setHijos).catch(() => { /* la lista se queda como estaba */ }),
    [cliente, tabla, registro])

  if (carga.tipo === 'cargando') return <p className="suave">Cargando…</p>
  if (carga.tipo === 'no_existe') return <section><h1>No existe</h1><p><Link to={`/datos?tabla=${tabla}`}>Volver a {def.etiqueta.toLowerCase()}</Link></p></section>
  if (carga.tipo === 'error') return <section><h1>{def.etiqueta}</h1><p className="error" role="alert">No se ha podido leer: {carga.mensaje}</p></section>
  const original = carga.fila

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setAviso(null)
    setError(null)
    const d = diferencias(campos, original, textos)
    if ('error' in d) { setError(d.error); return }
    if (Object.keys(d.cambios).length === 0) { setAviso('No hay cambios que guardar.'); return }
    setOcupado(true)
    const k = clave.current.para(JSON.stringify([tabla, registro, d.cambios, d.antes]))
    const r = await editar(cliente, perfil.id, k, tabla, registro, d.cambios, d.antes)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      setAviso('Guardado.')
      await leer()
      return
    }
    if (esCambioAjeno(r)) {
      clave.current.olvidar()
      await leer()
      setError('Otra persona ha cambiado este dato desde que lo abriste. Se ha vuelto a cargar con sus valores actuales: revisa y vuelve a guardar.')
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  const hijo = (t: Tabla) => hijos.find((h) => h.tabla === t)?.filas ?? []
  // Al dar de baja un centro o un cliente, sus planes dejan de salir en Vencimientos (#173).
  const activos = (t: Tabla) => hijo(t).filter((f) => f.activo !== false).length
  const bajaNueva = original.activo !== false && textos.activo === 'no'
    ? tabla === 'centros'
      ? `Al guardar, ${activos('planes') === 1 ? 'su plan deja' : `sus ${activos('planes')} planes dejan`} de salir en Vencimientos (los planes no cambian: vuelven si reactivas el centro).`
      : tabla === 'clientes'
        ? `Al guardar, los planes de ${activos('centros') === 1 ? 'su centro activo dejan' : `sus ${activos('centros')} centros activos dejan`} de salir en Vencimientos (no cambian: vuelven si reactivas el cliente).`
        : tabla === 'planes' ? 'Al guardar, el plan deja de salir en Vencimientos.' : null
    : null
  return (
    <section className="datos ficha-dato">
      <p className="suave pequeno migas-dato">
        <Link to={`/datos?tabla=${tabla}`}>← {def.etiqueta}</Link>
        {/* PC-Q (13:15): desde la ficha del centro, volver a la de su cliente. */}
        {tabla === 'centros' && original.cliente_id != null && (
          <>{' · '}<Link to={`/datos/clientes/${encodeURIComponent(String(original.cliente_id))}`}>← Cliente</Link>
            {anidado(original, 'clientes', 'nombre') ? <span> {String(anidado(original, 'clientes', 'codigo_erp') ?? '')} {String(anidado(original, 'clientes', 'nombre'))}</span> : null}</>
        )}
      </p>
      <TituloSeccion etiqueta={def.singular} titulo={def.titulo(original) || registro} sub={def.detalle(original) || undefined} />
      {textoBaja(tabla, original) && <p><Insignia tono="neutra">{textoBaja(tabla, original)}</Insignia></p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="bloque">
        <h2>Datos</h2>
        {admin ? (
          <form onSubmit={(ev) => void guardar(ev)} aria-label={`Editar ${def.singular}`} className={tabla === 'planes' ? 'form-dato form-plan' : 'form-dato'}>
            {campos.some((c) => c.obligatorio) && <p className="suave pequeno nota-obligatorio"><span className="obligatorio" aria-hidden="true">*</span> Obligatorio</p>}
            {tabla === 'planes' ? (
              // #340: la ficha del plan, en grupos con orden lógico (mismo orden de tabulación que se ve).
              gruposPlan(campos).map((g) => (
                <fieldset key={g.clase} className={`grupo-plan ${g.clase}`}>
                  <legend>{g.titulo}</legend>
                  {g.campos.map((c) => (
                    <CampoDato key={c.nombre} campo={c} valor={textos[c.nombre] ?? ''} desactivado={ocupado} filas={c.tipo === 'largo' ? 4 : undefined}
                      cambiar={(v) => setTextos((t) => ({ ...t, [c.nombre]: v }))} />
                  ))}
                  {g.clase === 'grupo-estado' && <p className="suave pequeno nota-baja">Dar de baja: quita «Activo». Nada se borra.</p>}
                </fieldset>
              ))
            ) : camposVista.map((c) => (
              <CampoDato key={c.nombre} campo={c} valor={textos[c.nombre] ?? ''} desactivado={ocupado}
                cambiar={(v) => setTextos((t) => ({ ...t, [c.nombre]: v }))} />
            ))}
            {bajaNueva && <p className="aviso-linea" role="status">{bajaNueva}</p>}
            <div className="botones">
              <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
              <button type="button" className="secundario" disabled={ocupado}
                onClick={() => { setTextos(textosDe(tabla, original)); setError(null); setAviso(null) }}>Deshacer</button>
            </div>
            {/* 21/12: un equipo se da de baja (o de alta otra vez) desde su ficha, con motivo; aquí ya no se cambia «Activo». */}
            {tabla === 'equipos'
              ? <p className="suave pequeno">Para dar de baja o de alta este equipo, usa «Dar de baja» en <Link to={`/equipos/${registro}`}>su ficha</Link>.</p>
              : tabla !== 'planes' && <p className="suave pequeno">Dar de baja: quita «{campos.find((c) => c.nombre === 'activo')?.etiqueta ?? 'Activo'}». Nada se borra.</p>}
          </form>
        ) : (
          <dl className="datos-lectura">
            {DEF[tabla].campos.filter((c) => c.tipo !== 'referencia').map((c) => (
              <div key={c.nombre}><dt>{c.etiqueta}</dt><dd>{mostrar(c, original[c.nombre])}</dd></div>
            ))}
          </dl>
        )}
      </div>

      {tabla === 'clientes' && (
        <CentrosCliente filas={hijo('centros')} alta={admin ? { cliente, perfil, clienteId: registro, alCrear: releerHijos } : null} />
      )}
      {tabla === 'centros' && (
        <>
          {/* 22/12 (administración): cada plan con Tipo de SAT, vencimiento, equipos y otros datos útiles. */}
          <PlanesCentro cliente={cliente} filas={hijo('planes')}
            alta={admin ? `/datos/planes/nuevo?centro_id=${encodeURIComponent(registro)}` : null} />
          <Hijos titulo="Equipos" tabla="equipos" filas={hijo('equipos')}
            alta={admin ? `/datos/equipos/nuevo?centro_id=${encodeURIComponent(registro)}` : null} />
          <NotasCentroBloque cliente={cliente} perfil={perfil} centroId={Number(registro)} fila={original} alGuardar={() => void leer()} />
          <PlanosCentro cliente={cliente} perfil={perfil} centroId={Number(registro)} />
          <ProponerCorreccion cliente={cliente} perfil={perfil} centroId={Number(registro)} fila={original}
            pendientes={pendientes} alProponer={() => setPendientes((n) => n + 1)} />
        </>
      )}

      {/* #545: escandallo del modelo. Oficina y administración lo cambian (la ruta ya es solo de oficina). */}
      {tabla === 'modelos_equipos' && (
        <PiezasModelo cliente={cliente} usuarioId={perfil.id} modeloId={Number(registro)}
          puedeCambiar={perfil.rol === 'administracion' || perfil.rol === 'oficina'} />
      )}
      {tabla === 'equipos' && <ConfiguracionEquipo cliente={cliente} equipoId={Number(registro)} admin={admin} />}
      {/* #339: fotos de la etiqueta, solo lectura (la foto oficial necesita migración y «aprobado»). */}
      {tabla === 'equipos' && <FotosEquipo cliente={cliente} equipoId={Number(registro)} />}

      {tabla === 'planes' && original.centro_id != null && (
        <Hijos titulo="Equipos del centro" tabla="equipos" filas={equiposCentro}
          nota="El alta deja el equipo en el centro de este plan (no lo vincula al plan). «Descripción de los equipos» y «Unidades previstas» no crean equipos."
          alta={admin ? `/datos/equipos/nuevo?centro_id=${encodeURIComponent(String(original.centro_id))}&volver=${encodeURIComponent(`/datos/planes/${registro}`)}` : null} />
      )}
      {/* #545: cobertura contratada (TOTAL, SELECT o ninguna); la cambia administración. */}
      {tabla === 'planes' && <CoberturaPlan cliente={cliente} usuarioId={perfil.id} planId={registro} admin={admin} />}
      {tabla === 'planes' && <TrabajosDelPlan cliente={cliente} planId={registro} />}

      <div className="bloque">
        <h2>Historial</h2>
        {historial === null ? <p className="suave">Cargando…</p>
          : historial.length === 0 ? <p className="suave">Sin altas ni cambios hechos desde la app.</p>
          : (
            <ol className="historial-dato">
              {historial.map((h) => (
                <li key={h.id}>
                  <div className="suave pequeno">{fechaHora(h.cuando)} · {h.autor} · {h.tipo === 'dato_crear' ? 'Alta' : 'Cambio'}</div>
                  {h.campos.length === 0 ? <div className="suave pequeno">Sin cambios en los valores.</div> : (
                    <ul>
                      {h.campos.map((c) => {
                        const campo = DEF[tabla].campos.find((x) => x.nombre === c.campo)
                        return (
                          <li key={c.campo}>
                            <strong>{campo?.etiqueta ?? c.campo}</strong>:{' '}
                            {h.tipo === 'dato_crear' ? mostrar(campo, c.despues)
                              : <><span className="antes">{mostrar(campo, c.antes)}</span> → <span className="despues">{mostrar(campo, c.despues)}</span></>}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
      </div>
    </section>
  )
}

function Hijos({ titulo, tabla, filas, alta, nota }: { titulo: string; tabla: Tabla; filas: Fila[]; alta: string | null; nota?: string }) {
  return (
    <div className="bloque">
      <h2>{titulo}</h2>
      {nota && <p className="suave pequeno">{nota}</p>}
      {filas.length === 0 ? <p className="suave">Ninguno.</p> : (
        <ul className="lista-datos">
          {filas.map((f) => (
            <li key={String(f[DEF[tabla].clave])}>
              <Link to={`/datos/${tabla}/${encodeURIComponent(String(f[DEF[tabla].clave]))}`}>{DEF[tabla].titulo(f) || '(sin nombre)'}</Link>
              {f.activo === false && <Insignia tono="neutra">De baja</Insignia>}
            </li>
          ))}
        </ul>
      )}
      {alta && <Link className="boton secundario" to={alta}>Nuevo {DEF[tabla].singular}</Link>}
    </div>
  )
}

export type OrdenCentros = 'nombre' | 'poblacion' | 'zona'
const textoOrden = (v: unknown) => (v == null ? '' : String(v).trim())
/** PC-Q: orden de los centros del cliente. Los vacíos van al final; a igualdad, por número de centro. */
export function ordenarCentros(filas: Fila[], orden: OrdenCentros): Fila[] {
  const clave = (f: Fila) => textoOrden(orden === 'nombre' ? f.nombre : orden === 'poblacion' ? f.poblacion : f.zona_codigo)
  return [...filas].sort((a, b) => {
    const x = clave(a), y = clave(b)
    if (!x !== !y) return x ? -1 : 1
    const c = orden === 'zona' ? x.localeCompare(y, 'es', { numeric: true }) : x.localeCompare(y, 'es', { sensitivity: 'base' })
    return c || textoOrden(a.numero).localeCompare(textoOrden(b.numero), 'es', { numeric: true })
  })
}
export const telefonosLista = (f: Fila) => [f.telefono, f.telefono_movil].map(textoOrden).filter(Boolean)
export const telefonosCentro = (f: Fila) => telefonosLista(f).join(' · ')
/** P2 de R-049: el enlace tel: solo con cifras y un «+» inicial (lo que se ve no cambia). */
export const hrefTelefono = (t: string) => `tel:${t.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '')}`

/** PC-Q (13:12): en la ficha del cliente, cada centro con población, zona y teléfonos; se ordena por nombre, población o zona. */
type AltaEnFicha = { cliente: SupabaseClient; perfil: Perfil; clienteId: string; alCrear: () => Promise<void> }

/** Clave con la que el alta de un centro guarda un envío sin confirmar (la misma que la pantalla de alta). */
const claveAltaCentro = (perfilId: string, clienteId: string) => `ko-mto-alta:${perfilId}:centros:${clienteId}`

/**
 * PC-Q (13:12): en la ficha del cliente, cada centro con población, zona y teléfonos; se ordena por nombre, población o zona.
 * 22/12 (administración): «Añadir centro» abre aquí mismo el alta del centro, con el cliente ya puesto (misma función
 * fn_dato_crear, mismos campos y avisos que la pantalla de alta); al darlo de alta aparece en la lista.
 */
function CentrosCliente({ filas, alta }: { filas: Fila[]; alta: AltaEnFicha | null }) {
  const [orden, setOrden] = useState<OrdenCentros>('nombre')
  const lista = useMemo(() => ordenarCentros(filas, orden), [filas, orden])
  // Si quedó un alta sin confirmar (se perdió la respuesta), el formulario se abre solo para comprobarla.
  const [abierta, setAbierta] = useState(() => alta != null && new ClaveGuardado(claveAltaCentro(alta.perfil.id, alta.clienteId)).hayPendiente())
  const [vez, setVez] = useState(0)
  const [creado, setCreado] = useState<string | null>(null)
  const nuevo = creado ? filas.find((f) => String(f.id) === creado) : undefined
  return (
    <div className="bloque centros-cliente">
      <div className="cabecera-centros">
        <h2>Centros de este cliente</h2>
        {filas.length > 1 && (
          <label className="campo orden-centros">Ordenar por
            <select value={orden} onChange={(e) => setOrden(e.target.value as OrdenCentros)}>
              <option value="nombre">Nombre</option>
              <option value="poblacion">Población</option>
              <option value="zona">Zona</option>
            </select>
          </label>
        )}
      </div>
      {filas.length === 0 ? <p className="suave">Ninguno.</p> : (
        <table className="lista" aria-label="Centros del cliente">
          <thead><tr><th scope="col">Centro</th><th scope="col">Población</th><th scope="col">Zona</th><th scope="col">Teléfonos</th></tr></thead>
          <tbody>
            {lista.map((f) => (
              <tr key={String(f.id)}>
                <td>
                  <Link to={`/datos/centros/${encodeURIComponent(String(f.id))}`}>{DEF.centros.titulo(f) || '(sin nombre)'}</Link>
                  {f.activo === false && <> <Insignia tono="neutra">De baja</Insignia></>}
                </td>
                <td>{textoOrden(f.poblacion) || <span className="suave">—</span>}</td>
                <td>{textoOrden(f.zona_codigo) || <span className="suave">—</span>}</td>
                <td>{telefonosLista(f).length === 0 ? <span className="suave">—</span>
                  : telefonosLista(f).map((t, i) => <span key={t + i}>{i > 0 && ' · '}<a href={hrefTelefono(t)}>{t}</a></span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creado && (
        <p className="aviso-linea" role="status">
          Centro dado de alta{nuevo ? <>: <Link to={`/datos/centros/${encodeURIComponent(creado)}`}>{DEF.centros.titulo(nuevo)}</Link></> : '.'}
        </p>
      )}
      {alta && (abierta ? (
        <Alta key={vez} cliente={alta.cliente} perfil={alta.perfil} tabla="centros" padre={alta.clienteId}
          enLinea={{
            alCrear: async (id) => { setCreado(id); setAbierta(false); await alta.alCrear() },
            alCerrar: () => setAbierta(false),
          }} />
      ) : (
        <button type="button" className="secundario" onClick={() => { setCreado(null); setVez((n) => n + 1); setAbierta(true) }}>
          Añadir centro
        </button>
      ))}
    </div>
  )
}

/** Oficina (y administración) proponen correcciones de dirección y contacto; administración decide. */
function ProponerCorreccion({ cliente, perfil, centroId, fila, pendientes, alProponer }: {
  cliente: SupabaseClient; perfil: Perfil; centroId: number; fila: Fila; pendientes: number; alProponer: () => void
}) {
  const [campo, setCampo] = useState<CampoCorreccion>('direccion')
  const [valor, setValor] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Crea una propuesta: mientras una quede sin confirmar, el formulario queda fijo (otra clave con
  // otros datos crearía una segunda propuesta).
  const clave = useRef(new ClaveGuardado<{ campo: CampoCorreccion; valor: string }>(undefined, { bloquear: true }))
  const [sinConfirmar, setSinConfirmar] = useState(false)
  const fijo = sinConfirmar || ocupado

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setAviso(null)
    setError(null)
    // Sin confirmar: se repite el envío original (el guardado con su clave), no lo que muestre el formulario.
    const envio = (sinConfirmar && clave.current.pendiente()) || { campo, valor: valor.trim() }
    let k: string
    try {
      k = clave.current.para(JSON.stringify([centroId, envio.campo, envio.valor]), envio)
    } catch (e) {
      if (e instanceof GuardadoPendiente) {
        const p = clave.current.pendiente()
        if (p) { setCampo(p.campo); setValor(p.valor) }
        setSinConfirmar(true)
        setError(e.message)
        return
      }
      throw e
    }
    setOcupado(true)
    const r = await proponer(cliente, perfil.id, k, centroId, envio.campo, envio.valor)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      setSinConfirmar(false)
      setAviso(`Propuesta enviada: ${ETIQUETA_CORRECCION[envio.campo]}. Administración la aceptará o rechazará.`)
      setValor('')
      alProponer()
      return
    }
    if (esRechazoDefinitivo(r)) { clave.current.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
    setError(textoError(r))
  }

  return (
    <div className="bloque">
      <h2>Proponer corrección de dirección o contacto</h2>
      {pendientes > 0 && (
        <p className="suave">{pendientes === 1 ? 'Hay 1 propuesta pendiente' : `Hay ${pendientes} propuestas pendientes`} en este centro.{' '}
          <Link to={`/datos/correcciones?centro=${centroId}`}>Ver</Link></p>
      )}
      <form onSubmit={(ev) => void enviar(ev)} aria-label="Proponer corrección" className="form-dato">
        <label className="campo">Campo
          <select value={campo} disabled={fijo} onChange={(e) => setCampo(e.target.value as CampoCorreccion)}>
            {CAMPOS_CORRECCION.map((c) => <option key={c} value={c}>{ETIQUETA_CORRECCION[c]}</option>)}
          </select>
        </label>
        <p className="suave pequeno">Ahora: {mostrar(undefined, fila[campo])}</p>
        <label className="campo">Valor correcto
          <input value={valor} disabled={fijo} onChange={(e) => setValor(e.target.value)} autoComplete="off" />
        </label>
        {sinConfirmar && <p className="suave pequeno">Sin confirmar: los datos quedan fijos hasta saber si la propuesta llegó.</p>}
        <div className="botones">
          <button type="submit" disabled={ocupado || !valor.trim()}>{ocupado ? 'Enviando…' : sinConfirmar ? 'Comprobar y proponer' : 'Proponer'}</button>
        </div>
      </form>
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

/** Alta de un dato maestro (solo administración). Centros, planes y equipos, desde la ficha de quien cuelgan. */
export function DatoAlta({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const { tabla } = useParams()
  const [params] = useSearchParams()
  if (!esTabla(tabla)) return <section><h1>Dato no válido</h1></section>
  if (perfil.rol !== 'administracion') {
    return <section><h1>Solo para administración</h1><p>Las altas de datos maestros las hace administración.</p></section>
  }
  const padre = tabla === 'centros' ? params.get('cliente_id') : tabla === 'planes' || tabla === 'equipos' ? params.get('centro_id') : null
  // Planes y equipos (#171): sin centro, primero se elige el centro.
  if ((tabla === 'planes' || tabla === 'equipos') && !padre) return <ElegirCentro cliente={cliente} tabla={tabla} />
  if (tabla === 'centros' && !padre) {
    return (
      <section><h1>Nuevo {DEF[tabla].singular}</h1>
        <p>Da de alta el centro desde la ficha de su cliente.</p>
        <p><Link to="/datos?tabla=clientes">Ir a la lista</Link></p>
      </section>
    )
  }
  // Zonas (#136): «Nueva zona» desde el árbol propone el código de la rama abierta («99.01.»).
  const zonaPadre = tabla === 'zonas' ? params.get('padre') : null
  const inicial = zonaPadre ? { codigo: codigoPropuesto(zonaPadre) } : undefined
  // #323: alta de un equipo desde la ficha de un plan: al terminar (o al volver), a esa ficha. Solo rutas de fichas de plan.
  const volver = tabla === 'equipos' ? volverSeguro(params.get('volver')) : null
  return <Alta key={`${perfil.id}:${tabla}:${padre ?? ''}:${zonaPadre ?? ''}`} cliente={cliente} perfil={perfil} tabla={tabla} padre={padre}
    inicial={inicial} volver={volver} />
}

/** Solo se vuelve a una ficha de plan de Datos (`/datos/planes/<id>`); cualquier otra cosa se ignora. */
export function volverSeguro(v: string | null): string | null {
  if (!v) return null
  const m = /^\/datos\/planes\/([^/?#\\]+)$/.exec(v)
  if (!m) return null
  try { return `/datos/planes/${encodeURIComponent(decodeURIComponent(m[1]))}` } catch { return null }
}

type Borrador = { textos: Record<string, string>; tocados: string[] }

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const MAX_CENTROS = 50

/** Primer paso del alta de un plan o un equipo desde su pestaña (#171): buscar y elegir el centro. */
function ElegirCentro({ cliente, tabla }: { cliente: SupabaseClient; tabla: 'planes' | 'equipos' }) {
  const [centros, setCentros] = useState<Fila[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    let vivo = true
    listar(cliente, 'centros').then((f) => { if (vivo) setCentros(f.filter((c) => c.activo !== false)) })
      .catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente])
  const texto = sinAcentos(q.trim())
  const encontrados = (centros ?? []).filter((c) => !texto || sinAcentos(`${DEF.centros.titulo(c)} ${DEF.centros.detalle(c)}`).includes(texto))
  return (
    <section className="datos ficha-dato">
      <p className="suave pequeno"><Link to={`/datos?tabla=${tabla}`}>← {DEF[tabla].etiqueta}</Link></p>
      <TituloSeccion etiqueta="Alta" titulo={`Nuevo ${DEF[tabla].singular}`} sub="Primero, el centro donde está." />
      <label className="campo">Buscar el centro
        <input type="search" value={q} autoFocus placeholder="Código del cliente, cliente, centro o población"
          onChange={(e) => setQ(e.target.value)} />
      </label>
      {error ? <p className="error" role="alert">No se han podido leer los centros: {error}</p>
        : centros === null ? <p className="suave">Cargando…</p>
        : encontrados.length === 0 ? <p>Ningún centro activo coincide.</p>
        : (
          <>
            {encontrados.length > MAX_CENTROS && (
              <p className="suave pequeno">{MAX_CENTROS} de {encontrados.length}: escribe más para afinar.</p>
            )}
            <ul className="lista-datos" aria-label="Centros">
              {encontrados.slice(0, MAX_CENTROS).map((c) => (
                <li key={String(c.id)}>
                  <Link to={`/datos/${tabla}/nuevo?centro_id=${encodeURIComponent(String(c.id))}`}>{DEF.centros.titulo(c)}</Link>
                  <span className="suave pequeno"> · {DEF.centros.detalle(c)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
    </section>
  )
}

/** Número de serie para comparar: solo letras y cifras, en mayúsculas («fic 0001» = «FIC-0001»). */
const serieComparable = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')

/** Equipos activos del centro con ese número de serie (aviso; la regla definitiva es #152). */
function mismaSerie(equipos: Fila[], serie: string): Fila[] {
  const s = serieComparable(serie)
  if (!s) return []
  return equipos.filter((e) => e.activo !== false && serieComparable(e.numero_serie) === s)
}

/** Alta dentro de otra ficha (22/12: centros desde la ficha del cliente): sin cabecera y sin cambiar de pantalla. */
type EnLinea = { alCrear: (id: string) => void | Promise<void>; alCerrar: () => void }

function Alta({ cliente, perfil, tabla, padre, inicial, volver, enLinea }: {
  cliente: SupabaseClient; perfil: Perfil; tabla: Tabla; padre: string | null; inicial?: Record<string, string>; volver?: string | null
  enLinea?: EnLinea
}) {
  const navegar = useNavigate()
  const def = DEF[tabla]
  const colPadre = tabla === 'centros' ? 'cliente_id' : 'centro_id'
  const tablaPadre: Tabla = tabla === 'centros' ? 'clientes' : 'centros'
  const campos = useCamposConModelos(cliente, tabla, camposDe(tabla, true).filter((c) => c.tipo !== 'referencia'))
  const [filaPadre, setFilaPadre] = useState<Fila | null | undefined>(padre ? undefined : null)
  // La clave de un alta sin confirmar (y su borrador) se guarda por cuenta, tabla y padre: si se perdió
  // la respuesta y se recarga la pantalla, se recupera y el reintento no duplica el alta.
  // Mientras siga sin confirmar, el formulario queda fijo: solo se puede repetir el mismo envío
  // (corregir antes una errata daría otra clave y un segundo registro).
  const [clave] = useState(() => new ClaveGuardado<Borrador>(`ko-mto-alta:${perfil.id}:${tabla}:${padre ?? ''}`, { bloquear: true }))
  const pendiente = clave.pendiente()
  // Empieza con los valores por defecto de la tabla; solo se envía lo que la persona toca.
  const [textos, setTextos] = useState<Record<string, string>>(() => pendiente?.textos ?? { ...inicioAlta(campos), ...inicial })
  const [tocados, setTocados] = useState<ReadonlySet<string>>(() => new Set(pendiente?.tocados ?? []))
  const [sinConfirmar, setSinConfirmar] = useState(pendiente != null)
  const zonas = useZonas(cliente, tabla)
  const camposVista = useMemo(
    () => camposConZonaDependiente(campos, zonas, textos.codigo_postal ?? '', textos.zona_codigo ?? '', textos.provincia ?? ''),
    [campos, zonas, textos.codigo_postal, textos.zona_codigo, textos.provincia])
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [equiposCentro, setEquiposCentro] = useState<Fila[]>([])
  // #278: números de los centros del cliente (también los de baja) para proponer el siguiente.
  const [numerosCliente, setNumerosCliente] = useState<string[] | null>(null)

  useEffect(() => {
    if (tabla !== 'centros' || !padre) return
    let vivo = true
    leerHijos(cliente, 'clientes', padre).then((hijos) => {
      if (!vivo) return
      const nums = (hijos.find((h) => h.tabla === 'centros')?.filas ?? []).map((f) => String(f.numero ?? ''))
      setNumerosCliente(nums)
      const sig = siguienteNumeroCentro(nums)
      if (sig) {
        setTextos((t) => (t.numero ? t : { ...t, numero: sig }))
        setTocados((t) => new Set([...t, 'numero']))
      }
    }).catch(() => { /* la propuesta es una ayuda: sin ella, el número se escribe a mano */ })
    return () => { vivo = false }
  }, [cliente, padre, tabla])

  useEffect(() => {
    if (tabla !== 'equipos' || !padre) return
    let vivo = true
    leerHijos(cliente, 'centros', padre)
      .then((hijos) => { if (vivo) setEquiposCentro(hijos.find((h) => h.tabla === 'equipos')?.filas ?? []) })
      .catch(() => { /* el aviso es una ayuda: sin él, el alta sigue */ })
    return () => { vivo = false }
  }, [cliente, padre, tabla])

  useEffect(() => {
    if (!padre) return
    let vivo = true
    leerRegistro(cliente, tablaPadre, padre).then((f) => {
      if (!vivo) return
      setFilaPadre(f)
      // ID del plan: empieza por el código del cliente y el número del centro (cccc-cc-).
      const cod = (f?.clientes as Fila | null)?.codigo_erp
      if (tabla === 'planes' && f && cod) setTextos((t) => (t.id ? t : { ...t, id: `${String(cod)}-${String(f.numero)}-` }))
    }).catch(() => { if (vivo) setFilaPadre(null) })
    return () => { vivo = false }
  }, [cliente, padre, tabla, tablaPadre])

  if (padre && filaPadre === undefined) return <p className="suave">Cargando…</p>
  if (padre && filaPadre === null) {
    return enLinea ? <p className="error" role="alert">No se ha podido leer el {DEF[tablaPadre].singular} para dar de alta el {def.singular}.</p>
      : <section><h1>Nuevo {def.singular}</h1><p className="error">No existe el {DEF[tablaPadre].singular} {padre}.</p></section>
  }

  const nombrePlan = volver ? decodeURIComponent(volver.slice('/datos/planes/'.length)) : null
  const repetidos = tabla === 'equipos' ? mismaSerie(equiposCentro, textos.numero_serie ?? '') : []
  const numeroUsado = tabla === 'centros' && numerosCliente !== null && !!textos.numero && numerosCliente.includes(textos.numero.trim())
  const sinNumeros = tabla === 'centros' && numerosCliente !== null && siguienteNumeroCentro(numerosCliente) === null

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    setError(null)
    if (ocupado) return
    const d = datosAlta(campos, textos, tocados)
    if ('error' in d) { setError(d.error); return }
    const datos: Fila = padre ? { ...d.datos, [colPadre]: Number(padre) } : d.datos
    let k: string
    try {
      k = clave.para(JSON.stringify([tabla, datos]), { textos, tocados: [...tocados] })
    } catch (e) {
      if (e instanceof GuardadoPendiente) {
        const p = clave.pendiente()
        if (p) { setTextos(p.textos); setTocados(new Set(p.tocados)) }
        setSinConfirmar(true)
        setError(e.message)
        return
      }
      throw e
    }
    setOcupado(true)
    const r = await crear(cliente, perfil.id, k, tabla, datos)
    setOcupado(false)
    if (!r.error && r.data != null) {
      clave.olvidar()
      if (enLinea) { await enLinea.alCrear(String(r.data)); return }
      // 22/12: tras el alta de un cliente, su ficha avisa de que debajo se añaden sus centros.
      navegar(volver ?? `/datos/${tabla}/${encodeURIComponent(String(r.data))}`,
        tabla === 'clientes' ? { state: { aviso: 'Cliente dado de alta. Añade sus centros abajo, en «Centros de este cliente».' } } : undefined)
      return
    }
    if (esRechazoDefinitivo(r)) { clave.olvidar(); setSinConfirmar(false) } else setSinConfirmar(true)
    setError(textoError(r))
  }

  const avisoPendiente = sinConfirmar && (
    <p className="aviso-linea" role="status">
      Hay un alta sin confirmar con estos datos (no llegó la respuesta). Los datos quedan fijos hasta saber si se hizo:
      pulsa «Comprobar y dar de alta». Si ya se hizo, no se repetirá.
      {volver && ' Volver al plan no cancela el envío. Puedes volver a esta alta para comprobarlo.'}
      {enLinea && ' Cerrar el formulario no cancela el envío: al volver a abrirlo podrás comprobarlo.'}
    </p>
  )
  const errorAlta = error && <p className="error" role="alert">{error}</p>
  const formulario = (
        <form onSubmit={(ev) => void guardar(ev)} aria-label={`Nuevo ${def.singular}`} className="form-dato">
            {campos.some((c) => c.obligatorio) && <p className="suave pequeno nota-obligatorio"><span className="obligatorio" aria-hidden="true">*</span> Obligatorio</p>}
          {camposVista.map((c) => (
            <CampoDato key={c.nombre} campo={c} valor={textos[c.nombre] ?? ''} desactivado={ocupado || sinConfirmar}
              cambiar={(v) => { setTextos((t) => ({ ...t, [c.nombre]: v })); setTocados((x) => new Set(x).add(c.nombre)) }} />
          ))}
          {repetidos.length > 0 && (
            <p className="aviso-linea" role="status">
              En este centro ya hay {repetidos.length === 1 ? 'un equipo activo' : `${repetidos.length} equipos activos`} con ese número de serie:{' '}
              {repetidos.map((e, i) => (
                <span key={String(e.id)}>{i > 0 && ', '}{volver && ocupado ? DEF.equipos.titulo(e)
                  : <Link to={`/datos/equipos/${encodeURIComponent(String(e.id))}`}>{DEF.equipos.titulo(e)}</Link>}</span>
              ))}. Comprueba que no es el mismo antes de darlo de alta.
            </p>
          )}
          {numeroUsado && (
            <p className="aviso-linea" role="status">Este cliente ya tiene un centro con el número {textos.numero.trim()}. Usa otro: la base de datos no admite repetidos.</p>
          )}
          {sinNumeros && !textos.numero && (
            <p className="aviso-linea" role="status">Este cliente ya llega al centro 99: no quedan números de 2 cifras.</p>
          )}
          <div className="botones">
            <button type="submit" disabled={ocupado}>{ocupado ? 'Guardando…' : sinConfirmar ? 'Comprobar y dar de alta' : 'Dar de alta'}</button>
            {volver && (ocupado ? <button type="button" className="boton secundario" disabled>Volver al plan</button>
              : <Link className="boton secundario" to={volver}>{sinConfirmar ? 'Volver al plan' : 'Cancelar'}</Link>)}
            {enLinea && <button type="button" className="secundario" disabled={ocupado} onClick={enLinea.alCerrar}>{sinConfirmar ? 'Cerrar' : 'Cancelar'}</button>}
          </div>
        </form>
  )

  if (enLinea) {
    return (
      <div className="alta-en-linea">
        <h3>Nuevo centro de este cliente</h3>
        {avisoPendiente}
        {errorAlta}
        {formulario}
      </div>
    )
  }

  return (
    <section className="datos ficha-dato">
      <p className="suave pequeno">
        {volver ? (ocupado ? <span>Plan {nombrePlan}</span> : <Link to={volver}>← Plan {nombrePlan}</Link>)
          : filaPadre ? <Link to={`/datos/${tablaPadre}/${encodeURIComponent(String(padre))}`}>← {DEF[tablaPadre].titulo(filaPadre)}</Link>
          : <Link to={`/datos?tabla=${tabla}`}>← {def.etiqueta}</Link>}
      </p>
      <TituloSeccion etiqueta="Alta" titulo={`Nuevo ${def.singular}`}
        sub={filaPadre ? `De ${DEF[tablaPadre].singular} ${DEF[tablaPadre].titulo(filaPadre)}` : undefined} />
      {avisoPendiente}
      {errorAlta}
      <div className="bloque">
        {formulario}
      </div>
    </section>
  )
}

/** #340: grupos de la ficha del plan (solo la edición de planes). Un campo editable que no esté aquí va al final. */
const GRUPOS_PLAN: { titulo: string; clase: string; campos: string[] }[] = [
  { titulo: 'Planificación', clase: 'grupo-planificacion', campos: ['situacion', 'periodicidad_meses', 'nivel_periodicidad', 'fecha_programada'] },
  { titulo: 'Estado', clase: 'grupo-estado', campos: ['activo', 'reclama', 'validado'] },
  { titulo: 'Servicio', clase: 'grupo-servicio', campos: ['modalidad_sat', 'donde_se_hace'] },
  { titulo: 'Equipos previstos', clase: 'grupo-equipos', campos: ['nivel_detalle', 'cantidad_prevista', 'descripcion_equipos'] },
  { titulo: 'Notas', clase: 'grupo-notas', campos: ['notas'] },
]
export function gruposPlan(campos: Campo[]) {
  const por = new Map(campos.map((c) => [c.nombre, c]))
  const usados = new Set(GRUPOS_PLAN.flatMap((g) => g.campos))
  const grupos = GRUPOS_PLAN.map((g) => ({ ...g, campos: g.campos.map((n) => por.get(n)).filter((c): c is Campo => !!c) })).filter((g) => g.campos.length > 0)
  const resto = campos.filter((c) => !usados.has(c.nombre))
  return resto.length ? [...grupos, { titulo: 'Otros datos', clase: 'grupo-otros', campos: resto }] : grupos
}
