// Hoja de ruta en PDF (#48): plan B en papel de la ruta del día. Se genera en el navegador con los
// mismos datos que la pantalla (también desde la copia guardada sin cobertura): paradas en orden,
// citas, dirección, teléfono, equipos y notas, más huecos para anotar a mano lo que se hizo.
// jsPDF se carga solo al pedir la hoja (no pesa en el arranque) y queda en la caché de la PWA.
import type { Accion, Parada, Ruta } from './ruta'
import { fechaCorta } from './vencimientos'

export const ACCION_HOJA: Record<Accion, string> = {
  RECOGIDA: 'Recogida',
  ENTREGA: 'Entrega',
  MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro',
  REPARACION: 'Reparación',
  PRESUPUESTO: 'Presupuesto',
}
const CONFIRMACION: Record<Parada['confirmacion'], string> = {
  PENDIENTE: 'Sin confirmar',
  CONFIRMADA: 'Confirmada',
  SIN_RESPUESTA: 'Sin respuesta',
  APLAZADA: 'Aplazada: no ir',
}
/** Qué se marca a mano en cada parada, según lo que haya que hacer. */
const RESULTADOS: Record<Accion, string[]> = {
  RECOGIDA: ['Recogido', 'Parcial', 'No se pudo', 'Aplazada'],
  ENTREGA: ['Entregado', 'Parcial', 'No se pudo', 'Aplazada'],
  MANTENIMIENTO_CENTRO: ['Hecho', 'Parcial', 'No se pudo', 'Aplazada'],
  REPARACION: ['Recogido', 'Parcial', 'No se pudo', 'Aplazada'],
  PRESUPUESTO: ['Visitado', 'No se pudo', 'Aplazada'],
}

export type ParadaHoja = {
  /** Número en la hoja: solo las paradas que se hacen hoy. Las aplazadas no gastan número (null), como en la pantalla. */
  numero: number | null
  accion: string
  hora: string | null
  confirmacion: string
  aplazada: boolean
  cliente: string
  direccion: string
  telefono: string | null
  telefono_movil?: string | null
  contacto: string | null
  ubicacion_equipos?: string | null
  horario?: string | null
  comentario_tecnico?: string | null
  plan_id: string
  equipos: string | null
  notas: string | null
  resultados: string[]
}

export type Hoja = {
  fecha: string
  titulo: string
  tecnico: string
  /** «Sacada de la app a las 08:10» o, sin cobertura, «Copia guardada a las 07:55». */
  origen: string
  resumen: string
  paradas: ParadaHoja[]
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })
const ddmmaaaa = (d: Date) => d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' })

/** Lo que lleva la hoja, sin dibujar: la misma numeración y el mismo orden que la pantalla de la ruta (RutaDia): primero
 *  las paradas que se hacen hoy, numeradas 1, 2, 3…, y al final las aplazadas, sin número. `aplazadasEnMovil` son las
 *  paradas pospuestas en este móvil y aún sin enviar: la pantalla ya las trata como aplazadas, y la hoja también. */
export function modeloHoja(ruta: Ruta, tecnico: string, copia: boolean, ahora = new Date(), aplazadasEnMovil: ReadonlySet<number> = new Set()): Hoja {
  const aplazadaEfectiva = (p: Ruta['paradas'][number]) => p.confirmacion === 'APLAZADA' || aplazadasEnMovil.has(p.id)
  // F1: una parada cancelada por la oficina no se hace y no se imprime como parada; solo se avisa en el resumen.
  const canceladas = ruta.paradas.filter((p) => p.cancelada_en).length
  const vigentes = ruta.paradas.filter((p) => !p.cancelada_en)
  const activas = vigentes.filter((p) => !aplazadaEfectiva(p))
  const aplazadas = vigentes.length - activas.length
  return {
    fecha: ruta.fecha,
    titulo: `Hoja de ruta · ${fechaCorta(ruta.fecha)}`,
    tecnico,
    origen: copia
      ? `Sin conexión: copia guardada a las ${hhmm(ruta.leida_en)}. Puede no estar al día.`
      : `Sacada de la app el ${ddmmaaaa(ahora)} a las ${hhmm(ahora.toISOString())}.`,
    resumen: (activas.length === 1 ? '1 parada' : `${activas.length} paradas`) + (aplazadas ? ` (y ${aplazadas} aplazada${aplazadas > 1 ? 's' : ''})` : '') +
      (canceladas ? ` · ${canceladas === 1 ? '1 cancelada por la oficina (no se hace)' : `${canceladas} canceladas por la oficina (no se hacen)`}` : ''),
    paradas: [...activas, ...vigentes.filter(aplazadaEfectiva)].map((p, i) => ({
      numero: i < activas.length ? i + 1 : null,
      accion: ACCION_HOJA[p.accion],
      hora: p.cita_hora ? p.cita_hora.slice(0, 5) : null,
      confirmacion: CONFIRMACION[aplazadaEfectiva(p) ? 'APLAZADA' : p.confirmacion],
      aplazada: aplazadaEfectiva(p),
      cliente: [p.cliente, p.centro].filter(Boolean).join(' · '),
      direccion: p.direccion || 'Sin dirección: llama a la oficina',
      telefono: p.telefono, telefono_movil: p.telefono_movil, contacto: p.contacto, ubicacion_equipos: p.ubicacion_equipos, horario: p.horario, comentario_tecnico: p.comentario_tecnico, plan_id: p.plan_id, equipos: p.equipos, notas: p.notas,
      resultados: RESULTADOS[p.accion],
    })),
  }
}

