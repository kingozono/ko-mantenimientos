// Planos del centro (#153): oficina y administración los suben (PDF, PNG o JPEG, hasta 8 MB), los
// sustituyen o los retiran; hay 5 posiciones vigentes y el historial se conserva. El técnico los ve
// desde su ruta (`VerPlano`). Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from '../lib/sesion'
import { esOficina } from '../lib/sesion'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../lib/escritura'
import { fechaHora } from '../lib/ficha'
import { POSICIONES, enlacePlano, errorArchivo, leerPlanos, retirarPlano, subirPlano, type Plano } from '../lib/planos'

/** Botón «Ver»: pide un enlace firmado y temporal y lo deja para abrir. */
export function VerPlano({ cliente, plano, texto }: { cliente: SupabaseClient; plano: Plano; texto?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  async function pedir() {
    setOcupado(true)
    setError('')
    try {
      setUrl(await enlacePlano(cliente, plano.id))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  const nombre = texto ?? plano.nombre
  const con = (v: string) => (nombre ? `${v} ${nombre}` : v)
  return (
    <span className="ver-plano">
      {url ? <a href={url} target="_blank" rel="noopener noreferrer">{con('Abrir')}</a>
        : <button type="button" className="secundario" disabled={ocupado} aria-label={`Ver plano ${plano.nombre}`}
          onClick={() => void pedir()}>{ocupado ? 'Abriendo…' : con('Ver')}</button>}
      {error && <span className="error pequeno" role="alert"> {error}</span>}
    </span>
  )
}

export function PlanosCentro({ cliente, perfil, centroId }: { cliente: SupabaseClient; perfil: Perfil; centroId: number }) {
  const gestiona = esOficina(perfil.rol)
  const [planos, setPlanos] = useState<{ vigentes: Plano[]; historial: Plano[] } | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    leerPlanos(cliente, centroId).then((p) => { if (vivo) setPlanos(p) }).catch((e: Error) => { if (vivo) setError(e.message) })
    return () => { vivo = false }
  }, [cliente, centroId, recarga])
  const releer = useCallback((texto: string) => { setAviso(texto); setRecarga((n) => n + 1) }, [])

  const enPosicion = (n: number) => planos?.vigentes.find((p) => p.posicion === n)
  return (
    <div className="bloque planos-centro">
      <h2>Planos</h2>
      {error && <p className="error" role="alert">No se han podido leer los planos: {error}</p>}
      {aviso && <p role="status">{aviso}</p>}
      {planos === null ? (!error && <p className="suave">Cargando…</p>) : (
        <>
          <ol className="lista-planos" aria-label="Planos vigentes">
            {POSICIONES.map((n) => {
              const p = enPosicion(n)
              return (
                <li key={n}>
                  <span className="suave pequeno">{n}.</span>{' '}
                  {p ? <>
                    <strong>{p.nombre}</strong> <span className="suave pequeno">· {fechaHora(p.activado_en ?? p.creado_en)}</span>{' '}
                    <VerPlano cliente={cliente} plano={p} texto="" />
                    {gestiona && <RetirarPlano cliente={cliente} perfil={perfil} plano={p} alRetirar={() => releer(`Plano «${p.nombre}» retirado.`)} />}
                  </> : <span className="suave">Libre</span>}
                </li>
              )
            })}
          </ol>
          {gestiona && <SubirPlano cliente={cliente} centroId={centroId} vigentes={planos.vigentes}
            alSubir={(nombre) => releer(`Plano «${nombre}» activado.`)} />}
          {planos.historial.length > 0 && (
            <details className="historial-planos">
              <summary>Planos anteriores ({planos.historial.length})</summary>
              <ul>
                {planos.historial.map((p) => (
                  <li key={p.id}>{p.nombre} <span className="suave pequeno">· posición {p.posicion} · retirado {fechaHora(p.retirado_en!)}</span>{' '}
                    <VerPlano cliente={cliente} plano={p} texto="" /></li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  )
}

function SubirPlano({ cliente, centroId, vigentes, alSubir }: {
  cliente: SupabaseClient; centroId: number; vigentes: Plano[]; alSubir: (nombre: string) => void
}) {
  const libre = POSICIONES.find((n) => !vigentes.some((p) => p.posicion === n)) ?? 1
  const [archivo, setArchivo] = useState<File | null>(null)
  const [nombre, setNombre] = useState('')
  const [posicion, setPosicion] = useState<number>(libre)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  // El id se mantiene hasta que el plano queda activado: un reintento no duplica la reserva ni el archivo.
  const id = useRef<string | null>(null)
  const sustituye = vigentes.find((p) => p.posicion === posicion)

  function elegir(a: File | null) {
    id.current = null
    setArchivo(a)
    setError(a ? errorArchivo(a) ?? '' : '')
    if (a && !nombre.trim()) setNombre(a.name.replace(/\.[^.]+$/, ''))
  }

  async function subir(ev: FormEvent) {
    ev.preventDefault()
    const fallo = errorArchivo(archivo) ?? (!nombre.trim() ? 'Pon un nombre al plano.' : null)
    if (fallo) { setError(fallo); return }
    id.current ??= crypto.randomUUID()
    setOcupado(true)
    setError('')
    try {
      await subirPlano(cliente, { id: id.current, centroId, nombre, posicion, archivo: archivo! })
      id.current = null
      const n = nombre.trim()
      setArchivo(null)
      setNombre('')
      alSubir(n)
    } catch (e) {
      setError(`${(e as Error).message}. Puedes volver a intentarlo: no se duplica.`)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form onSubmit={(ev) => void subir(ev)} aria-label="Subir plano" className="subir-plano">
      <h3>Subir plano</h3>
      <label className="campo">Archivo (PDF, PNG o JPEG, hasta 8 MB)
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" disabled={ocupado}
          onChange={(e) => elegir(e.target.files?.[0] ?? null)} />
      </label>
      <label className="campo">Nombre
        <input value={nombre} disabled={ocupado} onChange={(e) => { id.current = null; setNombre(e.target.value) }} />
      </label>
      <label className="campo">Posición
        <select value={posicion} disabled={ocupado} onChange={(e) => { id.current = null; setPosicion(Number(e.target.value)) }}>
          {POSICIONES.map((n) => {
            const p = vigentes.find((v) => v.posicion === n)
            return <option key={n} value={n}>{n}{p ? ` (sustituye a «${p.nombre}»)` : ' (libre)'}</option>
          })}
        </select>
      </label>
      {sustituye && <p className="aviso-linea" role="status">«{sustituye.nombre}» pasará al historial: se puede seguir viendo.</p>}
      <div className="botones">
        <button type="submit" disabled={ocupado || !archivo}>{ocupado ? 'Subiendo…' : 'Subir y activar'}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

function RetirarPlano({ cliente, perfil, plano, alRetirar }: { cliente: SupabaseClient; perfil: Perfil; plano: Plano; alRetirar: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const clave = useRef(new ClaveGuardado())
  async function retirar(ev: FormEvent) {
    ev.preventDefault()
    if (!motivo.trim()) return
    const k = clave.current.para(JSON.stringify([plano.id, motivo.trim()]))
    setOcupado(true)
    setError('')
    const r = await retirarPlano(cliente, perfil.id, k, plano.id, motivo)
    setOcupado(false)
    if (r.error) {
      if (esRechazoDefinitivo(r)) clave.current.olvidar()
      setError(textoError(r))
      return
    }
    clave.current.olvidar()
    alRetirar()
  }
  if (!abierto) return <button type="button" className="secundario" onClick={() => setAbierto(true)}>Retirar</button>
  return (
    <form onSubmit={(ev) => void retirar(ev)} aria-label={`Retirar ${plano.nombre}`} className="retirar-plano">
      <label className="campo">Motivo
        <input value={motivo} disabled={ocupado} onChange={(e) => setMotivo(e.target.value)} />
      </label>
      <div className="botones">
        <button type="submit" disabled={ocupado || !motivo.trim()}>{ocupado ? 'Retirando…' : 'Retirar plano'}</button>
        <button type="button" className="secundario" disabled={ocupado} onClick={() => { setAbierto(false); setError('') }}>Cancelar</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}
