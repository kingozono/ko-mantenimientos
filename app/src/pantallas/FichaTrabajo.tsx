// Ficha de consulta de un trabajo (T-xxxxx): solo lectura. #408 [C-PC]
// Se abre por el identificador exacto del trabajo, no por el plan. Consultar no ejecuta nada: las pantallas de Recogida,
// Entrega y Centro quedan como enlaces aparte. Si el trabajo no existe o no se puede ver, el mismo estado neutro.
import { nombreTipo, useCatalogoTipos } from '../lib/tiposTrabajo'
import { borradorCorreoListo, esListoParaEntregar } from '../lib/listosEntregar'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Insignia } from '../componentes/ui/Piezas'
import { CabeceraFicha, DatoFicha, FichaV2, FilaFicha, TarjetaFicha } from '../componentes/ficha/PiezasFicha'
import { CronologiaFicha } from '../componentes/ficha/CronologiaFicha'
import { EquiposFicha } from '../componentes/ficha/EquiposFicha'
import { diasEntre } from '../lib/cronologia'
import { situacionEquipos, type SituacionEquipos } from '../lib/equiposFicha'
import { accionesFicha, cargarFichaTrabajo, idDeRuta, type FichaTrabajo as Ficha } from '../lib/fichaTrabajo'
import { esOficina, useSesion } from '../lib/sesion'
import { AvisoUrgencia, EditarUrgencia, MarcaUrgencia } from '../componentes/Urgencia'
import { urgenciaVigente, useUrgenciaDe } from '../lib/urgencia'
import { TerminarTrabajo } from '../componentes/TerminarTrabajo'
import { leerFilasParaTerminar, seTerminaAqui, type FilaParaTerminar } from '../lib/terminarTrabajo'
import { estadoCierre } from '../lib/cerrarTrabajo'
import { siguientePaso, textoFalta } from '../lib/pasoTrabajo'
import { faltaRecoger, useRecogidas } from '../lib/recogidaPrevista'
import { codigoTrabajo } from '../lib/trabajoCodigo'
import { porDarEntrada, TEXTO_DONDE_SE_HACE } from '../lib/trabajoEquipos'
import { PasoTrabajo } from '../componentes/PasoTrabajo'
import { CerrarTrabajo } from '../componentes/CerrarTrabajo'
import { DiagnosticosTrabajo } from '../componentes/DiagnosticosTrabajo'
import { ChecksHechos, hayChecks, useChecksHechos } from '../componentes/ChecksHechos'
import { seDiagnostica } from '../lib/diagnostico'
import { AvisosDelCliente } from '../componentes/AvisoDelCliente'
import { useAvisosDeTrabajos } from '../lib/avisosTrabajo'
import { ConfirmarTrabajo } from '../componentes/ConfirmarTrabajo'
import { usePorConfirmar } from '../lib/porConfirmar'
import { leerPrestamos, type Prestamo } from '../lib/prestamos'
import { EquiposPasados, PasarEquipos } from '../componentes/PasarEquipos'
import { leerPases, type Pases } from '../lib/pasarEquipos'
import { AnularTrabajo } from '../componentes/AnularTrabajo'
import { VisitasPorAvisar } from '../componentes/avisar/VisitasPorAvisar'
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
  // Los equipos uno a uno (modelo, serie, si están de baja): la misma lectura que usa «Terminar». Va aparte para que la ficha
  // no la espere. undefined: leyendo; null: no se ha podido (entonces sale el resumen por situación de siempre).
  const [filas, setFilas] = useState<FilaParaTerminar[] | null | undefined>(undefined)
  useEffect(() => {
    if (id === null) return
    let vivo = true
    setFilas(undefined)
    leerFilasParaTerminar(cliente, id).then((x) => { if (vivo) setFilas(x) })
    return () => { vivo = false }
  }, [cliente, id, vez])
  // 23/12 (18:29): con equipos aún en el cliente, si hay una recogida prevista en alguna salida.
  const leida = carga.tipo === 'ok' ? carga.ficha : null
  const recogidas = useRecogidas(cliente, sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol) && leida
    && faltaRecoger({ ...leida.trabajo, equipos: leida.equipos, se_puede_cerrar: leida.progreso?.se_puede_cerrar }) ? [leida.trabajo] : [], vez)
  // 01/01/2027: abierto por el técnico y sin confirmar; y equipos prestados que siguen en el centro. Sin la migración, nada.
  const porConfirmar = usePorConfirmar(cliente, vez)
  const avisosCliente = useAvisosDeTrabajos(cliente, sesion.tipo === 'dentro' ? sesion.perfil.id : '', id === null ? [] : [id])
  const [prestamos, setPrestamos] = useState<Prestamo[]>([])
  useEffect(() => {
    if (id === null) return
    let vivo = true
    leerPrestamos(cliente, id).then((p) => { if (vivo) setPrestamos(p ?? []) }).catch(() => { /* la cronología lo sigue contando */ })
    return () => { vivo = false }
  }, [cliente, id, vez])
  // Equipos que han pasado a otro trabajo o han venido de otro. Si no se puede leer, la línea no sale (la cronología lo cuenta).
  const [pases, setPases] = useState<Pases | null>(null)
  useEffect(() => {
    if (id === null) return
    let vivo = true
    setPases(null)
    leerPases(cliente, id).then((p) => { if (vivo) setPases(p) })
    return () => { vivo = false }
  }, [cliente, id, vez])
  const checks = useChecksHechos(cliente, id === null ? null : { trabajoId: id }, vez)
  // El botón «Terminar …» de la lista lleva a /trabajos/:id#terminar: al cargar, se baja hasta el formulario.
  const { hash } = useLocation()
  const cargada = carga.tipo === 'ok'
  useEffect(() => {
    if (!cargada || !hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' })
  }, [cargada, hash])

  const volver = <Link to="/trabajos">← Trabajos</Link>
  if (carga.tipo === 'cargando') return <FichaV2><p className="fv-volver">{volver}</p><p className="suave">Cargando…</p></FichaV2>
  if (carga.tipo === 'error') return <FichaV2><p className="fv-volver">{volver}</p><FilaFicha tono="error" rol="alert">No se ha podido leer el trabajo: {carga.mensaje}</FilaFicha></FichaV2>
  if (carga.tipo === 'no') {
    return <FichaV2><p className="fv-volver">{volver}</p><h1>Trabajo no disponible</h1><p>No existe o no tienes permiso para verlo.</p></FichaV2>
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
  const datosPaso = { id: t.id, tipo: t.tipo, estado: t.estado, donde_se_hace: t.donde_se_hace, equipos, plan_id: t.plan_id, abierto_en: t.abierto_en,
    se_puede_cerrar: progreso?.se_puede_cerrar, motivo_no_cerrable: progreso?.motivo_no_cerrable,
    alcance_vigente: progreso?.alcance_vigente ?? null, pendientes: progreso?.pendientes ?? null, completo: progreso?.completo,
    fecha_ultimo_terminado: progreso?.fecha_ultimo_terminado }
  // Sin el dato del cierre solo se enseña el paso de los equipos que aún no están en el taller.
  const fuera = ['entrada', 'en_cliente'].includes(siguientePaso(datosPaso, rol)?.tipo ?? '')
  const conPaso = abierto && (progreso?.se_puede_cerrar != null || fuera) && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol)
  const cierre = progreso ? estadoCierre({ estado: t.estado, ...progreso }) : null
  const situacion = situacionEquipos(equipos, filas ?? null, t)
  // En una desinstalación el resumen solo no basta (un equipo de baja sigue saliendo «en el taller»): se espera a la lectura.
  const leyendo = filas === undefined && t.tipo === 'DES'
  const motivo = motivoAnulacion(eventos)
  const recargar = () => setVez((n) => n + 1)
  const confirmable = porConfirmar?.get(t.id)
  // Lo que toca hacer: arriba del todo, junto al nombre del trabajo.
  const ahora = conPaso && sesion.tipo === 'dentro' ? (
    <TarjetaFicha titulo="Qué toca ahora" clase="fv-ahora">
      <div className="fv-ahora-acciones" role="group" aria-label="Siguiente paso">
        <PasoTrabajo cliente={cliente} usuarioId={sesion.perfil.id} rol={rol} trabajo={datosPaso} recogidas={recogidas} alHacer={recargar} />
        {cierre?.tipo === 'si' && (
          <CerrarTrabajo cliente={cliente} usuarioId={sesion.perfil.id}
            trabajo={{ trabajo_id: t.id, estado: t.estado, se_puede_cerrar: progreso?.se_puede_cerrar, motivo_no_cerrable: progreso?.motivo_no_cerrable }}
            alCerrar={recargar} />
        )}
      </div>
      {/* Mientras no se puede cerrar no hay botón apagado: se dice qué falta (el motivo lo da la base). */}
      {cierre?.tipo === 'no' && <FilaFicha tono="aviso"><strong>Para cerrar el trabajo</strong> · {textoFalta(cierre.motivo)}</FilaFicha>}
    </TarjetaFicha>
  ) : porEntrar > 0 ? (
    <TarjetaFicha titulo="Qué toca ahora" clase="fv-ahora">
      <div className="fv-ahora-acciones">
        <Link className="boton" to={`/trabajos/${t.id}/recogida`}>Han llegado: dar entrada en el taller ({porEntrar})</Link>
      </div>
    </TarjetaFicha>
  ) : null
  return (
    <FichaV2>
      <CabeceraFicha volver={volver} etiqueta="Trabajo" titulo={codigoTrabajo(t.id)}
        principal={t.cliente || 'Sin cliente asociado'} secundaria={t.centro}
        insignias={<>
          <Insignia tono="info">{nombreTipo(t.tipo, tipos)}</Insignia>
          <Insignia tono={est.tono}>{est.texto}</Insignia>
          {abierto && !t.tecnico && <Insignia tono="aviso">Sin técnico</Insignia>}
          {t.estado !== 'ANULADO' && confirmable && <Insignia tono="aviso">Por confirmar</Insignia>}
          {abierto && urgencia && niveles && <MarcaUrgencia nivel={urgenciaVigente(urgencia, niveles)} catalogo={niveles} hasta={urgencia.urgencia_hasta} conNormal />}
        </>}
        accion={confirmable && t.estado !== 'ANULADO' && sesion.tipo === 'dentro' ? (
          <div className="fv-dos"><ConfirmarTrabajo cliente={cliente} usuarioId={sesion.perfil.id} dato={confirmable} alConfirmar={recargar} />{ahora}</div>
        ) : ahora}
        datos={<DatosTrabajo t={t} situacion={situacion} leyendo={leyendo} />} />

      {abierto && <AvisoUrgencia aviso={avisoUrg} />}
      {t.estado === 'ANULADO' && motivo && <FilaFicha tono="neutra" rol="status">Anulado: {motivo}</FilaFicha>}
      <AvisosDelCliente avisos={avisosCliente} />
      {prestamos.map((p) => <FilaFicha key={p.id} tono="aviso"><strong>Equipo prestado en el centro</strong> · {p.nombre}, desde el {p.dejado_en.split('-').reverse().join('/')}. Se recoge en <Link to={`/trabajos/${t.id}/entrega`}>Entrega</Link>.</FilaFicha>)}
      {!abierto && <FilaFicha tono="neutra">Trabajo {est.texto.toLowerCase()}: solo consulta.</FilaFicha>}

      <div className={`fv-columnas${abierto ? '' : ' consulta'}`}>
        <div className="fv-columna">
          {t.notas && <TarjetaFicha titulo="Notas"><p className="fv-notas">{t.notas}</p></TarjetaFicha>}
          <EquiposFicha situacion={situacion} leyendo={leyendo}>
            <EquiposPasados pases={pases} />
            {abierto && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol) && (
              <PasarEquipos key={t.id} cliente={cliente} usuarioId={sesion.perfil.id} trabajo={t} filas={filas} alPasar={recargar} />
            )}
            {esListoParaEntregar(equipos, t) && equipos && <CorreoListo t={t} equipos={equipos.terminados} />}
            {/* Encargo 3 (móvil V1.2): el diagnóstico de cada equipo, para preparar el presupuesto en la oficina. Solo lectura. */}
            {seDiagnostica(t.tipo) && <DiagnosticosTrabajo cliente={cliente} trabajoId={t.id} />}
          </EquiposFicha>
          {/* 24/12: qué se contestó al terminar cada equipo, y los terminados sin check. */}
          {hayChecks(checks) && <TarjetaFicha titulo="Check de los equipos"><ChecksHechos estado={checks} por="trabajo" /></TarjetaFicha>}
          {abierto && <VisitasPorAvisar cliente={cliente} de={{ trabajoId: t.id, planId: t.plan_id }} titulo="Visitas previstas" />}
          {abierto && seTerminaAqui(t.tipo) && sesion.tipo === 'dentro' && (
            <TerminarTrabajo cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} tipo={t.tipo} centroId={t.centro_id}
              marcaCargo={rol !== 'tecnico'} dondeSeHace={t.donde_se_hace} conEntrega={acciones.includes('entrega')}
              alTerminar={recargar} />
          )}
        </div>

        {abierto && (
          <div className="fv-columna fv-lado">
            {urgencia && niveles && sesion.tipo === 'dentro' && esOficina(sesion.perfil.rol) && (
              <EditarUrgencia key={`${urgencia.urgencia}-${urgencia.urgencia_hasta}`} cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} catalogo={niveles} actual={urgencia}
                alGuardar={recargar} />
            )}
            <TarjetaFicha titulo="Acciones">
              {acciones.length === 0 ? <p className="suave">Desde esta ficha no hay ninguna pantalla de trabajo para tu perfil.</p> : (
                <>
                  <div className="fv-acciones">
                    {acciones.includes('recogida') && <Link className="boton secundario" to={`/trabajos/${t.id}/recogida`}>Recogida e identificación</Link>}
                    {acciones.includes('entrega') && <Link className="boton secundario" to={`/trabajos/${t.id}/entrega`}>Entrega</Link>}
                    {acciones.includes('centro') && <Link className="boton secundario" to={`/trabajos/${t.id}/centro`}>Centro</Link>}
                  </div>
                  <p className="suave pequeno">Consultar esta ficha no cambia nada. Estas pantallas son aparte y cada una pide su confirmación.</p>
                </>
              )}
            </TarjetaFicha>
            {anularDisponible && sesion.tipo === 'dentro' && (
              <div className="zona-anular">
                <AnularTrabajo cliente={cliente} usuarioId={sesion.perfil.id} trabajoId={t.id} disponible={anularDisponible}
                  alAnular={recargar} />
              </div>
            )}
          </div>
        )}

        <CronologiaFicha eventos={eventos} />
      </div>
    </FichaV2>
  )
}

