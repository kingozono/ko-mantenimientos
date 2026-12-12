// Simulador del técnico (#271): un cliente con la forma de supabase-js que, en vez de ir a la red, ejecuta
// cada petición en el Postgres del navegador (PGlite) con el rol `authenticated` y el usuario simulado, así
// que valen los permisos de fila (RLS), los permisos de tabla y la lógica de las funciones reales.
// Traduce lo que usa la app: select con recursos incrustados (también !inner y !nombre_fk), filtros eq · neq ·
// in · is · gt · gte · lt · lte · overlaps, order · limit · range · single · maybeSingle, insert · update · upsert
// y rpc. NUNCA hace peticiones de red. Repositorio público: sin datos.
import type { PGlite, Transaction } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'

type Fila = Record<string, unknown>
type ErrorPg = { message: string; code?: string; details?: string | null; hint?: string | null }
type Respuesta = { data: unknown; error: ErrorPg | null; status: number; statusText: string; count: null }
type Fk = { nombre: string; tabla: string; columnas: string[]; destino: string; columnasDestino: string[] }
type Columna = { tipo: string; categoria: string; esArray: boolean }
type Catalogo = { fks: Fk[]; columnas: Map<string, Map<string, Columna>>; pk: Map<string, string[]> }

export type OpcionesSimulador = {
  usuarioId: string
  email: string
  /** Sin cobertura simulada: toda petición falla como sin red (no llega a la base de datos). */
  sinRed: () => boolean
}

const SIN_RED: Respuesta = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0, statusText: '', count: null }

const id = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`Nombre no admitido en la simulación: ${s}`)
  return `"${s}"`
}

async function leerCatalogo(db: PGlite): Promise<Catalogo> {
  const fks = await db.query<{ nombre: string; tabla: string; columnas: string[]; destino: string; columnas_destino: string[] }>(`
    select c.conname as nombre, t.relname as tabla, d.relname as destino,
           array(select a.attname::text from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by k.o) as columnas,
           array(select a.attname::text from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n order by k.o) as columnas_destino
      from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_class d on d.oid = c.confrelid
     where c.contype = 'f' and t.relnamespace = 'public'::regnamespace and d.relnamespace = 'public'::regnamespace`)
  const cols = await db.query<{ tabla: string; columna: string; tipo: string; categoria: string; es_array: boolean }>(`
    select c.relname as tabla, a.attname as columna, format_type(a.atttypid, a.atttypmod) as tipo,
           ty.typcategory as categoria, ty.typcategory = 'A' as es_array
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_type ty on ty.oid = a.atttypid
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped`)
  const pks = await db.query<{ tabla: string; columnas: string[] }>(`
    select t.relname as tabla, array(select a.attname::text from unnest(c.conkey) k(n) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n) as columnas
      from pg_constraint c join pg_class t on t.oid = c.conrelid where c.contype = 'p' and t.relnamespace = 'public'::regnamespace`)
  const columnas = new Map<string, Map<string, Columna>>()
  for (const c of cols.rows) {
    if (!columnas.has(c.tabla)) columnas.set(c.tabla, new Map())
    columnas.get(c.tabla)!.set(c.columna, { tipo: c.tipo, categoria: c.categoria, esArray: c.es_array })
  }
  return {
    fks: fks.rows.map((f) => ({ nombre: f.nombre, tabla: f.tabla, columnas: f.columnas, destino: f.destino, columnasDestino: f.columnas_destino })),
    columnas,
    pk: new Map(pks.rows.map((p) => [p.tabla, p.columnas])),
  }
}

// ── Lista de columnas de select (sintaxis de PostgREST) ──────────────────────────────────────────────────
type Campo =
  | { tipo: 'todo' }
  | { tipo: 'columna'; alias: string; expr: string }
  | { tipo: 'recurso'; alias: string; tabla: string; pista: string | null; inner: boolean; campos: Campo[] }

function trocear(s: string): string[] {
  const partes: string[] = []
  let nivel = 0, actual = ''
  for (const ch of s) {
    if (ch === '(') nivel++
    if (ch === ')') nivel--
    if (ch === ',' && nivel === 0) { partes.push(actual); actual = '' } else actual += ch
  }
  if (actual.trim()) partes.push(actual)
  return partes.map((p) => p.trim()).filter(Boolean)
}

