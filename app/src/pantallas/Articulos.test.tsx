// #545 · Pantalla de artículos y piezas del modelo. Solo datos ficticios (códigos 9001-…).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { clienteFalso } from '../pruebas/clienteFalso'
import { Articulos } from './Articulos'
import { PiezasModelo } from '../componentes/PiezasModelo'
import type { Perfil } from '../lib/sesion'
import { leerExcel, escribirExcel } from '../lib/excel'
import { tablaRespaldo } from '../lib/articulosRespaldo'
import type { Articulo } from '../lib/articulos'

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
    expect(screen.getByRole('button', { name: 'Pendientes de Líder (1)' })).toBeInTheDocument()
  })

  it('con el catálogo vacío dice que el buscador y los filtros salen al cargar artículos, y ofrece importar o crear', async () => {
    pintar(clienteFalso({ sesionInicial: true, tablas: { articulos: [] } } as never))
    expect(await screen.findByText(/El buscador, los filtros y «Agrupar por» salen aquí en cuanto haya alguno/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar de Líder' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nuevo artículo' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Buscar artículos')).not.toBeInTheDocument()
  })

  it('importa lo pegado de Excel: revisa, enseña la vista previa y manda los artículos a la base de datos', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [] },
      rpc: async () => ({ data: { nuevos: 2, actualizados: 0, sin_cambios: 0 }, error: null, status: 200 }) } as never)
    pintar(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    const pegar = screen.getByLabelText(/pega aquí/)
    await userEvent.click(pegar)
    await userEvent.paste('Código\tDescripción\tPVP\n09001001\tLámpara ficticia\t12,50\n09001002\tFiltro ficticio\t3')
    expect(await screen.findByText('Nuevos (2)')).toBeInTheDocument()
    expect(screen.getByText(/Se conservan como están, porque no vienen: % de IVA/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 nuevos' }))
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
    expect(screen.getByRole('button', { name: 'Importar' })).toBeDisabled()
  })

  it('si no reconoce la columna del código, pide elegirla', async () => {
    pintar(clienteFalso({ sesionInicial: true, tablas: { articulos: [] } } as never))
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    await userEvent.click(screen.getByLabelText(/pega aquí/))
    await userEvent.paste('Clave rara\tDescripción\n09001001\tLámpara ficticia')
    expect(await screen.findByText('Falta indicar la columna de: Código.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText(/^Código/), 'Clave rara')
    expect(await screen.findByRole('button', { name: 'Importar: 1 nuevo' })).toBeEnabled()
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
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_modelo_piezas_guardar', expect.objectContaining({
      p_modelo_id: 7, p_piezas: [{ articulo_id: 1, cantidad: 2 }, { articulo_id: 2, cantidad: 1 }],
    })))
    expect(await screen.findByText('Guardado.')).toBeInTheDocument()
  })

  it('sin la migración aplicada no enseña nada', async () => {
    const f = clienteFalso({ sesionInicial: true, errorTabla: { code: 'PGRST205', message: 'Could not find the table' } } as never)
    const { container } = render(<PiezasModelo cliente={f.cliente} usuarioId={OFICINA.id} modeloId={7} puedeCambiar />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })
})

const Donde = () => <output data-testid="url">{useLocation().search}</output>
const pintarEn = (f: ReturnType<typeof clienteFalso>, url = '/datos/articulos') =>
  render(<MemoryRouter initialEntries={[url]}><Articulos cliente={f.cliente} perfil={OFICINA} /><Donde /></MemoryRouter>)
const filas = () => screen.queryAllByRole('button', { expanded: false }).map((b) => b.textContent).filter((t) => t !== 'Exportar')

/** Guarda lo que se descarga, sin tocar el disco. */
function descargas() {
  const l: { nombre: string; blob: Blob }[] = []
  let ultimo: Blob
  URL.createObjectURL = vi.fn((b: Blob) => { ultimo = b; return 'blob:ficticio' }) as never
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { l.push({ nombre: this.download, blob: ultimo }) })
  return l
}
const excelDe = (l: unknown[]) => { const t = tablaRespaldo(l as Articulo[]); return new File([escribirExcel('Artículos', t.columnas, t.filas) as BlobPart], 'respaldo ficticio.xlsx') }
afterEach(() => vi.restoreAllMocks())

