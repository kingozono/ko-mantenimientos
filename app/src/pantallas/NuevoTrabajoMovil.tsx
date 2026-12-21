// «Nuevo trabajo» del técnico en el móvil (encargo 3A; decisiones de administración del 21/12/2026). [C-MÓVIL]
// Solo elegir el tipo: 4 destacados (Reparación, Incidencia, Presupuesto, Diagnóstico) y «Otros tipos» con todo el catálogo menos
// Mantenimiento (el mantenimiento puntual sí entra). Los tipos salen del catálogo (lib/tiposTrabajo.ts → trabajo_tipos), nunca de
// una lista escrita aquí (R6). «Presupuesto» y «Diagnóstico» abrirán una Reparación en esa fase (decisión 1 bis del 21/12).
// TODAVÍA NO CREA NADA: faltan en la base la marca «creado desde el móvil», el estado «pendiente de confirmar» y las fases de la
// reparación (encargos 2B y 2C). El botón de crear sale desactivado con la explicación; no simula éxito ni escribe en la cola.
// No es `trabajos/nuevo` (la de la oficina): esta pantalla no comparte ruta, permisos ni lógica con ella.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { IconoTipoTrabajo } from '../componentes/IconoTipoTrabajo'
import { nombreTipo, useCatalogoCompleto } from '../lib/tiposTrabajo'
import type { CodigoTipo, TipoTrabajo } from '../lib/nuevoTrabajo'

/** Los cuatro destacados, en este orden (decisión de administración). Solo se elige cuáles van arriba: el nombre de cada uno sale
 *  del catálogo. `fase`: abrirá una Reparación en esa fase en lugar de un trabajo de su tipo. */
export const DESTACADOS: { codigo: CodigoTipo; fase?: string }[] = [
  { codigo: 'REP' }, { codigo: 'INC' }, { codigo: 'PRE', fase: 'presupuesto' }, { codigo: 'DIA', fase: 'diagnóstico' },
]
/** El mantenimiento periódico (con plan) no lo abre el técnico: lo abre la oficina desde el plan. */
const esMantenimiento = (t: TipoTrabajo) => t.tipo_valor === 'MANTENIMIENTO'

export const TEXTO_PROXIMAMENTE = 'Próximamente: la oficina tiene que confirmar los trabajos que se abren desde el móvil, y eso todavía no está preparado. Por ahora no se crea nada: si lo necesitas ya, pide a la oficina que lo abra.'

type Elegido = { codigo: CodigoTipo; nombre: string; fase?: string }

export function NuevoTrabajoMovil({ cliente }: { cliente: SupabaseClient }) {
  const { tipos } = useCatalogoCompleto(cliente)
  const [elegido, setElegido] = useState<Elegido | null>(null)
  const nombreDe = (codigo: CodigoTipo) => tipos.find((t) => t.codigo === codigo)?.nombre ?? nombreTipo(codigo)
  const reparacion = nombreDe('REP')
  const destacados = DESTACADOS.map((d) => ({ ...d, nombre: nombreDe(d.codigo) }))
  const otros = tipos.filter((t) => !esMantenimiento(t) && !DESTACADOS.some((d) => d.codigo === t.codigo))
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

      <section aria-labelledby="nm-destacados">
        <h2 id="nm-destacados" className="nm-titulo">Lo más habitual</h2>
        <div className="nm-destacados" role="group" aria-label="Tipos destacados">
          {destacados.map((d) => (
            <button key={d.codigo} type="button" className="nm-tipo nm-destacado" aria-pressed={esElegido(d.codigo)} data-tipo={d.codigo}
              onClick={() => elegir(d)}>
              <span className="nm-icono"><IconoTipoTrabajo codigo={d.codigo} /></span>
              <strong>{d.nombre}</strong>
              {d.fase && <span className="nm-nota">Abrirá una {reparacion} en fase de {d.fase}</span>}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="nm-otros">
        <h2 id="nm-otros" className="nm-titulo">Otros tipos</h2>
        <ul className="lista-limpia nm-otros">
          {otros.map((t) => (
            <li key={t.codigo}>
              <button type="button" className="nm-tipo nm-otro" aria-pressed={esElegido(t.codigo)} data-tipo={t.codigo}
                onClick={() => elegir({ codigo: t.codigo, nombre: t.nombre })}>
                <span className="nm-icono"><IconoTipoTrabajo codigo={t.codigo} /></span>
                <span className="nm-texto"><strong>{t.nombre}</strong><span className="nm-nota">{t.descripcion}</span></span>
              </button>
            </li>
          ))}
        </ul>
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
