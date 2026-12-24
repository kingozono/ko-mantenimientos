// Avisar al cliente de una visita por teléfono, WhatsApp o correo y anotar su respuesta (administración, 23/12/2026).
// Lo usan «Avisar y confirmar visitas», la salida, su ruta y la ficha del trabajo: mismo componente y mismo registro.
// La app NO envía nada: abre WhatsApp o el correo con el mensaje puesto y, como no puede saber si se ha enviado, pregunta. Solo
// con el «Sí» se anota el aviso. Avisar no confirma; una llamada contestada sí puede dejar la visita avisada y confirmada.
import { useEffect, useId, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { anotarAviso, datosMensaje, ultimoAviso, type Medio, type VisitaAviso } from '../../lib/avisoVisita'
import { correosDe, enlaceGmail, enlaceLlamar, enlaceMailto, enlaceWhatsApp, numeroWhatsApp, textoDestino } from '../../lib/contactoAviso'
import { mensajeCorreo, mensajeWhatsApp, type DatosPlantilla } from '../../lib/plantillasAviso'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'
import { marcar, posponerYAplazar } from '../../lib/llamadas'
import { rpcComoUsuario } from '../../lib/cola/envio'
import { fechaCorta } from '../../lib/vencimientos'
import { useMovilAdmin } from '../../lib/movilAdmin'
import { Icono } from '../ui/Icono'
import { AnadirContacto } from './AnadirContacto'
import { FormAplazar, type DatosAplazar } from './FormAplazar'

export const SIN_ANOTAR = 'El aviso no queda anotado todavía: falta activar esta parte en la base de datos. La respuesta del cliente sí se guarda.'

type Panel = null | { que: 'LLAMAR' | 'WHATSAPP' | 'CORREO'; msj: DatosPlantilla } | { que: 'APLAZAR'; llamadaA: string | null }

export function AvisarVisita({ cliente, usuarioId, rol, visita: v, disponible, alCambiar }: {
  cliente: SupabaseClient; usuarioId: string; rol: string; visita: VisitaAviso
  /** La base ya puede anotar los avisos. */
  disponible: boolean
  /** Algo ha cambiado: qué decir a la persona. Quien lo usa vuelve a leer. */
  alCambiar: (texto: string) => void | Promise<void>
}) {
  const [panel, setPanel] = useState<Panel>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const clave = useRef(new ClaveGuardado())
  const aplazada = v.confirmacion === 'APLAZADA'
  const sinVisitaNueva = aplazada && !v.aplazada_a
  // Aplazada o cancelada: solo se avisa si se le había dicho que íbamos.
  const seAvisa = (!aplazada && !v.cancelada) || v.aviso.cambio === 'APLAZADA' || v.aviso.cambio === 'CANCELADA'

  const abrir = (que: 'LLAMAR' | 'WHATSAPP' | 'CORREO') => {
    setError(null)
    // El mensaje se compone al abrir: lo que se anote después es la fecha y la hora que llevaba.
    setPanel((p) => (p?.que === que ? null : { que, msj: datosMensaje(v) }))
  }

  async function hacer(accion: () => Promise<string>) {
    setOcupado(true); setError(null)
    try {
      const texto = await accion()
      setPanel(null)
      await alCambiar(texto)
    } catch (e) {
      setError((e as Error).message)
    } finally { setOcupado(false) }
  }

  /** Anota el aviso; lanza con un texto para la persona si no se ha podido. */
  async function anotar(paradaId: number, medio: Medio, destinatario: string, msj: Pick<DatosPlantilla, 'tipo' | 'cita'>, confirma = false) {
    const a = { paradaId, medio, tipo: msj.tipo, destinatario, cita: msj.cita, confirma }
    const r = await anotarAviso(cliente, usuarioId, clave.current.para(JSON.stringify(a)), a)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.current.olvidar()
      throw new Error(textoError(r))
    }
    clave.current.olvidar()
  }

  const responder = (c: 'CONFIRMADA' | 'SIN_RESPUESTA', texto: string) =>
    hacer(async () => { await marcar(cliente, v.id, c); return texto })

  const enviado = (medio: 'WHATSAPP' | 'CORREO', destinatario: string, msj: DatosPlantilla) =>
    hacer(async () => { await anotar(v.id, medio, destinatario, msj); return 'Aviso anotado.' })

  const contesta = (numero: string, msj: DatosPlantilla, confirma: boolean) => hacer(async () => {
    if (disponible) {
      await anotar(v.id, 'TELEFONO', numero, msj, confirma)
      return confirma ? 'Visita avisada y confirmada.' : 'Aviso anotado.'
    }
    await marcar(cliente, v.id, 'CONFIRMADA')
    return `Visita confirmada. ${SIN_ANOTAR}`
  })

  const aplazar = (f: DatosAplazar, llamadaA: string | null) => hacer(async () => {
    const nueva = await posponerYAplazar(cliente, v, v.tecnico_id, f.motivo, f, (fn, args) => rpcComoUsuario(cliente, usuarioId, fn, args), crypto.randomUUID())
    const hecho = `Visita aplazada al ${fechaCorta(f.fecha)}.`
    if (!disponible || !llamadaA || !f.acordada) return hecho
    try {
      await anotar(nueva.parada_id, 'TELEFONO', llamadaA, { tipo: ultimoAviso(v.aviso) ? 'CAMBIO' : 'VISITA', cita: { fecha: f.fecha, hora: f.cita_hora } })
      return `${hecho} La nueva fecha queda avisada por teléfono.`
    } catch (e) {
      return `${hecho} El aviso de la nueva fecha no se ha podido anotar (${(e as Error).message}): anótalo en la visita nueva.`
    }
  })

  const comun = { cliente, usuarioId, rol, v, disponible, ocupado, alCambiar }
  return (
    <div className="av">
      <div className="av-acciones">
        {seAvisa && (
          <div className="av-canales" role="group" aria-label="Avisar al cliente">
            <button type="button" className="secundario" aria-expanded={panel?.que === 'LLAMAR'} onClick={() => abrir('LLAMAR')}><Icono nombre="telefono" />Llamar</button>
            <button type="button" className="secundario" aria-expanded={panel?.que === 'WHATSAPP'} onClick={() => abrir('WHATSAPP')}><IconoMensaje />WhatsApp</button>
            <button type="button" className="secundario" aria-expanded={panel?.que === 'CORREO'} onClick={() => abrir('CORREO')}><IconoSobre />Correo</button>
          </div>
        )}
        {!v.cancelada && (!aplazada || sinVisitaNueva) && (
          <div className="av-respuesta" role="group" aria-label="Respuesta del cliente">
            <span className="av-respuesta-titulo">Respuesta</span>
            {!aplazada && <>
              <button type="button" className="av-suave" disabled={ocupado || v.confirmacion === 'CONFIRMADA'} onClick={() => void responder('CONFIRMADA', 'Visita confirmada.')}>Confirmada</button>
              <button type="button" className="av-suave" disabled={ocupado || v.confirmacion === 'SIN_RESPUESTA'} onClick={() => void responder('SIN_RESPUESTA', 'Anotado: sin respuesta.')}>Sin respuesta</button>
            </>}
            <button type="button" className="av-suave" disabled={ocupado} aria-expanded={panel?.que === 'APLAZAR'}
                    onClick={() => { setError(null); setPanel((p) => (p?.que === 'APLAZAR' ? null : { que: 'APLAZAR', llamadaA: null })) }}>
              {sinVisitaNueva && v.aplazada_motivo ? 'Poner nueva fecha' : 'Aplazar'}
            </button>
          </div>
        )}
      </div>
      {panel?.que === 'LLAMAR' && (
        <PanelLlamar {...comun} msj={panel.msj} contesta={contesta}
          aplaza={(numero) => { setError(null); setPanel({ que: 'APLAZAR', llamadaA: numero }) }}
          noContesta={() => panel.msj.tipo === 'VISITA' || panel.msj.tipo === 'CAMBIO'
            ? void responder('SIN_RESPUESTA', 'Anotado: no contesta.') : (setPanel(null), void alCambiar('No contesta: sigue pendiente de avisar.'))} />
      )}
      {panel?.que === 'WHATSAPP' && <PanelWhatsApp {...comun} msj={panel.msj} enviado={enviado} />}
      {panel?.que === 'CORREO' && <PanelCorreo {...comun} msj={panel.msj} enviado={enviado} />}
      {panel?.que === 'APLAZAR' && (
        <FormAplazar p={v} enLlamada={disponible && panel.llamadaA !== null} onCancelar={() => setPanel(null)} onAplazar={(f) => aplazar(f, panel.llamadaA)} />
      )}
      {error && <p className="av-error" role="alert">No se ha podido guardar: {error}</p>}
    </div>
  )
}

