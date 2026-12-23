// Consultas de mentira sobre tablas en memoria, con la forma de supabase-js (PostgREST):
// select · eq · neq · in · is · not · order · limit · range · maybeSingle · single, y `await` directo.
// También insert y update (sobre la propia tabla en memoria; los id se numeran solos). No hay delete:
// en la base de datos nadie borra.
// Las columnas de select (y los recursos incrustados) se ignoran: las filas de prueba ya traen
// lo que la pantalla necesita. Admite columnas JSON tipo `datos->>plan_id`. Sin datos reales.

type Fila = Record<string, unknown>
type Resultado = { data: unknown; error: { message: string; code?: string } | null; status: number }

function valor(f: Fila, col: string): unknown {
  const m = col.match(/^(\w+)->>(\w+)$/)
  if (m) {
    const v = (f[m[1]] as Record<string, unknown> | null)?.[m[2]]
    return v === undefined || v === null ? null : String(v)
  }
  return f[col]
}

/** Trocea por las comas que no van entre paréntesis y convierte cada condición en una función. */
function condiciones(texto: string): ((f: Fila) => boolean)[] {
  const trozos: string[] = []
  let nivel = 0, actual = ''
  for (const ch of texto) {
    if (ch === ',' && nivel === 0) { trozos.push(actual); actual = ''; continue }
    if (ch === '(') nivel++
    if (ch === ')') nivel--
    actual += ch
  }
  trozos.push(actual)
  return trozos.map((t) => {
    if (t.startsWith('and(')) { const todas = condiciones(t.slice(4, -1)); return (f: Fila) => todas.every((c) => c(f)) }
    const m = t.match(/^(\w+)\.(in|is|eq)\.(.*)$/)
    if (!m) throw new Error(`or: condición no admitida en las pruebas: ${t}`)
    const [, col, op, v] = m
    if (op === 'is') return (f: Fila) => (valor(f, col) ?? null) === null
    const lista = new Set(op === 'in' ? v.slice(1, -1).split(',').map((x) => x.replace(/"/g, '')) : [v])
    return (f: Fila) => valor(f, col) != null && lista.has(String(valor(f, col)))
  })
}

/** `maxFilas`: como el límite de filas de PostgREST (1.000 en Supabase): una respuesta no trae más, aunque haya. */
export function consultaFalsa(filas: Fila[], error: string | { message: string; code: string } | null = null, estadoError = 400, maxFilas = Infinity) {
  // Como en supabase-js, nada se ejecuta hasta el `await`: filtros, altas y cambios se aplican entonces,
  // sobre el estado de la tabla en ese momento (así un UPDATE … WHERE se comporta como en PostgreSQL
  // aunque haya dos peticiones a la vez).
  const pasos: ((l: Fila[]) => Fila[])[] = []
  const filtro = (f: (x: Fila) => boolean) => { pasos.push((l) => l.filter(f)); return q }
  let unico: 'maybe' | 'single' | null = null
  let nuevas: Fila[] | null = null
  let cambios: Fila | null = null
  const q = {
    select: (_cols?: string) => q,
    insert: (n: Fila | Fila[]) => { nuevas = Array.isArray(n) ? n : [n]; return q },
    update: (valores: Fila) => { cambios = valores; return q },
    eq: (c: string, v: unknown) => filtro((f) => valor(f, c) === v || String(valor(f, c)) === String(v)),
    neq: (c: string, v: unknown) => filtro((f) => valor(f, c) !== v),
    in: (c: string, vs: unknown[]) => { const s = new Set(vs.map(String)); return filtro((f) => s.has(String(valor(f, c)))) },
    overlaps: (c: string, vs: unknown[]) => { const q2 = new Set(vs.map(String)); return filtro((f) => Array.isArray(f[c]) && (f[c] as unknown[]).some((x) => q2.has(String(x)))) },
    // Filtro `or` de PostgREST, solo con lo que usa la app: `col.in.(a,b)`, `col.is.null`, `col.eq.x` y `and(…)`.
    or: (texto: string) => { const f = condiciones(texto); return filtro((x) => f.some((c) => c(x))) },
    gte: (c: string, v: unknown) => filtro((f) => String(valor(f, c)) >= String(v)),
    lte: (c: string, v: unknown) => filtro((f) => String(valor(f, c)) <= String(v)),
    is: (c: string, v: unknown) => filtro((f) => (valor(f, c) ?? null) === v),
    // Como Postgres: % y _ son comodines; con barra delante, el carácter tal cual. Sin distinguir mayúsculas.
    ilike: (c: string, p: string) => {
      const re = new RegExp(`^${p.replace(/\\(.)|([%_])|([.*+?^${}()|[\]\\])/g, (_m, esc, com, esp) =>
        esc != null ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : com === '%' ? '.*' : com === '_' ? '.' : `\\${esp}`)}$`, 'is')
      return filtro((f) => typeof valor(f, c) === 'string' && re.test(valor(f, c) as string))
    },
    not: (c: string, op: string, v: unknown) => filtro((f) => op === 'is' ? (valor(f, c) ?? null) !== v : String(valor(f, c)) !== String(v)),
    // Como Postgres: los nulos van al final al ordenar hacia delante y al principio hacia atrás,
    // salvo que `nullsFirst` diga otra cosa. Sin esto, una prueba no ve el orden real de la base.
    order: (c: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) => {
      const asc = o.ascending ?? true
      const nulosPrimero = o.nullsFirst ?? !asc
      pasos.push((l) => [...l].sort((a, b) => {
        const x = valor(a, c) ?? null, y = valor(b, c) ?? null
        if (x === null || y === null) {
          if (x === null && y === null) return 0
          return (x === null ? -1 : 1) * (nulosPrimero ? 1 : -1)
        }
        const xx = x as string | number, yy = y as string | number
        return (xx < yy ? -1 : xx > yy ? 1 : 0) * (asc ? 1 : -1)
      }))
      return q
    },
    limit: (n: number) => { pasos.push((l) => l.slice(0, n)); return q },
    range: (d: number, h: number) => { pasos.push((l) => l.slice(d, h + 1)); return q },
    maybeSingle: () => { unico = 'maybe'; return q },
    single: () => { unico = 'single'; return q },
    then<T>(ok: (r: Resultado) => T, mal?: (e: unknown) => T) {
      let r: Resultado
      if (error) r = { data: null, error: typeof error === 'string' ? { message: error } : error, status: estadoError }
      else {
        let lista: Fila[]
        if (nuevas) {
          const max = filas.reduce((m, f) => Math.max(m, Number(f.id) || 0), 0)
          lista = nuevas.map((n, i) => ({ id: max + i + 1, ...n }))
          filas.push(...lista)
        } else lista = [...filas]
        for (const p of pasos) lista = p(lista)
        if (!nuevas && !cambios) lista = lista.slice(0, maxFilas)
        if (cambios) for (const f of lista) Object.assign(f, cambios)
        if (unico === 'single' && lista.length !== 1) r = { data: null, error: { message: 'no rows' }, status: 406 }
        else if (unico) r = { data: lista[0] ?? null, error: null, status: 200 }
        else r = { data: lista, error: null, status: 200 }
      }
      return Promise.resolve(r).then(ok, mal)
    },
  }
  return q
}
