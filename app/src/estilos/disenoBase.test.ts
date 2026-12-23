// Base común del diseño (23/12/2026): valores en un solo sitio, contraste AA y móvil del técnico intacto. jsdom no maqueta:
// aquí se comprueban las reglas; el aspecto se mira en Chromium. Sin datos reales.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(`src/${f}`, 'utf8')
const tokens = leer('tokens.css'), comunes = leer('estilos.css')
const bloque = (sel: string) => { const i = tokens.indexOf(`${sel} {`); return tokens.slice(i, tokens.indexOf('\n}', i)) }
const valores = (css: string) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]))
const app = valores(bloque(':root')), movil = { ...app, ...valores(bloque('.marco.con-barra, .marco.con-barra ~ *')) }

function hex(v: Record<string, string>, k: string): string {
  const x = v[k]
  const ref = /^var\((--[\w-]+)\)$/.exec(x)
  return ref ? hex(v, ref[1]) : x
}
function luz(c: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const n = parseInt(c.slice(i, i + 2), 16) / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: string, b: string) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

describe('base común del diseño', () => {
  it.each([
    ['--color-tinta', '--color-superficie'], ['--color-texto', '--color-superficie'], ['--color-suave', '--color-superficie'],
    ['--color-suave', '--color-fondo'], ['--fv-suave', '--fv-apagado'], ['--color-accion', '--color-accion-palido'], ['--color-error', '--color-error-fondo'],
    ['--color-ok', '--color-ok-fondo'], ['--color-aviso', '--color-aviso-fondo'], ['--color-info', '--color-info-fondo'],
    ['--color-neutro', '--color-neutro-fondo'], ['--color-superficie', '--boton-fondo'], ['--color-superficie', '--boton-fondo-hover'],
  ])('%s sobre %s: contraste AA', (texto, fondo) => {
    expect(contraste(hex(app, texto), hex(app, fondo))).toBeGreaterThanOrEqual(4.5)
  })
  it('el borde de los campos se distingue (3:1)', () => {
    expect(contraste(hex(app, '--color-borde-fuerte'), '#ffffff')).toBeGreaterThanOrEqual(3)
  })
  it('la paleta está solo en tokens.css: ninguna pantalla vuelve a definirla ni a escribir sus colores principales', () => {
    for (const f of readdirSync('src/estilos').filter((x) => x.endsWith('.css'))) {
      const css = leer(`estilos/${f}`)
      expect(css, f).not.toMatch(/--fv-[\w-]+\s*:/)
      expect(css, f).not.toMatch(/#0a1440|#1c2a66|#7d86a5/i)
    }
  })
  it('Inter en toda la app, alojada en ella', () => {
    expect(app['--fuente']).toMatch(/^'Inter'/)
    expect(movil['--fuente']).toBe(app['--fuente'])
    expect(leer('estilos/pantallas.ts')).toMatch(/@fontsource\/inter\/latin-400\.css/)
  })
  it('el móvil del técnico conserva los valores de su diseño V1.2', () => {
    expect(movil).toMatchObject({
      '--color-accion': '#2563eb', '--color-texto': '#4a494c', '--color-aviso': '#7a5200', '--color-ok': '#1b6b3a', '--radio': '8px', '--radio-boton': '8px',
      '--letra-base': '1rem', '--interlineado': '1.55', '--rotulo-mayus': 'uppercase', '--rotulo-espacio': '1', '--sombra-tarjeta': 'none',
    })
  })
  it('lo que no son valores deja fuera el móvil del técnico', () => {
    const nuevo = comunes.slice(comunes.indexOf('Diseño nuevo en toda la app')).replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, selectores] of nuevo.slice(nuevo.indexOf('*/') + 2).matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      if (selectores.trim().startsWith('@')) continue
      expect(selectores).toContain(':root:not(:has(.marco.con-barra))')
    }
  })
  it('menú lateral: sin desplazamiento de lado y «SAT-KO» entero, debajo del logo', () => {
    expect(comunes).toMatch(/\.marco > \.cabecera \{[^}]*overflow: hidden auto/)
    expect(comunes).toMatch(/\.cabecera-arriba \.marca \{[^}]*flex-direction: column/)
    expect(comunes).toMatch(/\.cabecera-arriba \.marca-app \{[^}]*white-space: nowrap/)
    expect(comunes).not.toMatch(/\.marco:not\(\.tecnico\) \.marca \{[^}]*flex-direction: row/)
  })
  it('pantallas anchas: contenido centrado, con más ancho en las listas que en las fichas', () => {
    expect(comunes).toMatch(/\.marco > \.contenido \{[^}]*max-width: var\(--ancho-lista\); margin: 0 auto/)
    expect(parseInt(app['--ancho-lista'])).toBeGreaterThan(parseInt(app['--ancho-ficha']))
    expect(parseInt(app['--ancho-ficha'])).toBeGreaterThan(1280)
  })
})
