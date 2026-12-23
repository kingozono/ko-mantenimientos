// @vitest-environment node
// La clave de servicio nunca llega al JavaScript de la web: la compilación se para antes.
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const raiz = process.cwd()   // vitest se ejecuta desde app/
const vite = join(raiz, 'node_modules', 'vite', 'bin', 'vite.js')
const jwt = (rol: string) => `x.${btoa(JSON.stringify({ role: rol }))}.y`

function compilar(clave: string) {
  const salida = mkdtempSync(join(tmpdir(), 'ko-mto-build-'))
  try {
    execFileSync(process.execPath, [vite, 'build', '--outDir', salida, '--emptyOutDir', '--logLevel', 'error'], {
      cwd: raiz,
      // Como en producción: con NODE_ENV=test React va sin reducir y el JS pasa del límite de 2 MB de la caché sin conexión.
      env: { ...process.env, NODE_ENV: 'production', VITE_SUPABASE_URL: 'https://ejemplo.supabase.co', VITE_SUPABASE_ANON_KEY: clave },
      stdio: 'pipe',
    })
    const js = readdirSync(join(salida, 'assets')).filter((f: string) => f.endsWith('.js'))
    return { ok: true, contenido: js.map((f: string) => readFileSync(join(salida, 'assets', f), 'utf8')).join('\n') }
  } catch (e) {
    return { ok: false, contenido: String((e as { stderr?: Buffer }).stderr ?? e) }
  } finally {
    rmSync(salida, { recursive: true, force: true })
  }
}

describe('compilación con la clave de servicio', () => {
  it('se para con una clave JWT service_role', () => {
    const r = compilar(jwt('service_role'))
    expect(r.ok).toBe(false)
    expect(r.contenido).toMatch(/clave de servicio/)
  })
  it('se para con una clave sb_secret_', () => {
    expect(compilar('sb_secret_ficticia').ok).toBe(false)
  })
  it('con la clave pública compila y la clave va en el JS (es pública por diseño)', () => {
    const r = compilar('sb_publishable_ficticia')
    expect(r.ok).toBe(true)
    expect(r.contenido).toContain('sb_publishable_ficticia')
  })
}, 120_000)
