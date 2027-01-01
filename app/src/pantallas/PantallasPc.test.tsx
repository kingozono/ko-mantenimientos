// Batería de pantallas del PC (encargo del coordinador, 02:44): Panel, Trabajos abiertos, Taller, Movimientos (3 pestañas),
// Agenda Planes y Avisos, con los perfiles oficina, administración y técnico, e incluyendo trabajos sin plan
// (documento «SAT-KO_Pantallas_PC_plan_vacio»). En ninguna se puede ver «null», «undefined» o «NaN», ni un enlace a
// /planes/null. Además, Recibidos con los 4 orígenes de entrada. Solo datos ficticios 9001.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { AlmacenMemoria } from '../lib/cola/almacen'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasPaneles } from '../pruebas/panelesFicticios'
import { tablasTaller } from '../pruebas/tallerFicticio'
import { tablasAvisos } from '../pruebas/avisosFicticios'
import { CENTROS, VISTA, ZONAS } from '../pruebas/vencimientosFicticios'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
type Tablas = Record<string, Record<string, unknown>[]>
const ROLES = ['oficina', 'administracion', 'tecnico'] as const
const TEC = '00000000-0000-4000-8000-000000000001'

/** Panel y Trabajos abiertos: las tablas de siempre más la reparación 90, sin plan, con un conflicto propio. */
function tablasPanel(): Tablas {
  const t = tablasPaneles() as unknown as Tablas
  t.trabajos.push({ id: 90, plan_id: null, tipo: 'REPARACION', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: TEC,
    abierto_en: '2026-12-01T09:00:00Z', planes: null })
  t.v_trabajos_progreso.push({ trabajo_id: 90, estado: 'ABIERTO', alcance_vigente: 1, pendientes: 1, pendientes_entrega: 0 })
  t.v_conflictos_abiertos.push({ id: 3, plan_id: null, trabajo_id: 90 })
  return { ...t, v_vencimientos: VISTA as unknown as Record<string, unknown>[], centros: CENTROS as unknown as Record<string, unknown>[],
    zonas: ZONAS as unknown as Record<string, unknown>[] }
}

