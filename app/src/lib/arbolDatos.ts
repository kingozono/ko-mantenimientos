// Datos → Clientes, Centros y Planes en árbol (administración, 23/12/2026). Cliente → centros → planes → equipos.
// Cada nivel se lee entero y por lotes (de 1000 en 1000, el límite de la API), nunca una consulta por fila, y el árbol se monta
// aquí. Si un nivel no se ha podido leer, se dice: nunca se enseña como vacío. El vencimiento, el estado y los días salen de
// `v_vencimientos`; aquí no se calcula nada, solo se cuenta. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { TonoInsignia } from '../componentes/ui/Piezas'
import { DEF, anidado, listar, textoBaja, textoTipoCliente, type Fila, type Tabla } from './datosMaestros'
import { TIPOS_DE_SIEMPRE, textoTipoServicio, type TipoServicio } from './tiposServicio'
import { textoDias, textoEquiposPlan } from './planesCentro'
import { claseEstado, fechaCorta, todas } from './vencimientos'

// ----------------------------------------------------------------------------- lectura

export type TablaArbol = 'clientes' | 'centros' | 'planes'
export const TABLAS_ARBOL: readonly Tabla[] = ['clientes', 'centros', 'planes']
export const esTablaArbol = (t: Tabla): t is TablaArbol => TABLAS_ARBOL.includes(t)

export type Nivel = Tabla | 'asignaciones' | 'vencimientos'
/** `undefined`: aún no ha llegado. */
export type Lectura = Fila[] | { error: string } | undefined
export type Lecturas = Partial<Record<Nivel, Lectura>>

export const NOMBRE_NIVEL: Record<Nivel, string> = {
  clientes: 'los clientes', centros: 'los centros', planes: 'los planes', equipos: 'los equipos', modelos_equipos: 'los modelos',
  zonas: 'los nombres de las zonas', asignaciones: 'el plan de cada equipo', vencimientos: 'los vencimientos',
}

/** Lo que hace falta para el árbol de cada pestaña (lo primero, su propia tabla). */
export const NIVELES_ARBOL: Record<TablaArbol, Nivel[]> = {
  clientes: ['clientes', 'centros', 'planes', 'equipos', 'asignaciones', 'vencimientos', 'zonas'],
  centros: ['centros', 'planes', 'equipos', 'asignaciones', 'vencimientos', 'zonas'],
  planes: ['planes', 'centros', 'equipos', 'asignaciones', 'vencimientos', 'zonas'],
}

const PAGINA = 1000

/** Equipos vigentes de cada plan (`plan_equipos` sin baja), de 1000 en 1000. */
async function leerAsignaciones(cliente: SupabaseClient): Promise<Fila[]> {
  const filas: Fila[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from('plan_equipos').select('id, plan_id, equipo_id').is('baja_en', null).order('id').range(desde, desde + PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as Fila[]))
    if (!data || data.length < PAGINA) return filas
  }
}

export function leerNivel(cliente: SupabaseClient, nivel: Nivel): Promise<Fila[]> {
  if (nivel === 'asignaciones') return leerAsignaciones(cliente)
  if (nivel === 'vencimientos') return todas<Fila>(cliente, 'v_vencimientos', 'plan_id, estado, vencimiento, dias, periodicidad_aplicada', 'plan_id')
  return listar(cliente, nivel)
}

// ----------------------------------------------------------------------------- árbol

export type Dato = { texto: string; href?: string }
export type Marca = { texto: string; tono: TonoInsignia } | { texto: string; clase: string }
export type NodoDatos = {
  clave: string
  /** `grupo`: «Sin plan»…; `aviso`: un nivel que no ha llegado o no se ha podido leer. */
  tipo: 'cliente' | 'centro' | 'plan' | 'equipo' | 'grupo' | 'aviso'
  id: string
  titulo: string
  href?: string
  marcas: Marca[]
  /** Dónde: cliente, centro, localidad y zona. */
  lugar: Dato[]
  /** Recuento y datos. */
  datos: Dato[]
  error?: boolean
  /** Texto en el que se busca, ya normalizado; '' = no se busca en él. */
  busca: string
  /** Código del de arriba: buscar «9001» encuentra al cliente, y no uno a uno todos sus centros y planes. */
  heredado?: string
  /** Lo mismo que `busca`, sin su código. */
  sinCodigo?: string
  hijos: NodoDatos[]
}