describe('Artículos · lista (23/12/2026)', () => {
  const L = [
    ART(1, '09001001', 'Lámpara ficticia', { familia_codigo: '01', familia_nombre: 'Lámparas', importado_en: '2026-12-22T10:00:00Z' }),
    ART(2, '9001', 'Hora ficticia', { es_servicio: true, unidad: 'hora', pvp_centimos: 3500 }),
    ART(3, '9002', 'Junta sin tipo', { es_servicio: null, pvp_centimos: null }),
    ART(4, '9003', 'Junta retirada', { vigente: false }),
    ART(5, '9004', 'Pieza a mano', { origen: 'MANUAL' }),
  ]
  const con = (extra: Record<string, unknown> = {}) => clienteFalso({ sesionInicial: true, tablas: { articulos: L, modelo_piezas: [
    { articulo_id: 1, cantidad: 2, baja_en: null, modelo: { id: 7, nombre: 'Modelo ficticio A' } }, { articulo_id: 1, cantidad: 1, baja_en: '2026-12-01T10:00:00Z', modelo: { id: 8, nombre: 'Modelo ficticio B' } }] }, ...extra } as never)

  it('de entrada solo los vigentes, con lo importante; el precio con su unidad', async () => {
    pintarEn(con())
    expect(await screen.findByText('Lámpara ficticia')).toBeInTheDocument()
    expect(filas()).toEqual(['Lámpara ficticia', 'Hora ficticia', 'Junta sin tipo', 'Pieza a mano'])
    expect(screen.getByText('Hora ficticia').closest('tr')).toHaveTextContent(/35,00\s€ \/ hora/)
    expect(screen.getByText('Junta sin tipo').closest('tr')).toHaveTextContent('Sin precio')
    expect(screen.queryByText(/21 %/)).not.toBeInTheDocument()
  })

  it('busca sin acentos, con los filtros en la dirección, y se pueden quitar', async () => {
    pintarEn(con(), '/datos/articulos?estado=todos')
    await screen.findByText('Junta retirada')
    await userEvent.type(screen.getByLabelText('Buscar artículos'), 'JUNTA')
    await waitFor(() => expect(filas()).toEqual(['Junta sin tipo', 'Junta retirada']))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Productos (1)' }))
    await waitFor(() => expect(filas()).toEqual(['Junta sin tipo']))
    expect(screen.getByTestId('url')).toHaveTextContent('?q=JUNTA&tipo=servicio.sin&estado=todos')
    await userEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }))
    expect(screen.getByTestId('url').textContent).toBe('?q=JUNTA')
    expect(screen.queryByRole('button', { name: 'Quitar filtros' })).not.toBeInTheDocument()
  })

  it('casillas «Servicios» y «Productos» con su cuenta: quitar una filtra, y si no queda ninguna lo dice', async () => {
    pintarEn(con())
    const casilla = (n: RegExp) => screen.getByRole('checkbox', { name: n })
    await screen.findByText('Lámpara ficticia')
    for (const n of ['Servicios (1)', 'Productos (2)', 'Sin clasificar (1)']) expect(screen.getByRole('checkbox', { name: n })).toBeChecked()
    await userEvent.click(casilla(/^Productos/))
    await waitFor(() => expect(filas()).toEqual(['Hora ficticia', 'Junta sin tipo']))
    await userEvent.click(casilla(/^Sin clasificar/))
    await waitFor(() => expect(filas()).toEqual(['Hora ficticia']))
    expect(screen.getByTestId('url').textContent).toBe('?tipo=servicio')
    await userEvent.click(casilla(/^Servicios/))
    expect(await screen.findByText(/Has quitado «Servicios», «Productos», «Sin clasificar»: por eso no sale/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Marcar todas' }))
    await waitFor(() => expect(filas()).toHaveLength(4))
    expect(screen.getByTestId('url').textContent).toBe('')
  })

  it('una dirección guardada con el tipo anterior sigue valiendo, y sin artículos sin clasificar no sale su casilla', async () => {
    pintarEn(clienteFalso({ sesionInicial: true, tablas: { articulos: [L[0], L[1]] } } as never), '/datos/articulos?tipo=servicio')
    await waitFor(() => expect(filas()).toEqual(['Hora ficticia']))
    expect(screen.getByRole('checkbox', { name: 'Productos (1)' })).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /Sin clasificar/ })).not.toBeInTheDocument()
  })

  it('escribiendo deprisa no se pierden letras, pasa a la dirección al parar, y «atrás» devuelve la búsqueda', async () => {
    const Ir = () => { const ir = useNavigate(); return <button type="button" onClick={() => ir('?q=hora')}>ir</button> }
    render(<MemoryRouter initialEntries={['/datos/articulos']}><Articulos cliente={con().cliente} perfil={OFICINA} /><Donde /><Ir /></MemoryRouter>)
    const caja = await screen.findByLabelText('Buscar artículos')
    await userEvent.type(caja, 'lampara ficticia')
    expect(caja).toHaveValue('lampara ficticia')
    await waitFor(() => expect(screen.getByTestId('url').textContent).toBe('?q=lampara+ficticia'))
    await userEvent.click(screen.getByRole('button', { name: 'ir' }))
    await waitFor(() => expect(caja).toHaveValue('hora'))
    expect(screen.getByTestId('url').textContent).toBe('?q=hora')
  })

  it('si lo buscado está fuera de los filtros, lo dice y lo enseña', async () => {
    pintarEn(con(), '/datos/articulos?q=retirada')
    expect(await screen.findByText(/Fuera de estos filtros hay 1 que coincide/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Verlo' }))
    await waitFor(() => expect(filas()).toEqual(['Junta retirada']))
  })

  it('al pulsar se ve todo, en qué modelos se usa y que se corrige en Líder; sin «Editar»', async () => {
    pintarEn(con())
    await userEvent.click(await screen.findByRole('button', { name: 'Lámpara ficticia' }))
    expect(screen.getByRole('button', { name: 'Lámpara ficticia' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('21 %')).toBeInTheDocument()
    expect(screen.getByText('22/12/2026, 11:00')).toBeInTheDocument()
    expect(screen.getByText(/se corrige en Líder/)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Modelo ficticio A' })).toHaveAttribute('href', '/datos/modelos_equipos/7')
    expect(screen.queryByText('Modelo ficticio B')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument()
  })

  it('uno dado de alta a mano sí se edita, y no se inventa el tipo ni el IVA que le faltan', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: [ART(5, '9004', 'Pieza a mano', { origen: 'MANUAL', es_servicio: null, iva_porcentaje: null })] },
      rpc: async () => ({ data: 5, error: null, status: 200 }) } as never)
    pintarEn(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Pieza a mano' }))
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }))
    await userEvent.type(screen.getByLabelText(/Descripción/), ' nueva')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_articulo_guardar', expect.objectContaining({
      p_articulo: expect.objectContaining({ codigo: '9004', descripcion: 'Pieza a mano nueva', es_servicio: null, iva_porcentaje: null }) })))
  })

  it('con muchos no los pinta todos de golpe', async () => {
    pintarEn(clienteFalso({ sesionInicial: true, tablas: { articulos: Array.from({ length: 230 }, (_, i) => ART(i + 1, `9001-${String(i).padStart(3, '0')}`, `Artículo ficticio ${i}`)) } } as never))
    await screen.findByText('Artículo ficticio 0')
    expect(filas()).toHaveLength(100)
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar más' }))
    expect(filas()).toHaveLength(200)
  })

  it('exporta todo el catálogo, o solo lo que se ve', async () => {
    const d = descargas()
    pintarEn(con(), '/datos/articulos?q=junta')
    await userEvent.click(await screen.findByRole('button', { name: 'Exportar' }))
    await userEvent.click(screen.getByRole('button', { name: /Todo el catálogo/ }))
    expect(await screen.findByText(/con 5 artículos/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Lo que estoy viendo/ }))
    expect(await screen.findByText(/con 1 artículo\./)).toBeInTheDocument()
    expect(d.map((x) => x.nombre)).toEqual([expect.stringMatching(/^SAT-KO_Articulos_\d{4}-\d\d-\d\d_\d{4}\.xlsx$/), expect.stringMatching(/_filtrado\.xlsx$/)])
    const leido = leerExcel(new Uint8Array(await d[0].blob.arrayBuffer()))
    expect(leido.filas.slice(1).map((x) => x[0])).toEqual(['09001001', '9001', '9002', '9003', '9004'])
  })

  it('si falla una página, no descarga nada y lo dice', async () => {
    const d = descargas()
    const muchos = Array.from({ length: 1500 }, (_, i) => ART(i + 1, `9001-${i}`, `Artículo ficticio ${i}`))
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: muchos }, maxFilas: 1000 } as never)
    pintarEn(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Exportar' }))
    const bueno = f.from.getMockImplementation()!
    let vez = 0
    f.from.mockImplementation((t: string) => (++vez === 2 ? clienteFalso({ sesionInicial: true, sinRed: true }).from(t) : bueno(t)) as never)
    await userEvent.click(screen.getByRole('button', { name: /Todo el catálogo/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/No se ha descargado nada/)
    expect(d).toEqual([])
  })
})

