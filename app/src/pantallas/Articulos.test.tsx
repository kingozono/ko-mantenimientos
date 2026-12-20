// #545 · Pantalla de artículos y piezas del modelo. Solo datos ficticios (códigos 9001-…).
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { clienteFalso } from '../pruebas/clienteFalso'
import { Articulos } from './Articulos'
import { PiezasModelo } from '../componentes/PiezasModelo'
import type { Perfil } from '../lib/sesion'

const OFICINA = { id: '00000000-0000-4000-8000-000000000001', nombre: 'Oficina ficticia', rol: 'oficina', activo: true } as unknown as Perfil
const ART = (id: number, codigo: string, descripcion: string, extra: Record<string, unknown> = {}) => ({
  id, codigo, descripcion, pvp_centimos: 1250, iva_porcentaje: 21, es_servicio: false, vigente: true,
  familia_codigo: null, familia_nombre: null, unidad: 'UD', origen: 'LIDER', ...extra,
})

const pintar = (f: ReturnType<typeof clienteFalso>) =>
  render(<MemoryRouter><Articulos cliente={f.cliente} perfil={OFICINA} /></MemoryRouter>)

describe('#545 · Datos → Artículos', () => {
  it('sin la migración aplicada lo dice y no se rompe', async () => {
    pintar(clienteFalso({ sesionInicial: true, errorTabla: { code: 'PGRST205', message: 'Could not find the table public.articulos' } } as never))
    expect(await screen.findByText(/todavía no está activado/)).toBeInTheDocument()
  })

  it('lista el catálogo con su precio y marca lo pendiente de Líder', async () => {
    pintar(clienteFalso({ sesionInicial: true, tablas: { articulos: [ART(1, '09001001', 'Lámpara ficticia'), ART(2, '09001010', 'Interruptor ficticio', { origen: 'MANUAL' })] } } as never))
    expect(await screen.findByText('Lámpara ficticia')).toBeInTheDocument()
    expect(screen.getAllByText(/12,50/)).toHaveLength(2)
    expect(screen.getByText('Pendiente de Líder')).toBeInTheDocument()
    expect(screen.getByText(/1 pendientes de dar de alta en Líder/)).toBeInTheDocument()
  })

  it('importa lo pegado de Excel: revisa, enseña la vista previa y manda los artículos a la base de datos', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [] },
      rpc: async () => ({ data: { nuevos: 2, actualizados: 0, sin_cambios: 0 }, error: null, status: 200 }) } as never)
    pintar(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    const pegar = screen.getByLabelText(/pega aquí/)
    await userEvent.click(pegar)
    await userEvent.paste('Código\tDescripción\tPVP\n09001001\tLámpara ficticia\t12,50\n09001002\tFiltro ficticio\t3')
    expect(await screen.findByText(/2 artículos listos para importar/)).toBeInTheDocument()
    expect(screen.getByText(/Se conservan como están, porque no vienen: % de IVA/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Importar 2 artículos' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_articulos_importar', expect.objectContaining({
      // Solo lo que viene en el fichero: sin «vigente» ni IVA, que se conservan.
      p_filas: [{ codigo: '09001001', descripcion: 'Lámpara ficticia', pvp_centimos: 1250 }, { codigo: '09001002', descripcion: 'Filtro ficticio', pvp_centimos: 300 }],
    })))
    expect(await screen.findByText('Importados: 2 nuevos, 0 actualizados y 0 sin cambios.')).toBeInTheDocument()
  })

  it('con una fila mal no deja importar nada y dice cuál es', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [] } } as never)
    pintar(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    await userEvent.click(screen.getByLabelText(/pega aquí/))
    await userEvent.paste('Código\tDescripción\tPVP\n09001001\tLámpara ficticia\tdoce')
    expect(await screen.findByText(/Fila 2: el precio de 09001001 no se entiende/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Importar 0 artículos/ })).toBeDisabled()
  })

  it('si no reconoce la columna del código, pide elegirla', async () => {
    pintar(clienteFalso({ sesionInicial: true, tablas: { articulos: [] } } as never))
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    await userEvent.click(screen.getByLabelText(/pega aquí/))
    await userEvent.paste('Clave rara\tDescripción\n09001001\tLámpara ficticia')
    expect(await screen.findByText('Falta indicar la columna de: Código.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText(/^Código/), 'Clave rara')
    expect(await screen.findByText(/1 artículos listos para importar/)).toBeInTheDocument()
  })

  it('alta a mano: no deja repetir un código que ya existe', async () => {
    pintar(clienteFalso({ sesionInicial: true, tablas: { articulos: [ART(1, '09001001', 'Lámpara ficticia')] } } as never))
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo artículo' }))
    await userEvent.type(screen.getByLabelText(/Código/), '09001001')
    expect(screen.getByText(/Ya existe el artículo 09001001/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })
})

describe('#545 · Piezas del modelo (escandallo)', () => {
  it('añade una pieza del catálogo y guarda la lista entera', async () => {
    const f = clienteFalso({ sesionInicial: true,
      tablas: { modelo_piezas: [{ modelo_id: 7, articulo_id: 1, cantidad: 2, orden: 1, baja_en: null }, { modelo_id: 7, articulo_id: 2, cantidad: 1, orden: 2, baja_en: '2026-12-01T10:00:00Z' }],
        articulos: [ART(1, '09001001', 'Lámpara ficticia'), ART(2, '09001002', 'Filtro ficticio'), ART(3, '09001003', 'Hora ficticia', { es_servicio: true })] },
      rpc: async () => ({ data: 7, error: null, status: 200 }) } as never)
    render(<PiezasModelo cliente={f.cliente} usuarioId={OFICINA.id} modeloId={7} puedeCambiar />)
    expect(await screen.findByText('Lámpara ficticia')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Añadir pieza'), 'ficti')
    // Los servicios no son piezas: no se ofrecen.
    expect(screen.queryByRole('button', { name: /Hora ficticia/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Filtro ficticio/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar piezas' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_modelo_piezas_guardar', expect.objectContaining({
      p_modelo_id: 7, p_piezas: [{ articulo_id: 1, cantidad: 2 }, { articulo_id: 2, cantidad: 1 }],
    })))
    expect(await screen.findByText('Piezas guardadas.')).toBeInTheDocument()
  })

  it('sin la migración aplicada no enseña nada', async () => {
    const f = clienteFalso({ sesionInicial: true, errorTabla: { code: 'PGRST205', message: 'Could not find the table' } } as never)
    const { container } = render(<PiezasModelo cliente={f.cliente} usuarioId={OFICINA.id} modeloId={7} puedeCambiar />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})
