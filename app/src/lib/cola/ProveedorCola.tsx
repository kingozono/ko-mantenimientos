// La cola en la app: guardar anotaciones y enviarlas cuando haya red y sesión.
// Se envía al anotar, al abrir la app, al volver la cobertura, al volver a la app y cada 20 s
// mientras quede algo pendiente. Nunca dos envíos a la vez (ni entre pestañas).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AlmacenIndexedDB, pedirPersistencia, type Almacen, type AvisoAlmacen } from './almacen'
import { enviarConSupabase, enviarPendientes, limpiarAntiguas, type EnviarRpc } from './envio'
import type { Anotacion, DatosJustificante, MotivoParada, Operacion, TablaFoto } from './tipos'
import { prepararFoto } from '../fotos'

function leerBlob(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer()
  return new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => mal(r.error); r.readAsArrayBuffer(b) })
}

type ValorCola = {
  /** Anotaciones de este usuario en el móvil (las más recientes primero). */
  anotaciones: Anotacion[]
  pendientes: number
  /** Anotaciones pendientes de OTRA cuenta en este móvil (se envían cuando esa cuenta entre). */
  pendientesOtros: number
  enviando: boolean
  parada: MotivoParada
  anotar: (operacion: Operacion, args: Record<string, unknown>, descripcion: string) => Promise<string>
  /** Foto (#41): se reduce, se guarda en el móvil y entra en la cola; se envía sola cuando hay red. */
  anotarFoto: (tabla: TablaFoto, registroId: number, archivo: File, descripcion: string) => Promise<string>
  /** Justificante (#320) de la recogida o entrega anotada con `operacion` (su clave): firma PNG o motivo de «Sin firma». */
  anotarJustificante: (datos: DatosJustificante, firma: Blob | null, descripcion: string) => Promise<string>
  enviarAhora: () => Promise<void>
}

const Contexto = createContext<ValorCola | null>(null)

export function useCola(): ValorCola {
  const v = useContext(Contexto)
  if (!v) throw new Error('useCola fuera de <ProveedorCola>')
  return v
}

/** Como useCola, pero sin cola (pantalla montada sola) devuelve null en lugar de fallar. */
export function useColaSiHay(): ValorCola | null {
  return useContext(Contexto)
}

let ultimoOrden = 0
function siguienteOrden(existentes: Anotacion[]): number {
  const max = existentes.reduce((m, a) => Math.max(m, a.orden), 0)
  ultimoOrden = Math.max(Date.now(), max + 1, ultimoOrden + 1)
  return ultimoOrden
}

type Props = {
  cliente: SupabaseClient
  /** Usuario con sesión válida; null si no hay sesión (no se envía nada). */
  usuarioId: string | null
  almacen?: Almacen
  enviar?: EnviarRpc
  intervaloMs?: number
  /**
   * El servidor dice que la sesión de `usuario` caducó (#33). Recibe si se permite renovarla una vez y
   * dice qué pasó: 'renovada' → se reenvía sin pedir entrar; 'sin_red' → se reintenta como sin red;
   * 'fuera' → se pide entrar (lo pendiente sigue en el móvil y sale al volver a entrar).
   */
  alCaducarSesion?: (usuario: string, permitirRenovar: boolean) => Promise<'renovada' | 'sin_red' | 'fuera'>
  /** Vista prestada de administración (#252): no se anota nada; anotar falla con este mensaje. */
  soloLectura?: string | null
  children: ReactNode
}

