// «Nuevo trabajo» del técnico en el móvil (encargo 3A; decisiones de administración del 21/12 y del 23/12/2026). [C-MÓVIL]
// Solo elegir el tipo, entre los CUATRO que puede abrir el técnico (decisión de administración del 23/12), en este orden:
// Reparación, Diagnóstico, Instalación y Trabajo interno. No hay bloque «Otros tipos». El nombre de cada uno sale del catálogo
// (lib/tiposTrabajo.ts → trabajo_tipos), nunca de un texto escrito aquí (R6); aquí solo se elige cuáles se ofrecen.
// «Diagnóstico» abrirá una Reparación en esa fase (decisión 1 bis del 21/12).
// Fuera del móvil (23/12): Presupuesto (lo hace la oficina con el detalle del diagnóstico; en el móvil basta con el diagnóstico),
// Incidencia (pasa a ser el Expediente SAT, #588, con su propio acceso más adelante) y el resto del catálogo. En la oficina
// (trabajos/nuevo) todo sigue igual.
// TODAVÍA NO CREA NADA: faltan en la base la marca «creado desde el móvil», el estado «pendiente de confirmar», las fases de la
// reparación y los permisos para crear desde el móvil (encargo aparte con BD). El botón de crear sale desactivado con la
// explicación; no simula éxito ni escribe en la cola.
// No es `trabajos/nuevo` (la de la oficina): esta pantalla no comparte ruta, permisos ni lógica con ella.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { nombreTipo, useCatalogoCompleto } from '../lib/tiposTrabajo'
import type { CodigoTipo } from '../lib/nuevoTrabajo'

/** Los cuatro tipos que abre el técnico, en este orden (decisión de administración del 23/12). Solo se elige cuáles se ofrecen:
 *  el nombre de cada uno sale del catálogo. `fase`: abrirá una Reparación en esa fase en lugar de un trabajo de su tipo. */
export const TIPOS_TECNICO: { codigo: CodigoTipo; fase?: string }[] = [
  { codigo: 'REP' }, { codigo: 'DIA', fase: 'diagnóstico' }, { codigo: 'INS' }, { codigo: 'INT' },
]

export const TEXTO_PROXIMAMENTE = 'Próximamente: la oficina tiene que confirmar los trabajos que se abren desde el móvil, y eso todavía no está preparado. Por ahora no se crea nada: si lo necesitas ya, pide a la oficina que lo abra.'

type Elegido = { codigo: CodigoTipo; nombre: string; fase?: string }

export function NuevoTrabajoMovil({ cliente }: { cliente: SupabaseClient }) {
  const { tipos } = useCatalogoCompleto(cliente)
  const [elegido, setElegido] = useState<Elegido | null>(null)
  const nombreDe = (codigo: CodigoTipo) => tipos.find((t) => t.codigo === codigo)?.nombre ?? nombreTipo(codigo)
  const reparacion = nombreDe('REP')
  const opciones = TIPOS_TECNICO.map((d) => ({ ...d, nombre: nombreDe(d.codigo) }))
  const esElegido = (codigo: CodigoTipo) => elegido?.codigo === codigo
  const elegir = (e: Elegido) => setElegido(esElegido(e.codigo) ? null : e)

  return (
    <section className="nuevo-movil">
      <p className="nm-volver"><Link to="/mis-trabajos">← Mis trabajos</Link></p>
      <h1>Nuevo trabajo</h1>
      <p className="suave">Elige qué vas a abrir. Quedará a tu nombre y la oficina lo revisará antes de seguir.</p>

      <p className="nm-aviso" role="note">
        <strong>Todavía no se pueden abrir trabajos desde el móvil.</strong> Puedes ver los tipos que tendrás, pero no se guarda nada.
      </p>

      <section aria-labelledby="nm-tipos">
        <h2 id="nm-tipos" className="nm-titulo">Tipo de trabajo</h2>
        <div className="nm-destacados" role="group" aria-label="Tipos de trabajo">
          {opciones.map((d) => (
            <button key={d.codigo} type="button" className="nm-tipo nm-destacado" aria-pressed={esElegido(d.codigo)} data-tipo={d.codigo}
              onClick={() => elegir(d)}>
              <span className="nm-icono"><IconoTipoTrabajo codigo={d.codigo} /></span>
              <strong>{d.nombre}</strong>
              {d.fase && <span className="nm-nota">Abrirá una {reparacion} en fase de {d.fase}</span>}
            </button>
          ))}
        </div>
      </section>

      <div className="nm-pie">
        {elegido && (
          <p className="nm-elegido" role="status">
            Has elegido <strong>{elegido.nombre}</strong>{elegido.fase ? `: se abrirá como ${reparacion} en fase de ${elegido.fase}.` : '.'}
          </p>
        )}
        {/* Una sola acción principal, desactivada mientras la base no lo permita: nunca simula que se ha creado. */}
        <button type="button" className="nm-crear" disabled aria-describedby="nm-proximamente">Crear trabajo</button>
        <p id="nm-proximamente" className="nm-proximamente">{TEXTO_PROXIMAMENTE}</p>
      </div>
    </section>
  )
}