describe('Artículos · importar Excel y respaldos (23/12/2026)', () => {
  const HOY = [ART(1, '09001001', 'Lámpara ficticia'), ART(2, '9002', 'Pieza a mano', { origen: 'MANUAL' }), ART(3, '9003', 'Otra a mano', { origen: 'MANUAL', unidad: 'caja' })]
  const abrir = async (f: ReturnType<typeof clienteFalso>, fichero: File) => {
    pintarEn(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    await userEvent.upload(screen.getByLabelText(/Fichero de Excel/), fichero)
  }

  it('nuestro propio respaldo da «sin cambios» y no deja mandar nada', async () => {
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: HOY } } as never)
    await abrir(f, excelDe(HOY))
    expect(await screen.findByText(/Sin cambios: todo lo que trae/)).toBeInTheDocument()
    expect(screen.getByText(/Un respaldo no vacía datos/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar' })).toBeDisabled()
    expect(f.rpc).not.toHaveBeenCalled()
  })

  it('enseña el cambio de precio y guarda los MANUAL aparte; si se corta, sigue donde estaba con la misma clave', async () => {
    let corte = true
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: HOY }, rpc: async (fn: string, a: Record<string, unknown>) => {
      if (fn === 'fn_articulos_importar') return { data: { nuevos: 0, actualizados: 1, sin_cambios: 0 }, error: null, status: 200 }
      if ((a.p_articulo as Articulo).codigo === '9003' && corte) { corte = false; return { data: null, error: { message: 'corte ficticio' }, status: 0 } }
      return { data: 1, error: null, status: 200 }
    } } as never)
    await abrir(f, excelDe([{ ...HOY[0], pvp_centimos: 1400 }, { ...HOY[1], pvp_centimos: 1000 }, { ...HOY[2], pvp_centimos: 900, unidad: null }]))
    const cambia = (await screen.findByText('Lámpara ficticia')).closest('li')!
    expect(within(cambia).getByText(/12,50/)).toBeInTheDocument()
    expect(within(cambia).getByText(/14,00/)).toBeInTheDocument()
    expect(within(cambia).getByText(/Sube 1,50/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 3 cambios' }))
    expect(await screen.findByText(/Lo de Líder ya está importado/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Volver a intentarlo' }))
    expect(await screen.findByText(/Importados: 0 nuevos, 1 actualizados y 0 sin cambios\. Pendientes de Líder guardados: 2 de 2\./)).toBeInTheDocument()
    const ll = f.rpc.mock.calls as [string, Record<string, unknown>][]
    expect(ll.map((c) => c[0])).toEqual(['fn_articulos_importar', 'fn_articulo_guardar', 'fn_articulo_guardar', 'fn_articulo_guardar'])
    expect(ll[0][1].p_filas).toEqual([expect.objectContaining({ codigo: '09001001', pvp_centimos: 1400 })])
    expect(ll[2][1]).toEqual(ll[3][1])
    // La celda vacía no borra la unidad que hay hoy.
    expect(ll[3][1].p_articulo).toMatchObject({ codigo: '9003', pvp_centimos: 900, unidad: 'caja' })
  })

  it('si el catálogo cambia mientras se revisa, no guarda y vuelve a enseñar', async () => {
    const tabla = HOY.map((a) => ({ ...a }))
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: tabla } } as never)
    await abrir(f, excelDe([{ ...HOY[0], pvp_centimos: 1400 }]))
    await screen.findByText(/Sube 1,50/)
    tabla[0] = { ...tabla[0], pvp_centimos: 1300 }
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 1 cambio' }))
    expect(await screen.findByText(/ha cambiado mientras lo revisabas/)).toBeInTheDocument()
    expect(screen.getByText(/Sube 1,00/)).toBeInTheDocument()
    expect(f.rpc).not.toHaveBeenCalled()
  })

  it('un .xlsx roto lo explica, y se puede descargar el respaldo antes de importar', async () => {
    const d = descargas()
    const f = clienteFalso({ sesionInicial: true, tablas: { articulos: HOY } } as never)
    await abrir(f, new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9]) as BlobPart], 'roto.xlsx'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/dañado o a medias/)
    await userEvent.click(screen.getByRole('button', { name: 'Descargar respaldo antes de importar' }))
    await waitFor(() => expect(d).toHaveLength(1))
  })
})
