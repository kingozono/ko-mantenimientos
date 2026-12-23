// Ficha de consulta de un trabajo (T-xxxxx): solo lectura. #408 [C-PC]
// Se abre por el identificador exacto del trabajo, no por el plan. Consultar no ejecuta nada: las pantallas de Recogida,
// Entrega y Centro quedan como enlaces aparte. Si el trabajo no existe o no se puede ver, el mismo estado neutro.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { borradorCorreoListo, esListoParaEntregar } from '../lib/listosEntregar'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from '../componentes/ui/Piezas'
import { TituloSeccion } from '../componentes/ui/Seccion'
import { fechaHora, nombreEvento } from '../lib/ficha'
import { accionesFicha, cargarFichaTrabajo, idDeRuta, lineasEquiposTrabajo, type FichaTrabajo as Ficha } from '../lib/fichaTrabajo'
import { esOficina, useSesion } from '../lib/sesion'
import { AvisoUrgencia, EditarUrgencia, MarcaUrgencia } from '../componentes/Urgencia'
import { urgenciaVigente, useUrgenciaDe } from '../lib/urgencia'
import { TerminarTrabajo } from '../componentes/TerminarTrabajo'
import { seTerminaAqui } from '../lib/terminarTrabajo'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { porDarEntrada, TEXTO_DONDE_SE_HACE } from '../lib/trabajoEquipos'
import { PasoTrabajo } from '../componentes/PasoTrabajo'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { DiagnosticosTrabajo } from '../componentes/DiagnosticosTrabajo'
import { seDiagnostica } from '../lib/diagnostico'
import { AnularTrabajo } from '../componentes/AnularTrabajo'
import { useAnularDisponible } from '../lib/anularTrabajo'

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'no' } | { tipo: 'ok'; ficha: Ficha }

const ESTADO = { ABIERTO: { texto: 'Abierto', tono: 'info' }, CERRADO: { texto: 'Cerrado', tono: 'ok' }, ANULADO: { texto: 'Anulado', tono: 'neutra' } } as const
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