type Comun = {
  cliente: SupabaseClient; usuarioId: string; rol: string; v: VisitaAviso; disponible: boolean; ocupado: boolean; msj: DatosPlantilla
  alCambiar: (texto: string) => void | Promise<void>
}
type Enviado = (medio: 'WHATSAPP' | 'CORREO', destinatario: string, msj: DatosPlantilla) => Promise<void>

function PanelLlamar({ cliente, usuarioId, rol, v, disponible, ocupado, msj, alCambiar, contesta, aplaza, noContesta }: Comun & {
  contesta: (numero: string, msj: DatosPlantilla, confirma: boolean) => Promise<void>; aplaza: (numero: string) => void; noContesta: () => void
}) {
  const grupo = useId()
  const numeros = [{ etiqueta: 'Móvil', n: v.telefono_movil }, { etiqueta: 'Teléfono', n: v.telefono }]
    .flatMap(({ etiqueta, n }) => { const tel = enlaceLlamar(n); return tel && n ? [{ etiqueta, n: n.trim(), tel }] : [] })
    .filter((x, i, l) => l.findIndex((y) => y.tel === x.tel) === i)
  const [elegido, setElegido] = useState(numeros[0]?.n ?? '')
  if (numeros.length === 0) {
    return (
      <div className="av-panel" role="region" aria-label="Llamar">
        <p>Este centro no tiene teléfono.</p>
        {v.centro_id != null && <AnadirContacto cliente={cliente} usuarioId={usuarioId} rol={rol} centroId={v.centro_id} campo="telefono_movil" alGuardar={alCambiar} />}
      </div>
    )
  }
  const visita = msj.tipo === 'VISITA' || msj.tipo === 'CAMBIO'
  return (
    <div className="av-panel" role="region" aria-label="Llamar">
      <ul className="av-numeros">
        {numeros.map((x) => (
          <li key={x.tel}>
            <a className="av-tel" href={x.tel} onClick={() => setElegido(x.n)}><Icono nombre="telefono" /><span>{x.n}</span></a>
            {numeros.length > 1 && <label><input type="radio" name={grupo} checked={elegido === x.n} onChange={() => setElegido(x.n)} /> He llamado al {x.etiqueta === 'Móvil' ? 'móvil' : 'teléfono'}</label>}
          </li>
        ))}
        {v.contacto && <li className="av-nota">Pregunta por {v.contacto}</li>}
      </ul>
      <p className="av-pregunta">¿Qué ha pasado?</p>
      <div className="av-botones">
        {visita ? <>
          <button type="button" disabled={ocupado} onClick={() => void contesta(elegido, msj, true)}>Contesta y confirma</button>
          <button type="button" className="secundario" disabled={ocupado} onClick={() => aplaza(elegido)}>Contesta y aplaza</button>
        </> : disponible && <button type="button" disabled={ocupado} onClick={() => void contesta(elegido, msj, false)}>Contesta y queda avisado</button>}
        <button type="button" className="secundario" disabled={ocupado} onClick={noContesta}>No contesta</button>
      </div>
      {!disponible && <p className="av-nota">{SIN_ANOTAR}</p>}
    </div>
  )
}

