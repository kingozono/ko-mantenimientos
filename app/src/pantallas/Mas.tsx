// «Más» (técnico, móvil): todo lo que el técnico tiene en su menú y no va en la barra de abajo (Ruta · Trabajos · Equipos · Más),
// agrupado como en la maqueta MovilMas aprobada el 20/12/2026. La lista sale del registro de rutas (app/src/rutas/*.tsx): una pantalla
// nueva del técnico entra aquí sola, como una fila más, y ninguna desaparece. Solo enlaces: no lee ni escribe datos. [C-MÓVIL]
// 21/12 (encargo 3A): «Clientes y centros» en «Consultar», activo solo si sus permisos le dejan abrir la pantalla de clientes y
// centros (hoy es de la oficina: sale desactivada, «próximamente»); y «Cerrar sesión» al final, el único sitio donde está en el
// móvil del técnico, con el aviso de anotaciones sin enviar de siempre.
import { Link } from 'react-router-dom'
import { useCola } from '../lib/cola/ProveedorCola'
import { useSesion } from '../lib/sesion'
import { MENU, enlacesMas, veEnlace } from '../rutas/registro'
import { CerrarSesion } from '../componentes/Usuario'
import { IconoMenu } from '../componentes/ui/IconoMenu'

export function Mas() {
  const { estado } = useSesion()
  const { pendientes } = useCola()
  const tecnico = estado.tipo === 'dentro' && estado.perfil.rol === 'tecnico'
  const rol = { oficina: false, tecnico, campo: tecnico, pc: false }
  const grupos = enlacesMas(rol)
  // La pantalla de clientes y centros es «Datos» (app/src/rutas/datos.tsx). Si el registro de rutas no se la deja a este perfil, la
  // fila sale desactivada. No cambia permisos: solo decide si se ofrece el enlace.
  const clientes = MENU.find((m) => m.a === RUTA_CLIENTES_Y_CENTROS)
  const clientesActivo = !!clientes && veEnlace(clientes.para, rol)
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
            {g.clave === 'consultar' && <FilaClientesYCentros activo={clientesActivo} />}
          </ul>
        </section>
      ))}
      <div className="mas-salir">
        <CerrarSesion fila />
      </div>
    </section>
  )
}

const RUTA_CLIENTES_Y_CENTROS = '/datos'

function FilaClientesYCentros({ activo }: { activo: boolean }) {
  const contenido = (
    <>
      <span className="mas-icono">{ICONO_CLIENTES}</span>
      <span className="mas-texto">
        <strong>Clientes y centros</strong>
        <span className="mas-nota">{activo ? 'Datos de cada cliente y de sus centros' : 'Próximamente: consultar clientes y centros desde el móvil'}</span>
      </span>
    </>
  )
  return (
    <li>
      {activo
        ? <Link to={RUTA_CLIENTES_Y_CENTROS} className="mas-fila">{contenido}</Link>
        : <div className="mas-fila mas-fila-desactivada" aria-disabled="true" data-fila="clientes-y-centros">
            {contenido}<span className="insignia insignia-neutra">Próximamente</span>
          </div>}
    </li>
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