export function FichaTrabajo({ cliente }: { cliente: SupabaseClient }) {
  const tipos = useCatalogoTipos(cliente)
  const { trabajoId = '' } = useParams()
  const { estado: sesion } = useSesion()
  const rol = sesion.tipo === 'dentro' ? sesion.perfil.rol : ''
  const id = idDeRuta(trabajoId)
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' })
  /** Se vuelve a leer tras terminar el trabajo. */
  const [vez, setVez] = useState(0)
  // #540: urgencia del trabajo. Sin esta parte en la base de datos, no sale nada; si no se ha podido leer, se avisa.
  const { marcas: urg, aviso: avisoUrg } = useUrgenciaDe(cliente, id === null ? [] : [id], vez)
  const niveles = urg?.catalogo ?? null
  // 23/12: «Anular trabajo», solo administración y con la función ya en la base.
  const anularDisponible = useAnularDisponible(cliente, rol)
  const urgencia = id === null ? null : urg?.guardada(id) ?? null
  useEffect(() => {
    if (id === null) { setCarga({ tipo: 'no' }); return }
    let vivo = true
    setCarga({ tipo: 'cargando' })
    cargarFichaTrabajo(cliente, id)
      .then((ficha) => vivo && setCarga(ficha ? { tipo: 'ok', ficha } : { tipo: 'no' }))
      .catch((e: Error) => vivo && setCarga({ tipo: 'error', mensaje: e.message }))
    return () => { vivo = false }
  }, [cliente, id, vez])
  // El botón «Terminar …» de la lista lleva a /trabajos/:id#terminar: al cargar, se baja hasta el formulario.
  const { hash } = useLocation()
  const cargada = carga.tipo === 'ok'
  useEffect(() => {
    if (!cargada || !hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' })
  }, [cargada, hash])

  const volver = <p className="suave"><Link to="/trabajos">← Trabajos abiertos</Link></p>
  if (carga.tipo === 'cargando') return <section className="ficha-trabajo">{volver}<p className="suave">Cargando…</p></section>
  if (carga.tipo === 'error') return <section className="ficha-trabajo">{volver}<p className="error" role="alert">No se ha podido leer el trabajo: {carga.mensaje}</p></section>
  if (carga.tipo === 'no') {
    return <section className="ficha-trabajo">{volver}<h1>Trabajo no disponible</h1><p>No existe o no tienes permiso para verlo.</p></section>
  }

  const { trabajo: t, equipos, eventos } = carga.ficha
  const est = ESTADO[t.estado] ?? { texto: t.estado, tono: 'neutra' as const }
  const abierto = t.estado === 'ABIERTO'
  const acciones = accionesFicha(t, rol, equipos?.terminadosEnTaller ?? 0)
  // 21/12: equipos que llegan al taller sin recogida (p. ej. por mensajería del cliente) y siguen «en el cliente» o «de camino».
  // La entrada se da en la pantalla del trabajo (Recogida → «Dar entrada en el taller»), que ya admite a la oficina.
  const porEntrar = abierto && acciones.includes('recogida') && equipos ? porDarEntrada(equipos, t.donde_se_hace) : 0
  // 23/12: siguiente paso y «Cerrar trabajo», como en la lista (oficina y administración, con el dato de la base).
  const progreso = carga.ficha.progreso
  const conPaso = abierto && !!progreso && progreso.se_puede_cerrar != null && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol)
  return (
    <section className="ficha-trabajo">
      {volver}
      <TituloSeccion etiqueta="Trabajo" titulo={<span className="mono">{codigoTrabajo(t.id)}</span>}
        sub={<>{t.cliente || 'Sin cliente asociado'}{t.centro && <> · {t.centro}</>}</>} />
      <div className="trab-etiquetas">
        <Insignia tono="info">{nombreTipo(t.tipo, tipos)}</Insignia>
        <Insignia tono={est.tono}>{est.texto}</Insignia>
        {abierto && !t.tecnico && <Insignia tono="aviso">Sin técnico</Insignia>}
        {abierto && urgencia && niveles && <MarcaUrgencia nivel={urgenciaVigente(urgencia, niveles)} catalogo={niveles} hasta={urgencia.urgencia_hasta} conNormal />}
      </div>
      {abierto && <AvisoUrgencia aviso={avisoUrg} />}
      {abierto && urgencia && niveles && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol) && (
        <EditarUrgencia key={`${urgencia.urgencia}-${urgencia.urgencia_hasta}`} cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} catalogo={niveles} actual={urgencia}
          alGuardar={() => setVez((n) => n + 1)} />
      )}
      {conPaso && sesion.tipo === 'dentro' && progreso && (
        <div className="trab-acciones ficha-trabajo-paso" role="group" aria-label="Siguiente paso">
          <PasoTrabajo cliente={cliente} usuarioId={sesion.perfil.id} rol={rol}
            trabajo={{ id: t.id, tipo: t.tipo, estado: t.estado, donde_se_hace: t.donde_se_hace, equipos,
              se_puede_cerrar: progreso.se_puede_cerrar, motivo_no_cerrable: progreso.motivo_no_cerrable,
              alcance_vigente: progreso.alcance_vigente, pendientes: progreso.pendientes, completo: progreso.completo,
              fecha_ultimo_terminado: progreso.fecha_ultimo_terminado }}
            alHacer={() => setVez((n) => n + 1)} />
          <CerrarTrabajo cliente={cliente} usuarioId={sesion.perfil.id}
            trabajo={{ trabajo_id: t.id, estado: t.estado, se_puede_cerrar: progreso.se_puede_cerrar, motivo_no_cerrable: progreso.motivo_no_cerrable }}
            alCerrar={() => setVez((n) => n + 1)} />
        </div>
      )}
      {!conPaso && porEntrar > 0 && (
        <p className="ficha-trabajo-principal">
          <Link className="boton" to={`/trabajos/${t.id}/recogida`}>Han llegado: dar entrada en el taller ({porEntrar})</Link>
        </p>
      )}

      <dl className="ficha-trabajo-datos">
        <div><dt>Técnico</dt><dd>{t.tecnico ?? 'Sin asignar'}</dd></div>
        <div><dt>Centro</dt><dd>{t.centro || '—'}</dd></div>
        <div><dt>Plan</dt><dd>{t.plan_id ? <Link to={`/planes/${t.plan_id}`} className="mono">{t.plan_id}</Link> : 'Sin plan de mantenimiento'}</dd></div>
        <div><dt>Dónde se hace</dt><dd>{TEXTO_DONDE_SE_HACE[t.donde_se_hace]}</dd></div>
        <div><dt>Abierto</dt><dd>{fecha(t.abierto_en)}</dd></div>
        {t.cerrado_en && <div><dt>Cerrado</dt><dd>{fecha(t.cerrado_en)}</dd></div>}
      </dl>
      {t.notas && <p className="suave">{t.notas}</p>}
      {t.estado === 'ANULADO' && motivoAnulacion(eventos) && <p className="aviso-linea" role="status">Anulado: {motivoAnulacion(eventos)}</p>}

      <h2>Equipos</h2>
      {!equipos ? <p className="suave">No se han podido leer los equipos.</p>
        : equipos.total === 0 ? <p className="suave">Sin equipos contados.</p>
        : <ul className="datos">{lineasEquiposTrabajo(equipos, t.donde_se_hace).map((l) => <li key={l}>{l}</li>)}</ul>}
      {esListoParaEntregar(equipos, t) && equipos && <CorreoListo t={t} equipos={equipos.terminados} />}
      {/* Encargo 3 (móvil V1.2): el diagnóstico de cada equipo, para preparar el presupuesto en la oficina. Solo lectura. */}
      {seDiagnostica(t.tipo) && <DiagnosticosTrabajo cliente={cliente} trabajoId={t.id} />}

      <h2>Acciones</h2>
      {!abierto ? <p className="suave">Trabajo {est.texto.toLowerCase()}: solo consulta.</p>
        : acciones.length === 0 ? <p className="suave">Desde esta ficha no hay ninguna pantalla de trabajo para tu perfil.</p> : (
          <>
            <p className="suave pequeno">Consultar esta ficha no cambia nada. Estas pantallas son aparte y cada una pide su confirmación.</p>
            <p className="ficha-trabajo-acciones">
              {acciones.includes('recogida') && <Link className="boton secundario" to={`/trabajos/${t.id}/recogida`}>Recogida e identificación</Link>}
              {acciones.includes('entrega') && <Link className="boton secundario" to={`/trabajos/${t.id}/entrega`}>Entrega</Link>}
              {acciones.includes('centro') && <Link className="boton secundario" to={`/trabajos/${t.id}/centro`}>Centro</Link>}
            </p>
          </>
        )}

      {abierto && anularDisponible && sesion.tipo === 'dentro' && (
        <p className="ficha-trabajo-acciones ficha-trabajo-anular">
          <AnularTrabajo cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} disponible={anularDisponible}
            alAnular={() => setVez((n) => n + 1)} />
        </p>
      )}

      {abierto && seTerminaAqui(t.tipo) && sesion.tipo === 'dentro' && (
        <TerminarTrabajo cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} tipo={t.tipo} centroId={t.centro_id}
          marcaCargo={rol !== 'tecnico'} alTerminar={() => setVez((n) => n + 1)} />
      )}

      <h2>Cronología</h2>
      {!eventos ? <p className="suave">No se ha podido leer la cronología.</p>
        : eventos.length === 0 ? <p className="suave">Sin eventos.</p> : (
          <ul className="historial">
            {eventos.map((e) => (
              <li key={e.id}>
                <span className="mono">{fechaHora(e.ocurrido_en)}</span> · {nombreEvento(e.tipo)}
                <span className="suave"> · {e.origen === 'MOVIL' ? 'móvil' : e.origen.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

/** 23/12: el motivo con el que se anuló (evento trabajo_anular más reciente), si se puede leer. */
function motivoAnulacion(eventos: Ficha['eventos']): string | null {
  const e = eventos?.find((x) => x.tipo === 'trabajo_anular')
  const m = e?.datos?.motivo
  return typeof m === 'string' && m.trim() ? m : null
}

/** Listo para entregar (15/12 23:32): borrador de correo para el cliente, SIN PRECIOS, para copiar. La app no lo envía. */
function CorreoListo({ t, equipos }: { t: { id: number; plan_id: string | null; cliente: string; centro: string }; equipos: number }) {
  const [abierto, setAbierto] = useState(false)
  const [copia, setCopia] = useState<'ok' | 'error' | null>(null)
  const b = borradorCorreoListo({ trabajo_id: t.id, plan_id: t.plan_id, cliente: t.cliente || null, centro: t.centro || null, equipos })
  async function copiar() {
    try {
      await navigator.clipboard.writeText(`Asunto: ${b.asunto}\n\n${b.cuerpo}`)
      setCopia('ok')
    } catch { setCopia('error') }
  }
  return (
    <div className="bloque correo-listo">
      <p className="aviso-linea" role="status"><strong>Listo para entregar:</strong> todos sus equipos están terminados.</p>
      {!abierto ? <button type="button" className="secundario" onClick={() => setAbierto(true)}>Preparar correo para el cliente</button> : (
        <>
          <p className="suave pequeno">Borrador sin precios. La app no envía el correo: cópialo y envíalo desde tu correo.</p>
          <label className="campo">Asunto<input readOnly value={b.asunto} /></label>
          <label className="campo">Texto<textarea readOnly rows={10} value={b.cuerpo} /></label>
          <div className="botones">
            <button type="button" onClick={() => void copiar()}>Copiar</button>
            {copia === 'ok' && <span role="status">Copiado.</span>}
            {copia === 'error' && <span role="alert">No se ha podido copiar: selecciónalo y cópialo a mano.</span>}
          </div>
        </>
      )}
    </div>
  )
}
