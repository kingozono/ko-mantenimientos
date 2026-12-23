// Datos maestros (#109): lista por tabla y propuestas de corrección de dirección.
// Oficina y administración la ven; solo administración da de alta, cambia y decide las propuestas.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { Insignia } from '../componentes/ui/Piezas'
import {
  DEF, ETIQUETA_CORRECCION, TABLAS_DATOS, anidado, decidir, esTabla, leerPropuestas, listar, textoBaja,
  type Fila, type Propuesta, type Tabla,
} from '../lib/datosMaestros'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { ArbolZonas } from './ZonasArbol'
import { TecnicoPredeterminado } from '../componentes/Tecnicos'

const MAX_LISTA = 100
// 23/12/2026: un equipo lleva a su ficha única (Seguir → Equipos), donde se consulta, se editan sus datos y se da de baja.
const enlace = (t: Tabla, f: Fila) => (t === 'equipos' ? `/equipos/${encodeURIComponent(String(f.id))}` : `/datos/${t}/${encodeURIComponent(String(f[DEF[t].clave]))}`)
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function Pestanas({ activa }: { activa: Tabla | 'correcciones' | 'articulos' }) {
  return (
    <nav className="pestanas" aria-label="Tablas">
      {TABLAS_DATOS.map((t) => (
        <Link key={t} to={`/datos?tabla=${t}`} aria-current={activa === t ? 'page' : undefined}>{DEF[t].etiqueta}</Link>
      ))}
      <Link to="/datos/articulos" aria-current={activa === 'articulos' ? 'page' : undefined}>Artículos</Link>
      <Link to="/datos/correcciones" aria-current={activa === 'correcciones' ? 'page' : undefined}>Correcciones</Link>
    </nav>
  )
}

export function DatosLista({ cliente, perfil }: { cliente: SupabaseClient; perfil: Perfil }) {
  const [params, setParams] = useSearchParams()
  const p = params.get('tabla') ?? undefined
  const tabla: Tabla = esTabla(p) ? p : 'clientes'
  const buscar = params.get('q') ?? ''
  // Filtro de clientes por tipo (#188): «Sin indicar» para ir completando los que ya existían.
  const tipo = tabla === 'clientes' ? params.get('tipo') ?? '' : ''
  const [estado, setEstado] = useState<{ tabla: Tabla; filas: Fila[] } | { tabla: Tabla; error: string } | null>(null)
  const admin = perfil.rol === 'administracion'

  useEffect(() => {
    let vivo = true
    setEstado(null)
    listar(cliente, tabla)
      .then((filas) => { if (vivo) setEstado({ tabla, filas }) })
      .catch((e: Error) => { if (vivo) setEstado({ tabla, error: e.message }) })
    return () => { vivo = false }
  }, [cliente, tabla])

  const encontradas = useMemo(() => {
    if (!estado || 'error' in estado || estado.tabla !== tabla) return null
    const q = buscar.trim().toLowerCase()
    const porTipo = tipo ? estado.filas.filter((f) => (tipo === 'SIN' ? !f.tipo : f.tipo === tipo)) : estado.filas
    return q ? porTipo.filter((f) => `${DEF[tabla].titulo(f)} ${DEF[tabla].detalle(f)}`.toLowerCase().includes(q)) : porTipo
  }, [estado, buscar, tabla, tipo])

  return (
    <section className="datos">
      <TituloSeccion etiqueta="Datos maestros" titulo={DEF[tabla].etiqueta}
        sub={admin ? 'Altas y cambios quedan en el historial de cada registro.' : 'Solo lectura. Las correcciones de dirección se proponen desde la ficha del centro.'} />
      <Pestanas activa={tabla} />
      {tabla === 'planes' && <TecnicoPredeterminado cliente={cliente} perfil={perfil} />}
      <div className="datos-barra">
        <label className="campo">Buscar
          <input type="search" value={buscar} placeholder={tabla === 'zonas' ? 'Código, nombre o CP…' : 'Código, nombre, población…'}
            onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('q', e.target.value); else n.delete('q'); setParams(n, { replace: true }) }} />
        </label>
        {tabla === 'clientes' && (
          <label className="campo">Tipo
            <select value={tipo} onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('tipo', e.target.value); else n.delete('tipo'); setParams(n, { replace: true }) }}>
              <option value="">Todos</option>
              <option value="SIN">Sin indicar</option>
              <option value="PARTICULAR">Particular</option>
              <option value="EMPRESA">Empresa</option>
            </select>
          </label>
        )}
        {admin && (tabla === 'clientes' || tabla === 'planes' || tabla === 'equipos' || tabla === 'modelos_equipos') && (
          <Link className="boton" to={`/datos/${tabla}/nuevo`}>Nuevo {DEF[tabla].singular}</Link>
        )}
      </div>
      {admin && tabla === 'centros' && (
        <p className="suave pequeno">Un centro nuevo se da de alta desde la ficha de su cliente.</p>
      )}
      {!estado || estado.tabla !== tabla ? <p className="suave">Cargando…</p>
        : 'error' in estado ? <p className="error" role="alert">No se han podido leer los datos: {estado.error}</p>
        // Zonas (#136): árbol con todas las zonas, sin límite de «100 de N».
        : tabla === 'zonas' ? <ArbolZonas filas={estado.filas} q={buscar} admin={admin} />
        : encontradas && (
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
                  {tabla === 'centros' ? <DetalleCentro f={f} /> : <span className="suave pequeno">{DEF[tabla].detalle(f)}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
    </section>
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
    <section className="datos">
      <TituloSeccion etiqueta="Datos maestros" titulo="Correcciones propuestas"
        sub={admin ? 'Al aceptarla, se aplica al centro y queda en su historial de direcciones.' : 'Solo administración las acepta o rechaza.'} />
      <Pestanas activa="correcciones" />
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
    </section>
  )
}