export const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const txt = (v: unknown) => (v == null ? '' : String(v))
const lista = (l: Lectura): Fila[] | null => (Array.isArray(l) ? l : null)
const fallo = (l: Lectura): l is { error: string } => l !== undefined && !Array.isArray(l)
const ficha = (t: Tabla, id: unknown) => (t === 'equipos' ? `/equipos/${encodeURIComponent(String(id))}` : `/datos/${t}/${encodeURIComponent(String(id))}`)
const marcaBaja = (texto: string): Marca[] => (texto ? [{ texto, tono: 'neutra' }] : [])
const conTexto = (d: Dato[]) => d.filter((x) => x.texto !== '')

/** «3 planes (+1 de baja)», «sin planes». Las bajas nunca van dentro del número. */
export function contar(n: number, bajas: number, uno: string, varios: string): string {
  if (n === 0 && bajas === 0) return `sin ${varios}`
  return `${n} ${n === 1 ? uno : varios}${bajas ? ` (+${bajas} de baja)` : ''}`
}

function agrupar(filas: Fila[], col: string): Map<string, Fila[]> {
  const m = new Map<string, Fila[]>()
  for (const f of filas) {
    const k = String(f[col])
    const l = m.get(k)
    if (l) l.push(f)
    else m.set(k, [f])
  }
  return m
}

