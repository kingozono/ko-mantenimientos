// Datos maestros (#109): clientes, centros, planes, equipos y zonas. Solo se leen directamente; se
// escriben SOLO con las funciones de la base de datos (#108):
//   · fn_dato_crear(p_clave, p_tabla, p_datos)                       alta (administración)
//   · fn_dato_editar(p_clave, p_tabla, p_registro, p_cambios, p_antes) cambio (administración)
//   · fn_correccion_proponer / fn_correccion_decidir                  correcciones de dirección
// `p_antes` lleva, de cada campo cambiado, el valor que se mostró al abrir el formulario: si otra
// persona lo cambió entretanto, la función no guarda nada y responde «Otra persona ha cambiado…».
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { SIN_DEFINIR, TIPOS_DE_SIEMPRE } from './tiposServicio'
import { rpcComoUsuario } from './cola/envio'
import { todas } from './vencimientos'

export type Tabla = 'clientes' | 'centros' | 'planes' | 'equipos' | 'modelos_equipos' | 'zonas'
export const TABLAS_DATOS: Tabla[] = ['clientes', 'centros', 'planes', 'equipos', 'modelos_equipos', 'zonas']
export type Fila = Record<string, unknown>

/**
 * Columnas que se pueden dar en el alta y cambiar después: copia de `fn_dato_columnas` (migración
 * 20261202190000_edicion_datos_maestros.sql; la app no puede llamarla). Una prueba comprueba que
 * coinciden. Las claves (código ERP, cliente y número del centro, ID y centro del plan, código de
 * zona) solo van en el alta.
 */
export const COLUMNAS: Record<Tabla, { alta: string[]; edicion: string[] }> = {
  clientes: { alta: ['codigo_erp'], edicion: ['nombre', 'nombre_comercial', 'nif', 'notas', 'activo', 'tipo'] },
  centros: {
    alta: ['cliente_id', 'numero'],
    edicion: ['nombre', 'direccion', 'codigo_postal', 'poblacion', 'provincia', 'zona_codigo', 'zona_estado', 'ubicacion_equipos',
      'estado_direccion', 'contacto', 'telefono', 'email', 'activo', 'telefono_movil', 'horario', 'comentario_tecnico'],
  },
  planes: {
    alta: ['id', 'centro_id'],
    edicion: ['periodicidad_meses', 'nivel_periodicidad', 'situacion', 'reclama', 'validado', 'fecha_programada',
      'nivel_detalle', 'cantidad_prevista', 'descripcion_equipos', 'donde_se_hace', 'notas', 'activo', 'modalidad_sat'],
  },
  // `modelo_id`: #178 (20261203190000_identidad_equipos.sql). El formulario usa el texto del modelo,
  // con el catálogo como sugerencias; la base de datos lo asocia (o lo da de alta) en el catálogo.
  // «activo» ya no: desde el 21/12 un equipo se da de baja (o de alta otra vez) solo desde su ficha, con motivo
  // (20261221120000_baja_equipos.sql; R7 aprobado por administración).
  equipos: { alta: ['centro_id'], edicion: ['modelo', 'modelo_id', 'numero_serie', 'donde_se_mantiene', 'minutos_estimados'] },
  // Catálogo de modelos (#178).
  modelos_equipos: { alta: [], edicion: ['nombre', 'activo'] },
  zonas: { alta: ['codigo'], edicion: ['nombre', 'codigos_postales', 'activo'] },
}

/** Columnas que migraciones posteriores a #108 quitaron de `fn_dato_columnas` (la prueba las comprueba aparte). */
export const COLUMNAS_RETIRADAS: { migracion: string; tabla: Tabla; columnas: string[] }[] = [
  { migracion: '20261221120000_baja_equipos.sql', tabla: 'equipos', columnas: ['activo'] },
]

