// Familias y grupos/modelos de artículos (24/12/2026): sus listas de Datos, elegir y crear desde un artículo, los de un fichero y la
// lista agrupada. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { clienteFalso } from '../pruebas/clienteFalso'
import type { Perfil } from '../lib/sesion'
import type { Que } from '../lib/clasificacionArticulos'
import type { Articulo } from '../lib/articulos'
import { tablaRespaldo } from '../lib/articulosRespaldo'
import { escribirExcel } from '../lib/excel'
import { Articulos } from './Articulos'
import { ApartadosArticulos } from './ApartadosArticulos'

const OFICINA = { id: '00000000-0000-4000-8000-000000000001', nombre: 'Oficina ficticia', rol: 'oficina', activo: true } as unknown as Perfil
type Fila = Record<string, unknown>
const FAM = (): Fila[] => [
  { id: 1, codigo: '01', nombre: 'Repuestos', familia_padre_id: null, activo: true, articulos: 0 },
  { id: 2, codigo: '01-02', nombre: 'Lámparas', familia_padre_id: 1, activo: true, articulos: 3 },
  { id: 3, codigo: null, nombre: 'Mano de obra', familia_padre_id: null, activo: true, articulos: 0 },
  { id: 4, codigo: '09', nombre: 'Antigua', familia_padre_id: null, activo: false, articulos: 1 }]
const GRU = (): Fila[] => [{ id: 1, codigo: '7', nombre: 'Grupo A', familia_id: 2, activo: true, articulos: 60 }, { id: 2, codigo: null, nombre: 'Grupo B', familia_id: null, activo: true, articulos: 0 }]
const ART = (id: number, codigo: string, extra: Fila = {}): Fila => ({ id, codigo, descripcion: `Artículo ficticio ${codigo}`, pvp_centimos: 1250, iva_porcentaje: 21, es_servicio: false,
  vigente: true, familia_id: null, familia_codigo: null, familia_nombre: null, grupo_id: null, grupo: null, unidad: 'ud', origen: 'LIDER', ...extra })
const LAMPARA = { familia_id: 2, familia_codigo: '01-02', familia_nombre: 'Lámparas' }, GRUPO_A = { grupo_id: 1, grupo: { codigo: '7', nombre: 'Grupo A' } }

/** Base de mentira que guarda familias y grupos como la de verdad. `falla`: qué responde en vez de guardar, por turno. */
function base({ familias = FAM(), grupos = GRU(), articulos = [] as Fila[], falla = [] as (null | { status: number; message: string })[], sinMigracion = false } = {}) {
  return clienteFalso({ sesionInicial: true, tablas: { articulos, ...(!sinMigracion && { v_familias_articulos: familias, v_grupos_articulos: grupos }) }, rpc: async (fn: string, a: Fila) => {
    const que = /^fn_(familia|grupo)_articulos_guardar$/.exec(fn)?.[1]
    if (!que) return { data: fn === 'fn_articulos_importar' ? { nuevos: 1, actualizados: 0, sin_cambios: 0 } : 7, error: null, status: 200 }
    const mal = falla.shift()
    if (mal) return { data: null, error: { message: mal.message }, status: mal.status }
    const f = a[`p_${que}`] as Fila, l = que === 'familia' ? familias : grupos
    const ya = l.find((x) => x.id === f.id)
    if (ya) { Object.assign(ya, f); return { data: ya.id, error: null, status: 200 } }
    l.push({ codigo: null, familia_padre_id: null, familia_id: null, ...f, id: 100 + l.length, activo: true, articulos: 0 })
    return { data: l.at(-1)!.id, error: null, status: 200 }
  } } as never)
}
const llamadas = (f: ReturnType<typeof base>) => f.rpc.mock.calls as unknown as [string, Fila][]
const Donde = () => <output data-testid="url">{useLocation().search}</output>
const enArticulos = (f: ReturnType<typeof base>, url = '/') => render(<MemoryRouter initialEntries={[url]}><Articulos cliente={f.cliente} perfil={OFICINA} /><Donde /></MemoryRouter>)
const enDatos = (f: ReturnType<typeof base>, que: Que = 'familia') => render(<MemoryRouter><ApartadosArticulos que={que} cliente={f.cliente} perfil={OFICINA} /></MemoryRouter>)

