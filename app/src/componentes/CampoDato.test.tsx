// El texto de ayuda se ve en todos los tipos de campo (#518): en un desplegable es donde más falta
// hace, porque una lista vacía sin explicación no dice qué hacer.
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CampoDato } from './CampoDato'
import type { Campo } from '../lib/datosMaestros'

const pintar = (campo: Campo, valor = '') =>
  render(<CampoDato campo={campo} valor={valor} cambiar={() => {}} />)

describe('CampoDato: la ayuda', () => {
  it('se ve en un desplegable vacío', () => {
    pintar({ nombre: 'zona_codigo', etiqueta: 'Zona', tipo: 'opciones', opciones: [],
      ayuda: 'No hay zonas de reparto para MADRID: créalas en Datos → Zonas.', vacio: 'Sin zona' })
    expect(screen.getByText(/No hay zonas de reparto para MADRID/)).toBeTruthy()
  })

  it('se ve en un desplegable con opciones', () => {
    pintar({ nombre: 'zona_codigo', etiqueta: 'Zona', tipo: 'opciones', opciones: ['48.01.01'],
      ayuda: 'Zonas de reparto que declaran este código postal.' })
    expect(screen.getByText(/Zonas de reparto que declaran/)).toBeTruthy()
  })

  it('sigue viéndose en un campo de texto', () => {
    pintar({ nombre: 'numero', etiqueta: 'Número', tipo: 'texto', patron: { re: /^\d{2}$/, texto: '2 cifras' } })
    expect(screen.getByText(/2 cifras/)).toBeTruthy()
  })

  it('no aparece nada cuando el campo no tiene ayuda ni patrón', () => {
    const { container } = pintar({ nombre: 'nombre', etiqueta: 'Nombre', tipo: 'opciones', opciones: ['A'] })
    expect(container.querySelector('.campo-ayuda')).toBeNull()
  })
})
