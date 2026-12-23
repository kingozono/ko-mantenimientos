// Tabla fija código postal → provincia → comunidad autónoma (Mapa de Planes SAT, 22/12/2026).
// Los dos primeros dígitos del código postal español son el código INE de la provincia (01 a 52); el código de la
// comunidad es también el del INE, el mismo que usa el contorno de `es-atlas`. Dato público y estable: no depende de
// la base. La provincia sale SIEMPRE del código postal del centro, no del campo «provincia» (texto libre heredado).
// Nombres oficiales (Bizkaia, Gipuzkoa, Araba/Álava…). Repositorio público: aquí no hay ningún dato de clientes.

export type Comunidad = { codigo: string; nombre: string }
export type Provincia = { codigo: string; nombre: string; comunidad: string }

export const COMUNIDADES: readonly Comunidad[] = [
  { codigo: '01', nombre: 'Andalucía' },
  { codigo: '02', nombre: 'Aragón' },
  { codigo: '03', nombre: 'Principado de Asturias' },
  { codigo: '04', nombre: 'Illes Balears' },
  { codigo: '05', nombre: 'Canarias' },
  { codigo: '06', nombre: 'Cantabria' },
  { codigo: '07', nombre: 'Castilla y León' },
  { codigo: '08', nombre: 'Castilla-La Mancha' },
  { codigo: '09', nombre: 'Cataluña' },
  { codigo: '10', nombre: 'Comunitat Valenciana' },
  { codigo: '11', nombre: 'Extremadura' },
  { codigo: '12', nombre: 'Galicia' },
  { codigo: '13', nombre: 'Comunidad de Madrid' },
  { codigo: '14', nombre: 'Región de Murcia' },
  { codigo: '15', nombre: 'Comunidad Foral de Navarra' },
  { codigo: '16', nombre: 'País Vasco' },
  { codigo: '17', nombre: 'La Rioja' },
  { codigo: '18', nombre: 'Ceuta' },
  { codigo: '19', nombre: 'Melilla' },
]

export const PROVINCIAS: readonly Provincia[] = [
  { codigo: '01', nombre: 'Araba/Álava', comunidad: '16' },
  { codigo: '02', nombre: 'Albacete', comunidad: '08' },
  { codigo: '03', nombre: 'Alicante/Alacant', comunidad: '10' },
  { codigo: '04', nombre: 'Almería', comunidad: '01' },
  { codigo: '05', nombre: 'Ávila', comunidad: '07' },
  { codigo: '06', nombre: 'Badajoz', comunidad: '11' },
  { codigo: '07', nombre: 'Illes Balears', comunidad: '04' },
  { codigo: '08', nombre: 'Barcelona', comunidad: '09' },
  { codigo: '09', nombre: 'Burgos', comunidad: '07' },
  { codigo: '10', nombre: 'Cáceres', comunidad: '11' },
  { codigo: '11', nombre: 'Cádiz', comunidad: '01' },
  { codigo: '12', nombre: 'Castellón/Castelló', comunidad: '10' },
  { codigo: '13', nombre: 'Ciudad Real', comunidad: '08' },
  { codigo: '14', nombre: 'Córdoba', comunidad: '01' },
  { codigo: '15', nombre: 'A Coruña', comunidad: '12' },
  { codigo: '16', nombre: 'Cuenca', comunidad: '08' },
  { codigo: '17', nombre: 'Girona', comunidad: '09' },
  { codigo: '18', nombre: 'Granada', comunidad: '01' },
  { codigo: '19', nombre: 'Guadalajara', comunidad: '08' },
  { codigo: '20', nombre: 'Gipuzkoa', comunidad: '16' },
  { codigo: '21', nombre: 'Huelva', comunidad: '01' },
  { codigo: '22', nombre: 'Huesca', comunidad: '02' },
  { codigo: '23', nombre: 'Jaén', comunidad: '01' },
  { codigo: '24', nombre: 'León', comunidad: '07' },
  { codigo: '25', nombre: 'Lleida', comunidad: '09' },
  { codigo: '26', nombre: 'La Rioja', comunidad: '17' },
  { codigo: '27', nombre: 'Lugo', comunidad: '12' },
  { codigo: '28', nombre: 'Madrid', comunidad: '13' },
  { codigo: '29', nombre: 'Málaga', comunidad: '01' },
  { codigo: '30', nombre: 'Murcia', comunidad: '14' },
  { codigo: '31', nombre: 'Navarra', comunidad: '15' },
  { codigo: '32', nombre: 'Ourense', comunidad: '12' },
  { codigo: '33', nombre: 'Asturias', comunidad: '03' },
  { codigo: '34', nombre: 'Palencia', comunidad: '07' },
  { codigo: '35', nombre: 'Las Palmas', comunidad: '05' },
  { codigo: '36', nombre: 'Pontevedra', comunidad: '12' },
  { codigo: '37', nombre: 'Salamanca', comunidad: '07' },
  { codigo: '38', nombre: 'Santa Cruz de Tenerife', comunidad: '05' },
  { codigo: '39', nombre: 'Cantabria', comunidad: '06' },
  { codigo: '40', nombre: 'Segovia', comunidad: '07' },
  { codigo: '41', nombre: 'Sevilla', comunidad: '01' },
  { codigo: '42', nombre: 'Soria', comunidad: '07' },
  { codigo: '43', nombre: 'Tarragona', comunidad: '09' },
  { codigo: '44', nombre: 'Teruel', comunidad: '02' },
  { codigo: '45', nombre: 'Toledo', comunidad: '08' },
  { codigo: '46', nombre: 'Valencia/València', comunidad: '10' },
  { codigo: '47', nombre: 'Valladolid', comunidad: '07' },
  { codigo: '48', nombre: 'Bizkaia', comunidad: '16' },
  { codigo: '49', nombre: 'Zamora', comunidad: '07' },
  { codigo: '50', nombre: 'Zaragoza', comunidad: '02' },
  { codigo: '51', nombre: 'Ceuta', comunidad: '18' },
  { codigo: '52', nombre: 'Melilla', comunidad: '19' },
]