/** Taller: las tablas de siempre más el trabajo 66, de taller y sin plan. */
function tablasTallerSinPlan(): Tablas {
  const t = tablasTaller() as unknown as Tablas
  t.trabajo_equipos.push({ id: 21, trabajo_id: 66, equipo_id: null, cantidad: 1, situacion: 'EN_TALLER', actualizado_por: null, anulado: false, equipos: null })
  t.v_trabajos_progreso.push({ trabajo_id: 66, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' })
  t.trabajos.push({ id: 66, donde_se_hace: 'TALLER' })
  // La oficina en el PC ve el tablero (v_equipos_situacion): el de siempre más una fila del trabajo 95, sin plan.
  const eq = tablasPaneles().v_equipos_situacion as Record<string, unknown>[]
  eq.push({ ...eq[0], equipo_id: 950, modelo: 'Generador ficticio S', numero_serie: 'FIC-0950', trabajo_id: 95, trabajo_tipo: 'REPARACION',
    trabajo_visible: true, plan_id: null, centro: null, centro_numero: null, vencimiento: null, dias_vencimiento: null, estado_plan: null, prioridad: null })
  t.v_equipos_situacion = eq
  return t
}

const conPlan = (plan: string | null) => plan
  ? { numero: '01', nombre: 'Centro ficticio', poblacion: 'Pueblo ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio' } } : null
const trabajoMov = (id: number, plan: string | null, tipo = 'REPARACION') =>
  ({ id, tipo, estado: 'ABIERTO', plan_id: plan, planes: plan ? { modalidad_sat: 'MENSAJERIA', centros: conPlan(plan) } : null })
const ORIGENES = ['CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'RECOGIDA_AGENCIA', 'OTRO'] as const
const recibir = (id: number, fila: number, trabajo: number, dia: string, origen: string) =>
  ({ id, tipo: 'trabajo_recibir', registro_id: String(fila), autor: TEC, ocurrido_en: `${dia}T09:00:00Z`, registrado_en: `${dia}T09:00:00Z`,
    datos: { trabajo_id: trabajo, fila_origen: fila, cantidad: 1, situacion_anterior: 'EN_CLIENTE', origen_entrada: origen, notas: null } })

/** Movimientos: un trabajo con plan (5) y uno sin plan (6); recogidas, una recepción por cada origen y entregas de los dos. */
function tablasMovimientos(): Tablas {
  return {
    eventos: [
      { id: 1, tipo: 'trabajo_recoger', registro_id: '5', autor: TEC, ocurrido_en: '2026-12-10T08:00:00Z', registrado_en: '2026-12-10T08:00:00Z',
        datos: { filas: [10], equipos: [{ fila: 10, equipo_id: 70, cantidad: 1 }] } },
      { id: 2, tipo: 'trabajo_recoger', registro_id: '6', autor: TEC, ocurrido_en: '2026-12-10T10:00:00Z', registrado_en: '2026-12-10T10:00:00Z',
        datos: { filas: [11], equipos: [{ fila: 11, equipo_id: null, cantidad: 2 }] } },
      ...ORIGENES.map((o, i) => recibir(11 + i, 10 + (i % 2), i % 2 ? 6 : 5, `2026-12-1${i}`, o)),
    ],
    trabajos: [trabajoMov(5, '9001-01-01'), trabajoMov(6, null)],
    trabajo_equipos: [
      { id: 10, trabajo_id: 5, equipo_id: 70, cantidad: 1, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-12-11', entregado_en: '2026-12-12',
        trabajos: trabajoMov(5, '9001-01-01'), equipos: { modelo: 'MODELO FICTICIO', numero_serie: 'F-0001' } },
      { id: 11, trabajo_id: 6, equipo_id: null, cantidad: 2, situacion: 'ENTREGADO', anulado: false, terminado_en: '2026-12-11', entregado_en: '2026-12-12',
        trabajos: trabajoMov(6, null), equipos: null },
    ],
    equipos: [{ id: 70, modelo: 'MODELO FICTICIO', numero_serie: 'F-0001' }],
    usuarios: [{ id: TEC, nombre: 'Técnico ficticio' }],
  }
}

const RANGO = '?desde=2026-12-01&hasta=2026-12-14'
type Pantalla = { nombre: string; ruta: string; tablas: () => Tablas; menu: string | null; soloOficina: boolean }
const PANTALLAS: Pantalla[] = [
  { nombre: 'Panel', ruta: '/', tablas: tablasPanel, menu: 'Panel', soloOficina: true },
  { nombre: 'Trabajos abiertos', ruta: '/trabajos', tablas: tablasPanel, menu: 'Trabajos', soloOficina: true },
  { nombre: 'Taller', ruta: '/taller', tablas: tablasTallerSinPlan, menu: 'Trabajos',  // en el PC, pestaña de Trabajos (encargo 1)
    soloOficina: false },
  { nombre: 'Movimientos · Recogidos', ruta: `/movimientos/recogidos${RANGO}`, tablas: tablasMovimientos, menu: 'Movimientos', soloOficina: false },
  { nombre: 'Movimientos · Recibidos', ruta: `/movimientos/recibidos${RANGO}`, tablas: tablasMovimientos, menu: 'Movimientos', soloOficina: false },
  { nombre: 'Movimientos · Entregados', ruta: `/movimientos/entregados${RANGO}`, tablas: tablasMovimientos, menu: 'Movimientos', soloOficina: false },
  { nombre: 'Planes SAT', ruta: '/vencimientos', tablas: tablasPanel, menu: 'Planes SAT', soloOficina: true },
  { nombre: 'Avisos', ruta: '/avisos', tablas: () => tablasAvisos() as unknown as Tablas, menu: 'Avisos', soloOficina: true },
]

function montar(ruta: string, rol: string, tablas: Tablas) {
  const f = clienteFalso({ sesionInicial: true, tablas, perfil: { nombre: 'Persona ficticia', rol, activo: true } })
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} almacen={new AlmacenMemoria()} /></MemoryRouter>)
}
const contenido = () => document.querySelector('main.contenido') as HTMLElement

/** Espera a que la pantalla termine de cargar (sin «Cargando…»). */
async function cargada() {
  await waitFor(() => expect(contenido()?.querySelector('h1')).toBeTruthy(), { timeout: 10000 })
  await waitFor(() => expect(contenido()).not.toHaveTextContent(/Cargando/i), { timeout: 10000 })
}
const HUECO = /\b(null|undefined|NaN)\b/
/** Nodo a nodo (P2 de #446): el texto de las celdas de una tabla se pega sin espacio («…01null»), así que mirar el
 *  texto entero no ve un «null» suelto. Se mira cada nodo de texto y los atributos que se leen o se oyen. */
