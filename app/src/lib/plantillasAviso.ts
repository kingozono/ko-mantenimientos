// Textos para avisar al cliente de una visita (administración, 23/12/2026). TODAS las plantillas están aquí y solo aquí.
// Español llano, sin publicidad y sin datos de otros clientes. Lo que no se sabe no se inventa: sin hora, no se dice hora; no
// se da ningún teléfono. La persona los revisa y los puede cambiar antes de enviarlos.
import type { Accion } from './salidas'

/** VISITA: se anuncia. CAMBIO: cambia de fecha u hora. APLAZAMIENTO: se aplaza, aún sin fecha. CANCELACION: no se hará. */
export type TipoAviso = 'VISITA' | 'CAMBIO' | 'APLAZAMIENTO' | 'CANCELACION'

/** Fecha AAAA-MM-DD y hora HH:MM (o nula). */
export type Cita = { fecha: string; hora: string | null }

export type DatosPlantilla = {
  tipo: TipoAviso
  accion: string
  /** Nombre del centro del cliente; vacío: «su centro». */
  centro: string
  /** El trabajo que se recoge es una reparación, un diagnóstico…: entonces no se dice «hacerles el mantenimiento». */
  otroTrabajo?: boolean
  cita: Cita
  /** La que se había dicho antes (cambio, aplazamiento o cancelación). */
  anterior?: Cita | null
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** «martes 29/12». Sin horas de por medio: no le afecta el cambio de hora. */
export function diaTexto(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number)
  return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
}

/** «martes 29/12, sobre las 11:30» o, sin hora, «martes 29/12». */
export function citaTexto(c: Cita): string {
  if (!c.hora) return diaTexto(c.fecha)
  const hora = c.hora.slice(0, 5).replace(/^0/, '')
  return `${diaTexto(c.fecha)}, sobre ${/^1:/.test(hora) ? 'la' : 'las'} ${hora}`
}

const PARA_QUE: Record<Accion, string> = {
  RECOGIDA: 'para recoger los equipos y hacerles el mantenimiento',
  ENTREGA: 'para entregarle los equipos',
  MANTENIMIENTO_CENTRO: 'para hacer el mantenimiento de los equipos',
  REPARACION: 'para revisar y reparar los equipos',
  PRESUPUESTO: 'para ver los equipos y prepararle un presupuesto',
}

export function paraQue(accion: string, otroTrabajo = false): string {
  if (accion === 'RECOGIDA' && otroTrabajo) return 'para recoger los equipos'
  return PARA_QUE[accion as Accion] ?? 'para atender sus equipos'
}

const PRESENTACION = 'Le escribimos de King-Ozono.'

/** Las frases del mensaje, sin saludo ni despedida. */
function frases(d: DatosPlantilla): string[] {
  const donde = d.centro.trim() || 'su centro'
  const pasara = `pasará nuestro técnico por ${donde} ${paraQue(d.accion, d.otroTrabajo)}.`
  const antes = d.anterior ? ` que le anunciamos para el ${citaTexto(d.anterior)},` : ''
  switch (d.tipo) {
    case 'VISITA':
      return [`El ${citaTexto(d.cita)}${d.cita.hora ? ',' : ''} ${pasara}`, '¿Le viene bien? Puede responder a este mensaje.']
    case 'CAMBIO':
      return [`La visita${antes} cambia. Será el ${citaTexto(d.cita)}: ${pasara}`, 'Disculpe el cambio. ¿Le viene bien? Puede responder a este mensaje.']
    case 'APLAZAMIENTO':
      return [`La visita a ${donde}${antes} se aplaza. Le avisaremos de la nueva fecha.`, 'Disculpe las molestias. Si tiene alguna duda, puede responder a este mensaje.']
    case 'CANCELACION':
      return [`La visita a ${donde}${antes} no se hará.`, 'Disculpe las molestias. Si tiene alguna duda, puede responder a este mensaje.']
  }
}

/** Mensaje de WhatsApp, en un solo párrafo. */
export function mensajeWhatsApp(d: DatosPlantilla): string {
  return ['Hola, le escribimos de King-Ozono.', ...frases(d), 'Gracias.'].join(' ')
}

const ASUNTO: Record<TipoAviso, string> = {
  VISITA: 'Visita de King-Ozono', CAMBIO: 'Cambio de fecha de la visita de King-Ozono',
  APLAZAMIENTO: 'Se aplaza la visita de King-Ozono', CANCELACION: 'Se cancela la visita de King-Ozono',
}

/** Correo: asunto y cuerpo, en párrafos. */
export function mensajeCorreo(d: DatosPlantilla): { asunto: string; cuerpo: string } {
  const cual = d.tipo === 'VISITA' || d.tipo === 'CAMBIO' ? d.cita : d.anterior ?? d.cita
  return { asunto: `${ASUNTO[d.tipo]}: ${citaTexto(cual)}`, cuerpo: ['Hola:', [PRESENTACION, frases(d)[0]].join(' '), frases(d)[1], 'Gracias.', 'King-Ozono'].join('\n\n') }
}