export function analizarSelect(s: string | undefined): Campo[] {
  if (!s || s.trim() === '' ) return [{ tipo: 'todo' }]
  return trocear(s.replace(/\s+/g, ' ')).map((p): Campo => {
    if (p === '*') return { tipo: 'todo' }
    const abre = p.indexOf('(')
    if (abre >= 0) {
      let cabeza = p.slice(0, abre).trim()
      const dentro = p.slice(abre + 1, p.lastIndexOf(')'))
      let alias: string | null = null
      if (cabeza.includes(':')) { [alias, cabeza] = cabeza.split(':').map((x) => x.trim()) }
      const [tabla, ...pistas] = cabeza.split('!').map((x) => x.trim())
      const inner = pistas.includes('inner')
      const pista = pistas.find((x) => x !== 'inner' && x !== 'left') ?? null
      return { tipo: 'recurso', alias: alias ?? tabla, tabla, pista, inner, campos: analizarSelect(dentro) }
    }
    let alias: string | null = null
    let expr = p.replace(/::\w+$/, '')
    if (/^[a-z_][a-z0-9_]*:/.test(expr) && !expr.includes('->')) { [alias, expr] = expr.split(':').map((x) => x.trim()) }
    const flecha = expr.match(/^(\w+)->>?(\w+)$/)
    return { tipo: 'columna', alias: alias ?? (flecha ? flecha[2] : expr), expr }
  })
}

// ── Traducción a SQL ──────────────────────────────────────────────────────────────────────────────────────
class Sql {
  params: unknown[] = []
  n = 0
  alias() { return `t${this.n++}` }
  p(v: unknown, tipo?: string) { this.params.push(v); return tipo ? `$${this.params.length}::${tipo}` : `$${this.params.length}` }
}

function columnaSql(t: string, expr: string): string {
  const m = expr.match(/^(\w+)(->>?)(\w+)$/)
  if (m) return `${t}.${id(m[1])}${m[2]}'${m[3].replace(/'/g, '')}'`
  return `${t}.${id(expr)}`
}

function objetoSql(cat: Catalogo, sql: Sql, tabla: string, t: string, campos: Campo[], condiciones: string[]): string {
  const partes: string[] = []
  let base = `'{}'::jsonb`
  for (const c of campos) {
    if (c.tipo === 'todo') base = `to_jsonb(${t})`
    else if (c.tipo === 'columna') partes.push(`jsonb_build_object('${c.alias}', ${columnaSql(t, c.expr)})`)
    else {
      const r = relacion(cat, tabla, c.tabla, c.pista)
      const t2 = sql.alias()
      const on = r.columnas.map((col, i) => r.haciaUno
        ? `${t2}.${id(r.columnasDestino[i])} = ${t}.${id(col)}`
        : `${t2}.${id(col)} = ${t}.${id(r.columnasDestino[i])}`).join(' and ')
      const obj = objetoSql(cat, sql, c.tabla, t2, c.campos, [])
      const sub = r.haciaUno
        ? `(select ${obj} from public.${id(c.tabla)} ${t2} where ${on})`
        : `coalesce((select jsonb_agg(${obj}) from public.${id(c.tabla)} ${t2} where ${on}), '[]'::jsonb)`
      partes.push(`jsonb_build_object('${c.alias}', ${sub})`)
      if (c.inner) condiciones.push(r.haciaUno ? `exists (select 1 from public.${id(c.tabla)} ${t2} where ${on})` : `exists (select 1 from public.${id(c.tabla)} ${t2} where ${on})`)
    }
  }
  return [base, ...partes].join(' || ')
}

function relacion(cat: Catalogo, desde: string, hacia: string, pista: string | null) {
  const directas = cat.fks.filter((f) => f.tabla === desde && f.destino === hacia && (!pista || f.nombre === pista || f.columnas.includes(pista)))
  const inversas = cat.fks.filter((f) => f.tabla === hacia && f.destino === desde && (!pista || f.nombre === pista || f.columnas.includes(pista)))
  const todas = [...directas.map((f) => ({ ...f, haciaUno: true })), ...inversas.map((f) => ({ ...f, haciaUno: false }))]
  if (todas.length === 1) return todas[0]
  // Como PostgREST: si la tabla del recurso se llama como una columna FK (equipos → equipo_id), vale esa.
  if (todas.length > 1) throw new Error(`Relación ambigua entre ${desde} y ${hacia}: indica la clave (${todas.map((f) => f.nombre).join(', ')})`)
  throw new Error(`No hay relación entre ${desde} y ${hacia}`)
}

