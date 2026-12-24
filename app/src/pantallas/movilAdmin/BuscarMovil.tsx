// «Buscar» del móvil de administración (23/12/2026): una sola caja para cliente, centro, plan, trabajo y equipo. Cómo se busca y qué se
// lee está en lib/buscarMovil.ts (una lectura al entrar; con cada letra no se pregunta a la base). Sin datos.
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CabeceraMovil, FalloLectura, Flecha } from '../../componentes/movilAdmin/Piezas'
import { Icono } from '../../componentes/ui/Icono'
import { Insignia } from '../../componentes/ui/Piezas'
import {
  MAX_EQUIPOS, TITULO_CLASE, agrupar, buscarEnBase, buscarEnIndice, cargarIndice, type ClaseResultado, type Resultado,
} from '../../lib/buscarMovil'
import { useLeer } from '../../lib/lectura'
import { useMovilAdmin } from '../../lib/movilAdmin'
import { enlaceTelefono } from '../../lib/ruta'
import { nombreTipo, useCatalogoTipos } from '../../lib/tiposTrabajo'

const DE_ENTRADA = 5
const ESPERA_MS = 350

export function BuscarMovil({ cliente }: { cliente: SupabaseClient }) {
  return useMovilAdmin() ? <Buscador cliente={cliente} /> : <Navigate to="/" replace />
}

function Buscador({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const [texto, setTexto] = useState(params.get('q') ?? '')
  const caja = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!texto) caja.current?.focus() /* solo al entrar */ }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const [vez, setVez] = useState(0)
  const indice = useLeer(() => cargarIndice(cliente), 'indice', vez)
  const nombres = useCatalogoTipos(cliente)
  const q = texto.trim()
  const corto = q.length < 2

  // Al dejar de escribir: lo buscado se queda en la dirección (al volver de una ficha sigue ahí) y se pide a la base lo que falta.
  const [deBase, setDeBase] = useState<{ q: string; filas: Resultado[]; error: string | null } | null>(null)
  const telefonos = indice.datos?.telefonoCentro
  useEffect(() => {
    let vivo = true
    const reloj = setTimeout(() => {
      if ((params.get('q') ?? '') !== q) setParams(q ? { q } : {}, { replace: true })
      if (corto) { setDeBase(null); return }
      buscarEnBase(cliente, q, telefonos ?? new Map())
        .then((filas) => { if (vivo) setDeBase({ q, filas, error: null }) })
        .catch((e: Error) => { if (vivo) setDeBase({ q, filas: [], error: e.message }) })
    }, ESPERA_MS)
    return () => { vivo = false; clearTimeout(reloj) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, q, telefonos, vez])

  const base = deBase?.q === q ? deBase : null
  const grupos = corto ? [] : agrupar([...(indice.datos ? buscarEnIndice(indice.datos, q) : []), ...(base?.filas ?? [])])
  const total = grupos.reduce((n, g) => n + g.filas.length, 0)
  const buscando = !corto && ((!indice.datos && !indice.error) || !base)
  const reintentar = () => setVez((n) => n + 1)
  const [abiertos, setAbiertos] = useState<{ q: string; clases: ClaseResultado[] }>({ q: '', clases: [] })
  const enteros = abiertos.q === q ? abiertos.clases : []

  return (
    <div className="ma fv">
      <CabeceraMovil titulo="Buscar">
        <form className="ma-buscador" role="search" onSubmit={(e) => { e.preventDefault(); caja.current?.blur() }}>
          <input ref={caja} type="search" aria-label="Buscar" aria-describedby="ma-buscar-ayuda" enterKeyHint="search" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            placeholder="Cliente, centro, plan, equipo…" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </form>
      </CabeceraMovil>
      {indice.error && <FalloLectura que="han podido leer los clientes, centros, planes y trabajos" error={indice.error} conAnterior={indice.datos !== null} alReintentar={reintentar} />}
      {!indice.error && base?.error && <FalloLectura que="han podido buscar los equipos" error={base.error} alReintentar={reintentar} />}
      <p id="ma-buscar-ayuda" className={corto ? 'ma-pie' : 'solo-lector'}>
        Escribe parte del nombre, el plan (9001-01-01), el trabajo (T-00012) o el número de serie. Una pegatina del taller, con KO delante (KO-00001).
      </p>
      <p className="ma-pie" role="status">
        {corto ? '' : buscando && total === 0 ? 'Buscando…' : total === 0 ? (indice.error || base?.error ? '' : `Nada coincide con «${q}».`) : `${total} ${total === 1 ? 'resultado' : 'resultados'}${buscando ? ', buscando más…' : ''}`}
      </p>
      {grupos.map((g) => {
        const todas = enteros.includes(g.clase)
        const filas = todas ? g.filas : g.filas.slice(0, DE_ENTRADA)
        return (
          <section key={g.clase} className="ma-zona" aria-label={TITULO_CLASE[g.clase]}>
            <div className="ma-zona-cab"><h2>{TITULO_CLASE[g.clase]}</h2><span className="ma-ruta-cifra">{g.filas.length}{g.clase === 'equipos' && g.filas.length >= MAX_EQUIPOS ? ' o más' : ''}</span></div>
            <ul className="ma-lista">
              {filas.map((r) => <FilaResultado key={r.clave} r={r} tipo={r.tipo ? nombreTipo(r.tipo, nombres) : null} />)}
            </ul>
            {filas.length < g.filas.length && (
              <button type="button" className="secundario ma-ver-mas" onClick={() => setAbiertos({ q, clases: [...enteros, g.clase] })}>Ver los {g.filas.length}</button>
            )}
          </section>
        )
      })}
    </div>
  )
}

function FilaResultado({ r, tipo }: { r: Resultado; tipo: string | null }) {
  const tel = enlaceTelefono(r.telefono)
  return (
    <li className="ma-resultado">
      <Link className="ma-fila" to={r.a}>
        <span className="ma-fila-texto">
          <strong>{r.titulo}{tipo && ` · ${tipo}`}</strong>
          {r.detalle && <span>{r.detalle}</span>}
          {r.nota && <Insignia tono="neutra">{r.nota}</Insignia>}
        </span>
        {!tel && <Flecha />}
      </Link>
      {tel && <a className="ma-llamar" href={tel} aria-label={`Llamar: ${r.titulo}`} title={r.telefono ?? undefined}><Icono nombre="telefono" /></a>}
    </li>
  )
}
