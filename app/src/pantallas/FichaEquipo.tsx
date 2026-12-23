// Ficha del equipo con su historial (Encargo 2, 2.3; maqueta aprobada «Equipo», 20/12/2026). Solo lectura, salvo la
// baja del equipo con motivo (21/12/2026): «Dar de baja» para oficina y administración, y «Volver a dar de alta» para
// administración (componentes/BajaEquipo). Sin esa migración en la base, no sale.
// Dónde está ahora, de quién es, cuántos mantenimientos y reparaciones lleva, cuánto tiempo ha estado fuera del cliente,
// a quién sustituyó y quién le sustituyó, y la línea de tiempo de sus eventos. Lo que la base no da, se dice; no se inventa.
// Repositorio público: sin datos reales.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from '../componentes/ui/Piezas'
import { FotosEquipo } from '../componentes/FotosEquipo'
import { hoyEnEspana } from '../lib/fechas'
import { fechaCorta, TEXTO_SIN_PLAN } from '../lib/vencimientos'
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { desdeCuando, textoDonde } from '../lib/paneles'
import { useSesion } from '../lib/sesion'
import { EstadoDeBaja, FormularioBaja, useBajaEquipo } from '../componentes/BajaEquipo'
import { leerFichaEquipo, type EventoFicha, type FichaEquipo as Ficha, type Sustitucion } from '../lib/fichaEquipo'

/** Cuántos eventos se ven de entrada; el resto, con «Ver los N eventos». */
const PRIMEROS = 8

const diaDe = (x: string) => fechaCorta(x.length > 10 ? hoyEnEspana(new Date(x)) : x)
const horaDe = (x: string) => (x.length > 10
  ? new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(new Date(x)) : null)

function Cifra({ valor, texto, nota }: { valor: number; texto: string; nota?: string | null }) {
  return (
    <div className="ficha-equipo-cifra">
      <div className="ficha-equipo-cifra-valor">{valor}</div>
      <div className="ficha-equipo-cifra-texto">{texto}</div>
      {nota && <div className="ficha-equipo-cifra-nota">{nota}</div>}
    </div>
  )
}

function LineaSustitucion({ s, hacia }: { s: Sustitucion; hacia: 'le' | 'a' }) {
  return (
    <li>
      {s.otro_id != null ? <Link to={`/equipos/${s.otro_id}`}>{s.otro}</Link> : <span>{s.otro}</span>}
      {' · '}{s.tipo === 'sustitucion' ? (hacia === 'le' ? 'por avería' : 'mientras se reparaba') : 'intercambio'} · desde el {fechaCorta(s.dia)}
      {s.trabajo_id != null && <span className="suave"> · {codigoTrabajo(s.trabajo_id)}</span>}
    </li>
  )
}

function Evento({ e }: { e: EventoFicha }) {
  const hora = horaDe(e.cuando)
  return (
    <li className="ficha-equipo-evento">
      <span className={`punto tono-${e.tono}`} aria-hidden="true" />
      <span className="cuando">{diaDe(e.cuando)}{hora ? <span className="suave pequeno"><br />{hora}</span> : null}</span>
      <span className="que">
        <strong>{e.titulo}</strong>
        <span className="suave pequeno">
          {[
            e.trabajo_id != null ? <Link key="t" to={`/trabajos/${e.trabajo_id}`}>{e.trabajo_texto || codigoTrabajo(e.trabajo_id)}</Link> : null,
            e.detalle || null,
            e.autor ? `anotado por ${e.autor}` : 'sin autor registrado',
          ].filter((x) => x != null).map((x, i) => <span key={i}>{i > 0 ? ' · ' : ''}{x}</span>)}
        </span>
      </span>
    </li>
  )
}

