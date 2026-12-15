// Hoja de ruta en PDF (#48) con la ruta ficticia 9001.
import { describe, expect, it } from 'vitest'
import { inflateSync } from 'node:zlib'
import { modeloHoja, nombreHoja, pdfHoja } from './hojaRuta'
import type { Ruta } from './ruta'

const parada = (n: number, extra: Partial<Ruta['paradas'][number]> = {}): Ruta['paradas'][number] => ({
  id: n, salida_id: 5, orden: n, plan_id: `9001-0${n}-01`, trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE',
  cita_hora: null, notas: null, cliente: 'Cliente ficticio 9001', centro: `Centro ficticio 0${n}`,
  direccion: `Calle Ficticia ${n}, 0000${n} Municipio ficticio`, telefono: `000 000 00${n}`, telefono_movil: null, contacto: 'Persona ficticia', equipos: null, ...extra,
})
const RUTA: Ruta = {
  fecha: '2026-12-02', salidas: [{ id: 5, estado: 'CONFIRMADA', notas: null }], leida_en: '2026-12-02T06:55:00Z',
  paradas: [
    parada(1, { cita_hora: '09:00:00', confirmacion: 'CONFIRMADA', equipos: '2 generadores' }),
    parada(2, { accion: 'ENTREGA', cita_hora: '12:30:00', notas: 'Dejar en recepción', telefono: null }),
    parada(3, { accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'APLAZADA', direccion: '' }),
  ],
}

/** Texto de las páginas: se descomprimen los flujos del PDF y se juntan los (…) Tj. */
async function textoPdf(b: Blob): Promise<string> {
  const bytes = Buffer.from(await b.arrayBuffer())
  const crudo = bytes.toString('latin1')
  const partes: string[] = []
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(crudo))) {
    const fin = crudo.indexOf('endstream', m.index)
    try { partes.push(inflateSync(bytes.subarray(m.index + m[0].length, fin)).toString('latin1')) } catch { /* no comprimido */ }
  }
  return [...partes.join('\n').matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((x) => x[1].replace(/\\(.)/g, '$1')).join('\n')
}

