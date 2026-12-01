// KO-MTO · Encargo #47 · Rutas con Google: reglas puras (sin red ni claves).
// Las usa la función del servidor `ruta-optimizar` (supabase/functions) y se prueban aquí con vitest.
// Reglas (docs/DECISIONES.md, #47):
//   · A Google solo van direcciones: nunca teléfonos, e-mails, NIF ni observaciones.
//   · Una ruta sin Google (sin clave, sin cuota o con error) nunca se presenta como resultado de Google:
//     se devuelve el orden manual y un enlace a Maps.
// Repositorio público: sin datos.

export interface ParadaRuta {
  id: string
  direccion: string
}

export interface PeticionRuta {
  origen: string
  destino?: string
  paradas: ParadaRuta[]
}

export interface RutaOptimizada {
  orden: string[]
  duracion_segundos: number | null
  distancia_metros: number | null
}

/** Máximo de paradas que Google ordena en una petición (puntos intermedios). */
export const MAX_PARADAS = 25

const EMAIL = /[^\s@]+@[^\s@]+/
// Nueve o más cifras seguidas, con espacios, puntos o guiones entre ellas: un teléfono
const TELEFONO = /(?:\+?\d[\s.-]?){9,}/
// DNI/NIE/CIF: 8 cifras y letra, o letra + 7 cifras + letra/cifra
const NIF = /\b(?:\d{8}[A-Za-z]|[A-Za-z]\d{7}[A-Za-z0-9])\b/

/** Motivo por el que un texto no puede ir a Google como dirección, o null si puede. */
export function motivoDireccionNoValida(direccion: unknown): string | null {
  if (typeof direccion !== 'string') return 'La dirección tiene que ser un texto'
  const d = direccion.trim()
  if (d.length < 5) return 'La dirección está vacía o es demasiado corta'
  if (d.length > 200) return 'La dirección es demasiado larga'
  if (EMAIL.test(d)) return 'La dirección lleva un e-mail'
  if (NIF.test(d)) return 'La dirección lleva un NIF'
  if (TELEFONO.test(d)) return 'La dirección lleva un teléfono'
  return null
}

function soloClaves(obj: Record<string, unknown>, permitidas: string[]): string | null {
  const sobran = Object.keys(obj).filter((k) => !permitidas.includes(k))
  return sobran.length ? sobran.join(', ') : null
}

/** Comprueba la petición de la pantalla: solo direcciones e identificadores de parada. */
export function validarPeticion(
  cuerpo: unknown,
): { ok: true; peticion: PeticionRuta } | { ok: false; error: string } {
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return { ok: false, error: 'Petición no válida' }
  const c = cuerpo as Record<string, unknown>
  const sobran = soloClaves(c, ['origen', 'destino', 'paradas'])
  if (sobran) return { ok: false, error: `Solo se envían direcciones: sobran ${sobran}` }

  const mOrigen = motivoDireccionNoValida(c.origen)
  if (mOrigen) return { ok: false, error: `Origen: ${mOrigen}` }
  if (c.destino !== undefined && c.destino !== null) {
    const mDestino = motivoDireccionNoValida(c.destino)
    if (mDestino) return { ok: false, error: `Destino: ${mDestino}` }
  }
  if (!Array.isArray(c.paradas) || c.paradas.length === 0) return { ok: false, error: 'No hay paradas' }
  if (c.paradas.length > MAX_PARADAS) return { ok: false, error: `Como mucho ${MAX_PARADAS} paradas por ruta` }

  const paradas: ParadaRuta[] = []
  const ids = new Set<string>()
  for (const [i, p] of c.paradas.entries()) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: `Parada ${i + 1}: no válida` }
    const pp = p as Record<string, unknown>
    const sobranP = soloClaves(pp, ['id', 'direccion'])
    if (sobranP) return { ok: false, error: `Parada ${i + 1}: solo se envían id y dirección (sobran ${sobranP})` }
    if (typeof pp.id !== 'string' || !pp.id.trim()) return { ok: false, error: `Parada ${i + 1}: falta el identificador` }
    if (ids.has(pp.id)) return { ok: false, error: `Parada ${i + 1}: identificador repetido` }
    const m = motivoDireccionNoValida(pp.direccion)
    if (m) return { ok: false, error: `Parada ${i + 1}: ${m}` }
    ids.add(pp.id)
    paradas.push({ id: pp.id, direccion: (pp.direccion as string).trim() })
  }
  return {
    ok: true,
    peticion: {
      origen: (c.origen as string).trim(),
      destino: typeof c.destino === 'string' ? c.destino.trim() : undefined,
      paradas,
    },
  }
}

