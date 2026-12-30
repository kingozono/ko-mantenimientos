// Taller (#30) con datos ficticios: lista, terminar uno y dejar otro pendiente, bloques y rectificar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { YO, tablasTaller } from '../pruebas/tallerFicticio'
import { cargarTaller } from '../lib/taller'
import { consultaFalsa } from '../pruebas/consultaFalsa'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

function montar(opciones: Parameters<typeof clienteFalso>[0] = {}, rol = 'tecnico') {
  const almacen = new AlmacenMemoria()
  const f = clienteFalso({ sesionInicial: true, tablas: tablasTaller(), rpc: async () => sinRed,
    perfil: { nombre: 'Técnico ficticio', rol, activo: true }, ...opciones })
  render(<MemoryRouter initialEntries={['/taller']}><App config={configOk} cliente={f.cliente} almacen={almacen} /></MemoryRouter>)
  return { almacen, f }
}
const trabajo = (n: number) => screen.getByRole('article', { name: `Trabajo ${n}` })
/** Móvil: los trabajos salen plegados (salvo si es el único o tiene algo sin aplicar). Pulsa su cabecera si hace falta y devuelve el artículo. */
async function abrir(n: number) {
  const t = await screen.findByRole('article', { name: `Trabajo ${n}` })
  const cab = t.querySelector('h2 button') as HTMLElement | null
  if (cab && cab.getAttribute('aria-expanded') === 'false') await userEvent.click(cab)
  return t
}
const fila = (t: HTMLElement, nombre: string) => within(t).getByRole('listitem', { name: nombre })
const anotadas = async (almacen: AlmacenMemoria) => (await almacen.todas()).map((a) => [a.operacion, a.args])