function PanelWhatsApp({ cliente, usuarioId, rol, v, disponible, ocupado, msj, alCambiar, enviado }: Comun & { enviado: Enviado }) {
  const [texto, setTexto] = useState(() => mensajeWhatsApp(msj))
  const [abierto, setAbierto] = useState(false)
  // Hay centros con el móvil guardado en «Teléfono»: también vale.
  const numero = numeroWhatsApp(v.telefono_movil) ?? numeroWhatsApp(v.telefono)
  if (!numero) {
    return (
      <div className="av-panel" role="region" aria-label="WhatsApp">
        <p>{v.telefono_movil ? `El móvil guardado (${v.telefono_movil}) no vale para WhatsApp.`
          : v.telefono ? `El teléfono del centro (${v.telefono}) no es un móvil, y WhatsApp lo necesita.` : 'Este centro no tiene móvil.'}</p>
        {v.centro_id != null && <AnadirContacto cliente={cliente} usuarioId={usuarioId} rol={rol} centroId={v.centro_id} campo="telefono_movil" corregir={!!v.telefono_movil} alGuardar={alCambiar} />}
      </div>
    )
  }
  return (
    <div className="av-panel" role="region" aria-label="WhatsApp">
      <p>Para <strong>{textoDestino(numero)}</strong>{v.contacto ? ` · ${v.contacto}` : ''}</p>
      {!numero.startsWith('34') && <p className="av-nota">Es un número de otro país: comprueba que es un móvil.</p>}
      <label className="campo">Mensaje (puedes cambiarlo)<textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
      <div className="av-botones">
        <a className={`boton${abierto ? ' secundario' : ''}`} href={enlaceWhatsApp(numero, texto)} target="_blank" rel="noopener noreferrer" onClick={() => setAbierto(true)}>
          {abierto ? 'Volver a abrir WhatsApp' : 'Abrir WhatsApp'}
        </a>
      </div>
      <Pregunta abierto={abierto} disponible={disponible} ocupado={ocupado} si={() => void enviado('WHATSAPP', numero, msj)} no={() => setAbierto(false)} />
    </div>
  )
}