/** Columnas añadidas a `fn_dato_columnas` por migraciones posteriores a #108 (la prueba las comprueba aparte). */
export const COLUMNAS_POSTERIORES: { migracion: string; tabla: Tabla; columnas: string[] }[] = [
  { migracion: '20261203190000_identidad_equipos.sql', tabla: 'equipos', columnas: ['modelo_id'] },
  { migracion: '20261203190000_identidad_equipos.sql', tabla: 'modelos_equipos', columnas: ['nombre', 'activo'] },
  { migracion: '20261203191000_telefono_movil_centros.sql', tabla: 'centros', columnas: ['telefono_movil'] },
  { migracion: '20261203203000_ubicacion_planos_configuracion.sql', tabla: 'centros', columnas: ['ubicacion_equipos'] },
  { migracion: '20261205210000_centros_notas_clientes_tipo.sql', tabla: 'clientes', columnas: ['tipo'] },
  { migracion: '20261205210000_centros_notas_clientes_tipo.sql', tabla: 'centros', columnas: ['horario', 'comentario_tecnico'] },
  { migracion: '20261211160000_planes_modalidad_sat.sql', tabla: 'planes', columnas: ['modalidad_sat'] },
]

export type TipoCampo = 'texto' | 'largo' | 'entero' | 'si_no' | 'fecha' | 'opciones' | 'lista' | 'referencia'
export type Campo = {
  nombre: string
  etiqueta: string
  tipo: TipoCampo
  opciones?: string[]
  /** Valores habituales (se puede escribir otro). */
  sugerencias?: string[]
  obligatorio?: boolean
  /** Formato que exige la base de datos (se comprueba antes de enviar). */
  patron?: { re: RegExp; texto: string }
  min?: number
  max?: number
  ayuda?: string
  /** Cómo se rotula cada opción (si no, se muestra tal cual). */
  etiquetasOpciones?: Record<string, string>
  /** Obligatorio solo en el alta (los datos que ya existen pueden seguir sin él). */
  obligatorioAlta?: boolean
  /** Sale de otro campo: se ve, no se cambia, y esto explica de dónde sale. */
  derivado?: string
  /** Cómo se rotula el valor vacío de un campo no obligatorio (si no, «—»). */
  vacio?: string
}

type Def = {
  etiqueta: string
  singular: string
  clave: 'id' | 'codigo'
  campos: Campo[]
  /** Columnas de la lista y de la lectura (con lo incrustado para mostrar). */
  select: string
  orden: string
  titulo: (f: Fila) => string
  detalle: (f: Fila) => string
}

/** Tipo de cliente (#188): nulo = «Sin indicar» hasta que administración lo revise. */
export const TIPOS_CLIENTE: Record<string, string> = { PARTICULAR: 'Particular', EMPRESA: 'Empresa' }
export const textoTipoCliente = (v: unknown) => (v == null || v === '' ? 'Sin indicar' : TIPOS_CLIENTE[String(v)] ?? String(v))

const si = (v: unknown) => (v === true ? 'Sí' : v === false ? 'No' : '')
const txt = (v: unknown) => (v == null ? '' : String(v))
const unir = (...p: unknown[]) => p.map(txt).filter(Boolean).join(' · ')
export const anidado = (f: Fila, ...ruta: string[]) => ruta.reduce<unknown>((v, k) => (v as Fila | null)?.[k] ?? null, f)

/**
 * Baja de un centro o un plan, también la heredada (#173): un plan cuenta como activo solo si lo
 * están el plan, su centro y su cliente. La regla la aplica la base de datos; aquí solo se rotula.
 */
export function textoBaja(tabla: Tabla, f: Fila): string {
  // 28/12 (administración): la baja del centro da de baja sus planes. Vale también si el plan ya lo estaba.
  if (f.activo === false) return tabla === 'planes' && anidado(f, 'centros', 'activo') === false ? 'De baja, como su centro' : 'De baja'
  if (tabla === 'planes') {
    if (anidado(f, 'centros', 'activo') === false) return 'De baja por su centro'
    if (anidado(f, 'centros', 'clientes', 'activo') === false) return 'De baja por su cliente'
  }
  if (tabla === 'centros' && anidado(f, 'clientes', 'activo') === false) return 'De baja por su cliente'
  return ''
}