export const nombreHoja = (fecha: string) => `hoja-de-ruta-${fecha}.pdf`

// ----------------------------------------------------------------- dibujo (A4 vertical, mm)

const ANCHO = 210, ALTO = 297, M = 14, UTIL = ANCHO - 2 * M
const ROJO: [number, number, number] = [211, 18, 62]
const GRIS: [number, number, number] = [95, 95, 95]
const LINEA: [number, number, number] = [170, 170, 170]

type Doc = import('jspdf').jsPDF

/** Genera el PDF. Fuente Helvetica del propio PDF: cubre tildes, ñ, «», · y — sin descargar nada. */
export async function pdfHoja(hoja: Hoja): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  doc.setProperties({ title: hoja.titulo, subject: 'Plan B en papel de la ruta del día', creator: 'SAT-KO' })
  let y = cabecera(doc, hoja)
  y = resumen(doc, hoja, y)
  for (const p of hoja.paradas) {
    const alto = altoParada(doc, p)
    if (y + alto > ALTO - 16) { doc.addPage(); y = M + 4 }
    y = parada(doc, p, y)
  }
  pies(doc, hoja)
  return doc.output('blob')
}

function texto(doc: Doc, t: string, x: number, y: number, o: { tam?: number; negrita?: boolean; color?: [number, number, number]; ancho?: number } = {}) {
  doc.setFont('helvetica', o.negrita ? 'bold' : 'normal')
  doc.setFontSize(o.tam ?? 10)
  doc.setTextColor(...(o.color ?? [20, 20, 20]))
  const lineas = o.ancho ? (doc.splitTextToSize(t, o.ancho) as string[]) : [t]
  doc.text(lineas, x, y, { baseline: 'top' })
  return lineas.length * (o.tam ?? 10) * 0.3528 * 1.25
}

function cabecera(doc: Doc, h: Hoja): number {
  doc.setFillColor(...ROJO); doc.rect(M, M, 3, 12, 'F')
  texto(doc, h.titulo, M + 6, M, { tam: 18, negrita: true })
  texto(doc, `${h.tecnico} · ${h.resumen}`, M + 6, M + 8, { tam: 10, color: GRIS })
  texto(doc, h.origen, M, M + 16, { tam: 9, color: GRIS })
  texto(doc, 'Plan B: si la app no funciona, anota aquí cada parada y pásalo a la app (o a la oficina) al volver.', M, M + 21, { tam: 9, color: GRIS })
  return M + 30
}

/** Las citas de un vistazo: orden, hora, qué y dónde. */
function resumen(doc: Doc, h: Hoja, y: number): number {
  texto(doc, 'CITAS DEL DÍA', M, y, { tam: 8, negrita: true, color: ROJO })
  y += 5
  for (const p of h.paradas) {
    const fila = `${p.numero === null ? '-' : `${p.numero}.`}  ${p.hora ?? '--:--'}  ${p.accion}${p.aplazada ? ' (aplazada)' : ''}`
    texto(doc, fila, M, y, { tam: 9, negrita: !p.aplazada, color: p.aplazada ? GRIS : undefined })
    const alto = texto(doc, p.cliente, M + 72, y, { tam: 9, ancho: UTIL - 72, color: p.aplazada ? GRIS : undefined })
    y += Math.max(alto, 4.6)
  }
  return y + 4
}

function lineasDetalle(p: ParadaHoja): string[] {
  return [
    p.direccion,
    [p.telefono && `Tel. ${p.telefono}`, p.telefono_movil && `Móvil ${p.telefono_movil}`, p.contacto && `Contacto: ${p.contacto}`]
      .filter(Boolean).join(' · '),
    `Plan ${p.plan_id}${p.equipos ? ` · Equipos: ${p.equipos}` : ''}`,
    p.ubicacion_equipos ? `Dónde están: ${p.ubicacion_equipos.replace(/\s*\n\s*/g, ' · ')}` : '',
    p.horario ? `Horario: ${p.horario.replace(/\s*\n\s*/g, ' · ')}` : '',
    p.comentario_tecnico ? `Comentario: ${p.comentario_tecnico.replace(/\s*\n\s*/g, ' · ')}` : '',
  ].filter(Boolean)
}

/** Tope de líneas por parada: una parada con textos largos (hasta 1.000 caracteres por campo) nunca debe pasar de una página. */
const MAX_LINEAS_CAMPO = 6 // por campo: ninguno deja sin sitio a los demás (ubicación, horario y comentario siempre salen)
const MAX_LINEAS_NOTA = 6