type Filtro = { col: string; op: string; valor: unknown }

function condicionSql(cat: Catalogo, sql: Sql, tabla: string, t: string, f: Filtro): string {
  const nombre = f.col.match(/^(\w+)/)![1]
  const meta = cat.columnas.get(tabla)?.get(nombre)
  if (!meta) throw new Error(`La columna ${tabla}.${f.col} no existe`)
  const c = columnaSql(t, f.col)
  const tipo = f.col.includes('->') ? 'text' : meta.tipo
  switch (f.op) {
    case 'eq': return `${c} = ${sql.p(texto(f.valor, meta), tipo)}`
    case 'neq': return `${c} is distinct from ${sql.p(texto(f.valor, meta), tipo)}`
    case 'gt': return `${c} > ${sql.p(texto(f.valor, meta), tipo)}`
    case 'gte': return `${c} >= ${sql.p(texto(f.valor, meta), tipo)}`
    case 'lt': return `${c} < ${sql.p(texto(f.valor, meta), tipo)}`
    case 'lte': return `${c} <= ${sql.p(texto(f.valor, meta), tipo)}`
    case 'in': return `${c} = any(${sql.p(arrayLiteral(f.valor as unknown[]), `${tipo}[]`)})`
    case 'overlaps': return `${c} && ${sql.p(arrayLiteral(f.valor as unknown[]), tipo)}`
    case 'is': return f.valor === null ? `${c} is null` : `${c} is ${f.valor === true ? 'true' : 'false'}`
    default: throw new Error(`Filtro no admitido en la simulación: ${f.op}`)
  }
}

