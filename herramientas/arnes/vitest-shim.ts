// Arnés local (no se sube): sustituto mínimo de `vi` para usar el cliente ficticio de las pruebas en el navegador.
type Fn = ((...a: unknown[]) => unknown) & { mock: { calls: unknown[][] } }
export const vi = {
  fn(impl: (...a: unknown[]) => unknown = () => undefined): Fn {
    const f = ((...a: unknown[]) => { f.mock.calls.push(a); return impl(...a) }) as Fn
    f.mock = { calls: [] }
    return f
  },
}
