// Datos → Zonas en árbol (#136), con zonas ficticias (código 99).
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasDatos, zonasArbolFicticias } from '../pruebas/datosFicticios'
import { arbolZonas, buscar, coincide, recorrer } from '../lib/zonasArbol'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }

function montar(ruta = '/datos?tabla=zonas', rol = 'administracion', zonas = zonasArbolFicticias()) {
  const f = clienteFalso({ sesionInicial: true, tablas: { ...tablasDatos(), zonas },
    perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
  return f
}
const boton = (nombre: RegExp) => screen.getByRole('button', { name: nombre })
const enlace = (nombre: string) => screen.queryByRole('link', { name: nombre })

describe('Árbol de zonas: montaje', () => {
  it('provincia → zona → subzona, ordenado por código; un huérfano sale en la raíz', () => {
    const r = arbolZonas([...zonasArbolFicticias(), { codigo: '99.07.01', nombre: 'Huérfana ficticia', codigo_padre: '99.07', nivel: 3, codigos_postales: [] }])
    expect(r.map((n) => n.codigo)).toEqual(['99', '99.07.01'])
    expect(r[0].hijos.map((n) => n.codigo)).toEqual(['99.01', '99.02'])
    expect(r[0].hijos[0].hijos.map((n) => n.codigo)).toEqual(['99.01.01', '99.01.02'])
    expect(recorrer(r)).toHaveLength(7)
  })

  it('buscar: por código (empieza por), nombre (sin tildes) o CP; abre los antepasados', () => {
    const r = arbolZonas(zonasArbolFicticias())
    const b = buscar(r, '00003')
    expect([...b.coinciden.keys()]).toEqual(['99.01.02'])
    expect(b.coinciden.get('99.01.02')?.cps).toEqual(['00003'])
    expect([...b.abiertas].sort()).toEqual(['99', '99.01'])
    expect([...buscar(r, 'ria').coinciden.keys()]).toEqual(['99.01.02'])
    expect([...buscar(r, '99.02').coinciden.keys()].sort()).toEqual(['99.02', '99.02.01'])
    expect(coincide(r[0], '')).toBeNull()
  })
})

describe('Datos → Zonas en árbol', () => {
  it('cerrado por defecto; se abre y cierra con un clic; cada nodo enlaza a su ficha', async () => {
    montar()
    expect(await screen.findByRole('link', { name: '99 · Provincia ficticia' })).toHaveAttribute('href', '/datos/zonas/99')
    expect(screen.getByText('6 zonas en 1 provincia.')).toBeInTheDocument()
    expect(enlace('99.01 · Zona ficticia Norte')).toBeNull()
    const prov = boton(/^Abrir 99 /)
    expect(prov).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(prov)
    expect(boton(/^Cerrar 99 /)).toHaveAttribute('aria-expanded', 'true')
    expect(enlace('99.01 · Zona ficticia Norte')).toHaveAttribute('href', '/datos/zonas/99.01')
    expect(enlace('99.01.01 · Subzona ficticia Valle')).toBeNull()
    await userEvent.click(boton(/^Abrir 99\.01 /))
    const sub = screen.getByRole('listitem', { name: 'Subzona 99.01.01' })
    expect(within(sub).getByRole('link', { name: '99.01.01 · Subzona ficticia Valle' })).toHaveAttribute('href', '/datos/zonas/99.01.01')
    expect(sub).toHaveTextContent('CP: 00001, 00002')
    await userEvent.click(boton(/^Cerrar 99 /))
    expect(enlace('99.01 · Zona ficticia Norte')).toBeNull()
  })

  it('con el teclado: Tab hasta el botón, Intro abre y Espacio cierra (sin perder el foco)', async () => {
    montar()
    await screen.findByRole('link', { name: '99 · Provincia ficticia' })
    boton(/^Abrir 99 /).focus()
    await userEvent.keyboard('{Enter}')
    expect(boton(/^Cerrar 99 /)).toHaveFocus()
    expect(enlace('99.02 · Zona ficticia Sur')).toBeInTheDocument()
    await userEvent.keyboard(' ')
    expect(boton(/^Abrir 99 /)).toHaveFocus()
    expect(enlace('99.02 · Zona ficticia Sur')).toBeNull()
  })

  it('buscar por CP abre las ramas que coinciden y resalta el resultado; por nombre y por código también', async () => {
    montar('/datos?tabla=zonas&q=00004')
    const sub = await screen.findByRole('listitem', { name: 'Subzona 99.01.02' })
    expect(sub).toHaveClass('coincide')
    expect(within(sub).getByText('00004', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('1 zona coincide (de 6).')).toBeInTheDocument()
    expect(boton(/^Cerrar 99 /)).toHaveAttribute('aria-expanded', 'true')
    expect(enlace('99.02 · Zona ficticia Sur')).toBeNull()              // las ramas que no coinciden no salen
    const q = screen.getByLabelText('Buscar')
    await userEvent.clear(q)
    await userEvent.type(q, 'valle')
    const valle = screen.getByRole('listitem', { name: 'Subzona 99.01.01' })
    expect(within(valle).getByText('Valle', { selector: 'mark' })).toBeInTheDocument()
    await userEvent.clear(q)
    await userEvent.type(q, '99.02')
    expect(screen.getByText('2 zonas coinciden (de 6).')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'Subzona 99.02.01' })).getByText('De baja')).toBeInTheDocument()
    await userEvent.clear(q)
    await userEvent.type(q, 'nada ficticio')
    expect(screen.getByText('Ninguna zona coincide.')).toBeInTheDocument()
  })

  it('lo cerrado a mano no esconde una búsqueda nueva; dentro de la misma búsqueda se puede cerrar', async () => {
    montar()
    await userEvent.click(await screen.findByRole('button', { name: /^Abrir 99 / }))
    const q = screen.getByLabelText('Buscar')
    await userEvent.click(boton(/^Cerrar 99 /))              // cerrado a mano
    await userEvent.click(boton(/^Cerrar todo$/))
    await userEvent.type(q, '00004')
    // La búsqueda nueva abre sus antepasados aunque antes se cerraran a mano.
    expect(within(screen.getByRole('listitem', { name: 'Subzona 99.01.02' })).getByText('00004', { selector: 'mark' })).toBeInTheDocument()
    expect(boton(/^Cerrar 99 /)).toHaveAttribute('aria-expanded', 'true')
    // Dentro de la misma búsqueda, cerrar una rama sigue funcionando.
    await userEvent.click(boton(/^Cerrar 99 /))
    expect(boton(/^Abrir 99 /)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listitem', { name: 'Subzona 99.01.02' })).toBeNull()
  })

  it('«Nueva zona» propone como padre la rama abierta y el alta empieza por su código', async () => {
    montar()
    await screen.findByRole('link', { name: '99 · Provincia ficticia' })
    expect(screen.getByRole('link', { name: 'Nueva zona' })).toHaveAttribute('href', '/datos/zonas/nuevo')
    await userEvent.click(boton(/^Abrir 99 /))
    await userEvent.click(boton(/^Abrir 99\.01 /))
    const nueva = screen.getByRole('link', { name: 'Nueva zona en 99.01' })
    expect(nueva).toHaveAttribute('href', '/datos/zonas/nuevo?padre=99.01')
    await userEvent.click(boton(/^Cerrar 99\.01 /))                        // al cerrarla, propone la de arriba
    expect(screen.getByRole('link', { name: 'Nueva zona en 99' })).toBeInTheDocument()
    await userEvent.click(boton(/^Abrir 99\.01 /))
    await userEvent.click(screen.getByRole('link', { name: 'Nueva zona en 99.01' }))
    expect(await screen.findByRole('textbox', { name: /^Código(?!s)/ })).toHaveValue('99.01.')
  })

  it('oficina ve el árbol pero no «Nueva zona»', async () => {
    montar('/datos?tabla=zonas', 'oficina')
    expect(await screen.findByRole('link', { name: '99 · Provincia ficticia' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Nueva zona/ })).toBeNull()
  })

  it('sin límite de «100 de N»: con más de cien zonas, salen todas al abrir', async () => {
    const muchas = [...zonasArbolFicticias()]
    for (let i = 1; i <= 140; i++) {
      muchas.push({ codigo: `99.03.${String(i).padStart(3, '0')}`, nombre: `Subzona ficticia ${i}`, codigo_padre: '99.03', nivel: 3, codigos_postales: [], activo: true })
    }
    muchas.push({ codigo: '99.03', nombre: 'Zona ficticia Este', codigo_padre: '99', nivel: 2, codigos_postales: [], activo: true })
    montar('/datos?tabla=zonas', 'administracion', muchas)
    expect(await screen.findByText('147 zonas en 1 provincia.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir todo' }))
    expect(screen.getAllByRole('listitem').filter((li) => li.classList.contains('nivel-3'))).toHaveLength(143)
    expect(screen.queryByText(/Mostrando 100/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar todo' }))
    expect(enlace('99.01 · Zona ficticia Norte')).toBeNull()
  })
})