export const DEF: Record<Tabla, Def> = {
  clientes: {
    etiqueta: 'Clientes', singular: 'cliente', clave: 'id', orden: 'codigo_erp',
    select: 'id, codigo_erp, nombre, nombre_comercial, nif, notas, tipo, activo, baja_en',
    campos: [
      { nombre: 'codigo_erp', etiqueta: 'Código cliente (ERP)', tipo: 'texto', obligatorio: true, patron: { re: /^\d{4}$/, texto: '4 cifras' } },
      { nombre: 'nombre', etiqueta: 'Razón social', tipo: 'texto', obligatorio: true },
      { nombre: 'nombre_comercial', etiqueta: 'Nombre comercial', tipo: 'texto' },
      { nombre: 'nif', etiqueta: 'NIF', tipo: 'texto' },
      { nombre: 'tipo', etiqueta: 'Particular o Empresa', tipo: 'opciones', opciones: ['PARTICULAR', 'EMPRESA'], etiquetasOpciones: TIPOS_CLIENTE,
        obligatorioAlta: true, vacio: 'Sin indicar', ayuda: 'Los clientes que ya existían quedan «Sin indicar» hasta revisarlos.' },
      { nombre: 'notas', etiqueta: 'Notas', tipo: 'largo' },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'si_no' },
    ],
    titulo: (f) => unir(f.codigo_erp, f.nombre),
    detalle: (f) => unir(f.nombre_comercial, textoTipoCliente(f.tipo), f.activo === false ? 'De baja' : ''),
  },
  centros: {
    etiqueta: 'Centros', singular: 'centro', clave: 'id', orden: 'id',
    select: 'id, cliente_id, numero, nombre, direccion, codigo_postal, poblacion, provincia, zona_codigo, zona_estado, '
      + 'ubicacion_equipos, horario, comentario_tecnico, estado_direccion, contacto, telefono, telefono_movil, email, activo, baja_en, clientes(codigo_erp, nombre, activo)',
    campos: [
      { nombre: 'cliente_id', etiqueta: 'Cliente', tipo: 'referencia', obligatorio: true },
      { nombre: 'numero', etiqueta: 'Número del centro', tipo: 'texto', obligatorio: true, patron: { re: /^\d{2}$/, texto: '2 cifras' } },
      { nombre: 'nombre', etiqueta: 'Nombre', tipo: 'texto' },
      { nombre: 'direccion', etiqueta: 'Dirección', tipo: 'texto' },
      { nombre: 'codigo_postal', etiqueta: 'Código postal', tipo: 'texto' },
      { nombre: 'poblacion', etiqueta: 'Población', tipo: 'texto' },
      { nombre: 'provincia', etiqueta: 'Provincia', tipo: 'texto' },
      { nombre: 'zona_codigo', etiqueta: 'Zona', tipo: 'texto', patron: { re: /^\d{2}(\.\d{2}){0,2}$/, texto: 'NN, NN.NN o NN.NN.NN' } },
      { nombre: 'zona_estado', etiqueta: 'Estado de la zona', tipo: 'opciones', opciones: ['CONFIRMADA', 'PROPUESTA', 'REVISAR'] },
      { nombre: 'ubicacion_equipos', etiqueta: 'Dónde están los equipos', tipo: 'largo',
        patron: { re: /^[\s\S]{0,1000}$/, texto: 'hasta 1.000 caracteres' }, ayuda: 'Para que el técnico los encuentre: planta, sala, armario…' },
      { nombre: 'estado_direccion', etiqueta: 'Estado de la dirección', tipo: 'opciones', obligatorio: true,
        opciones: ['CONFIRMADA', 'POR CONFIRMAR', 'REVISAR', 'SIN DIRECCION'] },
      { nombre: 'contacto', etiqueta: 'Contacto', tipo: 'texto' },
      { nombre: 'telefono', etiqueta: 'Teléfono', tipo: 'texto' },
      { nombre: 'telefono_movil', etiqueta: 'Tel. móvil', tipo: 'texto', patron: { re: /^.{0,30}$/s, texto: 'hasta 30 caracteres' } },
      { nombre: 'email', etiqueta: 'Email', tipo: 'texto' },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'si_no' },
    ],
    titulo: (f) => unir(`${txt(anidado(f, 'clientes', 'codigo_erp'))}-${txt(f.numero)}`, f.nombre ?? anidado(f, 'clientes', 'nombre')),
    detalle: (f) => unir(anidado(f, 'clientes', 'nombre'), f.poblacion, textoBaja('centros', f)),
  },
  planes: {
    etiqueta: 'Planes', singular: 'plan', clave: 'id', orden: 'id',
    select: 'id, centro_id, periodicidad_meses, nivel_periodicidad, situacion, reclama, validado, fecha_programada, '
      + 'nivel_detalle, cantidad_prevista, descripcion_equipos, donde_se_hace, modalidad_sat, notas, activo, baja_en, '
      + 'centros(nombre, activo, clientes(nombre, activo))',
    campos: [
      { nombre: 'id', etiqueta: 'ID del plan', tipo: 'texto', obligatorio: true,
        patron: { re: /^\d{4}-\d{2}-\d{2}$/, texto: 'cccc-cc-pp' }, ayuda: 'Empieza por el código del cliente y el número del centro.' },
      { nombre: 'centro_id', etiqueta: 'Centro', tipo: 'referencia', obligatorio: true },
      { nombre: 'periodicidad_meses', etiqueta: 'Periodicidad (meses)', tipo: 'entero', min: 1, max: 120 },
      { nombre: 'nivel_periodicidad', etiqueta: 'Nivel de la periodicidad', tipo: 'opciones', obligatorio: true,
        opciones: ['CONFIRMADO', 'DOCUMENTADO', 'ESTIMADO', 'SIN CONFIRMAR'] },
      { nombre: 'situacion', etiqueta: 'Situación', tipo: 'texto', obligatorio: true,
        sugerencias: ['ACTIVO', 'A RECUPERAR', 'BAJA', 'CANAL', 'TRASPASADO'] },
      { nombre: 'reclama', etiqueta: 'Reclama', tipo: 'si_no' },
      { nombre: 'validado', etiqueta: 'Validado', tipo: 'si_no' },
      { nombre: 'fecha_programada', etiqueta: 'Fecha programada', tipo: 'fecha' },
      { nombre: 'nivel_detalle', etiqueta: 'Detalle de los equipos', tipo: 'opciones', obligatorio: true,
        opciones: ['IDENTIFICADOS', 'CANTIDAD', 'MIXTO', 'SIN_CANTIDAD'] },
      { nombre: 'cantidad_prevista', etiqueta: 'Unidades previstas', tipo: 'entero', min: 0,
        ayuda: 'Obligatoria si el detalle es «CANTIDAD» o «MIXTO».' },
      { nombre: 'descripcion_equipos', etiqueta: 'Descripción de los equipos', tipo: 'texto' },
      { nombre: 'donde_se_hace', etiqueta: 'Dónde se hace', tipo: 'opciones', obligatorio: true, opciones: ['TALLER', 'CENTRO'] },
      { nombre: 'modalidad_sat', etiqueta: 'Tipo de SAT', tipo: 'opciones', opciones: TIPOS_DE_SIEMPRE.map((t) => t.codigo),
        etiquetasOpciones: Object.fromEntries(TIPOS_DE_SIEMPRE.map((t) => [t.codigo, t.nombre])),   // las pantallas ponen los de la base (camposConTipos)
        vacio: SIN_DEFINIR, ayuda: 'Se configuran en Datos → Tipos de servicio. No cambia los trabajos ya abiertos.' },
      { nombre: 'notas', etiqueta: 'Notas', tipo: 'largo' },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'si_no' },
    ],
    titulo: (f) => txt(f.id),
    detalle: (f) => unir(anidado(f, 'centros', 'clientes', 'nombre'), anidado(f, 'centros', 'nombre'), f.situacion,
      textoBaja('planes', f)),
  },
  equipos: {
    etiqueta: 'Equipos', singular: 'equipo', clave: 'id', orden: 'id',
    select: 'id, centro_id, modelo, numero_serie, donde_se_mantiene, minutos_estimados, activo, baja_en, '
      + 'centros(nombre, numero, clientes(codigo_erp, nombre))',
    campos: [
      { nombre: 'centro_id', etiqueta: 'Centro', tipo: 'referencia', obligatorio: true },
      { nombre: 'modelo', etiqueta: 'Modelo', tipo: 'texto' },
      { nombre: 'numero_serie', etiqueta: 'Número de serie', tipo: 'texto',
        // #282: la pegatina del taller se escribe KO- y sus 5 cifras (la base de datos exige ese formato y que sea única).
        patron: { re: /^(?![Kk][Oo])|^KO-\d{5}$/, texto: 'si es la pegatina del taller, KO- y 5 cifras (KO-00001)' },
        ayuda: 'Sin número de fábrica legible: la pegatina del taller, como KO-00001.' },
      { nombre: 'donde_se_mantiene', etiqueta: 'Dónde se mantiene', tipo: 'opciones', obligatorio: true, opciones: ['TALLER', 'CENTRO'] },
      { nombre: 'minutos_estimados', etiqueta: 'Minutos estimados', tipo: 'entero', min: 1 },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'si_no' },
    ],
    titulo: (f) => unir(f.modelo ?? 'Equipo', f.numero_serie ? `nº ${txt(f.numero_serie)}` : ''),
    detalle: (f) => unir(anidado(f, 'centros', 'clientes', 'nombre'), anidado(f, 'centros', 'nombre'), f.activo === false ? 'De baja' : ''),
  },
  modelos_equipos: {
    etiqueta: 'Modelos', singular: 'modelo', clave: 'id', orden: 'nombre',
    select: 'id, nombre, activo',
    campos: [
      { nombre: 'nombre', etiqueta: 'Nombre del modelo', tipo: 'texto', obligatorio: true,
        ayuda: 'Se compara sin mayúsculas, espacios ni signos: «Gen-100» y «gen 100» son el mismo modelo.' },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'si_no' },
    ],
    titulo: (f) => txt(f.nombre),
    detalle: (f) => (f.activo === false ? 'De baja' : ''),
  },
  zonas: {
    etiqueta: 'Zonas', singular: 'zona', clave: 'codigo', orden: 'codigo',
    select: 'codigo, nombre, codigo_padre, nivel, codigos_postales, activo',
    campos: [
      { nombre: 'codigo', etiqueta: 'Código', tipo: 'texto', obligatorio: true,
        patron: { re: /^\d{2}(\.\d{2}){0,2}$/, texto: 'NN, NN.NN o NN.NN.NN' }, ayuda: 'La zona padre sale del código y tiene que existir.' },
      { nombre: 'nombre', etiqueta: 'Nombre', tipo: 'texto', obligatorio: true },
      { nombre: 'codigos_postales', etiqueta: 'Códigos postales', tipo: 'lista', ayuda: 'Separados por comas.' },
      { nombre: 'activo', etiqueta: 'Activa', tipo: 'si_no' },
    ],
    titulo: (f) => unir(f.codigo, f.nombre),
    detalle: (f) => unir(`Nivel ${txt(f.nivel)}`, Array.isArray(f.codigos_postales) && f.codigos_postales.length
      ? `${f.codigos_postales.length} CP` : '', f.activo === false ? 'De baja' : ''),
  },
}

