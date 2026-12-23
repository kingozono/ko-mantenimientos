// Vista por perfil de administración (#252, opción A): solo menú y pantallas; sin datos reales.
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { perfilConVista } from '../lib/sesion'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { CODIGO_SOLO_LECTURA, MENSAJE_SOLO_LECTURA, clienteSoloLectura } from '../lib/soloLectura'
import { tablasTaller } from '../pruebas/tallerFicticio'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
function montar(rol: string) {
  const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={['/']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
}
const menu = () => within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('link').map((a) => a.textContent)

describe('Vista por perfil (#252)', () => {
  beforeEach(() => { localStorage.clear() })

  it('administración cambia a Técnico y a Oficina, ve su menú y vuelve a su vista', async () => {
    montar('administracion')
    const selector = await screen.findByRole('combobox', { name: 'Ver la app como' })
    expect(menu()).toContain('Datos')
    expect(menu()).toContain('Taller')

    await userEvent.selectOptions(selector, 'tecnico')
    expect(menu()).toEqual(['Trabajos', 'Ruta', 'Equipos', 'Más'])      // 23/12: barra del técnico en el móvil; lo demás, en «Más»
    // 23/12: desde el inicio, la vista de técnico entra en «Mis trabajos» (antes, en la Ruta del día).
    expect(await screen.findByRole('heading', { name: 'Mis trabajos' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Estás viendo la app como Técnico: solo lectura')
    expect(screen.getByText(/Persona ficticia · Administrador/)).toBeInTheDocument()     // el rol real no cambia

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Ver la app como' }), 'oficina')
    expect(menu()).not.toContain('Ruta del día')
    expect(menu()).not.toContain('Taller')        // #374: sin PC, la oficina conserva el menú anterior
    expect(menu()).toContain('Datos')

    await userEvent.click(screen.getByRole('button', { name: 'Volver a mi vista' }))
    expect(menu()).toContain('Taller')
    expect(menu()).toContain('Datos')
    expect(screen.queryByText(/Estás viendo la app como/)).toBeNull()
  })

  it('la vista elegida se recuerda en este navegador', async () => {
    montar('administracion')
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Ver la app como' }), 'tecnico')
    document.body.innerHTML = ''
    montar('administracion')
    expect(await screen.findByText(/Estás viendo la app como/)).toBeInTheDocument()
  })

  it('oficina y técnico no ven el selector', async () => {
    montar('oficina')
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(screen.queryByRole('combobox', { name: 'Ver la app como' })).toBeNull()
    document.body.innerHTML = ''
    montar('tecnico')
    await screen.findByRole('navigation', { name: 'Principal' })
    expect(screen.queryByRole('combobox', { name: 'Ver la app como' })).toBeNull()
  })

  it('perfilConVista: solo administración toma prestada una vista', () => {
    const p = { id: 'x', email: '', nombre: 'n', rol: 'administracion' as const }
    expect(perfilConVista(p, 'tecnico')).toMatchObject({ rol: 'tecnico', rolReal: 'administracion' })
    expect(perfilConVista(p, null)).toBe(p)
    expect(perfilConVista({ ...p, rol: 'oficina' }, 'tecnico')).toMatchObject({ rol: 'oficina' })
  })

  describe('la vista prestada es SOLO LECTURA (dictamen del PR #257)', () => {
    it('administración viendo como Técnico: guardar un borrador con precios no llega a la base de datos', async () => {
      const abierto = { revision: 3, plan_id: '9001-01-01', bloqueado: false,
        lineas: [{ referencia: 'FIC-1', descripcion: 'Artículo ficticio', cantidad_centesimas: 100, pvp_centimos: 6500 }] }
      const f = clienteFalso({ sesionInicial: true, perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true },
        rpc: async (fn) => (fn === 'fn_pedido_borrador_abrir' ? { data: abierto, error: null, status: 200 } : { data: { ok: true }, error: null, status: 200 }) })
      render(<MemoryRouter initialEntries={['/pedidos/borradores/71']}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Ver la app como' }), 'tecnico')
      const cantidad = await screen.findByLabelText('Cantidad, línea 1')
      expect(screen.queryByLabelText('Precio neto unitario, línea 1')).toBeNull()        // la vista de técnico no ve precios
      await userEvent.clear(cantidad)
      await userEvent.type(cantidad, '2')
      await userEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      expect(await screen.findByText(new RegExp(MENSAJE_SOLO_LECTURA.slice(0, 30)))).toBeInTheDocument()
      // Ninguna llamada de escritura salió: los precios guardados no se pueden tocar desde la vista prestada.
      expect(f.rpc.mock.calls.map(([fn]) => fn)).not.toContain('fn_pedido_borrador_guardar')
      expect(f.rpc.mock.calls.map(([fn]) => fn)).toContain('fn_pedido_borrador_abrir')   // leer sí
    })

    it('administración viendo como Técnico: «Terminado» en Taller no se anota en la cola', async () => {
      const almacen = new AlmacenMemoria()
      const f = clienteFalso({ sesionInicial: true, tablas: tablasTaller(), perfil: { nombre: 'Persona ficticia', rol: 'administracion', activo: true } })
      render(<MemoryRouter initialEntries={['/taller']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Ver la app como' }), 'tecnico')
      const t = await screen.findByRole('article', { name: 'Trabajo 61' })
      await userEvent.click(within(t).getByRole('button', { name: /T-00061/ }))   // móvil: el trabajo sale plegado
      await userEvent.click(within(t).getAllByRole('button', { name: 'Terminado' })[0])
      expect(await within(t).findByText(new RegExp(MENSAJE_SOLO_LECTURA.slice(0, 30)))).toBeInTheDocument()
      expect(await almacen.todas()).toHaveLength(0)
    })

    it('el cliente de solo lectura: lee, pero rechaza altas, cambios, bajas, funciones que escriben, subidas y funciones del servidor', async () => {
      const f = clienteFalso({ tablas: { zonas: [{ codigo: '99', nombre: 'Zona ficticia' }] } })
      const c = clienteSoloLectura(f.cliente)
      expect((await c.from('zonas').select('codigo')).data).toHaveLength(1)
      for (const r of [
        await c.from('zonas').insert({ codigo: '98' }), await c.from('zonas').update({ nombre: 'x' }).eq('codigo', '99'),
        await c.from('zonas').upsert({ codigo: '99' }), await c.from('zonas').delete().eq('codigo', '99'),
        await c.rpc('fn_dato_editar', {}), await c.rpc('fn_movil_enviar', {}).setHeader('Authorization', 'x'),
        await c.storage.from('fotos').upload('a', new Blob()), await c.functions.invoke('ruta-optimizar', { body: {} }),
      ] as { error: { code?: string } | null }[]) expect(r.error?.code).toBe(CODIGO_SOLO_LECTURA)
      expect(f.rpc).not.toHaveBeenCalled()
      await c.rpc('fn_equipos_para_recogida', {})
      expect(f.rpc).toHaveBeenCalledWith('fn_equipos_para_recogida', {})
    })
  })
})

describe('franja de la vista prestada (#266)', () => {
  it('está en el flujo antes de la cabecera; «Volver» sigue disponible fuera del estado anunciado', async () => {
    montar('administracion')
    const selector = await screen.findByRole('combobox', { name: 'Ver la app como' })
    await userEvent.selectOptions(selector, 'tecnico')
    const franja = screen.getByRole('status').parentElement!
    const volver = within(franja).getByRole('button', { name: 'Volver a mi vista' })
    const navegacion = screen.getByRole('navigation', { name: 'Principal' })
    const cabecera = navegacion.closest('header')!
    expect(franja.nextElementSibling).toBe(cabecera)
    expect(cabecera).toContainElement(selector)
    const enlaceTrabajos = within(navegacion).getByRole('link', { name: 'Trabajos' })
    expect(enlaceTrabajos).toBeVisible()
    await userEvent.click(enlaceTrabajos)
    expect(enlaceTrabajos).toHaveAttribute('aria-current', 'page')

    // jsdom no maqueta: protege la condición que permite a la franja crecer en vez de superponerse.
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/estilos.css', 'utf8')
    const regla = css.match(/\.franja-vista\s*\{([^}]*)\}/)?.[1]
    expect(regla).toMatch(/flex-wrap:\s*wrap/)
    expect(regla).not.toMatch(/position:\s*(fixed|absolute)/)
    expect(css).not.toMatch(/body:has\(\.franja-vista\)/)

    await userEvent.click(volver)
    expect(franja).not.toBeInTheDocument()
    expect(selector).toHaveValue('administracion')
  })
})
