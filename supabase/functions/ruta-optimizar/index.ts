// KO-MTO · Encargo #47 · Función del servidor: ordena las paradas de una ruta con Google.
// · Solo oficina y administración (con su sesión). La clave de Google vive en el panel de secretos
//   de Supabase (GOOGLE_ROUTES_API_KEY), nunca en el código ni en el navegador.
// · A Google solo van direcciones (reglas en app/src/lib/rutaGoogle.ts, probadas con vitest).
// · Cuota mensual en la base de datos (fn_ruta_cuota_consumir, tope 4.900): al llegar al tope, no se llama
//   a Google. Ordenar paradas es «Compute Routes Pro»: 5.000 consultas gratis al mes.
// · El contador lo sube solo el servidor (service_role) tras comprobar el rol: ninguna sesión consume cuota.
// · Sin Google (sin clave, sin cuota o con error) se devuelve origen 'SIN_GOOGLE', el orden manual y
//   enlaces a Maps: nunca se presenta como resultado de Google.
// · enlaces_maps: tramos consecutivos de 3 paradas intermedias como máximo (límite de Maps en el móvil).
// · Antes de ordenar, cada dirección con código postal se busca en Google (Geocoding API) obligando a ese
//   código postal y a España, y a Routes va el punto encontrado: una calle con el mismo nombre en otra
//   población no se confunde. Lo que Google no sitúa en su código postal vuelve como aviso. Si la
//   búsqueda falla o la clave no la permite, se sigue como antes (texto) y se dice en `nota`.
// Repositorio público: sin datos ni claves.
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  type AvisoDireccion, CAMPOS_GOOGLE, codigoPostalDe, cuerpoGoogle, enlacesMaps, ordenDesdeGoogle,
  parametrosGeocodificar, type Punto, type Puntos, puntoDesdeGeocodificacion, validarPeticion,
} from '../../../app/src/lib/rutaGoogle.ts'

/** Busca cada dirección con su código postal. Nunca falla: lo que no se puede comprobar va como texto. */
async function comprobarDirecciones(direcciones: Array<[string, string]>, clave: string):
  Promise<{ puntos: Puntos; avisos: AvisoDireccion[]; nota: string | null }> {
  const puntos: Puntos = new Map()
  const avisos: AvisoDireccion[] = []
  let nota: string | null = null
  await Promise.all(direcciones.map(async ([id, direccion]) => {
    const q = parametrosGeocodificar(direccion)
    const cp = codigoPostalDe(direccion)
    if (!q || !cp) return
    q.set('key', clave)
    let cuerpo: unknown
    try {
      const r = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${q.toString()}`, { signal: AbortSignal.timeout(8000) })
      cuerpo = await r.json()
    } catch {
      nota = 'No se han podido comprobar las direcciones con su código postal: Google ha usado el texto'
      return
    }
    const estado = (cuerpo as { status?: string } | null)?.status
    if (estado === 'REQUEST_DENIED' || estado === 'OVER_QUERY_LIMIT' || estado === 'OVER_DAILY_LIMIT' || estado === 'UNKNOWN_ERROR') {
      nota = `Google no permite comprobar las direcciones (${estado}): ha usado el texto, sin forzar el código postal`
      return
    }
    const { punto, aviso } = puntoDesdeGeocodificacion(cuerpo, cp)
    if (punto) puntos.set(id, punto as Punto)
    if (aviso) avisos.push({ id, motivo: aviso })
  }))
  return { puntos, avisos, nota }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(status: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Solo POST' })

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: rol } = await sb.rpc('fn_mi_rol')
  if (rol !== 'oficina' && rol !== 'administracion') return json(403, { error: 'Solo oficina y administración piden rutas' })

  const v = validarPeticion(await req.json().catch(() => null))
  if (!v.ok) return json(400, { error: v.error })
  const p = v.peticion

  const sinGoogle = (motivo: string) =>
    json(200, { origen: 'SIN_GOOGLE', motivo, orden: p.paradas.map((x) => x.id), enlaces_maps: enlacesMaps(p) })

  const clave = Deno.env.get('GOOGLE_ROUTES_API_KEY')
  if (!clave) return sinGoogle('No hay clave de Google configurada: orden manual')

  // El contador solo lo sube el servidor (service_role), ya comprobado el rol: ninguna sesión consume cuota.
  const servidor = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data: permitido, error: errCuota } = await servidor.rpc('fn_ruta_cuota_consumir')
  if (errCuota || permitido !== true) return sinGoogle('Cuota mensual de Google agotada: orden manual')

  const { puntos, avisos, nota } = await comprobarDirecciones([
    ['origen', p.origen],
    ...(p.destino ? [['destino', p.destino] as [string, string]] : []),
    ...p.paradas.map((x) => [x.id, x.direccion] as [string, string]),
  ], clave)

  let respuesta: Response
  try {
    respuesta = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': clave, 'X-Goog-FieldMask': CAMPOS_GOOGLE },
      body: JSON.stringify(cuerpoGoogle(p, puntos)),
    })
  } catch {
    return sinGoogle('No se pudo contactar con Google: orden manual')
  }
  if (!respuesta.ok) return sinGoogle(`Google respondió ${respuesta.status}: orden manual`)

  const ruta = ordenDesdeGoogle(p, await respuesta.json().catch(() => null))
  if (!ruta) return sinGoogle('Respuesta de Google no válida: orden manual')
  return json(200, { origen: 'GOOGLE', ...ruta, enlaces_maps: enlacesMaps(p, ruta.orden, puntos), avisos, nota })
})
