// Vista prestada de administración (#252): SOLO LECTURA. Mientras administración ve la app como oficina o
// técnico, ninguna operación puede escribir: la sesión real es de administración y una pantalla que decide
// según el rol de la vista (p. ej. el técnico no manda precios) podría cambiar datos de otra forma que el rol
// real (dictamen del PR #257). Aquí se envuelve el cliente de Supabase: las lecturas pasan; altas, cambios,
// bajas, funciones que escriben, subidas y funciones del servidor devuelven un error claro sin llegar a la red.
import type { SupabaseClient } from '@supabase/supabase-js'

export const MENSAJE_SOLO_LECTURA = 'Vista de prueba: solo lectura. Vuelve a tu vista de administración para guardar cambios.'
export const CODIGO_SOLO_LECTURA = 'KOMTO_SOLO_LECTURA'

/** Funciones de la base de datos que solo leen (stable): se permiten en la vista prestada. */
// fn_trabajo_piezas_opciones (#545): solo lee las piezas del modelo y lo anotado (función STABLE); la vista prestada puede verlas.
export const RPC_LECTURA = new Set(['fn_equipos_para_recogida', 'fn_pedido_lineas_propuesta', 'fn_pedido_borrador_abrir', 'fn_trabajo_piezas_opciones', 'fn_modelo_coberturas',
  'fn_tarifa_lista', 'fn_plan_precios', 'fn_pedido_propuesta',
  'fn_trabajo_checks_opciones'])
const ESCRITURA_TABLA = new Set(['insert', 'update', 'upsert', 'delete'])
const ESCRITURA_DEPOSITO = new Set(['upload', 'update', 'remove', 'move', 'copy', 'uploadToSignedUrl', 'createSignedUploadUrl'])

const error = () => ({ data: null, error: { message: MENSAJE_SOLO_LECTURA, code: CODIGO_SOLO_LECTURA }, status: 403, statusText: 'Solo lectura', count: null })

/** Resultado rechazado que admite encadenar (.select(), .setHeader(), .single()…) como supabase-js. */
function rechazo(): unknown {
  const r: unknown = new Proxy(function () { /* encadenable */ }, {
    get(_t, p) {
      if (p === 'then') return (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(error()).then(ok, ko)
      if (p === 'catch' || p === 'finally') return (f: () => unknown) => Promise.resolve(error())[p as 'finally'](f)
      return () => r
    },
    apply: () => r,
  })
  return r
}

export function clienteSoloLectura(cliente: SupabaseClient): SupabaseClient {
  return new Proxy(cliente, {
    get(t, p, rec) {
      if (p === 'rpc') {
        return (fn: string, ...resto: unknown[]) =>
          RPC_LECTURA.has(fn) ? (t.rpc as (...a: unknown[]) => unknown)(fn, ...resto) : rechazo()
      }
      if (p === 'from') {
        return (tabla: string) => {
          const q = t.from(tabla)
          return new Proxy(q, { get: (qt, qp, qr) => (ESCRITURA_TABLA.has(String(qp)) ? () => rechazo() : Reflect.get(qt, qp, qr)) })
        }
      }
      if (p === 'storage') {
        const s = t.storage
        return new Proxy(s, {
          get: (st, sp, sr) => sp === 'from'
            ? (dep: string) => { const b = st.from(dep); return new Proxy(b, { get: (bt, bp, br) => (ESCRITURA_DEPOSITO.has(String(bp)) ? () => rechazo() : Reflect.get(bt, bp, br)) }) }
            : Reflect.get(st, sp, sr),
        })
      }
      if (p === 'functions') return { invoke: () => rechazo() }
      return Reflect.get(t, p, rec)
    },
  })
}
