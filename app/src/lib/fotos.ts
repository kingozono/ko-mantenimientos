// Preparar una foto en el móvil (#41) antes de guardarla en la cola: se reduce a 1600 px como
// mucho y se pasa a JPEG (unos cientos de KB: cabe muchas sin cobertura y sube rápido), y se saca
// una miniatura para verla en la lista. Si el navegador no puede reducirla, va la original
// (JPEG, PNG o WebP) siempre que no pase de 8 MB (el límite del depósito).
import type { FotoGuardada } from './cola/tipos'
import { EXTENSION } from './cola/fotos'

export const LADO_MAXIMO = 1600
export const MAXIMO_BYTES = 8 * 1024 * 1024

export type FotoPreparada = FotoGuardada & { miniatura: string | null }

function leerDatos(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer()
  return new Promise((ok, mal) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as ArrayBuffer)
    r.onerror = () => mal(r.error)
    r.readAsArrayBuffer(b)
  })
}

async function reducir(archivo: Blob, lado: number, calidad: number): Promise<{ blob: Blob; url: string } | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  const img = await createImageBitmap(archivo)
  const escala = Math.min(1, lado / Math.max(img.width, img.height))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(img.width * escala))
  lienzo.height = Math.max(1, Math.round(img.height * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height)
  img.close?.()
  const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', calidad))
  return blob ? { blob, url: lienzo.toDataURL('image/jpeg', 0.7) } : null
}

export async function prepararFoto(archivo: File): Promise<FotoPreparada> {
  try {
    const grande = await reducir(archivo, LADO_MAXIMO, 0.82)
    if (grande && grande.blob.size <= MAXIMO_BYTES) {
      const mini = await reducir(archivo, 160, 0.7).catch(() => null)
      return { datos: await leerDatos(grande.blob), tipo: 'image/jpeg', miniatura: mini?.url ?? null }
    }
  } catch { /* el navegador no la sabe reducir: va la original si se puede */ }
  if (!EXTENSION[archivo.type]) throw new Error('Formato de foto no admitido: usa JPEG, PNG o WebP.')
  if (archivo.size > MAXIMO_BYTES) throw new Error('La foto pesa más de 8 MB.')
  return { datos: await leerDatos(archivo), tipo: archivo.type, miniatura: null }
}
