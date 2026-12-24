// Datos maestros (#109): lista por tabla y propuestas de corrección de dirección.
// Oficina y administración la ven; solo administración da de alta, cambia y decide las propuestas.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { CabeceraDatos } from '../componentes/datos/CabeceraDatos'
import { ArbolDatos } from '../componentes/datos/ArbolDatos'
import { FichaV2, FilaFicha } from '../componentes/ficha/PiezasFicha'
import { Insignia } from '../componentes/ui/Piezas'
import {
  DEF, ETIQUETA_CORRECCION, anidado, decidir, esTabla, leerPropuestas, textoBaja,
  type Fila, type Propuesta, type Tabla,
} from '../lib/datosMaestros'
import { NIVELES_ARBOL, NOMBRE_NIVEL, esTablaArbol, leerNivel, tarjetasDatos, type Lecturas, type Nivel } from '../lib/arbolDatos'
import { leerModelosConCheck } from '../lib/checks'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { useTiposServicio } from '../lib/tiposServicio'
import { ArbolZonas } from './ZonasArbol'
import { TecnicoPredeterminado } from '../componentes/Tecnicos'

const MAX_LISTA = 100
// 23/12/2026: un equipo lleva a su ficha única (Seguir → Equipos), donde se consulta, se editan sus datos y se da de baja.
const enlace = (t: Tabla, f: Fila) => (t === 'equipos' ? `/equipos/${encodeURIComponent(String(f.id))}` : `/datos/${t}/${encodeURIComponent(String(f[DEF[t].clave]))}`)
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Lo leído para la pestaña, nivel a nivel: cada uno llega (o falla) por su cuenta y «Reintentar» solo repite los que fallaron. */
function useLecturas(cliente: SupabaseClient, tabla: Tabla, niveles: Nivel[]) {
  const [estado, setEstado] = useState<{ tabla: Tabla; l: Lecturas }>({ tabla, l: {} })
  const ultimo = useRef(estado)
  ultimo.current = estado
  const [vez, setVez] = useState(0)
  const clave = niveles.join(',')
  useEffect(() => {
    let vivo = true
    const previas = ultimo.current.tabla === tabla ? ultimo.current.l : {}
    const buenas = Object.fromEntries(Object.entries(previas).filter(([, v]) => Array.isArray(v))) as Lecturas
    setEstado({ tabla, l: buenas })
    const poner = (n: Nivel, v: Fila[] | { error: string }) => { if (vivo) setEstado((e) => ({ tabla, l: { ...e.l, [n]: v } })) }
    for (const n of clave.split(',') as Nivel[]) {
      if (buenas[n] === undefined) leerNivel(cliente, n).then((f) => poner(n, f), (e: Error) => poner(n, { error: e.message }))
    }
    return () => { vivo = false }
  }, [cliente, tabla, clave, vez])
  return { lecturas: estado.tabla === tabla ? estado.l : SIN_LEER, reintentar: () => setVez((v) => v + 1) }
}
const SIN_LEER: Lecturas = {}

/** 24/12: qué modelos tienen check del técnico (cuántas líneas). null: sin leer, o la base aún no los tiene. */
function useModelosConCheck(cliente: SupabaseClient, si: boolean): Map<number, number> | null {
  const [m, setM] = useState<Map<number, number> | null>(null)
  useEffect(() => {
    if (!si) return
    let vivo = true
    leerModelosConCheck(cliente).then((l) => { if (vivo) setM(l && new Map(l.map((c) => [c.modelo_id, c.lineas.length]))) }).catch(() => { if (vivo) setM(null) })
    return () => { vivo = false }
  }, [cliente, si])
  return m
}

type Vista = 'arbol' | 'lista'
const CLAVE_VISTA = 'ko-mto-datos-vista'
function vistaGuardada(): Vista {
  try { return localStorage.getItem(CLAVE_VISTA) === 'lista' ? 'lista' : 'arbol' } catch { return 'arbol' }
}

