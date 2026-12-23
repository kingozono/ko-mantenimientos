// «Trabajos» del móvil de administración (23/12/2026): la lista de siempre, en tarjetas. Mismas lecturas, mismo orden (lo urgente y,
// después, lo que lleva más tiempo parado), mismos filtros en la dirección y la misma acción principal (PasoTrabajo decide el paso con
// lib/pasoTrabajo). «Anular» queda en la ficha del trabajo, para no tenerlo a un dedo en cada tarjeta. Sin datos.
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useActualizarEnCabecera } from '../../componentes/ActualizarCabecera'
import { CerrarTrabajo } from '../../componentes/CerrarTrabajo'
import { CabeceraMovil, FalloLectura } from '../../componentes/movilAdmin/Piezas'
import { PasoTrabajo } from '../../componentes/PasoTrabajo'
import { AsignarTecnico } from '../../componentes/Tecnicos'
import { Insignia } from '../../componentes/ui/Piezas'
import { AvisoUrgencia, MarcaUrgencia, claseUrgencia } from '../../componentes/Urgencia'
import { estadoCierre } from '../../lib/cerrarTrabajo'
import { useLeer } from '../../lib/lectura'
import {
  TOPE_CERRADOS, TOPE_CERRADOS_BUSCANDO, diasParado, filtrarTrabajos, leerTrabajosAbiertos, leerTrabajosCerrados, type TrabajoAbierto,
} from '../../lib/paneles'
import { textoFalta } from '../../lib/pasoTrabajo'
import { faltaRecoger, useRecogidas } from '../../lib/recogidaPrevista'
import { useSesion } from '../../lib/sesion'
import { leerPredeterminado, leerTecnicosActivos } from '../../lib/tecnicos'
import { nombreTipo, useCatalogoTipos } from '../../lib/tiposTrabajo'
import { antiguedad, avanceDe, codigoTrabajo, coincideBusqueda } from '../../lib/trabajoCodigo'
import { lineasDondeEstan } from '../../lib/trabajoEquipos'
import { SITUACIONES, enSituacion, esSituacion, type Situacion } from '../../lib/trabajosMovil'
import { compararUrgencia, seDestaca, useUrgenciaDe } from '../../lib/urgencia'
import { Taller } from '../Taller'

/** Lista y Taller se montan por separado: cada uno presta su «Actualizar» a la cabecera y lo retira al irse. */
export function TrabajosMovil({ cliente }: { cliente: SupabaseClient }) {
  const [params] = useSearchParams()
  if (params.get('estado') !== 'taller') return <ListaMovil cliente={cliente} />
  // El Taller es la pantalla de siempre: fuera del diseño nuevo, como en el PC, para no cambiarle los botones.
  return <><div className="ma fv ma-sobre-taller"><Cabecera /></div><Taller cliente={cliente} /></>
}

function Cabecera() {
  const [params, setParams] = useSearchParams()
  const pestana = params.get('estado') ?? ''
  const ir = (v: string) => {
    const p = new URLSearchParams(params)
    for (const k of ['estado', 'situacion', 'sin_tecnico', 'listos']) p.delete(k)
    if (v) p.set('estado', v)
    setParams(p, { replace: true })
  }
  return (
    <CabeceraMovil titulo="Trabajos">
      <div className="ma-pestanas" role="group" aria-label="Qué trabajos se ven">
        {([['', 'Abiertos'], ['cerrados', 'Cerrados'], ['taller', 'Taller']] as const).map(([v, t]) => (
          <button key={v} type="button" aria-pressed={pestana === v} onClick={() => ir(v)}>{t}</button>
        ))}
      </div>
    </CabeceraMovil>
  )
}