describe('Artículo → Familia y Grupo/modelo', () => {
  const nuevo = async (f = base()) => {
    enArticulos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo artículo' }))
    await userEvent.type(screen.getByLabelText(/^Código \*/), '9001-X')
    await userEvent.type(screen.getByLabelText(/^Descripción/), 'Pieza ficticia')
    return { f, caja: screen.getByRole('combobox', { name: 'Familia' }), grupo: screen.getByRole('combobox', { name: 'Grupo/modelo' }) }
  }
  const guardado = async (f: ReturnType<typeof base>) => {
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(llamadas(f).at(-1)![0]).toBe('fn_articulo_guardar'))
    return llamadas(f).at(-1)![1].p_articulo as Fila
  }

  it('elige una de las que hay, buscando sin tildes y con el teclado; las desactivadas no salen', async () => {
    const { f, caja } = await nuevo()
    await userEvent.click(caja)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Repuestos01', 'Lámparas01-02 · Repuestos', 'Mano de obra'])
    await userEvent.type(caja, 'lampa')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{ArrowDown}')
    expect(caja).toHaveAttribute('aria-activedescendant', screen.getByRole('option').id)
    await userEvent.keyboard('{Enter}')
    expect(caja).toHaveValue('Lámparas')
    expect(screen.getByText('Código 01-02 · Cuelga de Repuestos')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Crear familia/ })).not.toBeInTheDocument()
    const a = await guardado(f)
    expect(a).toMatchObject({ codigo: '9001-X', familia_id: 2, grupo_id: null })
    expect(a).not.toHaveProperty('familia_nombre')
  })

  it('si no existe, ofrece crearla, la enseña antes, avisa de las parecidas y no se pierde lo escrito', async () => {
    const { f, caja } = await nuevo()
    await userEvent.type(caja, 'Lampara')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    // Hay coincidencias: el botón va dentro de la lista abierta, que si no lo taparía.
    expect(screen.getByRole('option')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Crear familia «Lampara»' }))
    const g = screen.getByRole('group', { name: 'Vas a crear una familia nueva' })
    expect(within(g).getByLabelText(/Nombre de la familia/)).toHaveValue('Lampara')
    expect(within(g).getByText(/Se parece mucho a «Repuestos › Lámparas» \(01-02\)/)).toBeInTheDocument()
    expect(llamadas(f)).toEqual([])
    await userEvent.type(within(g).getByLabelText(/Código de la familia/), '01-03')
    await userEvent.selectOptions(within(g).getByLabelText('Cuelga de'), 'Repuestos (01)')
    await userEvent.click(within(g).getByRole('button', { name: 'Sí, crear «Lampara»' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: /Vas a crear/ })).not.toBeInTheDocument())
    expect(llamadas(f)).toEqual([['fn_familia_articulos_guardar', expect.objectContaining({ p_familia: { nombre: 'Lampara', codigo: '01-03', familia_padre_id: 1 } })]])
    expect(caja).toHaveValue('Lampara')
    expect(screen.getByLabelText(/^Descripción/)).toHaveValue('Pieza ficticia')
    expect(await guardado(f)).toMatchObject({ descripcion: 'Pieza ficticia', familia_id: 104 })
  })

  it('el grupo/modelo, igual: se crea confirmándolo, con su familia opcional, y no toca la del artículo', async () => {
    const { f, grupo } = await nuevo()
    await userEvent.type(grupo, 'Grupo nuevo')
    await userEvent.click(screen.getByRole('button', { name: 'Crear grupo/modelo «Grupo nuevo»' }))
    const g = screen.getByRole('group', { name: 'Vas a crear un grupo/modelo nuevo' })
    await userEvent.selectOptions(within(g).getByLabelText('Es de la familia (opcional)'), 'Repuestos › Lámparas (01-02)')
    await userEvent.click(within(g).getByRole('button', { name: 'Sí, crear «Grupo nuevo»' }))
    await waitFor(() => expect(grupo).toHaveValue('Grupo nuevo'))
    expect(llamadas(f)[0]).toEqual(['fn_grupo_articulos_guardar', expect.objectContaining({ p_grupo: { nombre: 'Grupo nuevo', codigo: null, familia_id: 2 } })])
    expect(await guardado(f)).toMatchObject({ grupo_id: 102, familia_id: null })
  })

  it('Intro en la confirmación crea la familia, no guarda el artículo; y se puede no crear', async () => {
    const { f, caja } = await nuevo()
    await userEvent.type(caja, 'Tubos')
    await userEvent.click(screen.getByRole('button', { name: /Crear familia/ }))
    await userEvent.click(screen.getByRole('button', { name: 'No crearla' }))
    expect(llamadas(f)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: /Crear familia/ }))
    await userEvent.type(screen.getByLabelText(/Nombre de la familia/), '{Enter}')
    await waitFor(() => expect(llamadas(f).map((c) => c[0])).toEqual(['fn_familia_articulos_guardar']))
  })

  it('si la respuesta se pierde, repetir usa la misma clave', async () => {
    const { f, caja } = await nuevo(base({ falla: [{ status: 0, message: 'corte ficticio' }] }))
    await userEvent.type(caja, 'Tubos')
    await userEvent.click(screen.getByRole('button', { name: /Crear familia/ }))
    await userEvent.click(screen.getByRole('button', { name: /Sí, crear/ }))
    expect(await screen.findByText(/no se duplicará/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Sí, crear/ }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(2))
    expect(llamadas(f)[0]).toEqual(llamadas(f)[1])
  })

  it('una desactivada no se ofrece ni se crea otra igual', async () => {
    const { caja } = await nuevo()
    await userEvent.type(caja, 'antigua')
    expect(screen.getByText(/existe, pero está desactivada/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Crear familia/ })).not.toBeInTheDocument()
  })

  it('sin la migración aplicada, la familia sigue siendo un texto y no hay grupo', async () => {
    const f = base({ sinMigracion: true })
    enArticulos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Nuevo artículo' }))
    await userEvent.type(screen.getByLabelText(/^Código \*/), '9001-X')
    await userEvent.type(screen.getByLabelText(/^Descripción/), 'Pieza ficticia')
    await userEvent.type(screen.getByLabelText('Familia'), 'Texto libre')
    expect(screen.queryByLabelText('Grupo/modelo')).not.toBeInTheDocument()
    const a = await guardado(f)
    expect(a).toMatchObject({ familia_nombre: 'Texto libre', familia_codigo: null })
    for (const k of ['familia_id', 'grupo_id']) expect(a).not.toHaveProperty(k)
  })
})

