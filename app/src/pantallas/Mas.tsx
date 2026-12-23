// «Más» (técnico, móvil): todo lo que el técnico tiene en su menú y no va en la barra de abajo (Trabajos · Ruta · Equipos · Más),
// agrupado como en la maqueta MovilMas aprobada el 20/12/2026. La lista sale del registro de rutas (app/src/rutas/*.tsx): una pantalla
// nueva del técnico entra aquí sola, como una fila más, y ninguna desaparece. [C-MÓVIL]
// 21/12 (encargo 3A): «Clientes y centros» en «Consultar», activo solo si sus permisos le dejan abrir la pantalla de clientes y
// centros (hoy es de la oficina: sale desactivada, «próximamente»); y «Cerrar sesión» al final, el único sitio donde está en el
// móvil del técnico, con el aviso de anotaciones sin enviar de siempre.
// Móvil V1.2 · 1D (validado por administración el 23/12/2026): tarjeta de perfil arriba, grupos con las filas rápidas «mv-…» y, a la
// derecha, una píldora con texto: en «Mi jornada» el estado (Fuera / Trabajando / En pausa) si el registro está en marcha y la
// cuenta ficha; en «Enviado», la cola real (Al día / n pendientes / n no aplicadas). Solo LEE: aquí no se ficha ni se envía nada.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCola } from '../lib/cola/ProveedorCola'
import { useSesion } from '../lib/sesion'
import { MENU, enlacesMas, veEnlace } from '../rutas/registro'
import { CerrarSesion } from '../componentes/Usuario'
import { IconoMenu } from '../componentes/ui/IconoMenu'
import { FilaRapida, FilasRapidas, Pildora, TarjetaMovil, TituloSeccionMovil, type TonoMovil } from '../componentes/movil/PiezasMovil'
import { hoyMadrid, leerAjustes, leerFichajes, leerPersona, resumenDia } from '../lib/jornada'

export function Mas({ cliente }: { cliente?: SupabaseClient }) {
  const { estado } = useSesion()
  const { pendientes, anotaciones } = useCola()
  const tecnico = estado.tipo === 'dentro' && estado.perfil.rol === 'tecnico'
  const usuarioId = estado.tipo === 'dentro' ? estado.perfil.id : null
  const nombre = estado.tipo === 'dentro' ? estado.perfil.nombre : ''
  const rol = { oficina: false, tecnico, campo: tecnico, pc: false }
  const grupos = enlacesMas(rol)
  const jornada = useEstadoJornada(cliente, usuarioId)
  const rechazadas = anotaciones.filter((a) => a.estado === 'RECHAZADA').length
  // La pantalla de clientes y centros es «Datos» (app/src/rutas/datos.tsx). Si el registro de rutas no se la deja a este perfil, la
  // fila sale desactivada. No cambia permisos: solo decide si se ofrece el enlace.
  const clientes = MENU.find((m) => m.a === RUTA_CLIENTES_Y_CENTROS)
  const clientesActivo = !!clientes && veEnlace(clientes.para, rol)
  /** Lo que va a la derecha de cada fila (siempre con texto, nunca solo color). */
  const extra = (a: string) => {
    if (a === '/jornada' && jornada) return <Pildora tono={jornada.tono}>{jornada.texto}</Pildora>
    if (a === '/anotaciones') {
      if (rechazadas > 0) return <Pildora tono="alerta">{rechazadas} no aplicada{rechazadas > 1 ? 's' : ''}</Pildora>
      if (pendientes > 0) return <Pildora tono="aviso">{pendientes} pendiente{pendientes > 1 ? 's' : ''}</Pildora>
      return <Pildora tono="ok">Al día</Pildora>
    }
    return undefined
  }
  return (
    <section className="mas mas-v12">
      <h1>Más</h1>
      <TarjetaMovil className="mas-perfil" etiqueta="Tu cuenta">
        <span className="mas-perfil-icono" aria-hidden="true">{ICONO_PERSONA}</span>
        <span className="mas-perfil-texto">
          <strong>{nombre || 'Tu cuenta'}</strong>
          <small>Cuenta de técnico</small>
        </span>
      </TarjetaMovil>
      {grupos.map((g) => (
        <section key={g.clave} className="mas-grupo-v12" aria-label={g.titulo}>
          <TituloSeccionMovil>{g.titulo}</TituloSeccionMovil>
          <FilasRapidas etiqueta={`Accesos de ${g.titulo}`}>
            {g.items.map((m) => (
              <FilaRapida key={m.a} a={m.a} icono={m.icono && <IconoMenu nombre={m.icono} />} texto={m.texto} detalle={m.ayuda} extra={extra(m.a)} />
            ))}
            {g.clave === 'consultar' && <FilaClientesYCentros activo={clientesActivo} />}
          </FilasRapidas>
        </section>
      ))}
      <div className="mas-salir">
        <CerrarSesion fila />
      </div>
    </section>
  )
}

type EstadoJornadaMas = { tono: TonoMovil; texto: string }

/** Estado de la jornada para la píldora de «Mi jornada»: solo si el registro está en marcha y esta cuenta ficha. Misma regla que
 *  Mi jornada (fichajes vigentes de hoy y resumenDia). Sin conexión o si falla la lectura, sin píldora: mejor nada que algo falso. */
function useEstadoJornada(cliente: SupabaseClient | undefined, usuarioId: string | null): EstadoJornadaMas | null {
  const [valor, setValor] = useState<EstadoJornadaMas | null>(null)
  useEffect(() => {
    setValor(null)
    if (!cliente || !usuarioId || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    let vivo = true
    void (async () => {
      try {
        const ajustes = await leerAjustes(cliente)
        if (!ajustes?.activo) return
        const persona = await leerPersona(cliente, usuarioId)
        if (!persona?.ficha) return
        const hoy = hoyMadrid()
        const s = resumenDia(await leerFichajes(cliente, hoy, hoy, usuarioId)).situacion
        if (!vivo) return
        setValor(s === 'trabajando' ? { tono: 'ok', texto: 'Trabajando' } : s === 'en_pausa' ? { tono: 'aviso', texto: 'En pausa' } : { tono: 'neutra', texto: 'Fuera' })
      } catch { /* sin píldora */ }
    })()
    return () => { vivo = false }
  }, [cliente, usuarioId])
  return valor
}

const RUTA_CLIENTES_Y_CENTROS = '/datos'

function FilaClientesYCentros({ activo }: { activo: boolean }) {
  if (activo) return <FilaRapida a={RUTA_CLIENTES_Y_CENTROS} icono={ICONO_CLIENTES} texto="Clientes y centros" detalle="Datos de cada cliente y de sus centros" />
  return (
    <div className="mv-fila mas-fila-desactivada" aria-disabled="true" data-fila="clientes-y-centros">
      <span className="mv-icono-caja" aria-hidden="true">{ICONO_CLIENTES}</span>
      <span className="mv-fila-texto">
        <strong>Clientes y centros</strong>
        <small>Consultar sus datos desde el móvil</small>
      </span>
      <Pildora>Próximamente</Pildora>
    </div>
  )
}

/** Edificio (clientes y centros). SVG en línea, como el resto de iconos de «Más». */
const ICONO_CLIENTES = (
  <svg className="icono" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false" data-icono="clientes-centros">
    <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10" /><path d="M2 21h20" />
    <path d="M8 7h4" /><path d="M8 11h4" /><path d="M8 15h4" />
  </svg>
)

/** Persona (tarjeta de perfil). */
const ICONO_PERSONA = (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
)
