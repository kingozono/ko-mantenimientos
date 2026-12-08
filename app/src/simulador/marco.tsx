// Simulador del técnico (#271): lo que corre DENTRO del marco del móvil (marco-simulador.html).
// Es una entrada aparte de la app: no importa nunca el cliente real de Supabase (lib/supabase.ts), así que
// no lee la sesión de quien administra ni puede escribir en producción. Además:
//  · solo arranca dentro de un marco de la propia web (si se abre suelto, no hace nada);
//  · corta cualquier petición de red que no sea a la propia web (fetch y XMLHttpRequest);
//  · localStorage y sessionStorage van en memoria y la cola usa AlmacenMemoria: nada queda en el navegador
//    ni se mezcla con la cola o la caché reales; al reiniciar, desaparece.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '@fontsource/open-sans/latin-300.css'
import '@fontsource/open-sans/latin-400.css'
import '@fontsource/open-sans/latin-500.css'
import '@fontsource/open-sans/latin-600.css'
import '../tokens.css'
import '../estilos.css'
import '../estilos/pantallas'
import { aislar, marcoValido, type MensajeMarco, type MensajePanel } from './aislamiento'

const raiz = document.getElementById('raiz')!

function avisar(m: MensajeMarco) { window.parent.postMessage(m, window.location.origin) }

async function arrancar() {
  if (!marcoValido(window)) {
    raiz.textContent = 'La simulación solo se abre desde «Simular técnico en móvil», en administración.'
    return
  }
  const estado = aislar(window)
  raiz.textContent = 'Preparando la simulación (base de datos de prueba con datos ficticios)…'
  try {
    const [{ crearBdSimulada, listaMigraciones }, { crearClienteSimulado }, { TECNICO_SIMULADO }, { App }, { AlmacenMemoria }, { hoyEnEspana }] = await Promise.all([
      import('./bd'), import('./postgrest'), import('./escenario'), import('../App'), import('../lib/cola/almacen'), import('../lib/fechas'),
    ])
    const db = await crearBdSimulada(hoyEnEspana())
    const { cliente, peticiones } = await crearClienteSimulado(db, {
      usuarioId: TECNICO_SIMULADO, email: 'tecnico.simulado@example.com', sinRed: () => !estado.conectado,
    })
    window.addEventListener('message', (e: MessageEvent<MensajePanel>) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return
      if (e.data?.tipo === 'red') {
        estado.conectado = e.data.conectado
        window.dispatchEvent(new Event(e.data.conectado ? 'online' : 'offline'))
        avisar({ tipo: 'estado', peticiones: peticiones.length, bloqueadas: estado.bloqueadas.length, conectado: estado.conectado })
      }
    })
    // Cada segundo, al panel: cuántas peticiones ha atendido la base simulada y cuántas cortó el aislamiento.
    setInterval(() => avisar({ tipo: 'estado', peticiones: peticiones.length, bloqueadas: estado.bloqueadas.length, conectado: estado.conectado }), 1000)
    raiz.textContent = ''
    createRoot(raiz).render(
      <StrictMode>
        <MemoryRouter initialEntries={['/ruta']}>
          <App config={{ ok: true, url: 'https://simulacion.invalid', clave: 'simulacion' }} cliente={cliente} almacen={new AlmacenMemoria()} />
        </MemoryRouter>
      </StrictMode>,
    )
    avisar({ tipo: 'listo', migraciones: listaMigraciones.length, ultima: listaMigraciones[listaMigraciones.length - 1] ?? '' })
  } catch (e) {
    raiz.textContent = `No se pudo preparar la simulación: ${(e as Error).message}`
    avisar({ tipo: 'error', mensaje: (e as Error).message })
  }
}

void arrancar()