/** Las cuatro tarjetas de la cabecera: equipos, plan, técnico y fechas. */
function DatosTrabajo({ t, situacion: s, leyendo }: { t: Ficha['trabajo']; situacion: SituacionEquipos | null; leyendo: boolean }) {
  const dias = diasEntre(t.abierto_en, t.cerrado_en ?? new Date())
  const enDias = dias === 0 ? 'Hoy' : dias === 1 ? '1 día' : `${dias} días`
  return (
    <>
      {s && s.total > 0 && leyendo ? <DatoFicha etiqueta="Situación de los equipos" valor={s.total}>Leyendo dónde están…</DatoFicha>
        : !s || (s.total === 0 && s.lineas.length === 0) ? <DatoFicha etiqueta="Situación de los equipos" valor="—">{s ? 'Sin contar' : 'Sin leer'}</DatoFicha>
        : s.lineas.length === 1 ? <DatoFicha etiqueta="Situación de los equipos" valor={s.lineas[0]} largo />
        : <DatoFicha etiqueta="Situación de los equipos" valor={s.total}>{s.lineas.map((l) => <span className="fv-linea" key={l}>{l}</span>)}</DatoFicha>}
      {t.plan_id
        ? <DatoFicha etiqueta="Plan" valor={<Link to={`/planes/${t.plan_id}`}>{t.plan_id}</Link>}>Plan de mantenimiento</DatoFicha>
        : <DatoFicha etiqueta="Plan" valor="Sin plan de mantenimiento" largo />}
      <DatoFicha etiqueta="Técnico" valor={t.tecnico ?? 'Sin asignar'} largo>{TEXTO_DONDE_SE_HACE[t.donde_se_hace]}</DatoFicha>
      {t.cerrado_en
        ? <DatoFicha etiqueta={t.estado === 'ANULADO' ? 'Anulado' : 'Cerrado'} valor={fecha(t.cerrado_en)}>
            Abierto el {fecha(t.abierto_en)}{dias > 0 && ` · duró ${enDias}`}
          </DatoFicha>
        : t.estado === 'ABIERTO' ? <DatoFicha etiqueta="Tiempo abierto" valor={enDias}>Abierto el {fecha(t.abierto_en)}</DatoFicha>
        : <DatoFicha etiqueta="Abierto" valor={fecha(t.abierto_en)} />}
    </>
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
    <div className="correo-listo">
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