describe('Hoja de ruta: contenido', () => {
  it('F1: con dos canceladas el resumen va en plural', () => {
    const r: Ruta = { ...RUTA, paradas: [RUTA.paradas[0], { ...RUTA.paradas[1], cancelada_en: '2026-12-02T08:00:00Z' }, { ...RUTA.paradas[2], cancelada_en: '2026-12-02T08:00:00Z' }] }
    const h = modeloHoja(r, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'))
    expect(h.resumen).toBe('1 parada · 2 canceladas por la oficina (no se hacen)')
  })

  it('F1: una parada cancelada por la oficina no se imprime como parada ni gasta número; el resumen la cuenta aparte', () => {
    const r: Ruta = { ...RUTA, paradas: [RUTA.paradas[0], { ...RUTA.paradas[1], cancelada_en: '2026-12-02T08:00:00Z' }, RUTA.paradas[2]] }
    const h = modeloHoja(r, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'))
    expect(h.paradas).toHaveLength(2)
    expect(h.paradas.map((p) => p.numero)).toEqual([1, null])
    expect(h.paradas.some((p) => p.accion === 'ENTREGA' || /entrega/i.test(String(p.accion)))).toBe(false)
    expect(h.resumen).toBe('1 parada (y 1 aplazada) · 1 cancelada por la oficina (no se hace)')
  })

  it('misma numeración y orden que la pantalla, con citas, confirmación y equipos', () => {
    const h = modeloHoja(RUTA, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'))
    expect(h.titulo).toBe('Hoja de ruta · 02/12/2026')
    expect(h.resumen).toBe('2 paradas (y 1 aplazada)')
    expect(h.origen).toBe('Sacada de la app el 02/12/2026 a las 08:10.')
    expect(h.paradas.map((p) => [p.numero, p.accion, p.hora, p.confirmacion])).toEqual([
      [1, 'Recogida', '09:00', 'Confirmada'], [2, 'Entrega', '12:30', 'Sin confirmar'], [null, 'Mantenimiento en el centro', null, 'Aplazada: no ir'],
    ])
    expect(h.paradas[0]).toMatchObject({ cliente: 'Cliente ficticio 9001 · Centro ficticio 01', equipos: '2 generadores', resultados: ['Recogido', 'Parcial', 'No se pudo', 'Aplazada'] })
    expect(h.paradas[1].resultados[0]).toBe('Entregado')
    expect(h.paradas[2]).toMatchObject({ aplazada: true, direccion: 'Sin dirección: llama a la oficina' })
    expect(nombreHoja('2026-12-02')).toBe('hoja-de-ruta-2026-12-02.pdf')
  })

  it('la aplazada va al final y sin número aunque la oficina la dejara en medio: como la pantalla', () => {
    const r: Ruta = { ...RUTA, paradas: [parada(1, { cita_hora: '09:00:00' }), parada(2, { confirmacion: 'APLAZADA' }), parada(3, { accion: 'ENTREGA', cita_hora: '12:30:00' })] }
    const h = modeloHoja(r, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'))
    expect(h.resumen).toBe('2 paradas (y 1 aplazada)')
    expect(h.paradas.map((p) => [p.numero, p.accion, p.aplazada])).toEqual([[1, 'Recogida', false], [2, 'Entrega', false], [null, 'Recogida', true]])
  })

  it('una parada pospuesta en el móvil y aún sin enviar ya cuenta como aplazada, igual que en la pantalla', () => {
    const h = modeloHoja(RUTA, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'), new Set([1]))
    expect(h.resumen).toBe('1 parada (y 2 aplazadas)')
    expect(h.paradas.map((p) => [p.numero, p.aplazada, p.confirmacion])).toEqual([
      [1, false, 'Sin confirmar'], [null, true, 'Aplazada: no ir'], [null, true, 'Aplazada: no ir'],
    ])
  })

  it('parada de presupuesto: etiqueta propia y sus resultados (Visitado, No se pudo, Aplazada)', () => {
    const m = modeloHoja({ ...RUTA, paradas: [parada(1, { accion: 'PRESUPUESTO' })] }, 'Técnico ficticio', false, new Date('2026-12-02T07:10:00Z'))
    expect(m.paradas[0].accion).toBe('Presupuesto')
    expect(m.paradas[0].resultados).toEqual(['Visitado', 'No se pudo', 'Aplazada'])
  })

  it('desde la copia sin conexión lo dice, con la hora de la copia', () => {
    expect(modeloHoja(RUTA, 'Técnico ficticio', true).origen).toBe('Sin conexión: copia guardada a las 07:55. Puede no estar al día.')
  })

  it('el PDF lleva paradas, citas, direcciones, teléfonos, equipos, notas y los huecos del plan B', async () => {
    const b = await pdfHoja(modeloHoja(RUTA, 'Técnico ficticio', false))
    expect(b.type).toBe('application/pdf')
    const t = await textoPdf(b)
    for (const x of ['CITAS DEL DÍA', '1.  09:00  Recogida', '2.  12:30  Entrega', '-  --:--  Mantenimiento en el centro (aplazada)',
      'Cliente ficticio 9001 · Centro ficticio 01', 'Calle Ficticia 1, 00001 Municipio ficticio', 'Tel. 000 000 001 · Contacto: Persona ficticia',
      'Plan 9001-01-01 · Equipos: 2 generadores', 'Nota: Dejar en recepción', 'CONFIRMADA', 'APLAZADA: NO IR',
      'Llegada', 'Salida', 'Recogido', 'Entregado', 'Equipos (nº de serie)', 'Observaciones', 'Nombre y firma de quien atiende',
      'página 1 de 1']) {
      expect(t).toContain(x)
    }
  })

  it('muchas paradas: pasa de página sin partir una parada', async () => {
    const larga: Ruta = { ...RUTA, paradas: Array.from({ length: 9 }, (_, i) => parada(i + 1, { notas: 'Nota ficticia larga '.repeat(8) })) }
    const t = await textoPdf(await pdfHoja(modeloHoja(larga, 'Técnico ficticio', false)))
    expect(t).toMatch(/página 1 de [3-9]/)
  })

  it('una parada con textos de 1.000 caracteres cabe en su página y se recorta con aviso (#188)', async () => {
    const largo = (t: string) => `${t} ficticio `.repeat(120).slice(0, 1000)
    const extrema: Ruta = {
      ...RUTA,
      paradas: [parada(1, { notas: largo('Nota'), ubicacion_equipos: largo('Ubicación'), horario: largo('Horario'), comentario_tecnico: largo('Comentario') })],
    }
    const t = await textoPdf(await pdfHoja(modeloHoja(extrema, 'Técnico ficticio', false)))
    expect(t).toContain('página 1 de 1')
    expect(t).toContain('Nombre y firma de quien atiende')
    // Cada campo recortado lo indica en su propia última línea (ubicación, horario, comentario y nota).
    expect(t.split('(el resto, en la app)').length - 1).toBeGreaterThanOrEqual(4)
    // Ningún campo largo deja sin sitio a los demás: los tres figuran siempre.
    for (const x of ['Dónde están:', 'Horario:', 'Comentario:']) expect(t).toContain(x)
  })

  it('el móvil del centro (#170) va junto al teléfono en el PDF', async () => {
    const conMovil: Ruta = { ...RUTA, paradas: RUTA.paradas.map((p) => (p.id === 1 ? { ...p, telefono_movil: '000 000 101' } : p)) }
    const t = await textoPdf(await pdfHoja(modeloHoja(conMovil, 'Técnico ficticio', false)))
    expect(t).toContain('Tel. 000 000 001 · Móvil 000 000 101 · Contacto: Persona ficticia')
  })

  it('dónde están los equipos (#153) va en el PDF, en una línea', async () => {
    const con: Ruta = { ...RUTA, paradas: RUTA.paradas.map((p) => (p.id === 1 ? { ...p, ubicacion_equipos: 'Sótano\nsala 2' } : p)) }
    const t = await textoPdf(await pdfHoja(modeloHoja(con, 'Técnico ficticio', false)))
    expect(t).toContain('Dónde están: Sótano · sala 2')
  })

  it('horario y comentario para el técnico (#188) van en el PDF; sin ellos, no hay líneas', async () => {
    const con: Ruta = { ...RUTA, paradas: RUTA.paradas.map((p) => (p.id === 1 ? { ...p, horario: 'L-V 8:00-14:00\ncerrado en agosto',
      comentario_tecnico: 'Llamar al llegar' } : p)) }
    const t = await textoPdf(await pdfHoja(modeloHoja(con, 'Técnico ficticio', false)))
    expect(t).toContain('Horario: L-V 8:00-14:00 · cerrado en agosto')
    expect(t).toContain('Comentario: Llamar al llegar')
    const sin = await textoPdf(await pdfHoja(modeloHoja(RUTA, 'Técnico ficticio', false)))
    expect(sin).not.toContain('Horario:')
    expect(sin).not.toContain('Comentario:')
  })
})
