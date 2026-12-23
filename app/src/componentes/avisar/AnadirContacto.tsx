// Añadir el móvil o el correo del centro sin salir de la visita. Se guarda en el centro con la función y los permisos de Datos
// (fn_dato_editar: solo administración). La oficina no puede cambiarlo: lo deja pedido con la propuesta de corrección de
// siempre (fn_correccion_proponer), que administración acepta o rechaza. Aquí no se amplía ningún permiso.
import { useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { correoValido, numeroWhatsApp } from '../../lib/contactoAviso'
import { editar, esCambioAjeno, leerRegistro, proponer } from '../../lib/datosMaestros'
import { ClaveGuardado, esRechazoDefinitivo, textoError } from '../../lib/escritura'

const CAMPO = {
  telefono_movil: { nombre: 'móvil', error: 'Escribe un móvil: 9 cifras que empiecen por 6 o 7. Si es de otro país, con su prefijo (+33…).', tipo: 'tel' },
  email: { nombre: 'correo', error: 'Escribe un correo completo: nombre, arroba y dominio.', tipo: 'email' },
} as const

export function AnadirContacto({ cliente, usuarioId, rol, centroId, campo, corregir = false, alGuardar }: {
  cliente: SupabaseClient; usuarioId: string; rol: string; centroId: number; campo: keyof typeof CAMPO
  /** Ya hay un dato, pero no vale. */
  corregir?: boolean
  alGuardar: (texto: string) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [valor, setValor] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pedido, setPedido] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const clave = useRef(new ClaveGuardado())
  const c = CAMPO[campo]
  const admin = rol === 'administracion'

  async function guardar(ev: FormEvent) {
    ev.preventDefault()
    const v = valor.trim()
    if (campo === 'email' ? !correoValido(v) : v.length > 30 || !numeroWhatsApp(v)) { setError(c.error); return }
    setOcupado(true); setError(null)
    try {
      let r
      if (admin) {
        const fila = await leerRegistro(cliente, 'centros', String(centroId))
        if (!fila) { setError('No se encuentra el centro en Datos.'); return }
        const antes = { [campo]: fila[campo] ?? null }
        r = await editar(cliente, usuarioId, clave.current.para(JSON.stringify([centroId, campo, v, antes])), 'centros', String(centroId), { [campo]: v }, antes)
      } else {
        r = await proponer(cliente, usuarioId, clave.current.para(JSON.stringify([centroId, campo, v])), centroId, campo, v)
      }
      if (r.error) {
        if (esRechazoDefinitivo(r) || esCambioAjeno(r)) clave.current.olvidar()
        setError(esCambioAjeno(r) ? 'Otra persona acaba de cambiar este dato: vuelve a pulsar «Guardar».' : textoError(r))
        return
      }
      clave.current.olvidar()
      setAbierto(false)
      if (admin) alGuardar(`Guardado el ${c.nombre} del centro.`)
      else setPedido(true)
    } catch (e) {
      setError(`No se ha podido guardar: ${(e as Error).message}`)
    } finally { setOcupado(false) }
  }

  if (pedido) return <p className="av-nota" role="status">Pedido a administración. Cuando lo acepte en Datos, saldrá aquí.</p>
  if (!abierto) return <button type="button" className="secundario" onClick={() => setAbierto(true)}>{corregir ? 'Corregir' : 'Añadir'} {c.nombre}</button>
  return (
    <form className="av-anadir" aria-label={`Añadir ${c.nombre}`} noValidate onSubmit={(ev) => void guardar(ev)}>
      {!admin && <p className="av-nota">Los datos de los centros solo los cambia administración. Escríbelo aquí y se lo dejas pedido.</p>}
      <label className="campo">{campo === 'email' ? 'Correo del centro' : 'Móvil del centro'}
        <input type={c.tipo} value={valor} autoComplete="off" onChange={(e) => setValor(e.target.value)} />
      </label>
      {error && <p className="av-error" role="alert">{error}</p>}
      <div className="av-botones">
        <button type="submit" disabled={ocupado || !valor.trim()}>{ocupado ? 'Un momento…' : admin ? 'Guardar en el centro' : 'Pedirlo a administración'}</button>
        <button type="button" className="secundario" onClick={() => { setAbierto(false); setError(null) }}>Cancelar</button>
      </div>
    </form>
  )
}
