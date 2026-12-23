// Avisar y confirmar visitas (administración, 23/12/2026), en pantalla y con datos ficticios. Lo que no puede fallar: abrir
// WhatsApp o el correo NO anota nada; avisar no confirma; y sin la migración la pantalla sirve igual.
import { beforeAll, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { clienteFalso } from '../pruebas/clienteFalso'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { T1, tablasLlamadas } from '../pruebas/llamadasFicticias'
import { hoyEnEspana, sumarDias } from '../lib/fechas'

const configOk = { ok: true as const, url: 'https://ejemplo.supabase.co', clave: 'sb_publishable_ficticia' }
const MOVIL = '6' + '0'.repeat(8)
const hoy = hoyEnEspana(), dia = sumarDias(hoy, 2)
type Fila = Record<string, unknown>
const ultimo = (o: Fila = {}) => ({ id: 1, parada_id: 11, medio: 'WHATSAPP', tipo: 'VISITA', destinatario: `34${MOVIL}`, fecha: dia, hora: '09:00',
  autor: 'Oficina ficticia', avisado_en: '2026-12-01T09:12:00Z', ...o })

/** Tres visitas dentro de dos días: 11 con móvil y correo, 12 solo con fijo, 13 sin nada. */
function tablas() {
  const t = tablasLlamadas() as unknown as Record<string, Fila[]>
  t.salidas[0].fecha = dia; t.salidas[1].fecha = sumarDias(hoy, 20); t.salidas[2].fecha = dia
  const centro = (i: number) => (t.paradas[i].planes as { centros: Fila }).centros
  Object.assign(centro(0), { telefono_movil: MOVIL, email: 'centro@example.com' })
  t.centros = [1, 2, 3].map((id) => ({ id, telefono_movil: null, email: null }))
  t.v_avisos_visita = []
  t.correcciones_centro = []
  return t
}
function montar(t = tablas(), { rol = 'oficina', sin = false, ruta = '/llamadas', rpc }: { rol?: string; sin?: boolean; ruta?: string; rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }> } = {}) {
  const f = clienteFalso({ sesionInicial: true, tablas: t, perfil: { nombre: 'Persona ficticia', rol, activo: true }, rpc })
  if (sin) {
    const from = f.cliente.from.bind(f.cliente)
    ;(f.cliente as unknown as { from: unknown }).from = (x: string) => x === 'v_avisos_visita'
      ? consultaFalsa([], { code: 'PGRST205', message: "Could not find the table 'public.v_avisos_visita' in the schema cache" }, 404) : from(x)
  }
  render(<MemoryRouter initialEntries={[ruta]}><App config={configOk} cliente={f.cliente} /></MemoryRouter>)
  return f
}
const visita = (plan: string) => screen.findByRole('listitem', { name: `Parada ${plan}` })
const avisos = (f: ReturnType<typeof clienteFalso>) => f.rpc.mock.calls.filter(([fn]) => fn === 'fn_visita_avisar').map(([, a]) => a)
const filtro = (n: RegExp) => within(screen.getByRole('group', { name: 'Filtrar por situación' })).getByRole('button', { name: n })

// jsdom no abre enlaces: se corta la navegación, como si se abriera otra pestaña.
beforeAll(() => document.addEventListener('click', (e) => { if ((e.target as Element).closest?.('a[target=_blank],a[href^="mailto:"],a[href^="tel:"]')) e.preventDefault() }))

