// «Más» del móvil de administración (23/12/2026): el resto del menú, por los mismos apartados que en el PC, más el trabajo de técnico,
// «Ver como» y «Cerrar sesión». La lista sale del registro de rutas (lib/movilAdmin.ts): ninguna pantalla se queda sin acceso.
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { FilaRapida, FilasRapidas } from '../../componentes/movil/PiezasMovil'
import { CabeceraMovil } from '../../componentes/movilAdmin/Piezas'
import { IconoMenu } from '../../componentes/ui/IconoMenu'
import { CerrarSesion, ETIQUETA_ROL, VerComo } from '../../componentes/Usuario'
import { gruposMasAdmin, useMovilAdmin } from '../../lib/movilAdmin'
import { useSesion, type Perfil } from '../../lib/sesion'

export function MenuMovil({ perfil }: { perfil: Perfil }) {
  const { cambiarVista } = useSesion()
  const navegar = useNavigate()
  if (!useMovilAdmin()) return <Navigate to="/" replace />
  return (
    <div className="ma fv">
      <CabeceraMovil titulo="Más" sub={`${perfil.nombre} · ${ETIQUETA_ROL[perfil.rol]}`} />
      {gruposMasAdmin().map((g) => (
        <section key={g.clave} className="ma-zona ma-menu" aria-label={g.titulo}>
          <div className="ma-zona-cab"><h2>{g.titulo}</h2></div>
          {g.clave === 'campo' ? (
            <FilasRapidas etiqueta={g.titulo}>
              {g.items.map((m) => <FilaRapida key={m.a} a={m.a} icono={m.icono && <IconoMenu nombre={m.icono} />} texto={m.texto} detalle={m.ayuda} />)}
            </FilasRapidas>
          ) : (
            <nav className="ma-casillas" aria-label={g.titulo}>
              {g.items.map((m) => <Link key={m.a} to={m.a}>{m.icono && <span className="mv-icono-caja" aria-hidden="true"><IconoMenu nombre={m.icono} /></span>}{m.texto}</Link>)}
            </nav>
          )}
        </section>
      ))}
      <section className="ma-zona ma-ver-como" aria-label="Ver como">
        <VerComo rol={perfil.rol} alCambiar={(v) => { cambiarVista(v); navegar('/') }} />
        <p className="suave">Enseña la app como la ve otra persona, sin poder cambiar nada. Arriba tendrás «Volver a mi vista».</p>
      </section>
      <CerrarSesion fila />
    </div>
  )
}
