// Iconos de los 13 tipos de trabajo, de la maqueta «Nuevo trabajo Premium V1.2» del administrador (15/12):
// trazo 1,55 en cuadrícula 24 × 24. [C-PC] PC-J
import type { CodigoTipo } from '../lib/nuevoTrabajo'

const TRAZOS: Record<CodigoTipo, string[]> = {
  MTO: ['M5.5 5h13A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5z', 'M16 3v4M8 3v4M3 10h18m-13 5 3 3 5-6'],
  MTP: ['M5.5 5h13A2.5 2.5 0 0 1 21 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5z', 'M8 3v4m8-4v4M3 10h18m-9 3v5m-2.5-2.5h5'],
  INC: ['M10.3 4.5a2 2 0 0 1 3.4 0l8 13.5A2 2 0 0 1 20 21H4a2 2 0 0 1-1.7-3zM12 9v4.5m0 3.5h.01'],
  DIA: ['M3.5 10.5a7 7 0 1 0 14 0a7 7 0 1 0-14 0', 'm15.5 15.5 5 5M6.5 11h2l1.5-3 2 5 1-2h1.5'],
  REP: ['M21 5.5a6 6 0 0 1-7.5 7.8L6 20.8a2 2 0 0 1-2.8-2.8l7.5-7.5A6 6 0 0 1 18.5 3L15 6.5 17.5 9z'],
  REM: ['M3 14v-3a9 9 0 0 1 18 0v3M3 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm18 0h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2zm-2 7c0 1.1-1 2-3 2h-4'],
  PRE: ['M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10zM13 3v7h7M8 13h4m-4 4h3m5-4v4m-2-2h4'],
  EST: ['M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4z', 'M7 16v-4m5 4V8m5 8v-6'],
  INS: ['M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-12 0zm6 9v4m-4 0h8'],
  DES: ['M6 3v4m6-4v4M4 7h10v3a5 5 0 0 1-10 0zm5 8v5m7-7 5 5m0-4v4h-4'],
  FAB: ['M3 21V10l6-4v6l6-4v4h6v9zM3 10V3h4v5M7 17h2m4 0h2m3 0h1'],
  ALQ: ['M4 8l8-5 8 5-8 5zM4 8v8l8 5 8-5V8M12 13v8M8 5.5l8 5', 'm18 2 3 1-1 3'],
  INT: ['M5.5 7h13A2.5 2.5 0 0 1 21 9.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-9A2.5 2.5 0 0 1 5.5 7z', 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18m-11 0v3h4v-3'],
}

export function IconoTipoTrabajo({ codigo }: { codigo: CodigoTipo }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={1.55} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false" data-icono-tipo={codigo}>
      {TRAZOS[codigo].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