export function esTabla(t: string | undefined): t is Tabla {
  return TABLAS_DATOS.includes(t as Tabla)
}

/** Campos del formulario: en el alta, los de alta y edición; al editar, solo los de edición. */
export function camposDe(tabla: Tabla, alta: boolean): Campo[] {
  const cols = new Set(alta ? [...COLUMNAS[tabla].alta, ...COLUMNAS[tabla].edicion] : COLUMNAS[tabla].edicion)
  return DEF[tabla].campos.filter((c) => cols.has(c.nombre)).map((c) => (alta && c.obligatorioAlta ? { ...c, obligatorio: true } : c))
}

// ----------------------------------------------------------------------------- valores del formulario

/** Valor de la base de datos → texto del formulario. */
export function aTexto(c: Campo, v: unknown): string {
  if (v == null) return ''
  if (c.tipo === 'si_no') return v ? 'si' : 'no'
  if (c.tipo === 'lista') return Array.isArray(v) ? v.join(', ') : String(v)
  return String(v)
}

/** Texto del formulario → valor para la base de datos (o un error para la persona). */
export function aValor(c: Campo, t: string): { valor: unknown } | { error: string } {
  const s = t.trim()
  if (c.tipo === 'si_no') return { valor: t === 'si' }
  if (c.tipo === 'lista') return { valor: s ? [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))] : [] }
  if (s === '') return c.obligatorio ? { error: `«${c.etiqueta}» es obligatorio.` } : { valor: null }
  if (c.tipo === 'entero' || c.tipo === 'referencia') {
    const n = Number(s)
    if (!Number.isInteger(n)) return { error: `«${c.etiqueta}» tiene que ser un número entero.` }
    if (c.min != null && n < c.min) return { error: `«${c.etiqueta}» tiene que ser ${c.min} o más.` }
    if (c.max != null && n > c.max) return { error: `«${c.etiqueta}» tiene que ser ${c.max} o menos.` }
    return { valor: n }
  }
  if (c.tipo === 'fecha' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: `«${c.etiqueta}» no es una fecha válida.` }
  if (c.patron && !c.patron.re.test(s)) return { error: `«${c.etiqueta}»: formato ${c.patron.texto}.` }
  if (c.opciones && !c.opciones.includes(s)) return { error: `«${c.etiqueta}»: elige una opción.` }
  return { valor: s }
}

