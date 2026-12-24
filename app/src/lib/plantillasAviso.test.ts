import { describe, expect, it } from 'vitest'
import { citaTexto, mensajeCorreo, mensajeWhatsApp, type DatosPlantilla } from './plantillasAviso'

const base: DatosPlantilla = { tipo: 'VISITA', accion: 'RECOGIDA', centro: 'Centro ficticio 01', cita: { fecha: '2026-12-29', hora: '11:30' } }

describe('textos de los avisos', () => {
  it('recogida, tal como lo pidió administración', () => {
    expect(mensajeWhatsApp(base)).toBe('Hola, le escribimos de King-Ozono. El martes 29/12, sobre las 11:30, pasará nuestro técnico por Centro ficticio 01 '
      + 'para recoger los equipos y hacerles el mantenimiento. ¿Le viene bien? Puede responder a este mensaje. Gracias.')
  })
  it('cada acción dice lo suyo', () => {
    const que = (accion: string, otroTrabajo = false) => mensajeWhatsApp({ ...base, accion, otroTrabajo })
    expect(que('ENTREGA')).toContain('por Centro ficticio 01 para entregarle los equipos.')
    expect(que('MANTENIMIENTO_CENTRO')).toContain('para hacer el mantenimiento de los equipos.')
    expect(que('REPARACION')).toContain('para revisar y reparar los equipos.')
    expect(que('PRESUPUESTO')).toContain('para ver los equipos y prepararle un presupuesto.')
    expect(que('RECOGIDA', true)).toContain('para recoger los equipos. ¿Le viene bien?')
    expect(que('RECOGIDA', true)).not.toContain('mantenimiento')
  })
  it('sin hora, no la inventa; sin centro, «su centro»', () => {
    const t = mensajeWhatsApp({ ...base, centro: ' ', cita: { fecha: '2026-12-29', hora: null } })
    expect(t).toContain('El martes 29/12 pasará nuestro técnico por su centro para')
    expect(t).not.toContain('sobre')
  })
  it('cambio de fecha: la de antes y la de ahora', () => {
    const t = mensajeWhatsApp({ ...base, tipo: 'CAMBIO', cita: { fecha: '2027-01-07', hora: '09:00' }, anterior: { fecha: '2026-12-29', hora: '11:30' } })
    expect(t).toContain('La visita que le anunciamos para el martes 29/12, sobre las 11:30, cambia. Será el jueves 07/01, sobre las 9:00: pasará nuestro técnico por Centro ficticio 01')
  })
  it('aplazada y cancelada: ni fecha nueva inventada ni «¿Le viene bien?»', () => {
    const anterior = { fecha: '2026-12-29', hora: null }
    const a = mensajeWhatsApp({ ...base, tipo: 'APLAZAMIENTO', anterior }), c = mensajeWhatsApp({ ...base, tipo: 'CANCELACION', anterior })
    expect(a).toContain('La visita a Centro ficticio 01 que le anunciamos para el martes 29/12, se aplaza. Le avisaremos de la nueva fecha.')
    expect(c).toContain('La visita a Centro ficticio 01 que le anunciamos para el martes 29/12, no se hará.')
    for (const t of [a, c]) expect(t).not.toContain('¿Le viene bien?')
  })
  it('correo: asunto con la fecha y cuerpo en párrafos', () => {
    const { asunto, cuerpo } = mensajeCorreo(base)
    expect(asunto).toBe('Visita de King-Ozono: martes 29/12, sobre las 11:30')
    expect(cuerpo).toBe('Hola:\n\nLe escribimos de King-Ozono. El martes 29/12, sobre las 11:30, pasará nuestro técnico por Centro ficticio 01 para recoger los equipos y '
      + 'hacerles el mantenimiento.\n\n¿Le viene bien? Puede responder a este mensaje.\n\nGracias.\n\nKing-Ozono')
  })
  it('ningún texto lleva teléfono, enlace ni dirección', () => {
    for (const tipo of ['VISITA', 'CAMBIO', 'APLAZAMIENTO', 'CANCELACION'] as const) for (const accion of ['RECOGIDA', 'ENTREGA', 'MANTENIMIENTO_CENTRO', 'REPARACION', 'PRESUPUESTO']) {
      expect(mensajeWhatsApp({ ...base, tipo, accion })).not.toMatch(/\d{6}|http|@/)
    }
  })
  it('las horas y los días de la semana', () => {
    expect(citaTexto({ fecha: '2026-12-23', hora: '13:05:00' })).toBe('miércoles 23/12, sobre las 13:05')
    expect(citaTexto({ fecha: '2027-01-02', hora: '01:15' })).toBe('sábado 02/01, sobre la 1:15')
  })
})
