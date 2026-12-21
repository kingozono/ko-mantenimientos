// «Más» (técnico, móvil): todo lo que el técnico tiene en su menú y no va en la barra de abajo (Ruta · Trabajos · Más), agrupado
// como en la maqueta MovilMas aprobada el 20/12/2026. La lista sale del registro de rutas (app/src/rutas/*.tsx): una pantalla nueva
// del técnico entra aquí sola, como una fila más, y ninguna desaparece. Solo enlaces: no lee ni escribe datos. [C-MÓVIL]
import { Link } from 'react-router-dom'
import { useCola } from '../lib/cola/ProveedorCola'
import { useSesion } from '../lib/sesion'
import { enlacesMas } from '../rutas/registro'
import { IconoMenu } from '../componentes/ui/IconoMenu'

export function Mas() {
  const { estado } = useSesion()
  const { pendientes } = useCola()
  const tecnico = estado.tipo === 'dentro' && estado.perfil.rol === 'tecnico'
  const grupos = enlacesMas({ oficina: false, tecnico, campo: tecnico, pc: false })
  return (
    <section className="mas">
      <h1>Más</h1>
      {grupos.map((g) => (
        <section key={g.clave} className="mas-grupo" aria-labelledby={`mas-${g.clave}`}>
          <h2 id={`mas-${g.clave}`} className="mas-titulo">{g.titulo}</h2>
          <ul className="lista-limpia">
            {g.items.map((m) => (
              <li key={m.a}>
                <Link to={m.a} className="mas-fila">
                  <span className="mas-icono">{m.icono && <IconoMenu nombre={m.icono} />}</span>
                  <span className="mas-texto">
                    <strong>{m.texto}</strong>
                    {m.ayuda && <span className="mas-nota">{m.ayuda}</span>}
                  </span>
                  {/* Lo pendiente de enviar se ve donde se mira: en «Enviado». */}
                  {m.a === '/anotaciones' && pendientes > 0 && <span className="insignia insignia-aviso">{pendientes} por enviar</span>}
                  <svg className="mas-flecha" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.75}
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6" /></svg>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}