function recortar(lineas: string[], max: number): string[] {
  if (lineas.length <= max) return lineas
  return [...lineas.slice(0, max - 1), `${lineas[max - 1].slice(0, 70).trimEnd()}… (el resto, en la app)`]
}

function lineasParada(doc: Doc, p: ParadaHoja): { detalle: string[]; nota: string[] } {
  doc.setFontSize(10)
  const ajustar = (t: string) => doc.splitTextToSize(t, UTIL - 17) as string[]
  return {
    detalle: lineasDetalle(p).flatMap((l) => recortar(ajustar(l), MAX_LINEAS_CAMPO)),
    nota: p.notas ? recortar(ajustar(`Nota: ${p.notas}`), MAX_LINEAS_NOTA) : [],
  }
}

function altoParada(doc: Doc, p: ParadaHoja): number {
  const { detalle, nota } = lineasParada(doc, p)
  doc.setFontSize(10)
  const cliente = (doc.splitTextToSize(p.cliente, UTIL - 17) as string[]).length
  return 8 + 5.5 + (cliente - 1) * 4.4 + (detalle.length + nota.length) * 4.4 + (p.aplazada ? 4 : 36)
}

function parada(doc: Doc, p: ParadaHoja, y0: number): number {
  const alto = altoParada(doc, p)
  doc.setDrawColor(...(p.aplazada ? LINEA : GRIS)); doc.setLineWidth(0.3)
  if (p.aplazada) doc.setLineDashPattern([1.5, 1.2], 0)
  doc.roundedRect(M, y0, UTIL, alto - 3, 2, 2, 'S')
  doc.setLineDashPattern([], 0)

  const x = M + 4
  let y = y0 + 3
  doc.setFillColor(...(p.aplazada ? GRIS : ROJO)); doc.circle(x + 3, y + 3, 3.4, 'F')
  const num = p.numero === null ? '-' : String(p.numero)
  texto(doc, num, x + 3 - doc.getTextWidth(num) / 2 - 0.4, y + 0.9, { tam: 10, negrita: true, color: [255, 255, 255] })
  texto(doc, `${p.accion}${p.hora ? ` · ${p.hora}` : ''}`, x + 9, y, { tam: 12, negrita: true })
  doc.setFontSize(9)
  const conf = p.confirmacion.toUpperCase()
  texto(doc, conf, M + UTIL - 4 - doc.getTextWidth(conf), y + 0.8, { tam: 9, negrita: true, color: p.aplazada ? ROJO : GRIS })
  y += 6
  y += texto(doc, p.cliente, x + 9, y, { tam: 10, negrita: true, ancho: UTIL - 17 })
  const { detalle, nota } = lineasParada(doc, p)
  for (const l of detalle) y += texto(doc, l, x + 9, y, { tam: 10 })
  for (const l of nota) y += texto(doc, l, x + 9, y, { tam: 10, color: ROJO })
  if (p.aplazada) return y0 + alto

  // Huecos para el plan B: horas, resultado (casillas), equipos y observaciones, firma.
  y += 2
  doc.setDrawColor(...LINEA); doc.setLineWidth(0.25)
  texto(doc, 'Llegada', x + 9, y + 1, { tam: 9, color: GRIS }); doc.line(x + 23, y + 5, x + 43, y + 5)
  texto(doc, 'Salida', x + 48, y + 1, { tam: 9, color: GRIS }); doc.line(x + 60, y + 5, x + 80, y + 5)
  // Casillas de resultado, alineadas al borde derecho de la tarjeta.
  doc.setFontSize(9)
  const anchos = p.resultados.map((r) => 5 + doc.getTextWidth(r))
  let cx = M + UTIL - 4 - anchos.reduce((a, b) => a + b, 0) - 4 * (anchos.length - 1)
  p.resultados.forEach((r, i) => {
    doc.setDrawColor(...GRIS); doc.rect(cx, y + 1, 3.6, 3.6, 'S')
    texto(doc, r, cx + 5, y + 1, { tam: 9 })
    cx += anchos[i] + 4
  })
  y += 9
  doc.setDrawColor(...LINEA)
  texto(doc, 'Equipos (nº de serie)', x + 9, y + 1, { tam: 9, color: GRIS }); doc.line(x + 44, y + 5, M + UTIL - 4, y + 5)
  y += 8
  texto(doc, 'Observaciones', x + 9, y + 1, { tam: 9, color: GRIS }); doc.line(x + 34, y + 5, M + UTIL - 4, y + 5)
  y += 8
  texto(doc, 'Nombre y firma de quien atiende', x + 9, y + 1, { tam: 9, color: GRIS }); doc.line(x + 62, y + 5, M + UTIL - 4, y + 5)
  return y0 + alto
}

function pies(doc: Doc, h: Hoja) {
  const n = doc.getNumberOfPages()
  for (let i = 1; i <= n; i++) {
    doc.setPage(i)
    const t = `${h.titulo} · ${h.tecnico} · página ${i} de ${n}`
    texto(doc, t, M, ALTO - 10, { tam: 8, color: GRIS })
  }
}

/** Descarga (o abre, en el móvil) el PDF con su nombre. */
export function descargarPdf(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = nombre; a.rel = 'noopener'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