/** Igualdad de valores tal y como los guarda la base de datos (listas incluidas). */
export function mismoValor(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/**
 * Cambios y valores «antes» de un formulario de edición: solo los campos cambiados. `antes` lleva el
 * valor que se MOSTRÓ al abrir el formulario (el de la lectura), no uno releído al guardar.
 */
export function diferencias(campos: Campo[], original: Fila, textos: Record<string, string>):
  { cambios: Fila; antes: Fila } | { error: string } {
  const cambios: Fila = {}
  const antes: Fila = {}
  for (const c of campos) {
    const r = aValor(c, textos[c.nombre] ?? '')
    if ('error' in r) return r
    if (!mismoValor(r.valor, original[c.nombre])) {
      cambios[c.nombre] = r.valor
      antes[c.nombre] = original[c.nombre] ?? null
    }
  }
  return { cambios, antes }
}

/**
 * Valor con el que empieza cada campo del alta: el valor por defecto de la tabla (migración
 * 20261130100000_esquema_v3.sql). En los sí/no, solo «activo» empieza marcado.
 */
export const DEFECTO_ALTA: Record<string, string> = {
  estado_direccion: 'POR CONFIRMAR', nivel_periodicidad: 'SIN CONFIRMAR', situacion: 'ACTIVO',
  nivel_detalle: 'SIN_CANTIDAD', donde_se_hace: 'TALLER', donde_se_mantiene: 'TALLER',
  activo: 'si', reclama: 'no', validado: 'no',
}

export function inicioAlta(campos: Campo[]): Record<string, string> {
  return Object.fromEntries(campos.map((c) => [c.nombre, DEFECTO_ALTA[c.nombre] ?? (c.tipo === 'si_no' ? 'no' : '')]))
}

/**
 * Datos de un alta: los campos rellenos que la persona ha tocado y los obligatorios sin valor por
 * defecto. Lo que no se toca no se envía: la base de datos pone su valor por defecto.
 */
/** Número del centro siguiente del cliente (#278): el mayor + 1, con 2 cifras; '01' si no tiene ninguno.
 *  Cuentan también los centros de baja (no se reutilizan números). null si ya llega a 99. */
export function siguienteNumeroCentro(numeros: unknown[]): string | null {
  const n = numeros.map((x) => String(x ?? '')).filter((x) => /^\d+$/.test(x)).map(Number)
  const siguiente = (n.length ? Math.max(...n) : 0) + 1
  return siguiente > 99 ? null : String(siguiente).padStart(2, '0')
}

export function datosAlta(campos: Campo[], textos: Record<string, string>, tocados: ReadonlySet<string>):
  { datos: Fila } | { error: string } {
  const datos: Fila = {}
  for (const c of campos) {
    if (!tocados.has(c.nombre) && DEFECTO_ALTA[c.nombre] !== undefined) continue
    const t = textos[c.nombre] ?? ''
    if (c.tipo !== 'si_no' && c.tipo !== 'lista' && t.trim() === '' && !c.obligatorio) continue
    if (c.tipo === 'lista' && t.trim() === '') continue
    const r = aValor(c, t)
    if ('error' in r) return r
    datos[c.nombre] = r.valor
  }
  return { datos }
}

// ----------------------------------------------------------------------------- lectura

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export function listar(cliente: SupabaseClient, tabla: Tabla): Promise<Fila[]> {
  return todas<Fila>(cliente, tabla, DEF[tabla].select, DEF[tabla].orden)
}

export async function leerRegistro(cliente: SupabaseClient, tabla: Tabla, registro: string): Promise<Fila | null> {
  return comprobar(await cliente.from(tabla).select(DEF[tabla].select).eq(DEF[tabla].clave, registro).maybeSingle()) as Fila | null
}

/** Hijos que se muestran en la ficha (para ir de un cliente a sus centros y de un centro a sus planes y equipos). */
export async function leerHijos(cliente: SupabaseClient, tabla: Tabla, registro: string): Promise<{ tabla: Tabla; filas: Fila[] }[]> {
  const de = async (t: Tabla, col: string) => ({
    tabla: t, filas: comprobar(await cliente.from(t).select(DEF[t].select).eq(col, registro).order(DEF[t].orden)) as unknown as Fila[],
  })
  if (tabla === 'clientes') return [await de('centros', 'cliente_id')]
  if (tabla === 'centros') return Promise.all([de('planes', 'centro_id'), de('equipos', 'centro_id')])
  return []
}

export type CambioCampo = { campo: string; antes: unknown; despues: unknown }
export type EntradaHistorial = { id: number; tipo: 'dato_crear' | 'dato_editar'; cuando: string; autor: string; campos: CambioCampo[] }

/** Historial del registro: altas y cambios hechos desde la app (eventos dato_crear y dato_editar). */
export async function leerHistorial(cliente: SupabaseClient, tabla: Tabla, registro: string): Promise<EntradaHistorial[]> {
  const eventos = (comprobar(await cliente.from('eventos').select('id, tipo, datos, autor, registrado_en')
    .eq('tabla', tabla).eq('registro_id', registro).in('tipo', ['dato_crear', 'dato_editar'])
    .order('registrado_en', { ascending: false })) ?? []) as
    { id: number; tipo: 'dato_crear' | 'dato_editar'; datos: { campos?: Record<string, { antes: unknown; despues: unknown }> }; autor: string | null; registrado_en: string }[]
  const ids = [...new Set(eventos.map((e) => e.autor).filter((x): x is string => !!x))]
  const usuarios = ids.length === 0 ? [] : (comprobar(await cliente.from('usuarios').select('id, nombre').in('id', ids)) ?? []) as
    { id: string; nombre: string }[]
  const nombre = new Map(usuarios.map((u) => [u.id, u.nombre]))
  return eventos.map((e) => ({
    id: e.id, tipo: e.tipo, cuando: e.registrado_en, autor: (e.autor && nombre.get(e.autor)) || 'Sin autor',
    campos: Object.entries(e.datos?.campos ?? {}).map(([campo, v]) => ({ campo, antes: v?.antes ?? null, despues: v?.despues ?? null })),
  }))
}

// ----------------------------------------------------------------------------- escritura (solo por funciones)

export const MENSAJE_OTRA_PERSONA = 'Otra persona ha cambiado este dato'

/** La base de datos rechazó el cambio porque el dato ya no es el que se mostró (409 / 40001). */
export function esCambioAjeno(r: { error: { message?: string; code?: string } | null; status?: number }): boolean {
  return r.status === 409 || r.error?.code === '40001' || (r.error?.message ?? '').includes(MENSAJE_OTRA_PERSONA)
}


export const crear = (cliente: SupabaseClient, usuarioId: string, clave: string, tabla: Tabla, datos: Fila) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_dato_crear', { p_clave: clave, p_tabla: tabla, p_datos: datos })

export const editar = (cliente: SupabaseClient, usuarioId: string, clave: string, tabla: Tabla, registro: string, cambios: Fila, antes: Fila) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_dato_editar',
    { p_clave: clave, p_tabla: tabla, p_registro: registro, p_cambios: cambios, p_antes: antes })

