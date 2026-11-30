// Estilos de cada pantalla (app/src/estilos/<pantalla>.css). Se cargan todos solos: añadir una
// pantalla no toca este fichero, main.tsx ni estilos.css. Va en un módulo aparte porque Vite sube
// import.meta.glob al principio del fichero: en main.tsx se cargarían ANTES que los comunes.
import.meta.glob('./*.css', { eager: true })