function PanelCorreo({ cliente, usuarioId, rol, v, disponible, ocupado, msj, alCambiar, enviado }: Comun & { enviado: Enviado }) {
  const [borrador] = useState(() => mensajeCorreo(msj))
  const [asunto, setAsunto] = useState(borrador.asunto)
  const [cuerpo, setCuerpo] = useState(borrador.cuerpo)
  const [abierto, setAbierto] = useState(false)
  const correos = correosDe(v.correo)
  const [elegido, setElegido] = useState<string | null>(null)
  const para = elegido && correos.includes(elegido) ? elegido : correos[0]
  if (!para) {
    return (
      <div className="av-panel" role="region" aria-label="Correo">
        <p>{v.correo ? `El correo guardado (${v.correo}) no es válido.` : 'Este centro no tiene correo.'}</p>
        {v.centro_id != null && <AnadirContacto cliente={cliente} usuarioId={usuarioId} rol={rol} centroId={v.centro_id} campo="email" corregir={!!v.correo} alGuardar={alCambiar} />}
      </div>
    )
  }
  return (
    <div className="av-panel" role="region" aria-label="Correo">
      {correos.length > 1
        ? <label className="campo">Para<select value={para} onChange={(e) => setElegido(e.target.value)}>{correos.map((c) => <option key={c}>{c}</option>)}</select></label>
        : <p>Para <strong>{para}</strong>{v.contacto ? ` · ${v.contacto}` : ''}</p>}
      <label className="campo">Asunto<input value={asunto} onChange={(e) => setAsunto(e.target.value)} /></label>
      <label className="campo">Mensaje (puedes cambiarlo)<textarea rows={10} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} /></label>
      <p className="av-remitente">Envíalo desde <strong>el buzón de soporte</strong>: elígelo en «De» antes de enviar. La app no puede elegirlo por ti.</p>
      <div className="av-botones">
        <a className={`boton${abierto ? ' secundario' : ''}`} href={enlaceGmail(para, asunto, cuerpo)} target="_blank" rel="noopener noreferrer" onClick={() => setAbierto(true)}>Abrir en Gmail</a>
        <a className="boton secundario" href={enlaceMailto(para, asunto, cuerpo)} onClick={() => setAbierto(true)}>Abrir el programa de correo</a>
      </div>
      <Pregunta abierto={abierto} disponible={disponible} ocupado={ocupado} si={() => void enviado('CORREO', para, msj)} no={() => setAbierto(false)} />
    </div>
  )
}

/** Abrir no es enviar: hasta el «Sí» no se anota nada. */
function Pregunta({ abierto, disponible, ocupado, si, no }: { abierto: boolean; disponible: boolean; ocupado: boolean; si: () => void; no: () => void }) {
  // En el móvil de administración, al volver de WhatsApp o del correo la pregunta queda a la vista.
  const caja = useRef<HTMLDivElement>(null)
  const movilAdmin = useMovilAdmin()
  useEffect(() => { if (abierto && movilAdmin) caja.current?.scrollIntoView?.({ block: 'nearest' }) }, [abierto, movilAdmin])
  if (!disponible) return <p className="av-nota">{SIN_ANOTAR}</p>
  if (!abierto) return <p className="av-nota">La app no envía nada: lo envías tú. Después te preguntará si lo has enviado.</p>
  return (
    <div ref={caja} className="av-enviado" role="group" aria-label="¿Lo has enviado?">
      <p>¿Lo has enviado?</p>
      <div className="av-botones">
        <button type="button" disabled={ocupado} onClick={si}>{ocupado ? 'Anotando…' : 'Sí, anotar el aviso'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={no}>No</button>
      </div>
    </div>
  )
}

const trazo = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'icono', 'aria-hidden': true } as const
const IconoMensaje = () => <svg {...trazo}><path d="M20.5 11.5a8 8 0 0 1-11.9 7L4 20l1.5-4.6A8 8 0 1 1 20.5 11.5Z" /></svg>
const IconoSobre = () => <svg {...trazo}><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4 7 8 6 8-6" /></svg>
