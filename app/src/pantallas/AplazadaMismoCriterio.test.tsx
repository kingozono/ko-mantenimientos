// #301 · «Siguiente parada» y la Ruta deciden igual qué parada está aplazada (RutaDia.aplazadaEfectiva).
// Se compara el comportamiento real de la pantalla de la Ruta con aplazadaEnCola + situacionSig. Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { TECNICO, tablasRuta } from '../pruebas/rutaFicticia'
import { AlmacenMemoria } from '../lib/cola/almacen'
import type { Anotacion } from '../lib/cola/tipos'
import { aplazadaEnCola, situacionSig } from '../lib/siguienteParada'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const perfil = { nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }

const posponer = (parada: number, estado: Anotacion['estado'], orden: number): Anotacion => ({
  clave: `00000000-0000-4000-8000-00000000c${parada}${orden}`, operacion: 'parada_posponer', args: { parada_id: parada, motivo: 'CENTRO_CERRADO' },
  hecho_en: new Date(Date.UTC(2026, 11, 2, 8, orden)).toISOString(), usuario_id: TECNICO, descripcion: `Posponer · 9001 · ${parada}`, orden, estado, intentos: 0 })

const COLAS: Array<{ nombre: string; anotaciones: Anotacion[]; esperada?: boolean }> = [
  { nombre: 'cola vacía', anotaciones: [], esperada: false },
  { nombre: 'posponer PENDIENTE', anotaciones: [posponer(51, 'PENDIENTE', 1)], esperada: true },
  { nombre: 'posponer REGISTRADA', anotaciones: [posponer(51, 'REGISTRADA', 1)], esperada: true },
  { nombre: 'posponer en CONFLICTO', anotaciones: [posponer(51, 'CONFLICTO', 1)], esperada: true },
  { nombre: 'posponer RECHAZADA', anotaciones: [posponer(51, 'RECHAZADA', 1)], esperada: false },
  { nombre: 'posponer de otra parada', anotaciones: [posponer(52, 'PENDIENTE', 1)], esperada: false },
  { nombre: 'dos anotaciones, rechazada y pendiente', anotaciones: [posponer(51, 'RECHAZADA', 1), posponer(51, 'PENDIENTE', 2)] },
  { nombre: 'dos anotaciones, pendiente y rechazada', anotaciones: [posponer(51, 'PENDIENTE', 1), posponer(51, 'RECHAZADA', 2)] },
]
const CONFIRMACIONES = ['PENDIENTE', 'CONFIRMADA', 'SIN_RESPUESTA', 'APLAZADA'] as const

describe('«Siguiente parada» y la Ruta: mismo criterio de aplazada', () => {
  for (const confirmacion of CONFIRMACIONES) {
    for (const cola of COLAS) {
      it(`confirmación ${confirmacion} · ${cola.nombre}`, async () => {
        const tablas = tablasRuta()
        tablas.paradas.find((p) => p.id === 51)!.confirmacion = confirmacion
        const almacen = new AlmacenMemoria()
        for (const a of cola.anotaciones) await almacen.guardar(a)
        const f = clienteFalso({ sesionInicial: true, perfil, tablas })
        render(<MemoryRouter initialEntries={['/ruta?fecha=2026-12-02']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
        await screen.findByRole('heading', { name: 'Ruta del 02/12/2026' })
        // La Ruta: la parada 51 (la única RECOGIDA del día) sale como aplazada o no.
        const enLaRuta = screen.getAllByRole('listitem').some((li) => /^Parada aplazada: Recogida/.test(li.getAttribute('aria-label') ?? ''))
        // «Siguiente parada»: la misma parada, con la cola del almacén en el orden que da el hook (de más reciente a más antigua).
        const p = tablas.paradas.find((x) => x.id === 51)!
        const enSiguiente = situacionSig(p as unknown as Parameters<typeof situacionSig>[0], () => false, aplazadaEnCola([...(await almacen.todas())].reverse())) === 'APLAZADA'
        expect(enSiguiente).toBe(enLaRuta)
        const esperada = confirmacion === 'APLAZADA' || cola.esperada
        if (esperada !== undefined) expect(enLaRuta).toBe(esperada)
      })
    }
  }
})
