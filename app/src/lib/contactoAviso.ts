// A qué número o correo se avisa y los enlaces que abren WhatsApp o el correo con el mensaje puesto (23/12/2026).
// Solo compone enlaces: no llama a ningún servicio ni envía nada. Repositorio público: sin datos.
import { DOMINIO_GOOGLE } from './sesion'

/** Remitente previsto de los avisos: el buzón de soporte. La app no puede elegirlo; se recuerda en pantalla. */
export const REMITENTE_PREVISTO = `soporte@${DOMINIO_GOOGLE}`

/**
 * Número para wa.me (solo cifras, con prefijo) o null si no vale. España: móviles que empiezan por 6 o 7, con o sin prefijo 34.
 * Otro país: solo con el prefijo escrito (+ o 00); la app no sabe si es móvil, eso lo ve la persona. Un fijo de España no vale.
 */
export function numeroWhatsApp(texto: string | null | undefined): string | null {
  const t = (texto ?? '').trim().replace(/[\s.\-()/]/g, '')
  if (!/^\+?\d+$/.test(t)) return null
  const conPrefijo = t.startsWith('+') ? t.slice(1) : t.startsWith('00') ? t.slice(2) : null
  if (conPrefijo === null) return /^[67]\d{8}$/.test(t) ? `34${t}` : /^34[67]\d{8}$/.test(t) ? t : null
  if (conPrefijo.startsWith('34')) return /^34[67]\d{8}$/.test(conPrefijo) ? conPrefijo : null
  return /^[1-9]\d{7,14}$/.test(conPrefijo) ? conPrefijo : null
}

/** Enlace para llamar, o null si no hay un número. */
export function enlaceLlamar(texto: string | null | undefined): string | null {
  const n = (texto ?? '').replace(/[^\d+]/g, '')
  return n.length >= 6 ? `tel:${n}` : null
}

const CORREO = /^[A-Za-z0-9.!#$%'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/
export const correoValido = (t: string) => t.length <= 254 && CORREO.test(t)
/** Correos válidos de un campo que puede llevar varios («uno; otro»). */
export const correosDe = (texto: string | null | undefined): string[] =>
  [...new Set((texto ?? '').split(/[\s;,]+/).filter(correoValido))]

/** Codifica todo (acentos, saltos, &, #, +…). Un emoji cortado por la mitad no se puede codificar: se cambia por «�». */
const codificar = (t: string) => encodeURIComponent([...t].map((c) => (/^[\uD800-\uDFFF]$/.test(c) ? '\uFFFD' : c)).join(''))
const saltos = (t: string, salto: string) => t.replace(/\r\n|\r|\n/g, salto)

export const enlaceWhatsApp = (numero: string, texto: string) => `https://wa.me/${numero}?text=${codificar(saltos(texto, '\n'))}`
/** Programa de correo. En mailto los saltos van como CRLF (RFC 6068) y los espacios como %20. */
export const enlaceMailto = (para: string, asunto: string, cuerpo: string) =>
  `mailto:${codificar(para).replace(/%40/g, '@')}?subject=${codificar(saltos(asunto, ' '))}&body=${codificar(saltos(cuerpo, '\r\n'))}`
export const enlaceGmail = (para: string, asunto: string, cuerpo: string) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${codificar(para)}&su=${codificar(saltos(asunto, ' '))}&body=${codificar(saltos(cuerpo, '\n'))}`

/** El número de WhatsApp (con prefijo) para leerlo; un teléfono sin prefijo o un correo, tal cual. */
export function textoDestino(t: string): string {
  return /^34\d{9}$/.test(t) ? `+34 ${t.slice(2, 5)} ${t.slice(5, 8)} ${t.slice(8)}` : /^\d{10,15}$/.test(t) ? `+${t}` : t
}