describe('Artículo de Líder → familia y grupo', () => {
  const abrir = async (f: ReturnType<typeof base>) => {
    enArticulos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Artículo ficticio 9001-A' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar familia o grupo' }))
  }
  it('se cambian en la app, sin nada más que editar, y se manda solo lo que cambia', async () => {
    const f = base({ articulos: [ART(1, '9001-A', LAMPARA)] })
    await abrir(f)
    expect(screen.queryByLabelText(/Precio de venta/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Descripción/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await userEvent.type(screen.getByRole('combobox', { name: 'Grupo/modelo' }), 'grupo b')
    await userEvent.click(screen.getByRole('option'))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Guardados la familia y el grupo del artículo 9001-A.')).toBeInTheDocument()
    expect(llamadas(f)).toEqual([['fn_articulo_guardar', expect.objectContaining({ p_articulo: { codigo: '9001-A', descripcion: 'Artículo ficticio 9001-A', grupo_id: 2 } })]])
  })
  it('sin la migración aplicada no se ofrece', async () => {
    const { grupo_id: _g, grupo: _n, familia_id: _f, ...viejo } = ART(1, '9001-A')
    enArticulos(base({ articulos: [viejo], sinMigracion: true }))
    await userEvent.click(await screen.findByRole('button', { name: 'Artículo ficticio 9001-A' }))
    expect(screen.queryByRole('button', { name: 'Cambiar familia o grupo' })).not.toBeInTheDocument()
  })
})

