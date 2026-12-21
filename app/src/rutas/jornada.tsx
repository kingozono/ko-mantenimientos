import { SoloOficina } from '../componentes/Guardas'
import { MiJornada } from '../pantallas/MiJornada'
import { RegistroJornada } from '../pantallas/RegistroJornada'
import type { RutaPantalla } from './tipos'

// Registro de jornada (#541). «Mi jornada»: toda persona con cuenta (ficha solo quien esté dada de alta; mientras el
// registro no esté en marcha, dice «Próximamente»). «Registro de jornada»: la configura administración; la oficina la ve.
export const rutas: RutaPantalla[] = [
  { ruta: 'jornada', elemento: ({ cliente, perfil }) => <MiJornada cliente={cliente} perfil={perfil} />,
    menu: { texto: 'Mi jornada', orden: 96, para: 'todos', mas: 'mi-dia', icono: 'reloj', ayuda: 'Fichar la entrada, las pausas y la salida, y ver tu historial' } },
  { ruta: 'registro-jornada', elemento: ({ cliente, perfil }) => <SoloOficina><RegistroJornada cliente={cliente} perfil={perfil} /></SoloOficina>,
    menu: { grupo: 'configurar', texto: 'Registro de jornada', orden: 92, para: 'oficina', donde: 'pc', icono: 'reloj-lista', ayuda: 'Poner en marcha el fichaje, quién ficha, correcciones e informe del mes' } },
]
