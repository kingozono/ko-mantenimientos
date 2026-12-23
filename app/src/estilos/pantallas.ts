// Estilos de cada pantalla (app/src/estilos/<pantalla>.css). Se cargan todos solos: añadir una
// pantalla no toca este fichero, main.tsx ni estilos.css. Va en un módulo aparte porque Vite sube
// import.meta.glob al principio del fichero: en main.tsx se cargarían ANTES que los comunes.
// Letra Inter, alojada en la propia app (@fontsource, sin CDN): cumple la CSP font-src 'self' y va sin conexión.
import '@fontsource/inter/latin-300.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import.meta.glob('./*.css', { eager: true })