describe('Taller', () => {
  it('lista los trabajos abiertos con equipos en el taller (sin los del cliente, anulados, entregados ni de trabajos cerrados)', async () => {
    const t = await cargarTaller(clienteFalso({ tablas: tablasTaller() }).cliente)
    expect(t.map((x) => [x.trabajo_id, x.filas.map((f) => f.id), x.porHacer, x.terminados])).toEqual([
      [61, [1, 2], 2, 0], [62, [3, 4, 5], 3, 2], [63, [6], 0, 1],
    ])
    montar()
    expect(await screen.findByRole('article', { name: 'Trabajo 61' })).toHaveTextContent('2 por terminar')
    expect(trabajo(63)).toHaveTextContent('Todo terminado')
    expect(screen.queryByRole('article', { name: 'Trabajo 64' })).toBeNull()
    expect(screen.queryByRole('article', { name: 'Trabajo 65' })).toBeNull()
    expect(trabajo(62)).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 02')
  })

  it('D-T2 = C: un trabajo «en el centro» sale en el taller solo con los equipos RECIBIDOS en él (recibido_en, BD-16)', async () => {
    const tablas = tablasTaller()
    tablas.trabajo_equipos = tablas.trabajo_equipos.filter((f) => f.trabajo_id === 61 || f.trabajo_id === 65)
    const en65 = (id: number, situacion: string, recibido_en: string | null) => ({ id, trabajo_id: 65, equipo_id: 900 + id, cantidad: 1, situacion,
      actualizado_por: null, anulado: false, recibido_en, equipos: { modelo: 'Matainsectos ficticio E', numero_serie: `FIC-0${900 + id}` } })
    // Terminado allí o aún en el cliente: no sale.
    let t = await cargarTaller(clienteFalso({ tablas }).cliente)
    expect(t.map((x) => x.trabajo_id)).toEqual([61])
    expect(t[0].enCentro).toBe(false)
    // Codex P1-1: a medias, en el taller o terminado SIN haber entrado en el taller (sigue en el cliente): no sale.
    // Codex P1-2: recogido (de camino) tampoco: su llegada no se puede registrar hasta BD-16, así que no se ofrece «Recibir».
    tablas.trabajo_equipos.push(en65(31, 'PARCIAL', null), en65(32, 'RECOGIDO', null), en65(33, 'EN_TALLER', null), en65(34, 'TERMINADO', null))
    t = await cargarTaller(clienteFalso({ tablas }).cliente)
    expect(t.map((x) => x.trabajo_id)).toEqual([61])
    // Recibidos en el taller sin cambiar el trabajo: salen, con su marca; el terminado recibido queda por entregar.
    tablas.trabajo_equipos.push(en65(35, 'PARCIAL', '2026-12-16T09:00:00Z'), en65(36, 'TERMINADO', '2026-12-16T09:00:00Z'))
    t = await cargarTaller(clienteFalso({ tablas }).cliente)
    const t65 = t.find((x) => x.trabajo_id === 65)!
    expect(t65).toMatchObject({ enCentro: true, porHacer: 1, terminados: 1 })
    expect(t65.filas.map((f) => f.id)).toEqual([35, 36])
  })

  it('D-T2 = C sin BD-16 (no existe recibido_en): ningún equipo de un trabajo del centro está en el taller; los de taller, igual', async () => {
    const tablas = tablasTaller()
    tablas.trabajo_equipos.push({ id: 31, trabajo_id: 65, equipo_id: 911, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false,
      equipos: { modelo: 'Matainsectos ficticio E', numero_serie: 'FIC-0911' } })
    const t = await cargarTaller(clienteFalso({ tablas, sinColumna: { tabla: 'trabajo_equipos', columna: 'recibido_en' } }).cliente)
    expect(t.map((x) => x.trabajo_id)).not.toContain(65)
    expect(t.map((x) => x.trabajo_id)).toContain(61)
  })

  it('D-T2 = C: en pantalla, el trabajo «en el centro» lleva su marca y no ofrece «Dar entrada en el taller»', async () => {
    const tablas = tablasTaller()
    tablas.trabajo_equipos.push({ id: 31, trabajo_id: 65, equipo_id: 911, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false,
      recibido_en: '2026-12-16T09:00:00Z', equipos: { modelo: 'Matainsectos ficticio E', numero_serie: 'FIC-0911' } })
    montar({ tablas })
    const t = await screen.findByRole('article', { name: 'Trabajo 65' })
    expect(t).toHaveTextContent('Trabajo «en el centro»: estos equipos están en el taller')
    expect(within(t).queryByRole('button', { name: /Dar entrada en el taller/ })).toBeNull()
    expect(await screen.findByRole('article', { name: 'Trabajo 61' })).not.toHaveTextContent('Trabajo «en el centro»')
  })

  it('terminar uno y dejar otro pendiente: entran en la cola sin cobertura', async () => {
    const { almacen } = montar()
    const t = await abrir(61)
    const u = userEvent.setup()
    await u.click(within(fila(t, 'Generador ficticio A · nº FIC-0001')).getByRole('button', { name: 'Terminado' }))
    const otra = fila(t, 'Generador ficticio A · nº FIC-0002')
    await u.click(within(otra).getByRole('button', { name: 'Dejar pendiente' }))
    await u.type(within(otra).getByLabelText('Qué falta (opcional)'), 'Espera una pieza ficticia')
    await u.click(within(otra).getByRole('button', { name: 'Dejar pendiente' }))

    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['trabajo_equipo_terminar', { trabajo_equipo_id: 1, fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }],
      ['trabajo_equipo_situacion', { trabajo_equipo_id: 2, situacion: 'PARCIAL', nota: 'Espera una pieza ficticia' }],
    ]))
    // Cada fila muestra lo anotado, pendiente de enviar, y ya no ofrece otra acción.
    expect(within(fila(t, 'Generador ficticio A · nº FIC-0001')).getByText('Pendiente de enviar')).toBeInTheDocument()
    expect(within(otra).getByText('Pendiente de enviar')).toBeInTheDocument()
    expect(within(otra).queryByRole('button', { name: /Terminado|Dejar pendiente|Rectificar/ })).toBeNull()
  })

  it('bloque sin identificar: terminar una parte (con su cantidad) o todo (sin cantidad)', async () => {
    const { almacen } = montar()
    const t = await abrir(62)
    const u = userEvent.setup()
    const bloque = fila(t, '3 equipos sin identificar')
    await u.click(within(bloque).getByRole('button', { name: 'Terminado' }))
    const cuantos = within(bloque).getByLabelText('Cuántos terminas (de 3)')
    await u.clear(cuantos)
    await u.type(cuantos, '2')
    await u.click(within(bloque).getByRole('button', { name: /^Terminar \d+ equipos?$/ }))
    await waitFor(async () => expect((await anotadas(almacen))[0]).toEqual(
      ['trabajo_equipo_terminar', { trabajo_equipo_id: 3, fecha: expect.any(String), cantidad: 2 }]))
  })

  it('rectificar con motivo una fila que terminó él (las de otro técnico, no)', async () => {
    const { almacen } = montar()
    const t = await abrir(62)
    const [mia, ajena] = within(t).getAllByRole('listitem', { name: 'Generador ficticio B' })
    expect(within(ajena).queryByRole('button', { name: 'Rectificar' })).toBeNull()
    const u = userEvent.setup()
    await u.click(within(mia).getByRole('button', { name: 'Rectificar' }))
    const enviar = within(mia).getByRole('button', { name: 'Rectificar' })
    expect(enviar).toBeDisabled()                                   // sin motivo, no
    await u.type(within(mia).getByLabelText('Motivo (obligatorio)'), 'Faltaba una prueba ficticia')
    await u.click(enviar)
    await waitFor(async () => expect(await anotadas(almacen)).toEqual([
      ['rectificar', { tabla: 'trabajo_equipos', registro_id: 4, motivo: 'Faltaba una prueba ficticia', situacion: 'EN_TALLER' }]]))
  })

  it('al confirmarse lo anotado, vuelve a leer el taller', async () => {
    const tablas = tablasTaller()
    let red = false
    const { f } = montar({ tablas, rpc: async (_fn, args) => {
      if (!red) return sinRed
      if (args.p_operacion === 'trabajo_equipo_terminar') (tablas.trabajo_equipos.find((x) => x.id === 1)!).situacion = 'TERMINADO'
      return { data: { estado: 'APLICADA', resultado: 1, conflicto_id: null }, error: null, status: 200 }
    } })
    const t = await abrir(61)
    await userEvent.click(within(fila(t, 'Generador ficticio A · nº FIC-0001')).getByRole('button', { name: 'Terminado' }))
    const lecturas = () => f.from.mock.calls.filter(([x]) => x === 'trabajo_equipos').length
    const antes = lecturas()
    red = true
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(lecturas()).toBeGreaterThan(antes))
    expect(await within(trabajo(61)).findByText('1 por terminar')).toBeInTheDocument()
  })

  it('sin cobertura al leer: lo dice y deja reintentar', async () => {
    localStorage.setItem('ko-mto-perfil', JSON.stringify({ id: YO, nombre: 'Técnico ficticio', rol: 'tecnico' }))
    montar({ sinRed: true })
    expect(await screen.findByText(/Sin conexión no se pueden leer los trabajos del taller/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('#237: «Entregar» solo en los trabajos con equipos terminados y lleva a su pantalla de entrega', async () => {
    montar()
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(trabajo(61)).queryByRole('link', { name: /Entregar/ })).toBeNull()          // nada terminado
    expect(within(trabajo(62)).getByRole('link', { name: 'Entregar trabajo 62' })).toHaveAttribute('href', '/trabajos/62/entrega')
    expect(within(trabajo(63)).getByRole('link', { name: 'Entregar trabajo 63' })).toHaveAttribute('href', '/trabajos/63/entrega')
    await userEvent.click(within(trabajo(63)).getByRole('link', { name: 'Entregar trabajo 63' }))
    expect(await screen.findByRole('heading', { name: /T-00063/ })).toBeInTheDocument()   // ya en la pantalla de entrega
  })

  it('#238: con equipos recogidos, «Dar entrada en el taller» está a la vista y entra de una pulsación (30/12)', async () => {
    montar()
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(trabajo(61)).getByRole('button', { name: 'Dar entrada en el taller trabajo 61' })).toHaveClass('boton-pendiente')
    expect(within(trabajo(63)).queryByRole('button', { name: /Dar entrada en el taller/ })).toBeNull()
    await userEvent.click(within(trabajo(61)).getByRole('button', { name: 'Dar entrada en el taller trabajo 61' }))
    await waitFor(() => expect(within(trabajo(61)).queryByRole('button', { name: 'Dar entrada en el taller trabajo 61' })).toBeNull())
  })

  it('#359 (P1-02): un recogido sin salida en curso avisa de confirmar la llegada; sin la vista, nada cambia', async () => {
    const tablas = { ...tablasTaller(), v_recogidos_sin_salida: [{ trabajo_id: 61, tras_cierre: true }] }
    montar({ tablas })
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(trabajo(61)).getByText('Recogido después de cerrar la salida: confirma que ha llegado')).toBeInTheDocument()
    expect(within(trabajo(61)).getByRole('button', { name: 'Dar entrada en el taller trabajo 61' })).toBeInTheDocument()
    cleanup()
    montar()
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(trabajo(61)).queryByText(/confirma que ha llegado/)).toBeNull()
  })

  it('#248: con equipos sin identificar, «Identificar equipos» lleva a la pantalla del trabajo; sin ellos, no sale', async () => {
    montar()
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(trabajo(62)).getByRole('link', { name: 'Identificar equipos trabajo 62' })).toHaveAttribute('href', '/trabajos/62/recogida')
    expect(within(trabajo(61)).queryByRole('link', { name: /Identificar equipos/ })).toBeNull()
    expect(within(trabajo(63)).queryByRole('link', { name: /Identificar equipos/ })).toBeNull()
    await userEvent.click(within(trabajo(62)).getByRole('link', { name: 'Identificar equipos trabajo 62' }))
    expect(await screen.findByRole('heading', { name: /T-00062/ })).toBeInTheDocument()
  })

  it('#237: administración también ve «Entregar»', async () => {
    montar({}, 'administracion')
    expect(await screen.findByRole('article', { name: 'Trabajo 62' })).toBeInTheDocument()
    expect(within(trabajo(62)).getByRole('link', { name: 'Entregar trabajo 62' })).toBeInTheDocument()
  })

  it('administración también la usa y la ve en su menú', async () => {
    montar({}, 'administracion')
    expect(await screen.findByRole('article', { name: 'Trabajo 61' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', { name: 'Taller' })).toBeInTheDocument()
  })

  it('#374: oficina sin PC conserva el acceso anterior, incluso por URL directa', async () => {
    montar({}, 'oficina')
    expect(await screen.findByRole('heading', { name: 'Solo para el técnico' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Tablero del taller' })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Principal' })).queryByRole('link', { name: 'Taller' })).toBeNull()
    expect(screen.queryByRole('article', { name: 'Trabajo 61' })).toBeNull()
  })

  it('#374: en el móvil (sin PC) el técnico y administración no ven «Trabajo / Tablero»', async () => {
    montar({}, 'administracion')
    expect(await screen.findByRole('article', { name: 'Trabajo 61' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Vista del taller' })).toBeNull()
  })

  describe('#349 · líneas compactas en PC y ayuda de conexión', () => {
    // PC: ≥1024 px (lib/pantalla.ts)
    beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
    afterEach(() => { vi.unstubAllGlobals() })
    // En PC los trabajos salen plegados: se despliegan todos para ver sus equipos.
    const desplegar = async () => { await userEvent.click(await screen.findByRole('button', { name: 'Desplegar todo' })) }
    it('modelo y serie en negrita; sin serie, solo el modelo; bloque «N equipos sin identificar»; estado visible', async () => {
      montar()
      await desplegar()
      const t61 = await screen.findByRole('article', { name: 'Trabajo 61' })
      const conSerie = fila(t61, 'Generador ficticio A · nº FIC-0001')
      expect(within(conSerie).getByText('Generador ficticio A · nº FIC-0001').tagName).toBe('STRONG')
      expect(within(conSerie).getByText('En taller')).toBeInTheDocument()
      const t62 = trabajo(62)
      expect(within(fila(t62, '3 equipos sin identificar')).getByText('3 equipos sin identificar').tagName).toBe('STRONG')
      expect(within(t62).getAllByRole('listitem', { name: 'Generador ficticio B' })[0]).toHaveTextContent('Terminado')
    })

    it('una fila de acciones: Mediciones y ajustes, Dejar pendiente y Terminado, en ese orden (también con el teclado)', async () => {
      montar()
      await desplegar()
      const f1 = fila(await screen.findByRole('article', { name: 'Trabajo 61' }), 'Generador ficticio A · nº FIC-0001')
      const acciones = f1.querySelector('.acciones-fila-taller') as HTMLElement
      expect(within(acciones).getAllByRole('button').map((b) => b.textContent)).toEqual(['Mediciones y ajustes', 'Dejar pendiente', 'Terminado'])
      const u = userEvent.setup()
      within(acciones).getByRole('button', { name: /Mediciones y ajustes/ }).focus()
      await u.tab(); expect(document.activeElement).toHaveTextContent('Dejar pendiente')
      await u.tab(); expect(document.activeElement).toHaveTextContent('Terminado')
      // Bloque sin identificar: sin «Mediciones y ajustes» (no hay equipo), el resto igual
      const bloque = fila(await abrir(62), '3 equipos sin identificar')
      expect(within(bloque).getAllByRole('button').map((b) => b.textContent)).toEqual(['Dejar pendiente', 'Terminado'])
      // Terminado por otro técnico: sin botones de estado, solo Mediciones y ajustes
      const ajeno = within(trabajo(62)).getAllByRole('listitem', { name: 'Generador ficticio B' })[1]
      expect(within(ajeno).getAllByRole('button').map((b) => b.textContent)).toEqual(['Mediciones y ajustes'])
    })

    it('el panel se abre debajo con la ayuda fija de conexión (no es un error) y se cierra; «Dejar pendiente» abre su formulario debajo', async () => {
      montar()
      await desplegar()
      const f1 = fila(await screen.findByRole('article', { name: 'Trabajo 61' }), 'Generador ficticio A · nº FIC-0001')
      const u = userEvent.setup()
      const boton = within(f1).getByRole('button', { name: /Mediciones y ajustes/ })
      await u.click(boton)
      expect(boton).toHaveAttribute('aria-expanded', 'true')
      const panel = within(f1).getByRole('group', { name: /Mediciones y ajustes de/ })
      expect(within(panel).getByText('Guardar mediciones y anotar ajustes requiere conexión.')).not.toHaveAttribute('role')
      expect(within(panel).queryByText(/Necesitan conexión/)).toBeNull()
      await u.click(within(panel).getByRole('button', { name: 'Cerrar' }))
      expect(within(f1).queryByRole('group', { name: /Mediciones y ajustes de/ })).toBeNull()
      await u.click(within(f1).getByRole('button', { name: 'Dejar pendiente' }))
      expect(within(f1).getByRole('form', { name: 'Dejar pendiente' })).toBeInTheDocument()
      expect(within(f1).getByRole('button', { name: /Mediciones y ajustes/ })).toBeInTheDocument()
    })

    const cifra = (texto: RegExp | string) => within(screen.getByRole('group', { name: 'Filtrar el taller' })).getByRole('button', { name: texto })
    const valorCifra = (texto: RegExp | string) => Number(cifra(texto).querySelector('.valor')!.textContent)

    it('ayuda bajo las cifras: si hay equipos de camino, lo aclara (singular y plural); si no hay, no sale', async () => {
      montar()
      expect(await screen.findByText(/^1 equipo por terminar viene de camino y aún no está en el taller\.$/)).toBeInTheDocument()
      cleanup()
      const dos = tablasTaller()
      dos.trabajo_equipos.find((f) => f.id === 1)!.situacion = 'RECOGIDO'
      montar({ tablas: dos })
      expect(await screen.findByText(/^2 equipos por terminar vienen de camino y aún no están en el taller\.$/)).toBeInTheDocument()
      cleanup()
      const ninguno = tablasTaller()
      ninguno.trabajo_equipos.find((f) => f.id === 2)!.situacion = 'EN_TALLER'
      montar({ tablas: ninguno })
      await screen.findByRole('group', { name: 'Filtrar el taller' })
      expect(screen.queryByText(/de camino y aún no/)).toBeNull()
    })

    it('cuatro cifras arriba: por terminar, sin identificar, listos para entregar y más de 10 días', async () => {
      montar()
      await screen.findByRole('group', { name: 'Filtrar el taller' })
      expect([valorCifra(/Equipos por terminar/), valorCifra(/Sin identificar/), valorCifra(/Listos para entregar/), valorCifra(/Más de 10 días/)])
        .toEqual([5, 3, 3, 1])
      for (const b of within(screen.getByRole('group', { name: 'Filtrar el taller' })).getAllByRole('button')) expect(b).toHaveAttribute('aria-pressed', 'false')
    })

    it('PC · trabajo sin plan (#403): cabecera con su código T-xxxxx, «Sin plan de mantenimiento» debajo, sin «null» ni líneas vacías; con plan, su código', async () => {
      const t = tablasTaller()
      t.trabajo_equipos.push({ id: 21, trabajo_id: 66, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false, equipos: null })
      t.v_trabajos_progreso.push({ trabajo_id: 66, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' })
      t.trabajos.push({ id: 66, donde_se_hace: 'TALLER' })
      montar({ tablas: t })
      const sinPlan = await screen.findByRole('article', { name: 'Trabajo 66' })
      expect(within(sinPlan).getByRole('button', { name: /T-00066/ })).toHaveAttribute('aria-expanded', 'false')
      expect(sinPlan).toHaveTextContent('Sin plan de mantenimiento')
      expect(sinPlan).toHaveTextContent('Sin técnico')
      expect(sinPlan).not.toHaveTextContent(/null|undefined|NaN/)
      for (const p of sinPlan.querySelectorAll('p')) expect(p.textContent?.trim()).not.toBe('')
      const conPlan = screen.getByRole('article', { name: 'Trabajo 62' })
      expect(within(conPlan).getByRole('button', { name: /T-00062/ })).toBeInTheDocument()
      expect(conPlan).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 02 · 9001-02-01')
      expect(valorCifra(/Equipos por terminar/)).toBe(6)
    })

    it('«Por terminar» es el mismo número en la cifra, en las insignias de los trabajos y en lo que deja el filtro (incluye el recogido de camino)', async () => {
      montar()
      await screen.findByRole('group', { name: 'Filtrar el taller' })
      const insignias = () => screen.getAllByRole('article')
        .map((a) => Number(/^(\d+) por terminar$/.exec(within(a).queryByText(/^\d+ por terminar$/)?.textContent ?? '')?.[1] ?? 0)).filter((n) => n > 0)
      expect(insignias().reduce((n, x) => n + x, 0)).toBe(valorCifra(/Equipos por terminar/))
      await userEvent.setup().click(cifra(/Equipos por terminar/))
      expect(cifra(/Equipos por terminar/)).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 62', 'Trabajo 61'])
      expect(screen.getByText(/^2 de 3 trabajos\./)).toBeInTheDocument()
    })

    it('cabecera de cada trabajo: avance «N de M terminados», días abierto (en rojo si pasa de 10) y técnico', async () => {
      montar()
      const t62 = await screen.findByRole('article', { name: 'Trabajo 62' })
      expect(within(t62).getByLabelText('2 de 5 terminados')).toBeInTheDocument()
      const dias = within(t62).getByText('14 días')
      expect(dias).toHaveClass('alerta')
      expect(t62).toHaveTextContent('Técnico ficticio')
      expect(within(trabajo(61)).getByText('3 días')).not.toHaveClass('alerta')
      expect(within(trabajo(63)).getByText('1 día')).toBeInTheDocument()
      expect(trabajo(63)).toHaveTextContent('Técnico ficticio B')
      // Orden: a igual urgencia, el que lleva más días abierto va primero.
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 62', 'Trabajo 61', 'Trabajo 63'])
    })

    it('buscador (cliente, equipo, serie o código), técnico y «Ver todos»', async () => {
      montar()
      const u = userEvent.setup()
      const busca = await screen.findByRole('searchbox', { name: 'Buscar en el taller' })
      await u.type(busca, 'FIC-0001')
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 61'])
      await u.clear(busca); await u.type(busca, 't-00063')
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 63'])
      await u.clear(busca); await u.type(busca, 'nada parecido')
      expect(screen.getByText('No hay trabajos con este filtro.')).toBeInTheDocument()
      await u.click(screen.getByRole('button', { name: 'Ver todos' }))
      expect(screen.getAllByRole('article')).toHaveLength(3)
      await u.selectOptions(screen.getByRole('combobox', { name: 'Técnico' }), 'Técnico ficticio B')
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 63'])
    })

    it('dictamen del #549 (AUD-10): una reparación sin plan enseña su cliente y centro propios y se encuentra por ellos; un trabajo interno no recibe cliente', async () => {
      const t = tablasTaller()
      t.trabajo_equipos.push({ id: 21, trabajo_id: 66, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false, equipos: null },
        { id: 22, trabajo_id: 67, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false, equipos: null })
      t.v_trabajos_progreso.push({ trabajo_id: 66, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' }, { trabajo_id: 67, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' })
      t.trabajos.push({ id: 66, donde_se_hace: 'TALLER', tipo: 'REPARACION', centro_id: 7 }, { id: 67, donde_se_hace: 'TALLER', tipo: 'FAB', centro_id: null })
      ;(t as Record<string, unknown[]>).centros = [{ id: 7, nombre: 'Centro ficticio 07', clientes: { id: 9001, nombre: 'Cliente ficticio 9001' } }]
      montar({ tablas: t })
      const rep = await screen.findByRole('article', { name: 'Trabajo 66' })
      expect(rep).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 07 · Sin plan de mantenimiento')
      const interno = screen.getByRole('article', { name: 'Trabajo 67' })
      expect(interno).toHaveTextContent('Sin plan de mantenimiento')
      expect(interno).not.toHaveTextContent('Cliente ficticio')
      const u = userEvent.setup()
      await u.type(screen.getByRole('searchbox', { name: 'Buscar en el taller' }), 'Centro ficticio 07')
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 66'])
      expect(valorCifra(/Equipos por terminar/)).toBe(7)
    })

    it('los trabajos salen plegados; pinchar en el trabajo despliega sus equipos y volver a pinchar los pliega; los botones del trabajo se ven plegado', async () => {
      montar()
      const t62 = await screen.findByRole('article', { name: 'Trabajo 62' })
      expect(within(t62).queryByRole('listitem')).toBeNull()
      expect(within(t62).getByRole('link', { name: 'Entregar trabajo 62' })).toBeInTheDocument()
      expect(t62).toHaveTextContent('3 por terminar')
      const u = userEvent.setup()
      const cabecera = within(t62).getByRole('button', { name: /T-00062/ })
      expect(cabecera).toHaveAttribute('aria-expanded', 'false')
      await u.click(cabecera)
      expect(cabecera).toHaveAttribute('aria-expanded', 'true')
      expect(within(t62).getAllByRole('listitem')).toHaveLength(3)
      await u.click(cabecera)
      expect(within(t62).queryByRole('listitem')).toBeNull()
    })

    it('Desplegar todo / Plegar todo y las cifras como filtros (pulsar otra vez quita el filtro)', async () => {
      montar()
      const u = userEvent.setup()
      await u.click(await screen.findByRole('button', { name: 'Desplegar todo' }))
      expect(within(trabajo(61)).getAllByRole('listitem').length).toBeGreaterThan(0)
      await u.click(screen.getByRole('button', { name: 'Plegar todo' }))
      expect(within(trabajo(61)).queryByRole('listitem')).toBeNull()
      await u.click(cifra(/Listos para entregar/))
      expect(screen.queryByRole('article', { name: 'Trabajo 61' })).toBeNull()
      expect(screen.getByRole('article', { name: 'Trabajo 63' })).toBeInTheDocument()
      await u.click(cifra(/Más de 10 días/))
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 62'])
      await u.click(cifra(/Más de 10 días/))
      expect(screen.getAllByRole('article')).toHaveLength(3)
      await u.click(cifra(/Sin identificar/))
      expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 62'])
    })

    it('con una anotación sin enviar, el trabajo plegado lo avisa', async () => {
      const { almacen } = montar()
      const u = userEvent.setup()
      await u.click(await screen.findByRole('button', { name: 'Desplegar todo' }))
      await u.click(within(fila(trabajo(61), 'Generador ficticio A · nº FIC-0001')).getByRole('button', { name: 'Terminado' }))
      await waitFor(async () => expect((await almacen.todas()).length).toBe(1))
      await u.click(screen.getByRole('button', { name: 'Plegar todo' }))
      expect(trabajo(61)).toHaveTextContent('1 anotación sin enviar')
    })
  })

  describe('#349 P1 · en el móvil del técnico (360 px) el Taller no cambia', () => {
    beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) })
    afterEach(() => { vi.unstubAllGlobals() })

    it('nombre sin negrita, «Terminado» antes que «Dejar pendiente» y «Mediciones y ajustes» aparte, como antes', async () => {
      montar()
      const f1 = fila(await abrir(61), 'Generador ficticio A · nº FIC-0001')
      expect(within(f1).getByText('Generador ficticio A · nº FIC-0001').tagName).toBe('SPAN')
      expect(f1).not.toHaveClass('fila-taller-pc')
      expect(f1.querySelector('.acciones-fila-taller')).toBeNull()
      expect(within(f1).getAllByRole('button').map((b) => b.textContent)).toEqual(['Terminado', 'Dejar pendiente', 'Mediciones y ajustes'])
      const bloque = fila(await abrir(62), '3 equipos sin identificar')
      expect(within(bloque).getAllByRole('button').map((b) => b.textContent)).toEqual(['Terminado', 'Dejar pendiente'])
    })

    it('el panel sigue con «Necesitan conexión.» y sin la ayuda nueva', async () => {
      montar()
      const f1 = fila(await abrir(61), 'Generador ficticio A · nº FIC-0001')
      await userEvent.click(within(f1).getByRole('button', { name: /Mediciones y ajustes/ }))
      const panel = within(f1).getByRole('group', { name: /Mediciones y ajustes de/ })
      expect(within(panel).getByText(/Necesitan conexión/)).toBeInTheDocument()
      expect(within(panel).queryByText(/requiere conexión/)).toBeNull()
      expect(within(f1).queryByRole('button', { name: /^Mediciones y ajustes de/ })).toBeNull()   // el botón deja paso al panel, como antes
    })
  })
})

describe('Taller · trabajo sin plan (#403)', () => {
  /** Las tablas de siempre más el trabajo 66, de taller y sin plan, con un equipo sin identificar por terminar. */
  const conSinPlan = () => {
    const t = tablasTaller()
    t.trabajo_equipos.push({ id: 21, trabajo_id: 66, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false, equipos: null })
    t.v_trabajos_progreso.push({ trabajo_id: 66, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' })
    t.trabajos.push({ id: 66, donde_se_hace: 'TALLER' })
    return t
  }
  const descripciones = async (almacen: AlmacenMemoria) => (await almacen.todas()).map((a) => a.descripcion)

  it.each(['tecnico', 'administracion'])('%s: el título dice «Sin plan de mantenimiento · trabajo N», sin hueco, sin línea vacía y sin «null»', async (rol) => {
    montar({ tablas: conSinPlan() }, rol)
    const t = await screen.findByRole('article', { name: 'Trabajo 66' })
    // Móvil: la cabecera es «T-00066» (sin tipo conocido, solo el código); el plan o su ausencia va en la línea de debajo.
    expect(within(t).getByRole('heading', { level: 2 })).toHaveTextContent(/T-00066$/)
    expect(t).toHaveTextContent('Sin plan de mantenimiento')
    expect(t).not.toHaveTextContent(/null|undefined/)
    expect(t).toHaveTextContent('1 por terminar')
    for (const p of t.querySelectorAll('p')) expect(p.textContent?.trim()).not.toBe('')      // sin cliente ni centro, no queda un párrafo vacío
    for (const s of t.querySelectorAll('h2 span')) expect(s.textContent?.trim()).not.toBe('')  // ni un hueco donde iba el plan
  })

  it('con plan: «T-xxxxx · Tipo» en el título, y debajo cliente y centro y el código del plan', async () => {
    montar({ tablas: conSinPlan() })
    const t = await screen.findByRole('article', { name: 'Trabajo 62' })
    expect(within(t).getByRole('heading', { level: 2 })).toHaveTextContent(/T-00062 · Mantenimiento$/)
    // Repaso del móvil (21/12): cliente y centro en su línea y el plan en la siguiente (antes, todo en una).
    expect(t.querySelector('.taller-lugar')).toHaveTextContent(/^Cliente ficticio 9001 · Centro ficticio 02$/)
    expect(t.querySelector('.taller-plan')).toHaveTextContent(/^9001-02-01$/)
    expect(t).not.toHaveTextContent('Sin plan de mantenimiento')
  })

  it('la anotación de un equipo de un trabajo sin plan se describe con «Sin plan de mantenimiento», nunca con «null»; la de uno con plan, con su código', async () => {
    const { almacen } = montar({ tablas: conSinPlan() })
    const u = userEvent.setup()
    const sinPlan = await abrir(66)
    await u.click(within(fila(sinPlan, '1 equipo sin identificar')).getByRole('button', { name: 'Terminado' }))
    await u.click(within(fila(await abrir(61), 'Generador ficticio A · nº FIC-0001')).getByRole('button', { name: 'Terminado' }))
    await waitFor(async () => expect(await descripciones(almacen)).toHaveLength(2))
    expect((await descripciones(almacen)).sort()).toEqual([
      'Terminado · 1 equipo sin identificar · Sin plan de mantenimiento · trabajo 66',
      'Terminado · Generador ficticio A · nº FIC-0001 · 9001-01-01 · trabajo 61',
    ])
    expect(await anotadas(almacen)).toContainEqual(['trabajo_equipo_terminar', { trabajo_equipo_id: 21, fecha: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }])
  })
})

describe('Taller · móvil: lista agrupada por trabajo (16/12)', () => {
  const soloTipo = (tipo: string) => { const t = tablasTaller(); for (const x of t.trabajos) x.tipo = tipo; return t }

  it('una línea por trabajo «T-xxxxx · Tipo» con cliente · centro, plegadas: los equipos no se ven hasta pulsar', async () => {
    montar()
    const t62 = await screen.findByRole('article', { name: 'Trabajo 62' })
    expect(within(t62).getByRole('heading', { level: 2 })).toHaveTextContent(/T-00062 · Mantenimiento$/)
    expect(trabajo(63)).toHaveTextContent(/T-00063 · Reparación/)
    expect(t62).toHaveTextContent('Cliente ficticio 9001 · Centro ficticio 02')
    const cab = within(t62).getByRole('button', { name: /T-00062/ })
    expect(cab).toHaveAttribute('aria-expanded', 'false')
    expect(within(t62).queryByRole('listitem')).toBeNull()
    expect(t62).toHaveTextContent('3 por terminar')                       // el resumen y «Entregar» se ven plegados
    await userEvent.click(cab)
    expect(cab).toHaveAttribute('aria-expanded', 'true')
    expect(cab).toHaveAttribute('aria-controls', 'equipos-trabajo-62')
    expect(within(t62).getAllByRole('listitem').length).toBeGreaterThan(0)
    await userEvent.click(cab)
    expect(within(t62).queryByRole('listitem')).toBeNull()
  })

  it('con más de un tipo hay filtro por tipo con su cuenta; al elegir uno solo salen sus trabajos', async () => {
    montar()
    await screen.findByRole('article', { name: 'Trabajo 61' })
    const grupo = screen.getByRole('group', { name: 'Tipo de trabajo' })
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent)).toEqual(['Todos (3)', 'Mantenimiento (2)', 'Reparación (1)'])
    await userEvent.click(within(grupo).getByRole('button', { name: 'Reparación (1)' }))
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Trabajo 63'])
    expect(within(grupo).getByRole('button', { name: 'Reparación (1)' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(grupo).getByRole('button', { name: 'Todos (3)' }))
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  it('con un solo tipo no hay filtro por tipo', async () => {
    montar({ tablas: soloTipo('MANTENIMIENTO') })
    await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(screen.queryByRole('group', { name: 'Tipo de trabajo' })).toBeNull()
  })

  it('un tipo que la app aún no conoce se enseña con su código, sin esconder el trabajo; los nuevos, con su nombre', async () => {
    const t = tablasTaller()
    t.trabajos.find((x) => x.id === 61)!.tipo = 'XYZ'
    t.trabajos.find((x) => x.id === 62)!.tipo = 'INC'
    montar({ tablas: t })
    expect(await screen.findByRole('article', { name: 'Trabajo 61' })).toHaveTextContent(/T-00061 · XYZ/)
    expect(trabajo(62)).toHaveTextContent(/T-00062 · Incidencia/)
  })

  it('un trabajo sin tipo legible sigue saliendo, solo con su código', async () => {
    const t = tablasTaller()
    for (const x of t.trabajos) delete x.tipo
    montar({ tablas: t })
    const a = await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(a).getByRole('heading', { level: 2 })).toHaveTextContent(/T-00061$/)
  })

  it('un solo trabajo sale desplegado', async () => {
    const t = tablasTaller()
    t.trabajo_equipos = t.trabajo_equipos.filter((f) => f.trabajo_id === 61)
    montar({ tablas: t })
    const a = await screen.findByRole('article', { name: 'Trabajo 61' })
    expect(within(a).getByRole('button', { name: /T-00061/ })).toHaveAttribute('aria-expanded', 'true')
    expect(within(a).getAllByRole('listitem').length).toBeGreaterThan(0)
  })
})

describe('Taller · «Terminar trabajo» de los tipos nuevos (P1-3 de #508)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })); localStorage.clear() })
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

  it('un trabajo de un tipo nuevo en el taller lleva el enlace al mismo formulario; mantenimiento y reparación no', async () => {
    const tablas = tablasTaller()
    tablas.trabajos.find((x) => x.id === 62)!.tipo = 'FAB'
    montar({ tablas })
    const t = await screen.findByRole('article', { name: 'Trabajo 62' })
    expect(within(t).getByRole('link', { name: 'Terminar trabajo' })).toHaveAttribute('href', '/trabajos/62/cerrar')
    expect(within(trabajo(61)).queryByRole('link', { name: 'Terminar trabajo' })).toBeNull()   // MANTENIMIENTO: se termina con sus equipos
    expect(within(trabajo(63)).queryByRole('link', { name: 'Terminar trabajo' })).toBeNull()   // REPARACION
  })

  it('al verlo con cobertura queda guardada una copia para abrir el cierre sin red', async () => {
    const tablas = tablasTaller()
    tablas.trabajos.find((x) => x.id === 62)!.tipo = 'INT'
    montar({ tablas })
    await screen.findByRole('link', { name: 'Terminar trabajo' })
    // La copia se guarda en un efecto, justo después de pintar el enlace: con la máquina cargada puede tardar un instante más.
    const clave = () => Object.keys(localStorage).find((x) => x.startsWith('komto:cierre:') && x.endsWith(':62'))
    await waitFor(() => expect(clave()).toBeTruthy())
    const k = clave()
    expect(JSON.parse(localStorage.getItem(k!)!)).toMatchObject({ id: 62, tipo: 'INT', cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 02' })
  })
})

// P1 del revisor sobre e1130e8 (#544): si la urgencia no se puede leer, se avisa; «Actualizar» la recupera (catálogo
// incluido) sin reiniciar; y una relectura que falla conserva las marcas y avisa. Base sin la migración: como siempre.
describe('#540 · urgencia en el taller cuando falla la lectura', () => {
  const CATALOGO = [
    { codigo: 'URGENTE', nombre: 'Urgente', orden: 1, admite_caducidad: true },
    { codigo: 'ALTA', nombre: 'Alta', orden: 2, admite_caducidad: true },
    { codigo: 'NORMAL', nombre: 'Normal', orden: 3, admite_caducidad: false },
  ]
  /** El 63 (el de menos días) es urgente: con la urgencia leída, va el primero y marcado. */
  function tablasConUrgencia() {
    const t = tablasTaller() as Record<string, Record<string, unknown>[]>
    t.trabajos = t.trabajos.map((x) => ({ ...x, urgencia: x.id === 63 ? 'URGENTE' : 'NORMAL', urgencia_hasta: null }))
    t.trabajo_urgencias = CATALOGO
    return t
  }
  /** Sin red solo para lo de la urgencia (catálogo y columnas de urgencia de `trabajos`); el resto del taller se lee bien. */
  function montarConCorte(caido: { catalogo: boolean; urgencias: boolean }) {
    const m = montar({ tablas: tablasConUrgencia() })
    const de = m.f.from as unknown as { getMockImplementation(): (t: string) => ReturnType<typeof consultaFalsa>; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((t: string) => {
      if (t === 'trabajo_urgencias' && caido.catalogo) return consultaFalsa([], 'TypeError: Failed to fetch', 0)
      const q = base(t)
      if (t === 'trabajos' && caido.urgencias) {
        const select = q.select
        q.select = (c?: string) => (c?.includes('urgencia') ? consultaFalsa([], 'TypeError: Failed to fetch', 0) : select(c))
      }
      return q
    })
    return m
  }
  const orden = () => screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))
  const SIN_COMPROBAR = /No se ha podido comprobar la urgencia de los trabajos/
  const DESACTUALIZADA = /las marcas que ves pueden estar desactualizadas/

  it('1 · falla la lectura inicial del catálogo: se ve el aviso (no se da a entender que nada es urgente)', async () => {
    montarConCorte({ catalogo: true, urgencias: false })
    await screen.findByRole('article', { name: 'Trabajo 63' })
    expect(await screen.findByText(SIN_COMPROBAR)).toBeInTheDocument()
    expect(screen.queryByText('Urgente')).toBeNull()
  })

  it('2 · vuelve la conexión y «Actualizar» trae otra vez el catálogo y las urgencias, sin reiniciar', async () => {
    const caido = { catalogo: true, urgencias: false }
    const { f } = montarConCorte(caido)
    await screen.findByRole('article', { name: 'Trabajo 63' })
    // La lectura del catálogo ya se intentó (y falló); no se espera al aviso, para que esta prueba mida solo la recuperación.
    await waitFor(() => expect(f.from.mock.calls.some(([t]) => t === 'trabajo_urgencias')).toBe(true))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Urgente')).toBeNull()
    caido.catalogo = false
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(await within(await screen.findByRole('article', { name: 'Trabajo 63' })).findByText('Urgente')).toBeInTheDocument()
    expect(screen.queryByText(SIN_COMPROBAR)).toBeNull()
    expect(orden()[0]).toBe('Trabajo 63')
  })

  it('3 · con urgencias cargadas, falla una relectura: se avisa y las marcas se conservan', async () => {
    const caido = { catalogo: false, urgencias: false }
    montarConCorte(caido)
    expect(await within(await screen.findByRole('article', { name: 'Trabajo 63' })).findByText('Urgente')).toBeInTheDocument()
    expect(screen.queryByText(DESACTUALIZADA)).toBeNull()
    caido.catalogo = true; caido.urgencias = true
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(await screen.findByText(DESACTUALIZADA)).toBeInTheDocument()
    expect(within(trabajo(63)).getByText('Urgente')).toBeInTheDocument()
    expect(orden()[0]).toBe('Trabajo 63')
  })

  it('base sin la migración (tabla que no existe): sin marca y sin aviso, como antes', async () => {
    const m = montar({ tablas: tablasTaller() })
    const de = m.f.from as unknown as { getMockImplementation(): (t: string) => unknown; mockImplementation(fn: (t: string) => unknown): void }
    const base = de.getMockImplementation()
    de.mockImplementation((t: string) => (t === 'trabajo_urgencias'
      ? consultaFalsa([], { code: 'PGRST205', message: "Could not find the table 'public.trabajo_urgencias' in the schema cache" }, 404) : base(t)))
    await userEvent.click(await screen.findByRole('button', { name: 'Actualizar' }))
    await screen.findByRole('article', { name: 'Trabajo 63' })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(SIN_COMPROBAR)).toBeNull()
    expect(screen.queryByText(DESACTUALIZADA)).toBeNull()
    expect(screen.queryByText('Urgente')).toBeNull()
  })
})