function huecosEn(raiz: HTMLElement): string[] {
  const malos: string[] = []
  const paseo = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT)
  for (let n = paseo.nextNode(); n; n = paseo.nextNode()) if (HUECO.test(n.textContent ?? '')) malos.push(`texto: ${n.textContent}`)
  for (const el of raiz.querySelectorAll('*')) {
    for (const at of ['title', 'aria-label', 'placeholder', 'alt']) {
      const v = el.getAttribute(at)
      if (v && HUECO.test(v)) malos.push(`${at}: ${v}`)
    }
  }
  return malos
}
function sinHuecos() {
  expect(huecosEn(contenido())).toEqual([])
  const malos = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!).filter((h) => /null|undefined|NaN/.test(h))
  expect(malos).toEqual([])
}

describe('Batería de pantallas del PC (datos 9001, con trabajos sin plan)', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1024'), media: q, addEventListener() {}, removeEventListener() {} })) })
  afterEach(() => { vi.unstubAllGlobals(); cleanup() })

  for (const p of PANTALLAS) {
    for (const rol of ROLES) {
      it(`${p.nombre} · ${rol}: carga sin «null», sin enlaces rotos y con lo que le toca a su perfil`, async () => {
        montar(p.ruta, rol, p.tablas())
        await cargada()
        sinHuecos()
        const nav = screen.getByRole('navigation', { name: 'Principal' })
        const enMenu = p.menu ? within(nav).queryByRole('link', { name: p.menu }) : null
        if (rol === 'tecnico') {
          // El técnico no tiene estas entradas de oficina en el menú…
          if (p.menu && p.menu !== 'Taller') expect(enMenu).toBeNull()
          // …ni puede abrir las pantallas solo de oficina (el Panel lo manda a su ruta).
          if (p.soloOficina && p.ruta !== '/') expect(within(contenido()).getByRole('heading', { level: 1 })).toHaveTextContent('Solo para la oficina')
          // Y no le salen enlaces a fichas de plan.
          expect([...contenido().querySelectorAll('a[href^="/planes/"]')]).toEqual([])
        } else {
          expect(enMenu).not.toBeNull()
          expect(within(contenido()).getByRole('heading', { level: 1 })).not.toHaveTextContent('Solo para la oficina')
        }
      })
    }
  }

  it.each(['oficina', 'administracion'])('%s · los trabajos sin plan se ven como tales en cada pantalla', async (rol) => {
    montar('/trabajos', rol, tablasPanel())
    await cargada()
    expect(screen.getByText('T-00090').closest('tr')).toHaveTextContent('Sin plan de mantenimiento')
    cleanup()
    montar('/taller', rol, tablasTallerSinPlan())
    if (rol === 'oficina') {
      // Tablero del taller (por trabajo): el 95, sin plan, se nombra por su trabajo y no enlaza a ningún plan.
      await cargada()
      await userEvent.click(screen.getByText('T-00095').closest('button')!)      // sale resumido: se abre
      expect(screen.getByText('T-00095').closest('li')).toHaveTextContent('Sin plan de mantenimiento')
      sinHuecos()
    } else {
      // Encargo 2 · Taller PC: el título es el código del trabajo y la línea de debajo dice que no tiene plan.
      const t66 = await screen.findByRole('article', { name: 'Trabajo 66' })
      expect(within(t66).getByRole('heading', { level: 2 })).toHaveTextContent('T-00066')
      expect(t66).toHaveTextContent('Sin plan de mantenimiento')
      expect(t66).not.toHaveTextContent(/null|undefined/)
    }
    cleanup()
    for (const pestana of ['recibidos', 'entregados']) {
      montar(`/movimientos/${pestana}${RANGO}`, rol, tablasMovimientos())
      await cargada()
      expect(contenido()).toHaveTextContent('Sin plan de mantenimiento')
      // El trabajo sin plan enlaza a su ficha de trabajo, nunca a un plan.
      expect([...contenido().querySelectorAll('a[href^="/planes/"]')].map((a) => a.getAttribute('href'))).not.toContain('/planes/null')
      cleanup()
    }
  })
})