describe('Importar con familias y grupos', () => {
  const pegar = async (f: ReturnType<typeof base>, texto: string) => {
    enArticulos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    await userEvent.click(screen.getByLabelText(/pega aquí/))
    await userEvent.paste(texto)
  }
  const CAB = 'Código\tDescripción\tCódigo de la familia\tNombre de la familia\n'

  it('enseña las nuevas, no deja importar sin confirmarlas y las crea antes, cada una después de la que cuelga', async () => {
    const f = base()
    await pegar(f, `${CAB}9001-A\tA\t77-01\tHija ficticia\n9001-B\tB\t77\tMadre ficticia\n9001-C\tC\t01-02\tLámparas\n9001-D\tD\t40\tMano de obra`)
    const s = await screen.findByRole('region', { name: 'El fichero trae 2 familias que no existen' })
    expect(within(s).getByText(/Ya la tienes, sin código: se le pondrá el 40/)).toBeInTheDocument()
    expect(within(s).getByLabelText('De quién cuelga Hija ficticia')).toHaveDisplayValue('Madre ficticia (77) · nueva')
    const importar = screen.getByRole('button', { name: 'Importar: 4 nuevos' })
    expect(importar).toBeDisabled()
    await userEvent.click(within(s).getByRole('checkbox', { name: /Sí, crear 2 familias y poner el código a 1/ }))
    await userEvent.click(importar)
    expect(await screen.findByText(/Guardado: 3 familias\. Importados: 1 nuevos/)).toBeInTheDocument()
    expect(llamadas(f).map(([fn, a]) => [fn, a.p_familia])).toEqual([
      ['fn_familia_articulos_guardar', { id: 3, codigo: '40' }],
      ['fn_familia_articulos_guardar', { nombre: 'Madre ficticia', codigo: '77', familia_padre_id: null }],
      ['fn_familia_articulos_guardar', { nombre: 'Hija ficticia', codigo: '77-01', familia_padre_id: 104 }],
      ['fn_articulos_importar', undefined]])
  })

  it('los grupos nuevos se confirman aparte de las familias, y se crean después', async () => {
    const f = base()
    await pegar(f, 'Código\tDescripción\tNombre de la familia\tGrupo/Modelo\tNombre del grupo/modelo\n9001-A\tA\tNueva ficticia\t88\tGrupo nuevo\n9001-B\tB\t\t7\tGrupo A')
    const g = await screen.findByRole('region', { name: 'El fichero trae 1 grupo/modelo que no existe' })
    await userEvent.click(within(g).getByRole('checkbox', { name: /Sí, crear 1 grupo\/modelo/ }))
    expect(screen.getByRole('button', { name: 'Importar: 2 nuevos' })).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: /Sí, crear 1 familia/ }))
    await userEvent.selectOptions(within(g).getByLabelText('Familia de Grupo nuevo'), 'Repuestos (01)')
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 nuevos' }))
    expect(await screen.findByText(/Guardado: 1 familia y 1 grupo\/modelo\. Importados/)).toBeInTheDocument()
    const ll = llamadas(f)
    expect(ll.map((c) => c[0])).toEqual(['fn_familia_articulos_guardar', 'fn_grupo_articulos_guardar', 'fn_articulos_importar'])
    expect(ll[1][1].p_grupo).toEqual({ nombre: 'Grupo nuevo', codigo: '88', familia_id: 1 })
    expect(ll[2][1].p_filas).toEqual([{ codigo: '9001-A', descripcion: 'A', familia_nombre: 'Nueva ficticia', grupo_codigo: '88', grupo_nombre: 'Grupo nuevo' }, { codigo: '9001-B', descripcion: 'B', grupo_codigo: '7', grupo_nombre: 'Grupo A' }])
  })

  it('no pisa lo puesto en la app: enseña la diferencia y solo lo cambia si se marca, y entonces sí pide confirmar lo que falte', async () => {
    const f = base({ articulos: [ART(1, '9001-A', { ...LAMPARA, ...GRUPO_A }), ART(2, '9001-B')] })
    await pegar(f, 'Código\tDescripción\tCódigo de la familia\tNombre del grupo/modelo\n9001-A\tArtículo ficticio 9001-A\t01\tInventado\n9001-B\tArtículo ficticio 9001-B\t01\t')
    const s = await screen.findByRole('region', { name: 'Artículos que ya tienen familia o grupo' })
    expect(within(s).getByText('Se quedan como están: el fichero solo los pone en los que no tienen.')).toBeInTheDocument()
    expect(within(s).getAllByRole('listitem').map((l) => l.textContent).slice(1)).toEqual(['Familia: hoy Lámparas, en el fichero Repuestos', 'Grupo/modelo: hoy Grupo A, en el fichero Inventado (nuevo)'])
    // Solo cambia el que no tenía, y no pide crear un grupo que no se va a poner.
    expect(screen.getByRole('button', { name: 'Importar: 1 cambio' })).toBeEnabled()
    const casilla = within(s).getByRole('checkbox', { name: 'Cambiar también la familia y el grupo de los artículos que ya los tienen' })
    expect(casilla).not.toBeChecked()
    await userEvent.click(casilla)
    expect(screen.getByRole('button', { name: 'Importar: 2 cambios' })).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: /Sí, crear 1 grupo\/modelo/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 cambios' }))
    await waitFor(() => expect(llamadas(f).at(-1)).toEqual(['fn_articulos_importar', expect.objectContaining({ p_cambiar_apartados: true })]))
  })

  it('sin marcarla, no se manda la opción', async () => {
    const f = base({ articulos: [ART(1, '9001-A', LAMPARA)] })
    await pegar(f, `${CAB}9001-A\tOtra descripción\t01\tRepuestos`)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar: 1 cambio' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(1))
    expect(llamadas(f)[0][1]).not.toHaveProperty('p_cambiar_apartados')
  })

  it('un respaldo lo repone todo, también la familia y el grupo, sin tener que marcar nada', async () => {
    const f = base({ articulos: [ART(1, '9001-A', { ...LAMPARA, ...GRUPO_A }), ART(2, '9001-B', { ...LAMPARA, origen: 'MANUAL' })] })
    await pegar(f, 'Código\tDescripción\tCódigo de la familia\tNombre del grupo/modelo\tOrigen\n9001-A\tArtículo ficticio 9001-A\t01\tGrupo B\tLIDER\n9001-B\tArtículo ficticio 9001-B\t01\tGrupo B\tMANUAL')
    expect(await screen.findByText(/También repone la familia y el grupo que tenía cada uno/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Cambiar también/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 cambios' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(2))
    expect(llamadas(f)[0]).toEqual(['fn_articulos_importar', expect.objectContaining({ p_cambiar_apartados: true, p_filas: [expect.objectContaining({ codigo: '9001-A', familia_codigo: '01', grupo_nombre: 'Grupo B' })] })])
    expect(llamadas(f)[1]).toEqual(['fn_articulo_guardar', expect.objectContaining({ p_articulo: expect.objectContaining({ codigo: '9001-B', familia_codigo: '01', grupo_nombre: 'Grupo B' }) })])
  })

  it('un respaldo repone la familia que era, aunque hoy tenga otra que se llama igual y ninguna tenga código', async () => {
    const familias = [...FAM(), { id: 8, codigo: null, nombre: 'Iguales', familia_padre_id: 1, activo: true, articulos: 0 }, { id: 9, codigo: null, nombre: 'Iguales', familia_padre_id: 3, activo: true, articulos: 2 }]
    const de = (id: number) => ({ familia_id: id, familia_codigo: null, familia_nombre: 'Iguales' })
    const antes = [ART(1, '9001-A', de(8)), ART(2, '9001-B', { ...de(8), origen: 'MANUAL' }), ART(3, '9001-C', de(9))]
    const f = base({ familias, articulos: antes.map((a) => ({ ...a, ...de(9) })) })
    enArticulos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Importar de Líder' }))
    const t = tablaRespaldo(antes as unknown as Articulo[])
    await userEvent.upload(screen.getByLabelText(/Fichero de Excel/), new File([escribirExcel('Artículos', t.columnas, t.filas) as BlobPart], 'respaldo ficticio.xlsx'))
    expect((await screen.findAllByText('Repuestos › Iguales')).length).toBe(2)
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 cambios' }))
    await waitFor(() => expect(llamadas(f)).toHaveLength(2))
    expect(llamadas(f)[0][1].p_filas).toEqual([expect.objectContaining({ codigo: '9001-A', familia_id: 8, familia_nombre: 'Iguales' })])
    expect(llamadas(f)[1][1].p_articulo).toMatchObject({ codigo: '9001-B', familia_id: 8, familia_nombre: 'Iguales' })
  })

  it('sin la migración aplicada, no manda el grupo (la base lo rechazaría)', async () => {
    const f = base({ sinMigracion: true })
    await pegar(f, 'Código\tDescripción\tNombre de la familia\tGrupo/Modelo\n9001-A\tA\tTexto libre\t88')
    await userEvent.click(await screen.findByRole('button', { name: 'Importar: 1 nuevo' }))
    await waitFor(() => expect(llamadas(f)[0]?.[1].p_filas).toEqual([{ codigo: '9001-A', descripcion: 'A', familia_nombre: 'Texto libre' }]))
  })

  it('si se corta a mitad, sigue donde estaba con la misma clave', async () => {
    const f = base({ falla: [null, { status: 0, message: 'corte ficticio' }] })
    await pegar(f, `${CAB}9001-A\tA\t77\tMadre ficticia\n9001-B\tB\t78\tOtra ficticia`)
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sí, crear 2 familias/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 2 nuevos' }))
    expect(await screen.findByText(/Ya se ha guardado: 1 familia\. Ningún artículo/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Volver a intentarlo' }))
    expect(await screen.findByText(/Guardado: 2 familias/)).toBeInTheDocument()
    const ll = llamadas(f)
    expect(ll.map((c) => c[0])).toEqual([...Array(3).fill('fn_familia_articulos_guardar'), 'fn_articulos_importar'])
    expect(ll[1]).toEqual(ll[2])
  })

  it('si la base rechaza una, no importa nada y lo dice', async () => {
    const f = base({ falla: [{ status: 400, message: 'Rechazo ficticio' }] })
    await pegar(f, `${CAB}9001-A\tA\t77\tMadre ficticia`)
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sí, crear 1 familia/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 1 nuevo' }))
    expect(await screen.findByText(/Rechazo ficticio\. No se ha guardado ningún artículo/)).toBeInTheDocument()
    expect(llamadas(f)).toHaveLength(1)
  })

  it('con familias que ya existen no pregunta nada', async () => {
    await pegar(base(), `${CAB}9001-A\tA\t\tLAMPARAS`)
    expect(await screen.findByRole('button', { name: 'Importar: 1 nuevo' })).toBeEnabled()
    expect(screen.queryByText(/que no existe/)).not.toBeInTheDocument()
  })

  it('si alguien crea la familia mientras se revisa, no guarda y vuelve a enseñar', async () => {
    const familias = FAM(), f = base({ familias })
    await pegar(f, `${CAB}9001-A\tA\t77\tMadre ficticia`)
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sí, crear/ }))
    familias.push({ id: 50, codigo: '77', nombre: 'Madre ficticia', familia_padre_id: null, activo: true, articulos: 0 })
    await userEvent.click(screen.getByRole('button', { name: 'Importar: 1 nuevo' }))
    expect(await screen.findByText(/ha cambiado mientras lo revisabas/)).toBeInTheDocument()
    expect(llamadas(f)).toEqual([])
    expect(screen.queryByText(/que no existe/)).not.toBeInTheDocument()
  })

  it('un nombre que podría ser de dos no se adivina', async () => {
    await pegar(base({ familias: [...FAM(), { id: 9, codigo: '05', nombre: 'Lámparas', familia_padre_id: null, activo: true, articulos: 0 }] }), `${CAB}9001-A\tA\t\tLámparas`)
    expect(await screen.findByText(/Hay varias familias que se llaman igual/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar: 1 nuevo' })).toBeDisabled()
  })
})

describe('Lista de artículos: filtrar y agrupar', () => {
  const TRES = [ART(1, '9001-A', { ...LAMPARA, ...GRUPO_A }), ART(2, '9001-B', GRUPO_A), ART(3, '9001-C', { ...LAMPARA, es_servicio: true })]
  const bloques = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

  it('filtra por una familia con las que cuelgan de ella, con la cuenta acorde y el árbol sangrado, aunque dos se llamen igual', async () => {
    const familias = [...FAM(), { id: 9, codigo: '05', nombre: 'Lámparas', familia_padre_id: null, activo: true, articulos: 1 }]
    enArticulos(base({ familias, articulos: [ART(1, '9001-A', LAMPARA), ART(2, '9001-B', { ...LAMPARA, familia_id: 9, familia_codigo: '05' }), ART(3, '9001-C', { familia_id: 1, familia_codigo: '01', familia_nombre: 'Repuestos' })] }))
    const filtro = await screen.findByLabelText('Familia')
    expect(within(filtro).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todas', 'Repuestos (2)', '\u2003Lámparas (1)', 'Lámparas (1)'])
    await userEvent.selectOptions(filtro, 'f1')
    await waitFor(() => expect(screen.queryByText('Artículo ficticio 9001-B')).not.toBeInTheDocument())
    expect(screen.getByText('Artículo ficticio 9001-A')).toBeInTheDocument()
    expect(screen.getByText('Artículo ficticio 9001-C')).toBeInTheDocument()
    // Agrupada, cada familia sigue por separado, solo con los suyos.
    await userEvent.selectOptions(screen.getByLabelText('Agrupar por'), 'Familia')
    expect(bloques()).toEqual(['▸RepuestosCódigo 011 artículo', '▸LámparasCódigo 01-02 · Cuelga de Repuestos1 artículo'])
  })

  it('agrupa por familia, plegado; se abre uno a uno o todo, y se combina con las casillas y el filtro de grupo en la dirección', async () => {
    enArticulos(base({ articulos: TRES }))
    await userEvent.selectOptions(await screen.findByLabelText('Agrupar por'), 'Familia')
    expect(bloques()).toEqual(['▸LámparasCódigo 01-02 · Cuelga de Repuestos2 artículos', '▸Sin familia1 artículo'])
    expect(screen.queryByText('Artículo ficticio 9001-A')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^▸?Lámparas/ }))
    expect(screen.getByText('Artículo ficticio 9001-A')).toBeInTheDocument()
    expect(screen.queryByText('Artículo ficticio 9001-B')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir todo' }))
    expect(screen.getByText('Artículo ficticio 9001-B')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Servicios (1)' }))
    await waitFor(() => expect(bloques()[0]).toMatch(/1 artículo$/))
    await userEvent.selectOptions(screen.getByLabelText('Grupo/modelo'), 'Grupo A (2)')
    expect(screen.getByTestId('url').textContent).toBe('?tipo=producto.sin&grupo=g1&agrupar=familia')
  })

  it('agrupa por grupo desde la dirección; al buscar, lo encontrado sale abierto', async () => {
    enArticulos(base({ articulos: TRES }), '/?agrupar=grupo&q=9001-A')
    expect(await screen.findByText('Artículo ficticio 9001-A')).toBeInTheDocument()
    expect(bloques()).toEqual(['▾Grupo ACódigo 71 artículo'])
  })

  it('sin la migración no ofrece agrupar ni filtrar por grupo', async () => {
    enArticulos(base({ articulos: [ART(1, '9001-A')], sinMigracion: true }), '/?agrupar=grupo')
    expect(await screen.findByText('Artículo ficticio 9001-A')).toBeInTheDocument()
    expect(within(screen.getByLabelText('Agrupar por')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Sin agrupar', 'Familia'])
    expect(screen.queryByLabelText('Grupo/modelo')).not.toBeInTheDocument()
  })
})

describe('Datos → Familias y Grupos/modelos de artículos', () => {
  const fila = (nombre: string) => screen.getByRole('rowheader', { name: nombre }).closest('tr')!

  it('enseña código, nombre, de quién cuelga, cuántos artículos y si está activa', async () => {
    enDatos(base())
    await screen.findByRole('rowheader', { name: 'Lámparas' })
    expect(within(fila('Lámparas')).getAllByRole('cell').slice(0, 4).map((c) => c.textContent)).toEqual(['01-02', 'Repuestos', '3 artículos', 'Activa'])
    expect(screen.queryByRole('rowheader', { name: 'Antigua' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /Ver también las desactivadas \(1\)/ }))
    expect(within(fila('Antigua')).getByText('Desactivada')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Buscar'), 'lampa')
    expect(screen.getAllByRole('rowheader')).toHaveLength(1)
  })

  it('un grupo dice su familia y, al abrirlo, sus primeros artículos con el enlace a todos', async () => {
    enDatos(base({ articulos: Array.from({ length: 60 }, (_, i) => ART(i + 1, `9001-${String(i).padStart(2, '0')}`, GRUPO_A)) }), 'grupo')
    await screen.findByRole('rowheader', { name: 'Grupo A' })
    expect(within(fila('Grupo A')).getAllByRole('cell').slice(0, 4).map((c) => c.textContent)).toEqual(['7', 'Repuestos › Lámparas', '60 artículos', 'Activo'])
    await userEvent.click(screen.getByRole('button', { name: 'Grupo A' }))
    expect(within(await screen.findByRole('list', { name: 'Artículos de Grupo A' })).getAllByRole('listitem')).toHaveLength(50)
    expect(screen.getByRole('link', { name: 'Ver los 60 en Artículos' })).toHaveAttribute('href', '/datos/articulos?grupo=g1&estado=todos')
  })

  it('una familia de la que cuelgan otras enlaza a Artículos con los de todas, aunque ella no tenga ninguno', async () => {
    enDatos(base({ articulos: [ART(1, '9001-A', LAMPARA)] }))
    await userEvent.click(await screen.findByRole('button', { name: 'Repuestos' }))
    expect(await screen.findByText('No tiene ningún artículo directamente.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver en Artículos, con los de las que cuelgan de ella' })).toHaveAttribute('href', '/datos/articulos?familia=f1&estado=todos')
  })

  it('al cambiarla manda solo lo que cambia, y no deja colgarla de sí misma ni de las suyas', async () => {
    const f = base()
    enDatos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Repuestos' }))
    expect(within(screen.getByLabelText('Cuelga de')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ninguna: es de las principales', 'Mano de obra'])
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/Nombre de la familia/), ' y piezas')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Guardada la familia «Repuestos y piezas».')).toBeInTheDocument()
    expect(llamadas(f)[0][1].p_familia).toEqual({ id: 1, nombre: 'Repuestos y piezas' })
  })

  it('cambia la familia de un grupo', async () => {
    const f = base()
    enDatos(f, 'grupo')
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Grupo A' }))
    await userEvent.selectOptions(screen.getByLabelText('Es de la familia (opcional)'), 'Sin familia')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Guardado el grupo/modelo «Grupo A».')).toBeInTheDocument()
    expect(llamadas(f)[0]).toEqual(['fn_grupo_articulos_guardar', expect.objectContaining({ p_grupo: { id: 1, familia_id: null } })])
  })

  it('no deja repetir código ni nombre en el mismo sitio', async () => {
    enDatos(base())
    await userEvent.click(await screen.findByRole('button', { name: 'Nueva familia' }))
    await userEvent.type(screen.getByLabelText(/Nombre de la familia/), 'REPUESTOS')
    expect(screen.getByText(/Ya hay una familia «Repuestos» \(01\) en ese mismo sitio/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/Código de la familia/), '09')
    expect(screen.getByText(/El código 09 ya es de «Antigua» \(09\), desactivada/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Crear familia' })).toBeDisabled()
  })

  it('desactivar se confirma, y enseña por qué no se puede si la base lo rechaza', async () => {
    const f = base({ falla: [{ status: 400, message: 'De «Repuestos» cuelga 1 familia activa' }] })
    enDatos(f)
    await userEvent.click(await screen.findByRole('button', { name: 'Desactivar Lámparas' }))
    expect(screen.getByText(/Tiene 3 artículos, que la conservan/)).toBeInTheDocument()
    expect(llamadas(f)).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Sí, desactivar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cuelga 1 familia activa')
    await userEvent.click(screen.getByRole('button', { name: 'Sí, desactivar' }))
    expect(await screen.findByText('Desactivada la familia «Lámparas».')).toBeInTheDocument()
    expect(llamadas(f)[1][1].p_familia).toEqual({ id: 2, activo: false })
  })

  it('sin la migración aplicada lo dice', async () => {
    enDatos(base({ sinMigracion: true }), 'grupo')
    expect(await screen.findByText(/todavía no están en la base de datos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo grupo/modelo' })).not.toBeInTheDocument()
  })
})