/** Cuerpo de la petición a la Routes API de Google (computeRoutes): solo direcciones. */
export function cuerpoGoogle(p: PeticionRuta) {
  return {
    origin: { address: p.origen },
    destination: { address: p.destino ?? p.origen },
    intermediates: p.paradas.map((x) => ({ address: x.direccion })),
    travelMode: 'DRIVE',
    optimizeWaypointOrder: true,
    languageCode: 'es',
    regionCode: 'ES',
  }
}

/** Campos que se piden a Google (cabecera X-Goog-FieldMask). */
export const CAMPOS_GOOGLE = 'routes.optimizedIntermediateWaypointIndex,routes.duration,routes.distanceMeters'

/** Orden de las paradas según la respuesta de Google, o null si la respuesta no sirve. */
export function ordenDesdeGoogle(p: PeticionRuta, respuesta: unknown): RutaOptimizada | null {
  const ruta = (respuesta as { routes?: Array<Record<string, unknown>> } | null)?.routes?.[0]
  if (!ruta) return null
  let indices = ruta.optimizedIntermediateWaypointIndex as unknown
  // Con una sola parada Google puede no devolver el orden: es esa parada.
  if (indices === undefined && p.paradas.length === 1) indices = [0]
  if (!Array.isArray(indices) || indices.length !== p.paradas.length) return null
  const vistos = new Set<number>()
  for (const i of indices) {
    if (!Number.isInteger(i) || i < 0 || i >= p.paradas.length || vistos.has(i)) return null
    vistos.add(i)
  }
  const dur = typeof ruta.duration === 'string' ? Number.parseInt(ruta.duration, 10) : NaN
  const dist = typeof ruta.distanceMeters === 'number' ? ruta.distanceMeters : NaN
  return {
    orden: (indices as number[]).map((i) => p.paradas[i].id),
    duracion_segundos: Number.isFinite(dur) ? dur : null,
    distancia_metros: Number.isFinite(dist) ? dist : null,
  }
}

/** Puntos intermedios que Google Maps admite en un enlace abierto en el móvil. */
export const MAX_INTERMEDIOS_ENLACE = 3

/**
 * Enlaces de Google Maps para seguir la ruta en el orden dado (URL pública: sin API ni clave).
 * En el móvil Google Maps solo admite 3 puntos intermedios por enlace, así que el recorrido
 * se parte en tramos consecutivos: cada tramo empieza donde acabó el anterior y no se salta
 * ninguna parada. `orden` son los id de las paradas; sin él, el orden de la petición.
 */
export function enlacesMaps(p: PeticionRuta, orden?: string[]): string[] {
  const porId = new Map(p.paradas.map((x) => [x.id, x.direccion]))
  const paradas = orden ? orden.map((id) => porId.get(id)!).filter((d) => d !== undefined) : p.paradas.map((x) => x.direccion)
  const puntos = [p.origen, ...paradas, p.destino ?? p.origen]
  const porTramo = MAX_INTERMEDIOS_ENLACE + 1 // saltos de un enlace: origen → 3 intermedios → destino
  const enlaces: string[] = []
  for (let i = 0; i < puntos.length - 1; i += porTramo) {
    const tramo = puntos.slice(i, i + porTramo + 1)
    const q = new URLSearchParams({ api: '1', origin: tramo[0], destination: tramo[tramo.length - 1], travelmode: 'driving' })
    const intermedios = tramo.slice(1, -1)
    if (intermedios.length) q.set('waypoints', intermedios.join('|'))
    enlaces.push(`https://www.google.com/maps/dir/?${q.toString()}`)
  }
  return enlaces
}