const PROVINCIA = new Map(PROVINCIAS.map((p) => [p.codigo, p]))
const COMUNIDAD = new Map(COMUNIDADES.map((c) => [c.codigo, c]))

/**
 * Código de provincia (01–52) a partir del código postal, o null si no es un código postal español válido.
 * Admite espacios y puntos («48 001», «48.001») y el código de 4 cifras que deja una hoja de cálculo al quitar el
 * cero de delante («1001» = 01001). Nada más: un texto que no son 4 o 5 cifras no se adivina.
 */
export function provinciaDeCp(cp: string | null | undefined): string | null {
  if (cp == null) return null
  const limpio = String(cp).replace(/[\s.]/g, '')
  if (!/^\d{4,5}$/.test(limpio)) return null
  const cinco = limpio.padStart(5, '0')
  const codigo = cinco.slice(0, 2)
  return PROVINCIA.has(codigo) ? codigo : null
}

export const provincia = (codigo: string): Provincia | undefined => PROVINCIA.get(codigo)
export const comunidad = (codigo: string): Comunidad | undefined => COMUNIDAD.get(codigo)
export const nombreProvincia = (codigo: string): string => PROVINCIA.get(codigo)?.nombre ?? codigo
export const nombreComunidad = (codigo: string): string => COMUNIDAD.get(codigo)?.nombre ?? codigo

/** Comunidad autónoma (código INE) de una provincia, o null si el código no es de una provincia. */
export const comunidadDeProvincia = (codigo: string): string | null => PROVINCIA.get(codigo)?.comunidad ?? null

/** Comunidad autónoma a partir del código postal (CP → provincia → comunidad). */
export const comunidadDeCp = (cp: string | null | undefined): string | null => {
  const p = provinciaDeCp(cp)
  return p ? comunidadDeProvincia(p) : null
}

/** Provincias de una comunidad, en orden de código. */
export const provinciasDeComunidad = (codigo: string): string[] =>
  PROVINCIAS.filter((p) => p.comunidad === codigo).map((p) => p.codigo)