export function DatosLista({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const p = params.get('tabla') ?? undefined
  const tabla: Tabla = esTabla(p) ? p : 'clientes'
  const buscar = params.get('q') ?? ''
  // Filtro de clientes por tipo (#188): «Sin indicar» para ir completando los que ya existían.
  const tipo = tabla === 'clientes' ? params.get('tipo') ?? '' : ''
  const admin = perfil.rol === 'administracion'
  // 23/12/2026: Clientes, Centros y Planes se ven en árbol, como Zonas; la lista de siempre sigue con el conmutador.
  const [vista, setVista] = useState<Vista>(vistaGuardada)
  const enArbol = esTablaArbol(tabla) && vista === 'arbol' ? tabla : null
  const elegirVista = (v: Vista) => {
    setVista(v)
    try { localStorage.setItem(CLAVE_VISTA, v) } catch { /* sin almacenamiento: vale solo para esta visita */ }
  }
  const { lecturas, reintentar } = useLecturas(cliente, tabla, enArbol ? NIVELES_ARBOL[enArbol] : [tabla])
  const propia = lecturas[tabla]
  const tipos = useTiposServicio(cliente)
  const conCheck = useModelosConCheck(cliente, tabla === 'modelos_equipos')
  const [soloCheck, setSoloCheck] = useState<'' | 'con' | 'sin'>('')
  // Escribir no espera a que se repinte el árbol.
  const buscarArbol = useDeferredValue(buscar)

  const porTipo = useMemo(() => (Array.isArray(propia) && tipo ? propia.filter((f) => (tipo === 'SIN' ? !f.tipo : f.tipo === tipo)) : null), [propia, tipo])
  const incluye = useMemo(() => porTipo && new Set(porTipo.map((f) => String(f.id))), [porTipo])
  const encontradas = useMemo(() => {
    if (!Array.isArray(propia)) return []
    const q = buscar.trim().toLowerCase()
    const l = tabla === 'modelos_equipos' && conCheck && soloCheck ? propia.filter((f) => conCheck.has(Number(f.id)) === (soloCheck === 'con')) : porTipo ?? propia
    return q ? l.filter((f) => `${DEF[tabla].titulo(f)} ${DEF[tabla].detalle(f)}`.toLowerCase().includes(q)) : l
  }, [propia, porTipo, buscar, tabla, conCheck, soloCheck])
  const fallidos = (Object.keys(lecturas) as Nivel[]).filter((n) => n !== tabla && lecturas[n] && !Array.isArray(lecturas[n]))

  return (
    <FichaV2>
      <CabeceraDatos activa={tabla} titulo={DEF[tabla].etiqueta} tarjetas={tarjetasDatos(tabla, lecturas, enArbol !== null)}
        sub={admin ? 'Altas y cambios quedan en el historial de cada registro.' : 'Solo lectura. Las correcciones de dirección se proponen desde la ficha del centro.'}
        accion={admin && (tabla === 'clientes' || tabla === 'planes' || tabla === 'equipos' || tabla === 'modelos_equipos') && (
          <Link className="boton" to={`/datos/${tabla}/nuevo`}>Nuevo {DEF[tabla].singular}</Link>
        )} />
      {tabla === 'planes' && <TecnicoPredeterminado cliente={cliente} perfil={perfil} />}
      <div className="fv-tarjeta da-contenido">
        <div className="datos-barra">
          <label className="campo">Buscar
            <input type="search" value={buscar} placeholder={tabla === 'zonas' ? 'Código, nombre o CP…' : enArbol ? 'Nombre, localidad, plan, nº de serie…' : 'Código, nombre, población…'}
              onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('q', e.target.value); else n.delete('q'); setParams(n, { replace: true }) }} />
          </label>
          {tabla === 'clientes' && (
            <label className="campo da-tipo">Tipo
              <select value={tipo} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('tipo', e.target.value); else n.delete('tipo'); setParams(n, { replace: true }) }}>
                <option value="">Todos</option>
                <option value="SIN">Sin indicar</option>
                <option value="PARTICULAR">Particular</option>
                <option value="EMPRESA">Empresa</option>
              </select>
            </label>
          )}
          {tabla === 'modelos_equipos' && conCheck && (
            <label className="campo da-tipo">Check del técnico
              <select value={soloCheck} onChange={(e) => setSoloCheck(e.target.value as typeof soloCheck)}>
                <option value="">Todos</option>
                <option value="con">Con check</option>
                <option value="sin">Sin check</option>
              </select>
            </label>
          )}
          {esTablaArbol(tabla) && (
            <div className="da-vista" role="group" aria-label="Cómo se ve">
              <button type="button" aria-pressed={vista === 'arbol'} onClick={() => elegirVista('arbol')}>Árbol</button>
              <button type="button" aria-pressed={vista === 'lista'} onClick={() => elegirVista('lista')}>Lista</button>
            </div>
          )}
        </div>
        {admin && tabla === 'centros' && (
          <p className="suave pequeno">Un centro nuevo se da de alta desde la ficha de su cliente.</p>
        )}
        {fallidos.length > 0 && (
          <FilaFicha tono="error" rol="alert" accion={<button type="button" className="secundario" onClick={reintentar}>Reintentar</button>}>
            No se han podido leer {fallidos.map((n) => NOMBRE_NIVEL[n]).join(', ')}. No quiere decir que no haya: falta leerlo.
          </FilaFicha>
        )}
        {propia === undefined ? <p className="suave">Cargando…</p>
          : !Array.isArray(propia) ? <p className="error" role="alert">No se han podido leer los datos: {propia.error}</p>
          // Zonas (#136): árbol con todas las zonas, sin límite de «100 de N».
          : tabla === 'zonas' ? <ArbolZonas filas={propia} q={buscar} admin={admin} />
          : enArbol ? <ArbolDatos key={enArbol} tabla={enArbol} lecturas={lecturas} q={buscarArbol} incluye={incluye} tipos={tipos} />
          : (
            <>
              <p className="suave pequeno" aria-live="polite">
                {encontradas.length === 0 ? 'Ninguno coincide.'
                  : encontradas.length > MAX_LISTA ? `Mostrando ${MAX_LISTA} de ${encontradas.length}: afina la búsqueda.`
                  : `${encontradas.length} ${encontradas.length === 1 ? 'registro' : 'registros'}.`}
              </p>
              <ul className="lista-datos">
                {encontradas.slice(0, MAX_LISTA).map((f) => (
                  <li key={String(f[DEF[tabla].clave])}>
                    <Link to={enlace(tabla, f)}>{DEF[tabla].titulo(f) || '(sin nombre)'}</Link>
                    {f.activo === false && <Insignia tono="neutra">De baja</Insignia>}
                    {tabla === 'modelos_equipos' && conCheck && (conCheck.has(Number(f.id)) ? <Insignia tono="ok">Con check</Insignia> : <Insignia tono="aviso">Sin check</Insignia>)}
                    {tabla === 'centros' ? <DetalleCentro f={f} /> : <span className="suave pequeno">{DEF[tabla].detalle(f)}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
      </div>
    </FichaV2>
  )
}

/** 21/12 (administración): en Centros, el nombre del cliente lleva a su ficha (el del centro ya lleva a la suya).
 *  Mismo texto que el detalle de siempre (cliente · población · baja); el enlace funciona igual si están de baja. */
function DetalleCentro({ f }: { f: Fila }) {
  const nombre = anidado(f, 'clientes', 'nombre')
  const resto = [f.poblacion, textoBaja('centros', f)].filter((v) => v != null && v !== '').join(' · ')
  return (
    <span className="suave pequeno">
      {nombre != null && nombre !== '' && f.cliente_id != null
        ? <Link className="enlace-ficha" to={`/datos/clientes/${encodeURIComponent(String(f.cliente_id))}`}>{String(nombre)}</Link>
        : nombre != null ? String(nombre) : null}
      {nombre != null && nombre !== '' && resto ? ' · ' : ''}{resto}
    </span>
  )
}

/** Propuestas de corrección pendientes. Administración las acepta o rechaza. */
export function Correcciones({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params] = useSearchParams()
  const centro = params.get('centro') ? Number(params.get('centro')) : undefined
  const admin = perfil.rol === 'administracion'
  const [lista, setLista] = useState<Propuesta[] | { error: string } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ocupada, setOcupada] = useState<number | null>(null)
  const claves = useRef(new Map<number, ClaveGuardado>())

  const leer = useCallback(() => {
    let vivo = true
    leerPropuestas(cliente, centro)
      .then((l) => { if (vivo) setLista(l) })
      .catch((e: Error) => { if (vivo) setLista({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, centro])
  useEffect(() => leer(), [leer])

  async function decide(p: Propuesta, aceptar: boolean) {
    const k = claves.current.get(p.id) ?? new ClaveGuardado()
    claves.current.set(p.id, k)
    setOcupada(p.id)
    setError(null)
    setAviso(null)
    const r = await decidir(cliente, perfil.id, k.para(JSON.stringify([p.id, aceptar])), p.id, aceptar)
    setOcupada(null)
    if (!r.error) {
      k.olvidar()
      setAviso(`${aceptar ? 'Aceptada' : 'Rechazada'}: ${ETIQUETA_CORRECCION[p.campo]} de ${p.centro}.`)
      leer()
      return
    }
    if (esRechazoDefinitivo(r)) k.olvidar()
    setError(textoError(r))
    if (/ya está decidida/i.test(r.error.message ?? '')) leer()      // la decidió otra persona: se recarga
  }

  return (
    <FichaV2>
      <CabeceraDatos activa="correcciones" titulo="Correcciones propuestas"
        sub={admin ? 'Al aceptarla, se aplica al centro y queda en su historial de direcciones.' : 'Solo administración las acepta o rechaza.'} />
      {centro != null && <p className="suave">Solo las del centro {centro}. <Link to="/datos/correcciones">Ver todas</Link></p>}
      {aviso && <p className="aviso-linea" role="status">{aviso}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {lista === null ? <p className="suave">Cargando…</p>
        : 'error' in lista ? <p className="error" role="alert">No se han podido leer las propuestas: {lista.error}</p>
        : lista.length === 0 ? <p>No hay propuestas pendientes.</p>
        : (
          <ul className="lista-datos lista-propuestas">
            {lista.map((p) => (
              <li key={p.id} aria-label={`Propuesta ${p.id}`}>
                <div><Link to={`/datos/centros/${p.centro_id}`}>{p.centro}</Link> <span className="suave pequeno">{p.cliente}</span></div>
                <div className="propuesta-cambio">
                  <strong>{ETIQUETA_CORRECCION[p.campo]}</strong>: <span className="antes">{p.actual || '—'}</span> → <span className="despues">{p.valor || '(vacío)'}</span>
                </div>
                <div className="suave pequeno">Propuesta por {p.autor} el {fechaHora(p.creado_en)}</div>
                {admin && (
                  <div className="botones">
                    <button disabled={ocupada != null} onClick={() => void decide(p, true)}>Aceptar</button>
                    <button className="secundario" disabled={ocupada != null} onClick={() => void decide(p, false)}>Rechazar</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
    </FichaV2>
  )
}