export function ProveedorCola({ cliente, usuarioId, almacen: almacenProp, enviar: enviarProp, intervaloMs = 20_000, alCaducarSesion, soloLectura = null, children }: Props) {
  // #F-14: el envío y la lectura de la cola son asíncronos y su cadena de promesas sobrevive al
  // desmontaje (al cerrar la app, al cambiar de pantalla o al terminar una prueba). Lo que llegaba
  // tarde seguía tocando el estado de un componente que ya no existe. En el navegador no se nota;
  // en las pruebas, si para entonces el entorno ya se ha cerrado, revienta con «window is not
  // defined» y tumba la ejecución entera aunque todas las pruebas hayan pasado.
  //
  // Qué impide esta marca y qué no. Impide lo VISUAL posterior al desmontaje: actualizar el estado
  // y releer el almacén para pintar. NO impide que termine lo que ya estaba enviándose, ni que su
  // resultado se guarde: un envío cortado a medias perdería la confirmación del servidor y la
  // anotación se reenviaría. Así que después de desmontar todavía se guarda el resultado de lo que
  // estaba en vuelo, y todavía se lee el almacén para el recuento final de ese envío; lo que no
  // vuelve a ocurrir es la relectura para pintar. El reintento periódico sí se corta: su
  // `setInterval` se limpia al desmontar.
  const vivo = useRef(true)
  useEffect(() => {
    vivo.current = true
    return () => { vivo.current = false }
  }, [])
  const [avisoAlmacen, setAvisoAlmacen] = useState<AvisoAlmacen>(null)
  const almacen = useMemo(() => almacenProp ?? new AlmacenIndexedDB(indexedDB, (a) => {
    if (!vivo.current) return                           // #F-14
    setAvisoAlmacen(a)
    if (a === null) void releerRef.current?.()          // al desbloquearse, se ve lo guardado
  }), [almacenProp])
  const releerRef = useRef<(() => Promise<void>) | null>(null)
  const enviar = useMemo(() => enviarProp ?? enviarConSupabase(cliente, almacen), [enviarProp, cliente, almacen])
  const [todas, setTodasEstado] = useState<Anotacion[]>([])
  const [enviando, setEnviandoEstado] = useState(false)
  const [parada, setParadaEstado] = useState<MotivoParada>(null)
  // Envoltorios: no se actualiza el estado de una cola ya desmontada.
  const setTodas = useCallback((v: Anotacion[]) => { if (vivo.current) setTodasEstado(v) }, [])
  const setEnviando = useCallback((v: boolean) => { if (vivo.current) setEnviandoEstado(v) }, [])
  const setParada = useCallback((v: MotivoParada) => { if (vivo.current) setParadaEstado(v) }, [])
  const cadena = useRef<Promise<void>>(Promise.resolve())
  const usuarioRef = useRef(usuarioId)
  usuarioRef.current = usuarioId
  const caducada = useRef(alCaducarSesion)
  caducada.current = alCaducarSesion
  // Una sola renovación seguida: si tras renovar el servidor vuelve a decir «caducada», se pide entrar.
  const renovaciones = useRef(0)

  const releer = useCallback(async () => {
    if (!vivo.current) return                           // #F-14: desmontada, no hay nada que pintar
    const l = await almacen.todas()
    setTodas(l)
  }, [almacen, setTodas])
  releerRef.current = releer

  const enviarAhoraRef = useRef<(() => Promise<void>) | null>(null)
  const enviarAhora = useCallback((): Promise<void> => {
    // En cola detrás del envío anterior: nunca dos a la vez en esta pestaña.
    cadena.current = cadena.current.then(async () => {
      const usuario = usuarioRef.current
      if (!usuario) return
      let otraVez = false
      const tarea = async () => {
        // Puede haber cambiado la cuenta mientras se esperaba el turno (o el bloqueo entre pestañas).
        if (usuarioRef.current !== usuario) return
        setEnviando(true)
        try {
          const r = await enviarPendientes(almacen, enviar, usuario, () => usuarioRef.current === usuario)
          setParada(r.parada)
          if (r.parada !== 'SESION') renovaciones.current = 0
          else if (caducada.current) {
            const permitir = renovaciones.current === 0
            renovaciones.current += 1
            const res = await caducada.current(usuario, permitir)
            if (res === 'renovada') { setParada(null); otraVez = true }
            else if (res === 'sin_red') { renovaciones.current = 0; setParada('SIN_RED') }
          }
        } finally {
          setEnviando(false)
          await releer()
        }
      }
      // Entre pestañas: un solo envío a la vez (si el navegador lo permite).
      const locks = (navigator as Navigator & { locks?: LockManager }).locks
      if (locks?.request) await locks.request('ko-mto-cola', tarea)
      else await tarea()
      // Sesión renovada: se reenvía lo pendiente (detrás, en la misma cadena).
      if (otraVez && usuarioRef.current === usuario) queueMicrotask(() => void enviarAhoraRef.current?.())
    }).catch(() => { /* un fallo de almacenamiento no debe romper la cadena */ })
    return cadena.current
  }, [almacen, enviar, releer])
  enviarAhoraRef.current = enviarAhora

  const crear = useCallback(async (
    operacion: Operacion, args: Record<string, unknown>, descripcion: string,
    foto?: Awaited<ReturnType<typeof prepararFoto>>,
    /** Cuenta que empezó la anotación (p. ej. antes de preparar una foto, que tarda): si ya no es la
     *  de la sesión, no se guarda nada a nombre de nadie. */
    usuarioEsperado?: string,
  ) => {
    const usuario = usuarioEsperado ?? usuarioRef.current
    if (!usuario) throw new Error('Sin sesión no se puede anotar')
    if (usuarioRef.current !== usuario) throw new Error('La sesión ha cambiado de cuenta: no se ha anotado. Vuelve a intentarlo.')
    const orden = siguienteOrden(await almacen.todas())
    // Antes de guardar: la cuenta sigue siendo la misma (en la app y en la sesión guardada de Supabase,
    // que otra pestaña puede haber cambiado). Si no, no se guarda nada a nombre de nadie.
    // (Una sesión que no se puede leer, p. ej. sin red con el token caducado, no impide anotar:
    // el envío vuelve a comprobar la cuenta con el token.)
    const { data } = await cliente.auth.getSession().catch(() => ({ data: { session: null } }))
    if (usuarioRef.current !== usuario || (data.session && data.session.user.id !== usuario)) {
      throw new Error('La sesión ha cambiado de cuenta: no se ha anotado. Vuelve a intentarlo.')
    }
    const clave = crypto.randomUUID()
    // La foto, antes que su anotación: el envío nunca ve una anotación de foto sin su fichero.
    if (foto) await almacen.guardarFoto(clave, { datos: foto.datos, tipo: foto.tipo })
    const a: Anotacion = {
      clave,
      operacion,
      args,
      hecho_en: new Date().toISOString(),
      usuario_id: usuario,
      descripcion,
      orden,
      estado: 'PENDIENTE',
      intentos: 0,
      ...(foto?.miniatura ? { miniatura: foto.miniatura } : {}),
    }
    await almacen.guardar(a)           // primero en el móvil; después, si hay red, al servidor
    await releer()
    void enviarAhora()
    return a.clave
  }, [almacen, releer, enviarAhora, cliente])

  const anotar = useCallback(async (operacion: Operacion, args: Record<string, unknown>, descripcion: string) => {
    if (soloLectura) throw new Error(soloLectura)
    return crear(operacion, args, descripcion)
  }, [crear, soloLectura])

  const anotarFoto = useCallback(async (tabla: TablaFoto, registroId: number, archivo: File, descripcion: string) => {
    if (soloLectura) throw new Error(soloLectura)
    // La cuenta se fija ANTES de preparar la foto (reducirla tarda): si mientras tanto otra pestaña
    // cambia de cuenta, crear() lo detecta y no guarda la foto a nombre de la nueva.
    const usuario = usuarioRef.current
    if (!usuario) throw new Error('Sin sesión no se puede anotar')
    const foto = await prepararFoto(archivo)
    return crear('foto_registrar', { tabla, registro_id: registroId }, descripcion, foto, usuario)
  }, [crear, soloLectura])

  const anotarJustificante = useCallback(async (datos: DatosJustificante, firma: Blob | null, descripcion: string) => {
    if (soloLectura) throw new Error(soloLectura)
    const usuario = usuarioRef.current
    if (!usuario) throw new Error('Sin sesión no se puede anotar')
    if ((firma == null) === !datos.motivo?.trim()) throw new Error('Falta la firma del cliente o el motivo de «Sin firma»')
    const png = firma ? { datos: await leerBlob(firma), tipo: 'image/png', miniatura: null } : undefined
    // `depende`: espera a que se registre la recogida o entrega; si esa no se aplica, el justificante tampoco.
    return crear('justificante_registrar', { ...datos, firmado: firma != null, depende: { $resultado: datos.operacion } },
      descripcion, png, usuario)
  }, [crear, soloLectura])

  // Al abrir la app o cambiar de usuario: limpiar lo muy antiguo, pedir persistencia y enviar.
  useEffect(() => {
    void (async () => {
      await limpiarAntiguas(almacen).catch(() => 0)
      await releer()
      void pedirPersistencia()
      renovaciones.current = 0                 // otra entrada: vuelve a poder renovar una vez
      if (usuarioId) void enviarAhora()
    })()
  }, [almacen, usuarioId, releer, enviarAhora])

  // Al volver la cobertura o la app al primer plano.
  useEffect(() => {
    const intentar = () => { if (document.visibilityState !== 'hidden') void enviarAhora() }
    window.addEventListener('online', intentar)
    document.addEventListener('visibilitychange', intentar)
    return () => {
      window.removeEventListener('online', intentar)
      document.removeEventListener('visibilitychange', intentar)
    }
  }, [enviarAhora])

  const mias = useMemo(() => todas.filter((a) => a.usuario_id === usuarioId), [todas, usuarioId])
  const pendientes = mias.filter((a) => a.estado === 'PENDIENTE').length
  const pendientesOtros = todas.filter((a) => a.estado === 'PENDIENTE' && a.usuario_id !== usuarioId).length

  // Reintento periódico mientras quede algo (y no sea por sesión caducada: eso espera a entrar).
  useEffect(() => {
    if (!usuarioId || pendientes === 0 || parada === 'SESION') return
    const t = setInterval(() => void enviarAhora(), intervaloMs)
    return () => clearInterval(t)
  }, [usuarioId, pendientes, parada, intervaloMs, enviarAhora])

  const valor = useMemo<ValorCola>(() => ({
    anotaciones: [...mias].reverse(),
    pendientes,
    pendientesOtros,
    enviando,
    parada,
    anotar,
    anotarFoto,
    anotarJustificante,
    enviarAhora,
  }), [mias, pendientes, pendientesOtros, enviando, parada, anotar, anotarFoto, anotarJustificante, enviarAhora])

  return (
    <Contexto.Provider value={valor}>
      {avisoAlmacen && (
        <p className="error error-flotante" role="alert">
          {avisoAlmacen === 'bloqueada'
            ? 'Hay otra pestaña de KO-MTO abierta con una versión anterior. Ciérrala o recárgala: hasta entonces lo que anotes espera y no se pierde.'
            : 'Se ha abierto una versión nueva de KO-MTO en otra pestaña. Recarga esta para seguir anotando.'}
        </p>
      )}
      {children}
    </Contexto.Provider>
  )
}