// ----------------------------------------------------------------------------- correcciones de dirección

export const CAMPOS_CORRECCION = ['direccion', 'codigo_postal', 'poblacion', 'provincia', 'contacto', 'telefono', 'telefono_movil', 'email'] as const
export type CampoCorreccion = (typeof CAMPOS_CORRECCION)[number]
export const ETIQUETA_CORRECCION: Record<CampoCorreccion, string> = {
  direccion: 'Dirección', codigo_postal: 'Código postal', poblacion: 'Población', provincia: 'Provincia',
  contacto: 'Contacto', telefono: 'Teléfono', telefono_movil: 'Tel. móvil', email: 'Email',
}

export type Propuesta = {
  id: number; centro_id: number; campo: CampoCorreccion; valor: string; actual: string | null
  centro: string; cliente: string; autor: string; creado_en: string
}

/** Propuestas pendientes (de un centro o de todos), con el valor actual del centro para comparar. */
export async function leerPropuestas(cliente: SupabaseClient, centroId?: number): Promise<Propuesta[]> {
  let q = cliente.from('correcciones_centro').select('id, centro_id, campo, valor, autor, creado_en')
    .eq('estado', 'PROPUESTA')
  if (centroId != null) q = q.eq('centro_id', centroId)
  const filas = (comprobar(await q.order('creado_en')) ?? []) as
    { id: number; centro_id: number; campo: CampoCorreccion; valor: string; autor: string | null; creado_en: string }[]
  if (filas.length === 0) return []
  const [centros, usuarios] = await Promise.all([
    cliente.from('centros').select('id, numero, nombre, direccion, codigo_postal, poblacion, provincia, contacto, telefono, telefono_movil, email, clientes(codigo_erp, nombre)')
      .in('id', [...new Set(filas.map((f) => f.centro_id))]).then(comprobar),
    cliente.from('usuarios').select('id, nombre').in('id', [...new Set(filas.map((f) => f.autor).filter(Boolean))]).then(comprobar),
  ]) as [Fila[] | null, { id: string; nombre: string }[] | null]
  const centro = new Map((centros ?? []).map((c) => [Number(c.id), c]))
  const nombre = new Map((usuarios ?? []).map((u) => [u.id, u.nombre]))
  return filas.map((f) => {
    const c = centro.get(f.centro_id) ?? {}
    return {
      id: f.id, centro_id: f.centro_id, campo: f.campo, valor: f.valor,
      actual: (c[f.campo] as string | null | undefined) ?? null,
      centro: DEF.centros.titulo(c), cliente: txt(anidado(c, 'clientes', 'nombre')),
      autor: (f.autor && nombre.get(f.autor)) || 'Sin autor', creado_en: f.creado_en,
    }
  })
}

export const proponer = (cliente: SupabaseClient, usuarioId: string, clave: string, centroId: number, campo: CampoCorreccion, valor: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_correccion_proponer', { p_clave: clave, p_centro_id: centroId, p_campo: campo, p_valor: valor })

export const decidir = (cliente: SupabaseClient, usuarioId: string, clave: string, correccionId: number, aceptar: boolean) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_correccion_decidir', { p_clave: clave, p_correccion_id: correccionId, p_aceptar: aceptar })

/** Texto de un valor para mostrarlo (historial, lecturas). */
export function mostrar(c: Campo | undefined, v: unknown): string {
  if ((v == null || v === '') && c?.vacio) return c.vacio
  if (v == null || v === '') return '—'
  if (typeof v === 'boolean' || c?.tipo === 'si_no') return si(v)
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—'
  return c?.etiquetasOpciones?.[String(v)] ?? String(v)
}