export function arbolDatos(tabla: TablaArbol, l: Lecturas, tipos: TipoServicio[] = TIPOS_DE_SIEMPRE): NodoDatos[] {
  const centros = lista(l.centros), planes = lista(l.planes), equipos = lista(l.equipos), asignaciones = lista(l.asignaciones)
  const centroDe = new Map((centros ?? []).map((c) => [String(c.id), c]))
  const planDe = new Map((planes ?? []).map((p) => [String(p.id), p]))
  const equipoDe = new Map((equipos ?? []).map((e) => [String(e.id), e]))
  const venc = lista(l.vencimientos) && new Map(lista(l.vencimientos)!.map((v) => [String(v.plan_id), v]))
  const zona = new Map((lista(l.zonas) ?? []).map((z) => [String(z.codigo), txt(z.nombre)]))
  const centrosDe = agrupar(centros ?? [], 'cliente_id')
  const planesDe = agrupar(planes ?? [], 'centro_id')
  const equiposDe = agrupar(equipos ?? [], 'centro_id')
  const enPlan = new Map<string, Fila[]>()      // equipos de cada plan
  const planesDeEquipo = new Map<string, string[]>()
  for (const a of asignaciones ?? []) {
    const p = String(a.plan_id), e = String(a.equipo_id)
    planesDeEquipo.set(e, [...(planesDeEquipo.get(e) ?? []), p])
    const f = equipoDe.get(e)
    if (f) enPlan.set(p, [...(enPlan.get(p) ?? []), f])
  }

  const aviso = (padre: string, nivel: Nivel): NodoDatos => ({
    clave: `${padre}/aviso-${nivel}`, tipo: 'aviso', id: nivel, marcas: [], lugar: [], datos: [], busca: '', hijos: [], error: fallo(l[nivel]),
    titulo: fallo(l[nivel]) ? `No se han podido leer ${NOMBRE_NIVEL[nivel]}.` : `Leyendo ${NOMBRE_NIVEL[nivel]}…`,
  })
  const textoNivel = (nivel: Nivel, nombre: string) => (fallo(l[nivel]) ? `${nombre} sin leer` : `leyendo ${nombre}…`)
  const textoZona = (c: Fila | undefined) => {
    if (!c) return ''
    const cod = txt(c.zona_codigo)
    return cod ? `Zona ${cod}${zona.get(cod) ? ` ${zona.get(cod)}` : ''}` : 'Sin zona'
  }

  const nodoEquipo = (padre: string, f: Fila, centroDelPadre?: string): NodoDatos => {
    const titulo = DEF.equipos.titulo(f)
    const fuera = centroDelPadre !== undefined && String(f.centro_id) !== centroDelPadre
    const c = centroDe.get(String(f.centro_id))
    return {
      clave: `${padre}/e${txt(f.id)}`, tipo: 'equipo', id: txt(f.id), titulo, href: ficha('equipos', f.id), marcas: marcaBaja(textoBaja('equipos', f)),
      lugar: fuera ? [{ texto: `Está en otro centro${c ? ':' : ''}` }, ...(c ? [{ texto: DEF.centros.titulo(c), href: ficha('centros', c.id) }] : [])] : [],
      datos: [], busca: normal(titulo), hijos: [],
    }
  }

  const nodoPlan = (padre: string, f: Fila, raiz: boolean): NodoDatos => {
    const id = txt(f.id), clave = `${padre}/p${id}`
    const c = centroDe.get(txt(f.centro_id))
    const v = venc?.get(id)
    const suyos = enPlan.get(id) ?? []
    const activos = suyos.filter((e) => e.activo !== false).length
    const sabido = equipos !== null && asignaciones !== null
    const falta = equipos === null ? 'equipos' : 'asignaciones'
    const situacion = txt(f.situacion)
    const baja = textoBaja('planes', f)
    const meses = v?.periodicidad_aplicada ?? f.periodicidad_meses
    const nCliente = txt(anidado(f, 'centros', 'clientes', 'nombre')), nCentro = txt(anidado(f, 'centros', 'nombre'))
    const lugar: Dato[] = !raiz ? [] : conTexto([
      { texto: nCliente, href: c ? ficha('clientes', c.cliente_id) : undefined },
      { texto: nCentro || (c ? DEF.centros.titulo(c) : ''), href: ficha('centros', f.centro_id) },
      ...(centros ? [{ texto: txt(c?.poblacion) || 'Sin localidad' }, { texto: textoZona(c) }] : [{ texto: textoNivel('centros', 'localidad y zona') }]),
    ])
    const textoEquipos = textoEquiposPlan(f.nivel_detalle, f.cantidad_prevista, sabido ? activos : null)
    const bajas = suyos.length - activos
    const resto = [textoTipoServicio(tipos, f.modalidad_sat), ...(raiz ? lugar.map((x) => x.texto) : []), situacion, baja].join(' ')
    return {
      clave, tipo: 'plan', id, titulo: id, href: ficha('planes', f.id), lugar,
      marcas: [
        { texto: f.modalidad_sat ? textoTipoServicio(tipos, f.modalidad_sat) : 'Tipo de SAT sin definir', tono: f.modalidad_sat ? 'info' : 'neutra' },
        ...(v && txt(v.estado) !== '—' ? [{ texto: txt(v.estado), clase: `estado ${claseEstado(txt(v.estado))}` }] : []),
        ...(situacion && situacion !== 'ACTIVO' ? [{ texto: situacion, tono: 'aviso' as const }] : []),
        ...marcaBaja(baja),
      ],
      datos: conTexto([
        { texto: textoEquipos ?? '' },
        // En un plan por cantidad, los que ya están identificados se dicen aparte.
        { texto: f.nivel_detalle === 'CANTIDAD' && activos ? `${activos} ${activos === 1 ? 'identificado' : 'identificados'}` : '' },
        { texto: bajas ? `${bajas} ${bajas === 1 ? 'equipo' : 'equipos'} de baja` : '' },
        { texto: sabido ? '' : textoNivel(falta, 'equipos') },
        { texto: meses == null ? '' : `Cada ${txt(meses)} ${Number(meses) === 1 ? 'mes' : 'meses'}` },
        { texto: v ? (v.vencimiento ? `Vence ${fechaCorta(txt(v.vencimiento))}${v.dias == null ? '' : ` (${textoDias(Number(v.dias))})`}` : 'Sin vencimiento')
          : venc ? '' : textoNivel('vencimientos', 'vencimiento') },
      ]),
      busca: normal(`${id} ${resto}`), sinCodigo: normal(resto), heredado: raiz ? undefined : id.slice(0, 7),
      hijos: sabido ? suyos.map((e) => nodoEquipo(clave, e, txt(f.centro_id))) : [aviso(clave, falta)],
    }
  }

  const grupo = (padre: string, sufijo: string, titulo: string, filas: Fila[], datos: string, conPlan = false): NodoDatos[] => {
    if (filas.length === 0) return []
    const clave = `${padre}/${sufijo}`
    return [{
      clave, tipo: 'grupo', id: sufijo, titulo, marcas: [], lugar: [], datos: [{ texto: datos }], busca: '',
      hijos: filas.map((f) => {
        const n = nodoEquipo(clave, f)
        return conPlan ? { ...n, lugar: (planesDeEquipo.get(n.id) ?? []).map((p) => ({ texto: `Plan ${p}`, href: ficha('planes', p) })) } : n
      }),
    }]
  }

  /** Equipos del centro que no cuelgan de ninguno de sus planes. */
  const sueltos = (clave: string, id: string): NodoDatos[] => {
    const todos = equiposDe.get(id) ?? []
    const cuantos = (f: Fila[]) => contar(f.filter((e) => e.activo !== false).length, f.filter((e) => e.activo === false).length, 'equipo', 'equipos')
    // Sin saber de qué plan es cada uno, no se puede decir que no tengan: se enseñan todos juntos y se avisa.
    if (!planes || !asignaciones) {
      const falta: Nivel = planes ? 'asignaciones' : 'planes'
      return grupo(clave, 'equipos', 'Equipos del centro', todos, `${cuantos(todos)} · ${fallo(l[falta]) ? 'no se ha podido leer' : 'leyendo'} de qué plan es cada uno`)
    }
    const suyos = (e: Fila) => (planesDeEquipo.get(String(e.id)) ?? [])
    const fuera = todos.filter((e) => suyos(e).length > 0 && !suyos(e).some((p) => String(planDe.get(p)?.centro_id) === id))
    const sin = todos.filter((e) => suyos(e).length === 0)
    const activos = sin.filter((e) => e.activo !== false), bajas = sin.filter((e) => e.activo === false)
    return [
      ...grupo(clave, 'sin', 'Sin plan', activos, cuantos(activos)),
      ...grupo(clave, 'otro', 'Con plan de otro centro', fuera, cuantos(fuera), true),
      ...grupo(clave, 'bajas', 'Equipos de baja', bajas, `${bajas.length} ${bajas.length === 1 ? 'equipo' : 'equipos'}`),
    ]
  }

  /** Recuento de planes y equipos de unos centros, con las bajas aparte. */
  const recuento = (ids: string[]): Dato[] => {
    const p = ids.flatMap((id) => planesDe.get(id) ?? []), e = ids.flatMap((id) => equiposDe.get(id) ?? [])
    const vivos = p.filter((f) => !textoBaja('planes', f))
    const previstos = vivos.filter((f) => f.nivel_detalle === 'CANTIDAD' || f.nivel_detalle === 'MIXTO').reduce((n, f) => n + Number(f.cantidad_prevista ?? 0), 0)
    const eActivos = e.filter((f) => f.activo !== false).length
    return conTexto([
      { texto: planes ? contar(vivos.length, p.length - vivos.length, 'plan', 'planes') : textoNivel('planes', 'planes') },
      { texto: equipos ? contar(eActivos, e.length - eActivos, 'equipo', 'equipos') : textoNivel('equipos', 'equipos') },
      { texto: previstos ? `${previstos} ${previstos === 1 ? 'previsto' : 'previstos'} por cantidad` : '' },
    ])
  }

  const nodoCentro = (padre: string, f: Fila, raiz: boolean): NodoDatos => {
    const id = txt(f.id), clave = `${padre}/c${id}`
    const codigo = `${txt(anidado(f, 'clientes', 'codigo_erp'))}-${txt(f.numero)}`
    const lugar = conTexto([
      ...(raiz ? [{ texto: txt(anidado(f, 'clientes', 'nombre')), href: f.cliente_id == null ? undefined : ficha('clientes', f.cliente_id) }] : []),
      { texto: txt(f.poblacion) }, { texto: textoZona(f) },
    ])
    const baja = textoBaja('centros', f)
    const resto = [f.nombre, ...lugar.map((x) => x.texto), baja].map(txt).join(' ')
    return {
      clave, tipo: 'centro', id, titulo: DEF.centros.titulo(f), href: ficha('centros', f.id), marcas: marcaBaja(baja), lugar, datos: recuento([id]),
      // Con el separador del título, para que se encuentre también lo que se copia de la pantalla.
      busca: normal(`${codigo} · ${resto}`), sinCodigo: normal(resto), heredado: raiz ? undefined : codigo.slice(0, codigo.lastIndexOf('-')),
      hijos: [
        ...(planes ? (planesDe.get(id) ?? []).map((p) => nodoPlan(clave, p, false)) : [aviso(clave, 'planes')]),
        ...(equipos ? sueltos(clave, id) : [aviso(clave, 'equipos')]),
      ],
    }
  }

  if (tabla === 'planes') return (planes ?? []).map((f) => nodoPlan('', f, true))
  if (tabla === 'centros') return (centros ?? []).map((f) => nodoCentro('', f, true))
  return (lista(l.clientes) ?? []).map((f) => {
    const id = txt(f.id), clave = `/k${id}`
    const suyos = centrosDe.get(id) ?? []
    const activos = suyos.filter((c) => !textoBaja('centros', c)).length
    const baja = textoBaja('clientes', f)
    return {
      clave, tipo: 'cliente' as const, id, titulo: DEF.clientes.titulo(f), href: ficha('clientes', f.id), marcas: marcaBaja(baja),
      lugar: conTexto([{ texto: txt(f.nombre_comercial) }, { texto: textoTipoCliente(f.tipo) }]),
      datos: centros ? [{ texto: contar(activos, suyos.length - activos, 'centro', 'centros') }, ...recuento(suyos.map((c) => String(c.id)))]
        : [{ texto: textoNivel('centros', 'centros') }],
      busca: normal(`${DEF.clientes.titulo(f)} ${DEF.clientes.detalle(f)}`),
      hijos: centros ? suyos.map((c) => nodoCentro(clave, c, false)) : [aviso(clave, 'centros')],
    }
  })
}