function ListaMovil({ cliente }: { cliente: SupabaseClient }) {
  const [params, setParams] = useSearchParams()
  const { estado: sesion } = useSesion()
  const usuarioId = sesion.tipo === 'dentro' ? sesion.perfil.id : ''
  const rol = sesion.tipo === 'dentro' ? sesion.perfil.rol : ''
  const nombres = useCatalogoTipos(cliente)
  const poner = (cambios: Record<string, string>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) { if (v) p.set(k, v); else p.delete(k) }
    setParams(p, { replace: true })
  }
  const cerrados = params.get('estado') === 'cerrados'
  const texto = params.get('buscar') ?? '', tipo = params.get('tipo') ?? ''
  // Los enlaces del PC (?sin_tecnico=1, ?listos=1) siguen valiendo.
  const pedida = params.get('situacion') ?? (params.get('sin_tecnico') === '1' ? 'sin_tecnico' : params.get('listos') === '1' ? 'listos' : null)
  const situacion: Situacion | null = !cerrados && esSituacion(pedida) ? pedida : null
  const elegir = (s: Situacion | null) => poner({ situacion: s ?? '', sin_tecnico: '', listos: '' })

  const [vez, setVez] = useState(0)
  const leer = () => setVez((n) => n + 1)
  const tope = texto.trim() ? TOPE_CERRADOS_BUSCANDO : TOPE_CERRADOS
  const lectura = useLeer(() => (cerrados ? leerTrabajosCerrados(cliente, tope) : leerTrabajosAbiertos(cliente)), cerrados ? `cerrados${tope}` : 'abiertos', vez)
  const tecnicos = useLeer(async () => ((await leerPredeterminado(cliente)) === undefined ? [] : leerTecnicosActivos(cliente)), 'tecnicos', 0)
  const enCabecera = useActualizarEnCabecera(leer, lectura.leyendo)
  const lista = useMemo(() => lectura.datos ?? [], [lectura.datos])
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, useMemo(() => (cerrados ? [] : lista.map((t) => t.id)), [lista, cerrados]), lista)
  const urgente = (id: number) => !!urg && seDestaca(urg.de(id), urg.catalogo)
  const recogidas = useRecogidas(cliente, useMemo(() => (cerrados ? [] : lista.filter((t) => faltaRecoger({ ...t, estado: 'ABIERTO' }))), [lista, cerrados]), vez)

  const delTipo = filtrarTrabajos(lista, { tipo, sinTecnico: false, texto: '' }).filter((t) => coincideBusqueda(t, texto))
  const cuantos = (s: Situacion) => delTipo.filter((t) => enSituacion(t, s, urgente)).length
  const visibles = (situacion ? delTipo.filter((t) => enSituacion(t, situacion, urgente)) : delTipo)
  if (!cerrados) visibles.sort((a, b) => compararUrgencia(urg?.de(a.id) ?? null, urg?.de(b.id) ?? null) || (diasParado(b) ?? -1) - (diasParado(a) ?? -1))
  const tipos = [...new Set(lista.map((t) => t.tipo as string))].sort((a, b) => nombreTipo(a, nombres).localeCompare(nombreTipo(b, nombres), 'es'))
  const hayFiltro = !!(situacion || tipo || texto)

  return (
    <div className="ma fv">
      <Cabecera />
      <div className="ma-buscador"><input type="search" aria-label="Buscar trabajos" placeholder="T-00009, cliente, centro, plan…" value={texto} onChange={(e) => poner({ buscar: e.target.value })} /></div>
      {!cerrados && (
        <div className="ma-chips" role="group" aria-label="Situación">
          <button type="button" aria-pressed={!situacion} onClick={() => elegir(null)}>Todos <span>{delTipo.length}</span></button>
          {/* Lo que está a cero no ocupa sitio, salvo que sea lo elegido. «Abiertos hace más de…» solo sale si se viene de Hoy. */}
          {SITUACIONES.map((s) => ({ ...s, n: cuantos(s.clave) })).filter((s) => s.clave === situacion || (s.n > 0 && s.clave !== 'antiguos')).map((s) => (
            <button key={s.clave} type="button" aria-pressed={situacion === s.clave} onClick={() => elegir(situacion === s.clave ? null : s.clave)}>{s.texto} <span>{s.n}</span></button>
          ))}
        </div>
      )}
      <div className="ma-linea">
        {(tipos.length > 1 || tipo) && (
          <select aria-label="Tipo de trabajo" value={tipo} onChange={(e) => poner({ tipo: e.target.value })}>
            <option value="">Todos los tipos</option>
            {[...new Set([...tipos, ...(tipo ? [tipo] : [])])].map((x) => <option key={x} value={x}>{nombreTipo(x, nombres)}</option>)}
          </select>
        )}
        <Link className="boton" to="/trabajos/nuevo">Nuevo trabajo</Link>
      </div>
      {!enCabecera && <button type="button" className="secundario" onClick={leer} disabled={lectura.leyendo}>Actualizar</button>}
      {lectura.error && <FalloLectura que="han podido leer los trabajos" error={lectura.error} conAnterior={lectura.datos !== null} alReintentar={leer} />}
      {!cerrados && <AvisoUrgencia aviso={avisoUrg} />}
      {!lectura.datos && !lectura.error && <p className="ma-pie">Leyendo…</p>}
      {cerrados && lista.length >= tope && <p className="aviso-linea" role="status">Solo se han leído los {tope} cerrados más recientes{texto ? '' : '; al buscar se leen más'}.</p>}
      {lectura.datos && visibles.length === 0 && (
        <section className="ma-zona ma-vacio">
          <p>{lista.length === 0 ? (cerrados ? 'Todavía no hay ningún trabajo cerrado.' : 'No hay trabajos abiertos.') : 'Ningún trabajo cumple lo que has elegido.'}</p>
          {hayFiltro && <button type="button" className="secundario" onClick={() => poner({ situacion: '', sin_tecnico: '', listos: '', tipo: '', buscar: '' })}>Quitar filtros</button>}
        </section>
      )}
      {visibles.length > 0 && (
        <ul className="ma-tarjetas" aria-label={cerrados ? 'Trabajos cerrados' : 'Trabajos abiertos'}>
          {visibles.map((t) => (
            <li key={t.id} className={`ma-tarjeta${cerrados ? '' : claseUrgencia(urg?.de(t.id) ?? null, urg?.catalogo ?? null)}`}>
              <div className="ma-tarjeta-cab">
                <Link className="ma-codigo" to={`/trabajos/${t.id}`} aria-label={`Abrir el trabajo ${codigoTrabajo(t.id)}`}>{codigoTrabajo(t.id)}</Link>
                <span className="ma-tarjeta-dato">{cerrados ? (t.cerrado_en ? `Cerrado ${antiguedad(t.cerrado_en)}` : '') : textoParado(t)}</span>
              </div>
              <strong className="ma-tarjeta-cliente">{t.cliente || 'Sin cliente asociado'}</strong>
              {t.centro && <span>{t.centro}</span>}
              <div className="ma-insignias">
                {!cerrados && <MarcaUrgencia nivel={urg?.de(t.id) ?? null} catalogo={urg?.catalogo ?? null} hasta={urg?.guardada(t.id)?.urgencia_hasta} />}
                <Insignia tono={t.tipo === 'MANTENIMIENTO' ? 'info' : 'neutra'}>{nombreTipo(t.tipo, nombres)}</Insignia>
                {t.tecnico ? <Insignia>{t.tecnico}</Insignia> : <Insignia tono="aviso">Sin técnico</Insignia>}
              </div>
              {!cerrados && <>
                <span className="suave">{textoEquipos(t)}</span>
                <FaltaParaCerrar t={t} />
                <div className="ma-botones ma-paso">
                  {!t.tecnico && !!tecnicos.datos?.length && usuarioId && <AsignarTecnico cliente={cliente} usuarioId={usuarioId} trabajoId={t.id} tecnicos={tecnicos.datos} alAsignar={leer} />}
                  <PasoTrabajo cliente={cliente} usuarioId={usuarioId} rol={rol} recogidas={recogidas} alHacer={leer}
                    trabajo={{ id: t.id, tipo: t.tipo, estado: 'ABIERTO', donde_se_hace: t.donde_se_hace, equipos: t.equipos, plan_id: t.plan_id, abierto_en: t.abierto_en,
                      se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable, alcance_vigente: t.alcance_vigente, pendientes: t.pendientes,
                      completo: t.completo, fecha_ultimo_terminado: t.fecha_ultimo_terminado }} />
                  {t.se_puede_cerrar === true && (
                    <CerrarTrabajo cliente={cliente} usuarioId={usuarioId} alCerrar={leer}
                      trabajo={{ trabajo_id: t.id, estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable }} />
                  )}
                </div>
              </>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function textoParado(t: TrabajoAbierto): string {
  const n = diasParado(t)
  return n === null ? '' : n === 0 ? 'Movido hoy' : n === 1 ? 'Parado 1 día' : `Parado ${n} días`
}
function textoEquipos(t: TrabajoAbierto): string {
  const a = avanceDe(t)
  const donde = t.equipos && t.equipos.total > 0 ? lineasDondeEstan(t.equipos).join(' · ') : ''
  return [donde, a.tipo === 'cantidad' ? (a.completo ? 'todo terminado' : `${a.terminados} de ${a.total} terminados`) : ''].filter(Boolean).join(' · ') || 'Sin equipos contados'
}
function FaltaParaCerrar({ t }: { t: TrabajoAbierto }) {
  const c = estadoCierre({ estado: 'ABIERTO', se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable })
  return c.tipo === 'no' ? <span className="ma-falta"><strong>Para cerrar</strong> · {textoFalta(c.motivo)}</span> : null
}
