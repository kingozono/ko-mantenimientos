// Ordenar una lista con el dedo (móvil de administración, 24/12/2026): el arrastre del navegador no funciona al tocar. Se coge por el
// asa, la fila sigue al dedo y se suelta en su sitio. Cerca del borde, la página se desplaza sola. Con botones se ordena igual.
import { useEffect, useRef, type PointerEvent } from 'react'

const BORDE = 90
const PASO = 10

/** Sitio de la lista al que corresponde una altura de la página: el de la fila cuya mitad queda más cerca. */
export function sitioDe(mitades: number[], y: number): number {
  return mitades.reduce((mejor, m, i) => (Math.abs(m - y) < Math.abs(mitades[mejor] - y) ? i : mejor), 0)
}

export function useOrdenarConDedo({ alPasar, alSoltar }: { alPasar: (destino: number | null) => void; alSoltar: (desde: number, hasta: number) => void }) {
  const cogida = useRef<{ desde: number; hasta: number; fila: HTMLElement; mitades: number[]; inicio: number; y: number; reloj: number } | null>(null)
  const dejar = () => {
    const c = cogida.current
    if (!c) return null
    cogida.current = null
    clearInterval(c.reloj)
    c.fila.style.transform = ''
    c.fila.classList.remove('cogida')
    alPasar(null)
    return c
  }
  const colocar = () => {
    const c = cogida.current
    if (!c) return
    const y = c.y + window.scrollY
    c.fila.style.transform = `translateY(${y - c.inicio}px)`
    const hasta = sitioDe(c.mitades, y)
    if (hasta !== c.hasta) { c.hasta = hasta; alPasar(hasta === c.desde ? null : hasta) }
  }
  useEffect(() => () => { if (cogida.current) { clearInterval(cogida.current.reloj); cogida.current = null } }, [])
  return (desde: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const fila = e.currentTarget.closest('li')
      if (!fila?.parentElement || cogida.current || (e.pointerType === 'mouse' && e.button !== 0)) return
      e.currentTarget.setPointerCapture?.(e.pointerId)
      const mitades = [...fila.parentElement.children].map((x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2 + window.scrollY })
      fila.classList.add('cogida')
      cogida.current = { desde, hasta: desde, fila, mitades, inicio: e.clientY + window.scrollY, y: e.clientY, reloj: window.setInterval(() => {
        const c = cogida.current
        if (!c) return
        const d = c.y < BORDE ? -PASO : c.y > window.innerHeight - 2 * BORDE ? PASO : 0
        if (d) { window.scrollBy(0, d); colocar() }
      }, 16) }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (cogida.current) { cogida.current.y = e.clientY; colocar() } },
    onPointerUp: () => { const c = dejar(); if (c && c.hasta !== c.desde) alSoltar(c.desde, c.hasta) },
    onPointerCancel: () => { dejar() },
  })
}
