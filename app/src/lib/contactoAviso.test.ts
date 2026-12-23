// Números, correos y enlaces de los avisos. Los números de móvil son inventados y se montan a trozos.
import { describe, expect, it } from 'vitest'
import { correosDe, correoValido, enlaceGmail, enlaceLlamar, enlaceMailto, enlaceWhatsApp, numeroWhatsApp, textoDestino } from './contactoAviso'

const M6 = '6' + '0'.repeat(8), M7 = '7' + '1'.repeat(8), FIJO = '9' + '4'.repeat(8)

describe('número para WhatsApp', () => {
  it('móvil español, escrito como sea, con el prefijo 34 una sola vez', () => {
    for (const t of [M6, `+34${M6}`, `0034${M6}`, `34${M6}`, ` ${M6.slice(0, 3)} ${M6.slice(3, 6)}-${M6.slice(6)} `, `(+34) ${M6.slice(0, 3)}.${M6.slice(3)}`]) {
      expect(numeroWhatsApp(t), t).toBe(`34${M6}`)
    }
    expect(numeroWhatsApp(M7)).toBe(`34${M7}`)
  })
  it('un fijo no vale, ni corto, ni largo, ni con texto, ni dos números juntos, ni vacío', () => {
    for (const t of [FIJO, `+34${FIJO}`, `8${'0'.repeat(8)}`, M6.slice(1), `${M6}1`, `+34${M6}1`, `${M6} / ${FIJO}`, `${M6} Ana`, '', '   ', null, undefined, '+', '000 000 001']) {
      expect(numeroWhatsApp(t), String(t)).toBeNull()
    }
  })
  it('de otro país, solo con el prefijo escrito', () => {
    const fuera = '33' + '6' + '0'.repeat(8)
    expect(numeroWhatsApp(`+${fuera}`)).toBe(fuera)
    expect(numeroWhatsApp(`00${fuera}`)).toBe(fuera)
    expect(numeroWhatsApp(fuera)).toBeNull()
    expect(numeroWhatsApp('+0' + '1'.repeat(9))).toBeNull()
    expect(numeroWhatsApp('+' + '1'.repeat(16))).toBeNull()
  })
  it('se lee separado; un correo queda tal cual', () => {
    expect(textoDestino(`34${M6}`)).toBe(`+34 ${M6.slice(0, 3)} 000 000`)
    expect(textoDestino(M6)).toBe(M6)
    expect(textoDestino('persona@example.com')).toBe('persona@example.com')
  })
  it('llamar vale para cualquier número', () => {
    expect(enlaceLlamar('000 000 099')).toBe('tel:000000099')
    expect(enlaceLlamar('no hay')).toBeNull()
  })
})

describe('correos', () => {
  it('válidos y no válidos', () => {
    for (const t of ['a@example.com', "o'neil+sat" + '@sub.' + 'example.com']) expect(correoValido(t), t).toBe(true)
    for (const t of ['', 'a', 'a@b', 'a@example.com?cc=b@example.com', 'a b@example.com', 'a@example.com,b@example.com', 'a@-x.c', '@example.com', 'a@example.com\nb']) expect(correoValido(t), t).toBe(false)
  })
  it('varios en el mismo campo, sin repetir ni colar basura', () => {
    expect(correosDe('a@example.com; b@example.com, a@example.com no-es')).toEqual(['a@example.com', 'b@example.com'])
    expect(correosDe(null)).toEqual([])
  })
})

describe('enlaces', () => {
  const texto = 'Mañana, ¿le viene bien?\nCañón & Peña #1 + 100% "sí"'
  it('wa.me: acentos, saltos y signos llegan enteros', () => {
    const e = enlaceWhatsApp(`34${M6}`, texto)
    expect(e.startsWith(`https://wa.me/34${M6}?text=`)).toBe(true)
    expect(e).toContain('Ma%C3%B1ana')
    expect(e).toContain('%0A')
    expect(e).not.toMatch(/[ \n&#+"]/)
    expect(new URL(e).searchParams.get('text')).toBe(texto)
  })
  it('mailto: espacios como %20 y saltos como CRLF; nada se cuela en otros campos', () => {
    const e = enlaceMailto('a+b@example.com', 'Visita & cambio', 'Hola:\n\nAdiós&cc=otro@example.com')
    expect(e.startsWith('mailto:a%2Bb@example.com?subject=Visita%20%26%20cambio&body=')).toBe(true)
    expect(e).toContain('Hola%3A%0D%0A%0D%0AAdi%C3%B3s%26cc%3Dotro%40example.com')
    expect(e.match(/&/g)).toHaveLength(1)
  })
  it('Gmail: destinatario, asunto y cuerpo', () => {
    const u = new URL(enlaceGmail('a+b@example.com', 'Visita\ndel martes', texto))
    expect(u.origin + u.pathname).toBe('https://mail.google.com/mail/')
    expect(Object.fromEntries(u.searchParams)).toEqual({ view: 'cm', fs: '1', to: 'a+b@example.com', su: 'Visita del martes', body: texto })
  })
  it('un emoji entero llega; partido por la mitad no rompe la pantalla', () => {
    expect(new URL(enlaceWhatsApp('34', 'Hola 👋')).searchParams.get('text')).toBe('Hola 👋')
    expect(new URL(enlaceWhatsApp('34', 'a\uD83D\uDC4B\uD83D')).searchParams.get('text')).toBe('a👋\uFFFD')
    expect(new URL(enlaceWhatsApp('34', '\uDC4B\uDC4B')).searchParams.get('text')).toBe('\uFFFD\uFFFD')
  })
})