function arrayLiteral(vs: unknown[]): string {
  return `{${vs.map((v) => v === null ? 'NULL' : `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`
}

function texto(v: unknown, meta?: Columna): string | null {
  if (v === null || v === undefined) return null
  if (meta && (meta.tipo === 'jsonb' || meta.tipo === 'json')) return JSON.stringify(v)
  if (Array.isArray(v)) return arrayLiteral(v)
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function errorDe(e: unknown): { error: ErrorPg; status: number } {
  const x = e as { message?: string; code?: string; detail?: string; hint?: string }
  const code = x.code
  const status = code === '42501' ? 403 : code === '23505' ? 409 : 400
  return { error: { message: x.message ?? String(e), code, details: x.detail ?? null, hint: x.hint ?? null }, status }
}

// ── Cliente ───────────────────────────────────────────────────────────────────────────────────────────────
export async function crearClienteSimulado(db: PGlite, op: OpcionesSimulador) {
  const cat = await leerCatalogo(db)
  const peticiones: string[] = []           // registro de lo pedido (para comprobar y para la matriz)

  // Cada petición: una transacción como el usuario simulado (rol authenticated + auth.uid()).
  async function comoUsuario<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true),
                             set_config('request.jwt.claims', $2, true)`, [op.usuarioId, JSON.stringify({ sub: op.usuarioId, role: 'authenticated' })])
      await tx.exec('set local role authenticated')
      return fn(tx)
    })
  }

  function consulta(tabla: string) {
    let campos: Campo[] = [{ tipo: 'todo' }]
    let accion: 'select' | 'insert' | 'update' | 'upsert' = 'select'
    let conSelect = false
    let datos: Fila[] = []
    let cambios: Fila = {}
    const filtros: Filtro[] = []
    const orden: { col: string; asc: boolean; nullsFirst?: boolean }[] = []
    let limite: number | null = null, desde = 0
    let unico: 'single' | 'maybe' | null = null

    async function ejecutar(): Promise<Respuesta> {
      peticiones.push(`${accion} ${tabla}`)
      if (op.sinRed()) return SIN_RED
      try {
        const filas = await comoUsuario(async (tx) => {
          const sql = new Sql()
          const t = sql.alias()
          const where = (extra: string[]) => {
            const c = [...extra, ...filtros.map((f) => condicionSql(cat, sql, tabla, t, f))]
            return c.length ? ` where ${c.join(' and ')}` : ''
          }
          const pk = cat.pk.get(tabla) ?? ['id']
          let claves: Fila[] | null = null
          if (accion === 'insert' || accion === 'upsert') {
            claves = []
            for (const d of datos) {
              const cols = Object.keys(d)
              const meta = cat.columnas.get(tabla)
              const s2 = new Sql()
              const valores = cols.map((c) => { const m = meta?.get(c); if (!m) throw new Error(`La columna ${tabla}.${c} no existe`); return s2.p(texto(d[c], m), m.tipo) })
              const conflicto = accion === 'upsert'
                ? ` on conflict (${pk.map(id).join(', ')}) do update set ${cols.filter((c) => !pk.includes(c)).map((c) => `${id(c)} = excluded.${id(c)}`).join(', ') || `${id(pk[0])} = excluded.${id(pk[0])}`}`
                : ''
              const r = await tx.query<Fila>(`insert into public.${id(tabla)} (${cols.map(id).join(', ')}) values (${valores.join(', ')})${conflicto} returning ${pk.map(id).join(', ')}`, s2.params)
              claves.push(...r.rows)
            }
          } else if (accion === 'update') {
            const meta = cat.columnas.get(tabla)
            const sets = Object.keys(cambios).map((c) => { const m = meta?.get(c); if (!m) throw new Error(`La columna ${tabla}.${c} no existe`); return `${id(c)} = ${sql.p(texto(cambios[c], m), m.tipo)}` })
            const r = await tx.query<Fila>(`update public.${id(tabla)} ${t} set ${sets.join(', ')}${where([])} returning ${pk.map((c) => `${t}.${id(c)}`).join(', ')}`, sql.params)
            claves = r.rows
          }
          if (claves && !conSelect) return null
          // Lectura (o devolución de lo escrito, con el select pedido)
          const s3 = new Sql()
          const t3 = s3.alias()
          const condiciones: string[] = []
          const obj = objetoSql(cat, s3, tabla, t3, campos, condiciones)
          const conds = [...condiciones]
          if (claves) {
            if (!claves.length) return []
            conds.push(`(${claves.map((k) => `(${pk.map((c) => `${t3}.${id(c)} = ${s3.p(texto(k[c]), cat.columnas.get(tabla)!.get(c)!.tipo)}`).join(' and ')})`).join(' or ')})`)
          } else conds.push(...filtros.map((f) => condicionSql(cat, s3, tabla, t3, f)))
          const ord = orden.length
            ? ` order by ${orden.map((o) => `${columnaSql(t3, o.col)} ${o.asc ? 'asc' : 'desc'} nulls ${(o.nullsFirst ?? !o.asc) ? 'first' : 'last'}`).join(', ')}`
            : ''
          const lim = limite != null ? ` limit ${limite}` : ''
          const off = desde ? ` offset ${desde}` : ''
          const r = await tx.query<{ r: Fila }>(`select ${obj} as r from public.${id(tabla)} ${t3}${conds.length ? ` where ${conds.join(' and ')}` : ''}${ord}${lim}${off}`, s3.params)
          return r.rows.map((x) => x.r)
        })
        if (filas === null) return { data: null, error: null, status: accion === 'insert' ? 201 : 204, statusText: '', count: null }
        if (unico === 'single' && filas.length !== 1) {
          return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116', details: `The result contains ${filas.length} rows` }, status: 406, statusText: '', count: null }
        }
        if (unico === 'maybe' && filas.length > 1) {
          return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' }, status: 406, statusText: '', count: null }
        }
        return { data: unico ? (filas[0] ?? null) : filas, error: null, status: 200, statusText: 'OK', count: null }
      } catch (e) {
        const { error, status } = errorDe(e)
        return { data: null, error, status, statusText: '', count: null }
      }
    }

    const q = {
      select(cols?: string) { campos = analizarSelect(cols); conSelect = true; return q },
      insert(d: Fila | Fila[]) { accion = 'insert'; datos = Array.isArray(d) ? d : [d]; return q },
      upsert(d: Fila | Fila[]) { accion = 'upsert'; datos = Array.isArray(d) ? d : [d]; return q },
      update(c: Fila) { accion = 'update'; cambios = c; return q },
      eq(col: string, valor: unknown) { filtros.push({ col, op: 'eq', valor }); return q },
      neq(col: string, valor: unknown) { filtros.push({ col, op: 'neq', valor }); return q },
      gt(col: string, valor: unknown) { filtros.push({ col, op: 'gt', valor }); return q },
      gte(col: string, valor: unknown) { filtros.push({ col, op: 'gte', valor }); return q },
      lt(col: string, valor: unknown) { filtros.push({ col, op: 'lt', valor }); return q },
      lte(col: string, valor: unknown) { filtros.push({ col, op: 'lte', valor }); return q },
      in(col: string, valores: unknown[]) { filtros.push({ col, op: 'in', valor: valores }); return q },
      is(col: string, valor: unknown) { filtros.push({ col, op: 'is', valor }); return q },
      overlaps(col: string, valores: unknown[]) { filtros.push({ col, op: 'overlaps', valor: valores }); return q },
      match(o: Fila) { for (const [k, v] of Object.entries(o)) filtros.push({ col: k, op: 'eq', valor: v }); return q },
      order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) { orden.push({ col, asc: o.ascending ?? true, nullsFirst: o.nullsFirst }); return q },
      limit(n: number) { limite = n; return q },
      range(a: number, b: number) { desde = a; limite = b - a + 1; return q },
      single() { unico = 'single'; return q },
      maybeSingle() { unico = 'maybe'; return q },
      setHeader() { return q },
      abortSignal() { return q },
      then<T1, T2>(ok?: (r: Respuesta) => T1, mal?: (e: unknown) => T2) { return ejecutar().then(ok, mal) },
    }
    return q
  }

  // Funciones (rpc): como PostgREST, con argumentos por nombre; escalar → valor, conjunto → filas.
  const firmas = new Map<string, { args: Map<string, string>; conjunto: boolean; compuesto: boolean }>()
  for (const f of (await db.query<{ nombre: string; args: string[] | null; tipos: string[]; conjunto: boolean; compuesto: boolean }>(`
      select p.proname as nombre, p.proargnames as args,
             array(select format_type(t, null) from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) t) as tipos,
             p.proretset as conjunto, (t.typtype = 'c' or t.oid = 'record'::regtype) as compuesto
        from pg_proc p join pg_type t on t.oid = p.prorettype
       where p.pronamespace = 'public'::regnamespace`)).rows) {
    const args = new Map<string, string>()
    ;(f.args ?? []).forEach((a, i) => { if (a) args.set(a, f.tipos[i]) })
    firmas.set(f.nombre, { args, conjunto: f.conjunto, compuesto: f.compuesto })
  }

  function rpc(fn: string, argumentos: Fila = {}) {
    const ejecutar = async (): Promise<Respuesta> => {
      peticiones.push(`rpc ${fn}`)
      if (op.sinRed()) return SIN_RED
      const firma = firmas.get(fn)
      if (!firma) return { data: null, error: { message: `Could not find the function public.${fn}`, code: 'PGRST202' }, status: 404, statusText: '', count: null }
      try {
        const sql = new Sql()
        const lista = Object.entries(argumentos).filter(([, v]) => v !== undefined).map(([k, v]) => {
          const tipo = firma.args.get(k)
          if (!tipo) throw Object.assign(new Error(`Could not find the function public.${fn}(${Object.keys(argumentos).join(', ')})`), { code: 'PGRST202' })
          return `${id(k)} => ${sql.p(texto(v, { tipo, categoria: '', esArray: tipo.endsWith('[]') }), tipo)}`
        }).join(', ')
        const llamada = `public.${id(fn)}(${lista})`
        const data = await comoUsuario(async (tx) => {
          if (firma.conjunto || firma.compuesto) {
            const r = await tx.query<{ r: unknown }>(`select to_jsonb(x) as r from ${llamada} x`, sql.params)
            const filas = r.rows.map((x) => x.r)
            return firma.conjunto ? filas : (filas[0] ?? null)
          }
          const r = await tx.query<{ r: unknown }>(`select to_jsonb(${llamada}) as r`, sql.params)
          return r.rows[0]?.r ?? null
        })
        return { data, error: null, status: 200, statusText: 'OK', count: null }
      } catch (e) {
        const x = e as { code?: string }
        if (x.code === 'PGRST202') return { data: null, error: { message: (e as Error).message, code: 'PGRST202' }, status: 404, statusText: '', count: null }
        const { error, status } = errorDe(e)
        return { data: null, error, status, statusText: '', count: null }
      }
    }
    const b = {
      setHeader() { return b },
      abortSignal() { return b },
      single() { return b },
      maybeSingle() { return b },
      then<T1, T2>(ok?: (r: Respuesta) => T1, mal?: (e: unknown) => T2) { return ejecutar().then(ok, mal) },
    }
    return b
  }

  // Sesión: la del técnico simulado, sin contraseña y sin servidor de identidad.
  type Oyente = (evento: string, sesion: unknown) => void
  const sesion = {
    user: { id: op.usuarioId, email: op.email, aud: 'authenticated', role: 'authenticated' },
    access_token: `simulado.${btoa(JSON.stringify({ sub: op.usuarioId, role: 'authenticated' }))}.simulado`,
    refresh_token: 'simulado', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400,
  }
  let actual: typeof sesion | null = sesion
  const oyentes: Oyente[] = []
  const noDisponible = { name: 'Simulacion', status: 400, message: 'No disponible en la simulación' }
  const auth = {
    getSession: async () => ({ data: { session: actual }, error: null }),
    getUser: async () => ({ data: { user: actual?.user ?? null }, error: null }),
    refreshSession: async () => op.sinRed()
      ? { data: { session: null, user: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }
      : { data: { session: actual, user: actual?.user ?? null }, error: null },
    onAuthStateChange: (o: Oyente) => {
      oyentes.push(o)
      setTimeout(() => o('INITIAL_SESSION', actual), 0)
      return { data: { subscription: { unsubscribe: () => { const i = oyentes.indexOf(o); if (i >= 0) oyentes.splice(i, 1) } } } }
    },
    signOut: async () => { actual = null; setTimeout(() => oyentes.forEach((o) => o('SIGNED_OUT', null)), 0); return { error: null } },
    signInWithPassword: async () => ({ data: { session: null, user: null }, error: noDisponible }),
    signInWithOAuth: async () => ({ data: null, error: noDisponible }),
    exchangeCodeForSession: async () => ({ data: null, error: noDisponible }),
    resetPasswordForEmail: async () => ({ data: null, error: noDisponible }),
    updateUser: async () => ({ data: null, error: noDisponible }),
  }

  // Depósito de fotos: en memoria y con su fila en storage.objects (valen las mismas políticas).
  const ficheros = new Map<string, Blob>()
  const storage = {
    from: (bucket: string) => ({
      upload: async (ruta: string, cuerpo: Blob) => {
        peticiones.push(`upload ${bucket}`)
        if (op.sinRed()) return { data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch', status: 0 } }
        try {
          await comoUsuario((tx) => tx.query(`insert into storage.objects(bucket_id, name, owner) values ($1, $2, $3::uuid)`, [bucket, ruta, op.usuarioId]))
          ficheros.set(`${bucket}/${ruta}`, cuerpo)
          return { data: { path: ruta }, error: null }
        } catch (e) {
          const { error } = errorDe(e)
          return { data: null, error: { name: 'StorageApiError', message: error.message, status: 400, statusCode: error.code === '23505' ? '409' : '403' } }
        }
      },
      // Descarga (#320, firmas): solo si quien la pide puede ver el objeto (las mismas políticas de lectura).
      download: async (ruta: string) => {
        peticiones.push(`download ${bucket}`)
        if (op.sinRed()) return { data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch', status: 0 } }
        const f = ficheros.get(`${bucket}/${ruta}`)
        try {
          const r = await comoUsuario((tx) => tx.query(`select 1 from storage.objects where bucket_id = $1 and name = $2`, [bucket, ruta]))
          if (f && (r as { rows: unknown[] }).rows.length > 0) return { data: f, error: null }
        } catch { /* sin permiso: como no encontrado */ }
        return { data: null, error: { name: 'StorageApiError', message: 'Object not found', status: 404 } }
      },
      createSignedUrl: async (ruta: string) => {
        const f = ficheros.get(`${bucket}/${ruta}`)
        return f ? { data: { signedUrl: URL.createObjectURL(f) }, error: null } : { data: null, error: { name: 'StorageApiError', message: 'Object not found', status: 404 } }
      },
    }),
  }
  const functions = { invoke: async () => ({ data: null, error: { name: 'FunctionsFetchError', message: 'No disponible en la simulación' } }) }
  const channel = () => ({ on() { return this }, subscribe() { return this }, unsubscribe: async () => 'ok' })

  const cliente = { from: consulta, rpc, auth, storage, functions, channel, removeChannel: async () => 'ok' } as unknown as SupabaseClient
  return { cliente, peticiones }
}