describe('Avisar y confirmar visitas', () => {
  it('por WhatsApp: el enlace lleva el mensaje; abrir no anota nada; con «Sí» se anota una vez y no se confirma', async () => {
    const t = tablas()
    const f = montar(t)
    const li = await visita('9001-01-01')
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    const caja = within(li).getByLabelText(/^Mensaje/)
    expect((caja as HTMLTextAreaElement).value).toContain('sobre las 9:00, pasará nuestro técnico por Centro ficticio 01 para recoger los equipos')
    fireEvent.change(caja, { target: { value: 'Mañana, ¿sí?\nGracias' } })
    const enlace = within(li).getByRole('link', { name: 'Abrir WhatsApp' })
    expect(enlace).toHaveAttribute('href', `https://wa.me/34${MOVIL}?text=Ma%C3%B1ana%2C%20%C2%BFs%C3%AD%3F%0AGracias`)
    expect(enlace).toHaveAttribute('target', '_blank')
    expect(within(li).queryByRole('button', { name: 'Sí, anotar el aviso' })).toBeNull()
    await userEvent.click(enlace)
    expect(within(li).getByText('¿Lo has enviado?')).toBeInTheDocument()
    expect(avisos(f)).toHaveLength(0)
    await userEvent.click(within(li).getByRole('button', { name: 'No' }))
    expect(avisos(f)).toHaveLength(0)
    await userEvent.click(within(li).getByRole('link', { name: 'Abrir WhatsApp' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Sí, anotar el aviso' }))
    expect(await screen.findByText('Aviso anotado.')).toBeInTheDocument()
    expect(avisos(f)).toEqual([expect.objectContaining({ p_parada_id: 11, p_medio: 'WHATSAPP', p_tipo: 'VISITA', p_destinatario: `34${MOVIL}`,
      p_fecha: dia, p_hora: '09:00', p_confirma: false })])
    expect(JSON.stringify(avisos(f))).not.toContain('Gracias')        // el texto del mensaje no se guarda
    expect(t.paradas[0].confirmacion).toBe('PENDIENTE')
  })

  it('por correo: Gmail y el programa de correo, con el remitente recordado; abrir no anota', async () => {
    const f = montar()
    const li = await visita('9001-01-01')
    await userEvent.click(within(li).getByRole('button', { name: 'Correo' }))
    expect(li).toHaveTextContent('Envíalo desde el buzón de soporte: elígelo en «De» antes de enviar.')
    expect((within(li).getByLabelText('Asunto') as HTMLInputElement).value).toMatch(/^Visita de King-Ozono: /)
    const gmail = new URL(within(li).getByRole('link', { name: 'Abrir en Gmail' }).getAttribute('href')!)
    expect(gmail.searchParams.get('to')).toBe('centro@example.com')
    expect(gmail.searchParams.get('body')).toContain('Hola:\n\nLe escribimos de King-Ozono.')
    const mailto = within(li).getByRole('link', { name: 'Abrir el programa de correo' })
    expect(mailto.getAttribute('href')).toMatch(/^mailto:centro@example\.com\?subject=Visita%20de%20King-Ozono/)
    await userEvent.click(mailto)
    expect(avisos(f)).toHaveLength(0)
    await userEvent.click(within(li).getByRole('button', { name: 'Sí, anotar el aviso' }))
    await waitFor(() => expect(avisos(f)).toEqual([expect.objectContaining({ p_medio: 'CORREO', p_destinatario: 'centro@example.com' })]))
  })

  it('llamar: contesta y confirma lo deja avisado y confirmado de una vez; no contesta, sin respuesta y sin aviso', async () => {
    const t = tablas()
    const f = montar(t)
    let li = await visita('9001-01-01')
    await userEvent.click(within(li).getByRole('button', { name: 'Llamar' }))
    const panel = within(li).getByRole('region', { name: 'Llamar' })
    expect(within(panel).getByRole('link', { name: MOVIL })).toHaveAttribute('href', `tel:${MOVIL}`)
    await userEvent.click(within(panel).getByRole('radio', { name: 'He llamado al teléfono' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Contesta y confirma' }))
    expect(await screen.findByText('Visita avisada y confirmada.')).toBeInTheDocument()
    expect(avisos(f)).toEqual([expect.objectContaining({ p_medio: 'TELEFONO', p_confirma: true, p_destinatario: '000 000 001' })])
    li = await visita('9001-02-01')
    await userEvent.click(within(li).getByRole('button', { name: 'Llamar' }))
    await userEvent.click(within(li).getByRole('button', { name: 'No contesta' }))
    await waitFor(() => expect(t.paradas[1].confirmacion).toBe('SIN_RESPUESTA'))
    expect(avisos(f)).toHaveLength(1)
  })

  it('contesta y aplaza: reprograma la visita y anota el aviso de la nueva fecha en la visita nueva', async () => {
    const t = tablas()
    const f = montar(t)
    const li = await visita('9001-01-01')
    await userEvent.click(within(li).getByRole('button', { name: 'Llamar' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Contesta y aplaza' }))
    await userEvent.click(within(li).getByRole('radio', { name: 'El cliente pide posponer' }))
    fireEvent.change(within(li).getByLabelText('Nueva fecha'), { target: { value: sumarDias(hoy, 20) } })
    await userEvent.click(within(li).getByRole('button', { name: 'Guardar aplazamiento' }))
    expect(await screen.findByText(/La nueva fecha queda avisada por teléfono/)).toBeInTheDocument()
    const nueva = t.paradas.find((p) => p.parada_origen_id === 11)!
    expect(avisos(f)).toEqual([expect.objectContaining({ p_parada_id: nueva.id, p_fecha: sumarDias(hoy, 20), p_hora: '09:00', p_confirma: false })])
    expect(nueva.confirmacion).toBe('PENDIENTE')
  })

  it('un fijo no vale para WhatsApp: administración añade el móvil al centro', async () => {
    const f = montar(tablas(), { rol: 'administracion' })
    const li = await visita('9001-02-01')
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    expect(li).toHaveTextContent('no es un móvil')
    expect(within(li).queryByRole('link', { name: 'Abrir WhatsApp' })).toBeNull()
    await userEvent.click(within(li).getByRole('button', { name: 'Añadir móvil' }))
    await userEvent.type(within(li).getByLabelText('Móvil del centro'), '9' + '4'.repeat(8))
    await userEvent.click(within(li).getByRole('button', { name: 'Guardar en el centro' }))
    expect(within(li).getByRole('alert')).toHaveTextContent('Escribe un móvil')
    await userEvent.clear(within(li).getByLabelText('Móvil del centro'))
    await userEvent.type(within(li).getByLabelText('Móvil del centro'), MOVIL)
    await userEvent.click(within(li).getByRole('button', { name: 'Guardar en el centro' }))
    await waitFor(() => expect(f.rpc).toHaveBeenCalledWith('fn_dato_editar', expect.objectContaining({ p_tabla: 'centros', p_registro: '2',
      p_cambios: { telefono_movil: MOVIL }, p_antes: { telefono_movil: null } })))
  })

  it('la oficina no puede cambiar el centro: se dice y se deja pedido a administración', async () => {
    const f = montar()
    const li = await visita('9001-03-01')
    await userEvent.click(within(li).getByRole('button', { name: 'Correo' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Añadir correo' }))
    expect(li).toHaveTextContent('Los datos de los centros solo los cambia administración')
    await userEvent.type(within(li).getByLabelText('Correo del centro'), 'nuevo@example.com')
    await userEvent.click(within(li).getByRole('button', { name: 'Pedirlo a administración' }))
    expect(await within(li).findByText(/Pedido a administración/)).toBeInTheDocument()
    const fns = f.rpc.mock.calls.map(([fn]) => fn)
    expect(fns).toContain('fn_correccion_proponer')
    expect(fns).not.toContain('fn_dato_editar')
  })

  it('si la fecha cambia después de avisar: «Hay que avisar del cambio», cuenta como sin avisar y el mensaje es el del cambio', async () => {
    const t = tablas()
    t.paradas[0].confirmacion = 'CONFIRMADA'
    t.v_avisos_visita = [{ parada_id: 11, estado: 'CAMBIO', cambio: 'FECHA', avisos: [ultimo({ fecha: '2026-12-01', hora: '11:30' })] }]
    const f = montar(t)
    const li = await visita('9001-01-01')
    expect(within(li).getByText('Hay que avisar del cambio')).toBeInTheDocument()
    expect(li).toHaveTextContent('Al cliente se le dijo el martes 01/12, sobre las 11:30.')
    expect(li).toHaveTextContent('comprueba que le vale la nueva fecha')
    expect(filtro(/^Sin avisar/)).toHaveTextContent('3')
    expect(filtro(/^Confirmadas/)).toHaveTextContent('0')
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    expect((within(li).getByLabelText(/^Mensaje/) as HTMLTextAreaElement).value).toContain('La visita que le anunciamos para el martes 01/12, sobre las 11:30, cambia.')
    await userEvent.click(within(li).getByRole('link', { name: 'Abrir WhatsApp' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Sí, anotar el aviso' }))
    await waitFor(() => expect(avisos(f)).toEqual([expect.objectContaining({ p_tipo: 'CAMBIO', p_fecha: dia })]))
  })

  it('canceladas y resueltas no salen, salvo la cancelada que ya se había avisado', async () => {
    const t = tablas()
    t.paradas[0].cancelada_en = '2026-12-20T10:00:00Z'
    t.paradas[1].cancelada_en = '2026-12-20T10:00:00Z'
    t.paradas[2].resuelta_como = 'HECHA'
    t.v_avisos_visita = [{ parada_id: 11, estado: 'CAMBIO', cambio: 'CANCELADA', avisos: [ultimo()] }]
    montar(t)
    const li = await visita('9001-01-01')
    expect(within(screen.getByRole('region', { name: 'Canceladas por avisar' })).getAllByRole('listitem', { name: /^Parada/ })).toEqual([li])
    expect(screen.getAllByRole('listitem', { name: /^Parada/ })).toHaveLength(1)
    expect(filtro(/^Sin avisar/)).toHaveTextContent('0')
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    expect((within(li).getByLabelText(/^Mensaje/) as HTMLTextAreaElement).value).toContain('no se hará')
    expect(within(li).queryByRole('button', { name: 'Confirmada' })).toBeNull()
  })

  it('recuentos y filtro: cada visita en un solo grupo', async () => {
    const t = tablas()
    t.paradas[1].confirmacion = 'CONFIRMADA'
    t.v_avisos_visita = [{ parada_id: 11, estado: 'AVISADA', cambio: null, avisos: [ultimo({ id: 2, medio: 'CORREO', destinatario: 'centro@example.com' }), ultimo()] }]
    montar(t)
    const li = await visita('9001-01-01')
    expect(within(li).getByText('Avisada por correo')).toBeInTheDocument()
    expect(within(li).getByText('Por confirmar')).toBeInTheDocument()
    expect(within(li).getByText('Ver los 2 avisos')).toBeInTheDocument()
    for (const [n, c] of [[/^Sin avisar/, '1'], [/^Avisadas sin respuesta/, '1'], [/^Confirmadas/, '1'], [/^Sin respuesta/, '0'], [/^Aplazadas/, '0']] as const) expect(filtro(n)).toHaveTextContent(c)
    await userEvent.click(filtro(/^Avisadas sin respuesta/))
    expect(screen.getAllByRole('listitem', { name: /^Parada/ })).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    expect(screen.getAllByRole('listitem', { name: /^Parada/ })).toHaveLength(3)
  })

  it('sin la migración: se llama, se abren WhatsApp y el correo y se confirma; se dice que el aviso no queda anotado', async () => {
    const t = tablas()
    const f = montar(t, { sin: true })
    const li = await visita('9001-01-01')
    expect(screen.getAllByText(/El aviso no queda anotado todavía/).length).toBeGreaterThan(0)
    expect(within(li).queryByText('Sin avisar')).toBeNull()
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    await userEvent.click(within(li).getByRole('link', { name: 'Abrir WhatsApp' }))
    expect(within(li).queryByText('¿Lo has enviado?')).toBeNull()
    await userEvent.click(within(li).getByRole('button', { name: 'Llamar' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Contesta y confirma' }))
    await waitFor(() => expect(t.paradas[0].confirmacion).toBe('CONFIRMADA'))
    expect(avisos(f)).toHaveLength(0)
  })

  it('si no se sabe si se guardó, el reintento lleva la misma clave', async () => {
    let n = 0
    const f = montar(tablas(), { rpc: async (fn) => fn === 'fn_visita_avisar' && ++n === 1
      ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : { data: 1, error: null, status: 200 } })
    const li = await visita('9001-01-01')
    await userEvent.click(within(li).getByRole('button', { name: 'WhatsApp' }))
    await userEvent.click(within(li).getByRole('link', { name: 'Abrir WhatsApp' }))
    await userEvent.click(within(li).getByRole('button', { name: 'Sí, anotar el aviso' }))
    expect(await within(li).findByRole('alert')).toHaveTextContent('Sin conexión')
    await userEvent.click(within(li).getByRole('button', { name: 'Sí, anotar el aviso' }))
    await waitFor(() => expect(avisos(f)).toHaveLength(2))
    const [a, b] = avisos(f)
    expect(a.p_clave).toBe(b.p_clave)
  })
})

describe('El mismo «Avisar» en la salida, su ruta y el trabajo', () => {
  const base = () => {
    const t = tablas()
    t.trabajos = [{ id: 7, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id: T1, abierto_en: `${hoy}T08:00:00Z`, cerrado_en: null, notas: null }]
    t.paradas[1].planes = { centros: { id: 2, nombre: 'Centro ficticio 02', telefono: null, telefono_movil: MOVIL, contacto: null, clientes: { nombre: 'Cliente ficticio 9001' } } }
    return t
  }
  const avisar = async (dentro: HTMLElement) => {
    await userEvent.click(await within(dentro).findByRole('button', { name: 'Avisar' }))
    await userEvent.click(within(dentro).getByRole('button', { name: 'WhatsApp' }))
    await userEvent.click(within(dentro).getByRole('link', { name: 'Abrir WhatsApp' }))
    await userEvent.click(within(dentro).getByRole('button', { name: 'Sí, anotar el aviso' }))
  }
  it('en la salida; con cambios sin guardar no se puede avisar', async () => {
    const f = montar(base(), { ruta: '/salidas/1' })
    const li = await screen.findByRole('listitem', { name: 'Parada 2' })
    await avisar(li)
    await waitFor(() => expect(avisos(f)).toEqual([expect.objectContaining({ p_parada_id: 12, p_medio: 'WHATSAPP' })]))
    fireEvent.change(within(li).getByLabelText('Hora'), { target: { value: '15:00' } })
    expect(await within(li).findByText(/Guarda la salida antes de avisar/)).toBeInTheDocument()
    expect(within(li).queryByRole('link', { name: 'Abrir WhatsApp' })).toBeNull()
  })
  it('en la ruta de la salida', async () => {
    const f = montar(base(), { ruta: '/salidas/1/ruta' })
    await avisar(await screen.findByRole('listitem', { name: 'Visita 9001-02-01' }))
    await waitFor(() => expect(avisos(f)).toHaveLength(1))
  })
  it('en la ficha del trabajo', async () => {
    const f = montar(base(), { ruta: '/trabajos/7' })
    await avisar(await screen.findByRole('listitem', { name: 'Visita 9001-02-01' }))
    await waitFor(() => expect(avisos(f)).toEqual([expect.objectContaining({ p_parada_id: 12 })]))
  })
})