export function FichaEquipo({ cliente }: { cliente: SupabaseClient }) {
  const { equipoId } = useParams()
  const id = Number(equipoId)
  const catalogo = useCatalogoTipos(cliente)
  const [ficha, setFicha] = useState<Ficha | null | { error: string } | 'cargando'>('cargando')
  const [todos, setTodos] = useState(false)
  const [intento, setIntento] = useState(0)
  const { estado: sesion } = useSesion()
  const perfil = sesion.tipo === 'dentro' ? sesion.perfil : null
  const admin = perfil?.rol === 'administracion'
  const puedeBaja = admin || perfil?.rol === 'oficina'
  const { estado: baja, error: errorBaja } = useBajaEquipo(cliente, id, intento)
  const [formBaja, setFormBaja] = useState(false)
  const [avisoBaja, setAvisoBaja] = useState<string | null>(null)
  const trasBaja = (texto: string) => { setFormBaja(false); setAvisoBaja(texto); setIntento((n) => n + 1) }

  useEffect(() => {
    if (!Number.isInteger(id) || id <= 0) { setFicha(null); return }
    let vivo = true
    setFicha('cargando')
    leerFichaEquipo(cliente, id, (t) => nombreTipo(t, catalogo))
      .then((f) => { if (vivo) setFicha(f) })
      .catch((e: Error) => { if (vivo) setFicha({ error: e.message }) })
    return () => { vivo = false }
  }, [cliente, id, catalogo, intento])

  if (ficha === 'cargando') return <section className="ficha-equipo"><h1>Equipo</h1><p className="suave">Cargando la ficha del equipo…</p></section>
  if (ficha === null) {
    return (
      <section className="ficha-equipo">
        <h1>Equipo no encontrado</h1>
        <p>No existe un equipo con ese número o no lo puedes ver. <Link to="/equipos">Volver a Equipos</Link></p>
      </section>
    )
  }
  if ('error' in ficha) {
    return (
      <section className="ficha-equipo">
        <h1>Equipo</h1>
        <p className="error" role="alert">No se ha podido leer el equipo: {ficha.error}</p>
        <button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Volver a intentarlo</button>
      </section>
    )
  }

  const { equipo, situacion: s, cuenta, fuera, sustituciones, eventos, avisos } = ficha
  const hoy = hoyEnEspana()
  const trabajo = s?.trabajo_visible && s.trabajo_id != null ? s.trabajo_id : null
  const desde = s && s.trabajo_visible && s.situacion !== 'EN_CLIENTE' ? desdeCuando(s, hoy) : null
  // La única acción principal: lo que toca hacer con el equipo según dónde está (lo hace la pantalla que ya existe).
  const principal = trabajo == null || !s ? null
    : s.situacion === 'RECOGIDO' && s.donde_se_hace === 'TALLER' ? { a: `/trabajos/${trabajo}/recogida`, texto: 'Dar entrada al taller' }
    : s.situacion === 'TERMINADO' && s.donde_se_hace === 'TALLER' ? { a: `/trabajos/${trabajo}/entrega`, texto: 'Entregar' }
    : null
  const vistos = todos ? eventos : eventos.slice(0, PRIMEROS)
  const plan = s?.plan_id ?? null
  // Puesta al día del móvil (22/12): el motivo de la baja también arriba, junto al nombre (el detalle sigue en «Baja»).
  const motivoBaja = baja?.baja.baja_motivo ? baja.motivos.find((m) => m.codigo === baja.baja.baja_motivo)?.nombre ?? null : null

  return (
    <section className="ficha-equipo">
      <header className="ficha-equipo-cabecera">
        <div>
          <p className="seccion-etiqueta"><Link to="/equipos">Seguir · Equipos</Link></p>
          <h1>{equipo.modelo ?? 'Equipo sin modelo'}</h1>
          <p className="suave">{equipo.numero_serie ? `Nº de serie ${equipo.numero_serie}` : 'Sin número de serie'}
            {equipo.activo === false ? <> · <Insignia tono="aviso">{motivoBaja ? `De baja · ${motivoBaja}` : 'De baja'}</Insignia></> : null}</p>
        </div>
        <div className="ficha-equipo-acciones">
          {trabajo != null && <Link className="boton secundario" to={`/trabajos/${trabajo}`}>Ver trabajo {codigoTrabajo(trabajo)}</Link>}
          {principal && <Link className="boton" to={principal.a}>{principal.texto}</Link>}
          {puedeBaja && perfil && baja?.baja.activo && !formBaja && (
            <button type="button" className="secundario" onClick={() => { setFormBaja(true); setAvisoBaja(null) }}>Dar de baja</button>
          )}
        </div>
      </header>

      {avisoBaja && <p className="ok" role="status">{avisoBaja}</p>}
      {errorBaja && (
        <p className="error" role="alert">No se ha podido leer si el equipo está de baja: {errorBaja}.
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></p>
      )}
      {perfil && baja && baja.baja.activo && formBaja && (
        <FormularioBaja cliente={cliente} usuarioId={perfil.id} equipoId={equipo.id} motivos={baja.motivos} completar={false}
          alTerminar={trasBaja} alCancelar={() => setFormBaja(false)} />
      )}
      {perfil && baja && !baja.baja.activo && (
        <EstadoDeBaja cliente={cliente} usuarioId={perfil.id} equipoId={equipo.id} estado={baja} admin={admin} oficina={puedeBaja}
          alCambiar={trasBaja} />
      )}

      {avisos.length > 0 && (
        <p className="error" role="alert">No se ha podido leer todo: falta {avisos.join('; ')}. Lo demás se ve abajo.
          {' '}<button type="button" className="secundario" onClick={() => setIntento((n) => n + 1)}>Volver a intentarlo</button></p>
      )}

      <section className="ficha-equipo-bloque ficha-equipo-ahora" aria-label="Dónde está ahora">
        <div>
          <p className="ficha-equipo-rotulo">Dónde está ahora</p>
          {s ? (
            <>
              <p className="ficha-equipo-donde">
                <span>{textoDonde(s)}</span>
                {desde && <Insignia tono="aviso">{desde.dias === 1 ? '1 día' : `${desde.dias} días`}</Insignia>}
              </p>
              <p className="suave">
                {desde?.fecha ? `Desde el ${fechaCorta(desde.fecha)}` : s.situacion === 'EN_CLIENTE' ? 'En su centro' : 'Sin fecha de cuándo llegó aquí'}
                {trabajo != null ? ` · ${codigoTrabajo(trabajo)} · ${nombreTipo(s.trabajo_tipo, catalogo)}` : ''}
              </p>
            </>
          ) : <p className="suave">No consta su situación.</p>}
        </div>
        <div>
          <p className="ficha-equipo-rotulo">De quién es</p>
          <strong className="ficha-equipo-cliente">{equipo.cliente || s?.cliente || 'Cliente no indicado'}</strong>
          <p className="suave">
            {equipo.centro || s?.centro || 'Centro no indicado'}
            {' · '}{plan ? <>Plan <Link className="mono" to={`/planes/${plan}`}>{plan}</Link></> : TEXTO_SIN_PLAN}
          </p>
        </div>
      </section>

      <div className="ficha-equipo-cifras" role="group" aria-label="Resumen del equipo">
        <Cifra valor={cuenta.mantenimientos} texto={cuenta.mantenimientos === 1 ? 'Mantenimiento' : 'Mantenimientos'} />
        <Cifra valor={cuenta.reparaciones} texto={cuenta.reparaciones === 1 ? 'Reparación' : 'Reparaciones'}
          nota={cuenta.otros ? `y ${cuenta.otros} ${cuenta.otros === 1 ? 'trabajo' : 'trabajos'} de otro tipo` : null} />
        <Cifra valor={fuera.dias} texto={fuera.dias === 1 ? 'Día fuera del cliente' : 'Días fuera del cliente'}
          nota={fuera.sinFecha ? `sin contar ${fuera.sinFecha} ${fuera.sinFecha === 1 ? 'salida' : 'salidas'} sin fecha de recogida` : null} />
        <Cifra valor={sustituciones.leSustituyo.length} texto={sustituciones.leSustituyo.length === 1 ? 'Vez sustituido' : 'Veces sustituido'} />
      </div>

      <div className="ficha-equipo-columnas">
        <section className="ficha-equipo-bloque ficha-equipo-historial" aria-label="Historial">
          <h2>Historial</h2>
          {eventos.length === 0 ? <p className="suave">No hay eventos de este equipo que puedas ver.</p> : (
            <ul>{vistos.map((e) => <Evento key={e.clave} e={e} />)}</ul>
          )}
          {eventos.length > PRIMEROS && (
            <button type="button" className="enlace" onClick={() => setTodos((t) => !t)}>
              {todos ? 'Ver solo los últimos' : `Ver los ${eventos.length} eventos`}
            </button>
          )}
          <p className="suave pequeno">Los mantenimientos importados del Excel no están por equipo, sino por plan: se ven en la ficha del plan.</p>
        </section>

        <section className="ficha-equipo-bloque" aria-label="Sustituciones y próximo mantenimiento">
          <h2>Sustituciones</h2>
          <p className="ficha-equipo-rotulo-suave">Le sustituyó</p>
          {sustituciones.leSustituyo.length === 0 ? <p>Ningún equipo</p>
            : <ul className="ficha-equipo-sust">{sustituciones.leSustituyo.map((x, i) => <LineaSustitucion key={i} s={x} hacia="le" />)}</ul>}
          <p className="ficha-equipo-rotulo-suave">Ha sustituido a</p>
          {sustituciones.haSustituidoA.length === 0 ? <p>Ningún equipo</p>
            : <ul className="ficha-equipo-sust">{sustituciones.haSustituidoA.map((x, i) => <LineaSustitucion key={i} s={x} hacia="a" />)}</ul>}

          <h2>Próximo mantenimiento</h2>
          {plan && s?.vencimiento ? (
            <p>Vence el <strong>{fechaCorta(s.vencimiento)}</strong>
              {s.estado_plan ? <> · <span className="suave">{s.estado_plan}</span></> : null}</p>
          ) : <p className="suave">{plan ? 'Sin fecha de vencimiento' : TEXTO_SIN_PLAN}</p>}
          <Link to={plan ? `/vencimientos?buscar=${encodeURIComponent(plan)}` : '/vencimientos'}>Abrir en Planes SAT</Link>
        </section>
      </div>

      {/* 21/12: las fotos del equipo (etiqueta, dónde está instalado y en qué estado), con el lector que ya usa Datos → Equipos. */}
      <section className="ficha-equipo-bloque ficha-equipo-fotos" aria-label="Fotos">
        <FotosEquipo cliente={cliente} equipoId={equipo.id} variante="equipo" className="fotos-equipo" />
      </section>
    </section>
  )
}
