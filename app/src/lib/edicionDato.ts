// Edición de un dato maestro (#109), compartida por la ficha de Datos (DatoFicha) y la ficha única del equipo
// (FichaEquipo, 23/12/2026): lee el registro, deja los textos del formulario con sus valores («antes»), calcula los
// cambios con sus validaciones (`diferencias`) y los guarda con `fn_dato_editar`, con una clave de guardado para que un
// reintento no duplique y avisando si otra persona lo cambió entre medias. La lógica vive aquí una sola vez.
// Repositorio público: sin datos.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Perfil } from './sesion'
import { aTexto, camposDe, diferencias, editar, esCambioAjeno, leerRegistro, listar, type Campo, type Fila, type Tabla } from './datosMaestros'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from './escritura'

export type CargaDato = { tipo: 'cargando' } | { tipo: 'no_existe' } | { tipo: 'error'; mensaje: string } | { tipo: 'ok'; fila: Fila }

export const textosDe = (tabla: Tabla, fila: Fila, alta = false) =>
  Object.fromEntries(camposDe(tabla, alta).map((c) => [c.nombre, aTexto(c, fila[c.nombre])]))

/** En equipos, el campo «Modelo» sugiere los modelos activos del catálogo (#152). */
export function useCamposConModelos(cliente: SupabaseClient, tabla: Tabla, base: Campo[]): Campo[] {
  const [modelos, setModelos] = useState<string[]>([])
  useEffect(() => {
    if (tabla !== 'equipos') return
    let vivo = true
    listar(cliente, 'modelos_equipos')
      .then((f) => { if (vivo) setModelos(f.filter((m) => m.activo !== false).map((m) => String(m.nombre))) })
      .catch(() => { /* sin sugerencias se escribe igual */ })
    return () => { vivo = false }
  }, [cliente, tabla])
  return modelos.length ? base.map((c) => (c.nombre === 'modelo' ? { ...c, sugerencias: modelos } : c)) : base
}

export type EdicionDato = {
  carga: CargaDato
  textos: Record<string, string>
  setTextos: React.Dispatch<React.SetStateAction<Record<string, string>>>
  aviso: string | null
  setAviso: (a: string | null) => void
  error: string | null
  ocupado: boolean
  /** Vuelve a leer el registro (y deja el formulario con sus valores). */
  leer: () => Promise<void>
  guardar: (ev: FormEvent) => Promise<void>
  /** Deja el formulario como estaba al leerlo. */
  deshacer: () => void
}

/**
 * `alLeer`: tras cada lectura (al abrir, tras guardar o tras un cambio ajeno), con la fila leída o null si no se pudo; la
 * ficha de Datos relee ahí su historial y lo que cuelga del dato; la del equipo, su cabecera y su historial.
 */
export function useEdicionDato({ cliente, perfil, tabla, registro, campos, avisoInicial = null, alLeer }: {
  cliente: SupabaseClient; perfil: Perfil; tabla: Tabla; registro: string; campos: Campo[]
  avisoInicial?: string | null; alLeer?: (fila: Fila | null) => void
}): EdicionDato {
  const [carga, setCarga] = useState<CargaDato>({ tipo: 'cargando' })
  const [textos, setTextos] = useState<Record<string, string>>({})
  const [aviso, setAviso] = useState<string | null>(avisoInicial)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const clave = useRef(new ClaveGuardado())
  const trasLeer = useRef(alLeer)
  trasLeer.current = alLeer

  // Lee el registro y deja el formulario con sus valores: son los «antes» que se mandarán al guardar.
  const leer = useCallback(async () => {
    let leida: Fila | null = null
    try {
      const fila = await leerRegistro(cliente, tabla, registro)
      if (!fila) setCarga({ tipo: 'no_existe' })
      else { leida = fila; setCarga({ tipo: 'ok', fila }); setTextos(textosDe(tabla, fila)) }
    } catch (e) {
      setCarga({ tipo: 'error', mensaje: (e as Error).message })
    }
    trasLeer.current?.(leida)
  }, [cliente, tabla, registro])
  useEffect(() => { void leer() }, [leer])

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    if (carga.tipo !== 'ok') return
    const original = carga.fila
    setAviso(null)
    setError(null)
    const d = diferencias(campos, original, textos)
    if ('error' in d) { setError(d.error); return }
    if (Object.keys(d.cambios).length === 0) { setAviso('No hay cambios que guardar.'); return }
    setOcupado(true)
    const k = clave.current.para(JSON.stringify([tabla, registro, d.cambios, d.antes]))
    const r = await editar(cliente, perfil.id, k, tabla, registro, d.cambios, d.antes)
    setOcupado(false)
    if (!r.error) {
      clave.current.olvidar()
      setAviso('Guardado.')
      await leer()
      return
    }
    if (esCambioAjeno(r)) {
      clave.current.olvidar()
      await leer()
      setError('Otra persona ha cambiado este dato desde que lo abriste. Se ha vuelto a cargar con sus valores actuales: revisa y vuelve a guardar.')
      return
    }
    if (esRechazoDefinitivo(r)) clave.current.olvidar()
    setError(textoError(r))
  }

  const deshacer = () => {
    if (carga.tipo === 'ok') setTextos(textosDe(tabla, carga.fila))
    setError(null); setAviso(null)
  }

  return { carga, textos, setTextos, aviso, setAviso, error, ocupado, leer, guardar, deshacer }
}