// ----------------------------------------------------------------------------- búsqueda

export type ResultadoArbol = {
  /** Claves que coinciden (se resaltan). */
  coinciden: Set<string>
  /** Las que coinciden y las de encima. */
  visibles: Set<string>
  /** Ramas que se abren: las que tienen dentro algo que coincide. */
  abiertas: Set<string>
  /** Registros distintos que coinciden (un equipo en dos planes cuenta una vez). */
  registros: number
}

export function coincideNodo(n: NodoDatos, q: string): boolean {
  if (!q || !n.busca.includes(q)) return false
  return !(n.heredado?.includes(q) && !(n.sinCodigo ?? '').includes(q))
}

/** Busca en todo el árbol, esté desplegado o no. */
export function buscarEnArbol(raices: NodoDatos[], texto: string): ResultadoArbol {
  const q = normal(texto.trim())
  const r: ResultadoArbol = { coinciden: new Set(), visibles: new Set(), abiertas: new Set(), registros: 0 }
  const vistos = new Set<string>()
  const ir = (n: NodoDatos): boolean => {
    let dentro = false
    for (const h of n.hijos) if (ir(h)) dentro = true
    const c = coincideNodo(n, q)
    if (c) { r.coinciden.add(n.clave); vistos.add(`${n.tipo}${n.id}`) }
    if (dentro) r.abiertas.add(n.clave)
    if (c || dentro) r.visibles.add(n.clave)
    return c || dentro
  }
  raices.forEach(ir)
  r.registros = vistos.size
  return r
}