describe('Recibidos · los 4 orígenes de entrada', () => {
  const TEXTOS: Record<(typeof ORIGENES)[number], string> = {
    CLIENTE_EN_PERSONA: 'Lo entrega el cliente en persona', MENSAJERIA_CLIENTE: 'Mensajería del cliente',
    RECOGIDA_AGENCIA: 'Recogida pedida a nuestra agencia', OTRO: 'Otro',
  }

  it('cada recepción dice cómo llegó, y el filtro deja solo las de ese origen', async () => {
    montar(`/movimientos/recibidos${RANGO}`, 'oficina', tablasMovimientos())
    expect(await screen.findByText(/^4 recepciones · 4 equipos/)).toBeInTheDocument()
    ORIGENES.forEach((o, i) => expect(screen.getByRole('row', { name: `Recepción ${11 + i}` })).toHaveTextContent(TEXTOS[o]))
    const opciones = within(screen.getByLabelText('Cómo llegó')).getAllByRole('option').map((o) => o.textContent)
    // Con recuento (equipos en esas fechas) y «Lo trae el técnico» (#447, 180000) aunque aún no haya ninguno.
    expect(opciones).toEqual(['Todos', 'Lo entrega el cliente en persona (1)', 'Mensajería del cliente (1)', 'Recogida pedida a nuestra agencia (1)',
      'Lo trae el técnico (0)', 'Otro (1)'])
    for (const [i, o] of ORIGENES.entries()) {
      await userEvent.selectOptions(screen.getByLabelText('Cómo llegó'), o)
      const filas = screen.getAllByRole('row').slice(1)
      expect(filas).toHaveLength(1)
      expect(filas[0]).toHaveAccessibleName(`Recepción ${11 + i}`)
    }
  })

  it('con la migración 180000: «Lo trae el técnico» se ve, se filtra y se cuenta', async () => {
    const t = tablasMovimientos()
    ;(t.eventos[4].datos as Record<string, unknown>).origen_entrada = 'TECNICO'   // la 13 (recogida de nuestra agencia) pasa a TECNICO
    montar(`/movimientos/recibidos${RANGO}`, 'oficina', t)
    await screen.findByText(/^4 recepciones/)
    expect(screen.getByRole('row', { name: 'Recepción 13' })).toHaveTextContent('Lo trae el técnico')
    const sel = screen.getByLabelText('Cómo llegó')
    expect(within(sel).getByRole('option', { name: 'Lo trae el técnico (1)' })).toBeInTheDocument()
    expect(within(sel).getByRole('option', { name: 'Recogida pedida a nuestra agencia (0)' })).toBeInTheDocument()
    await userEvent.selectOptions(sel, 'TECNICO')
    const filas = screen.getAllByRole('row').slice(1)
    expect(filas).toHaveLength(1)
    expect(filas[0]).toHaveAccessibleName('Recepción 13')
    sinHuecos()
  })

  it('sin la migración (ninguna entrada TECNICO): el filtro «Lo trae el técnico» da 0 y no rompe nada', async () => {
    montar(`/movimientos/recibidos${RANGO}&origen=TECNICO`, 'oficina', tablasMovimientos())
    expect(await screen.findByText(/^0 recepciones · 0 equipos/)).toBeInTheDocument()
    expect(screen.getByText('Ninguna recepción cumple los filtros.')).toBeInTheDocument()
    sinHuecos()
  })

  it('el formulario de recibir NO ofrece «Lo trae el técnico» (sin la 180000 el registro fallaría)', async () => {
    const { ORIGENES_ENTRADA, ORIGENES_ENTRADA_LECTURA } = await import('../lib/recogida')
    expect(ORIGENES_ENTRADA.map((o) => o.valor)).toEqual(['CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'RECOGIDA_AGENCIA', 'OTRO'])
    expect(ORIGENES_ENTRADA_LECTURA.map((o) => o.valor)).toEqual(['CLIENTE_EN_PERSONA', 'MENSAJERIA_CLIENTE', 'RECOGIDA_AGENCIA', 'TECNICO', 'OTRO'])
  })

  it('un origen desconocido o vacío se dice «Sin anotar», sin «null»', async () => {
    const t = tablasMovimientos()
    ;(t.eventos[2].datos as Record<string, unknown>).origen_entrada = null
    ;(t.eventos[3].datos as Record<string, unknown>).origen_entrada = 'INVENTADO'
    montar(`/movimientos/recibidos${RANGO}`, 'oficina', t)
    await screen.findByText(/^4 recepciones/)
    expect(screen.getByRole('row', { name: 'Recepción 11' })).toHaveTextContent('Sin anotar')
    expect(screen.getByRole('row', { name: 'Recepción 12' })).toHaveTextContent('Sin anotar')
    sinHuecos()
    // Aparece la opción «Sin anotar» con su recuento y filtra solo esas.
    await userEvent.selectOptions(screen.getByLabelText('Cómo llegó'), 'SIN_ANOTAR')
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(2)
    expect(within(screen.getByLabelText('Cómo llegó')).getByRole('option', { name: 'Sin anotar (2)' })).toBeInTheDocument()
  })
})
