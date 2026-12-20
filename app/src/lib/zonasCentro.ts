// Zona del centro a partir del código postal (#518): la lista de zonas que se le ofrece a quien
// edita un centro depende del CP que tenga escrito en ese momento.
//
// Por qué: la zona manda en las rutas, y hasta ahora era un campo de texto libre con un patrón de
// formato. Así se colaron 6 centros en zonas de provincia o de comarca, que no son puntos de
// reparto, y que por eso no agrupan salidas.
//
// La regla vive aquí, no en la pantalla, para que se herede cuando se rehagan las pantallas de
// datos. No cambia nada en la base de datos: solo filtra lo que ya está en `zonas`.
import type { Campo, Fila } from './datosMaestros'

export type OpcionZona = { codigo: string; nombre: string }

/**
 * De dónde ha salido la lista, para rotularla:
 *  · `cp`         las zonas que declaran ese código postal
 *  · `provincia`  ninguna lo declara: las de reparto de esa provincia
 *  · `sin_zonas`  la provincia no tiene zonas de reparto creadas todavía
 *  · `todas`      no hay código postal escrito (o no son 5 cifras): todas las de reparto
 */
export type MotivoZonas = 'cp' | 'provincia' | 'sin_zonas' | 'todas'

export type ZonasDisponibles = { opciones: OpcionZona[]; motivo: MotivoZonas; provincia: string | null }

/** Las zonas de reparto son las de tercer nivel (NN.NN.NN): las únicas que agrupan salidas. */
const ES_REPARTO = (f: Fila) => Number(f.nivel ?? String(f.codigo ?? '').split('.').length) === 3

const porCodigo = (a: OpcionZona, b: OpcionZona) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })

const opcion = (f: Fila): OpcionZona => ({ codigo: String(f.codigo ?? ''), nombre: String(f.nombre ?? '') })

/**
 * Zonas que se le ofrecen a un centro con este código postal.
 *
 * Primero las que declaran el CP exacto; si ninguna lo declara, las de reparto de la provincia (los
 * dos primeros dígitos del CP). Las zonas de baja no se ofrecen nunca.
 */
export function zonasParaCodigoPostal(codigoPostal: string, filas: Fila[]): ZonasDisponibles {
  const reparto = filas.filter((f) => ES_REPARTO(f) && f.activo !== false)
  const cp = codigoPostal.trim()
  if (!/^\d{5}$/.test(cp)) return { opciones: reparto.map(opcion).sort(porCodigo), motivo: 'todas', provincia: null }

  const provincia = cp.slice(0, 2)
  const porCp = reparto.filter((f) => (Array.isArray(f.codigos_postales) ? f.codigos_postales.map(String) : []).includes(cp))
  if (porCp.length) return { opciones: porCp.map(opcion).sort(porCodigo), motivo: 'cp', provincia }

  const deLaProvincia = reparto.filter((f) => String(f.codigo ?? '').slice(0, 2) === provincia)
  return {
    opciones: deLaProvincia.map(opcion).sort(porCodigo),
    motivo: deLaProvincia.length ? 'provincia' : 'sin_zonas',
    provincia,
  }
}

/**
 * La lista que se pinta, con el valor que ya tiene el centro siempre dentro aunque no cumpla la
 * regla: si no, al abrir uno de los centros que están en una zona de provincia o de comarca el
 * desplegable perdería su zona y la borraría al guardar sin que nadie lo pidiera.
 */
export function conElValorActual(d: ZonasDisponibles, actual: string): OpcionZona[] {
  const v = actual.trim()
  if (!v || d.opciones.some((o) => o.codigo === v)) return d.opciones
  return [{ codigo: v, nombre: 'la que tiene ahora' }, ...d.opciones]
}

/** Qué se lee debajo del desplegable. `provincia` es el nombre que tiene el centro, si lo tiene. */
export function textoAyudaZonas(d: ZonasDisponibles, provincia = ''): string {
  const donde = provincia.trim() || d.provincia || ''
  if (d.motivo === 'todas') return 'Escribe el código postal y se filtran las zonas de reparto que le corresponden.'
  if (d.motivo === 'sin_zonas') return `No hay zonas de reparto para ${donde}: créalas en Datos → Zonas.`
  if (d.motivo === 'provincia') return `Ninguna zona declara este código postal: salen las de reparto de ${donde}.`
  return 'Zonas de reparto que declaran este código postal.'
}

/**
 * El campo «Zona» de un centro, convertido de texto libre a desplegable según el código postal que
 * haya escrito en ese momento. Los demás campos se devuelven tal cual.
 *
 * Si la provincia no tiene zonas de reparto, el desplegable se queda vacío y el texto de ayuda dice
 * dónde crearlas: es preferible a dejar escribir un código que luego la base de datos rechaza.
 */
export function camposConZonaDependiente(campos: Campo[], zonas: Fila[], codigoPostal: string, actual: string, provincia = ''): Campo[] {
  if (!zonas.length) return campos
  const d = zonasParaCodigoPostal(codigoPostal, zonas)
  const opciones = conElValorActual(d, actual)
  const etiquetas: Record<string, string> = {}
  for (const o of opciones) etiquetas[o.codigo] = o.nombre ? `${o.codigo} · ${o.nombre}` : o.codigo
  return campos.map((c) => (c.nombre === 'zona_codigo'
    ? { ...c, tipo: 'opciones' as const, opciones: opciones.map((o) => o.codigo), etiquetasOpciones: etiquetas,
        patron: undefined, ayuda: textoAyudaZonas(d, provincia), vacio: 'Sin zona' }
    : c))
}