// ----------------------------------------------------------------------------- tarjetas de recuento

export type Tarjeta = { etiqueta: string; valor: string; detalle?: string }

const tarjeta = (etiqueta: string, l: Lectura, vivo: (f: Fila) => boolean): Tarjeta => {
  if (l === undefined) return { etiqueta, valor: '…' }
  if (!Array.isArray(l)) return { etiqueta, valor: '—', detalle: 'No se ha podido leer' }
  const n = l.filter(vivo).length
  return { etiqueta, valor: n.toLocaleString('es-ES'), detalle: l.length > n ? `y ${(l.length - n).toLocaleString('es-ES')} de baja, aparte` : 'Sin bajas' }
}

/** Recuento de la cabecera: solo de lo que se ha leído para la pestaña. */
export function tarjetasDatos(tabla: Tabla, l: Lecturas, arbol: boolean): Tarjeta[] {
  const de = (t: Tabla) => tarjeta(DEF[t].etiqueta, l[t], (f) => !textoBaja(t, f))
  if (!arbol) return [de(tabla)]
  if (tabla === 'clientes') return [de('clientes'), de('centros'), de('planes'), de('equipos')]
  if (tabla === 'centros') return [de('centros'), de('planes'), de('equipos')]
  const v = l.vencimientos
  const estado = (etiqueta: string, e: string): Tarjeta => (Array.isArray(v) ? { etiqueta, valor: v.filter((f) => f.estado === e).length.toLocaleString('es-ES') }
    : v ? { etiqueta, valor: '—', detalle: 'No se ha podido leer' } : { etiqueta, valor: '…' })
  return [de('planes'), estado('Vencidos', 'VENCIDO'), estado('Próximos', 'PRÓXIMO'), de('equipos')]
}
