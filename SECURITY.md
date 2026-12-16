# Seguridad · KO-MTO

Pautas para las revisiones de seguridad. Repositorio **público**.

## Bloquean siempre (P0)

1. **Datos reales en GitHub.** Ningún nombre de cliente o centro, dirección, teléfono, email, NIF, código de cliente distinto de `9001`, número de albarán ni importe real, en ningún fichero, issue, PR, comentario, mensaje de commit o log. Única excepción: la dirección pública del taller en `app/src/lib/direccionTaller.ts` (aprobada el 15/12/2026, ver `docs/DECISIONES.md`).
2. **Secretos.** Ninguna clave, token, contraseña ni cadena de conexión. La clave `service_role` de Supabase nunca aparece en el repositorio ni en el código de la web. Los secretos viven solo en los paneles de secretos de GitHub, Supabase y Cloudflare.
3. **RLS.** Todas las tablas con RLS activado desde su creación. Sin sesión iniciada no se lee ni se escribe nada. El técnico solo ve y modifica lo suyo, y no rectifica trabajos cerrados.
4. **Altas.** Las altas públicas de usuarios están cerradas; las cuentas las crea administración.
5. **GitHub Actions.** No recibe credenciales de ningún proyecto de Supabase; las pruebas corren en un Postgres local temporal. Ningún workflow imprime variables de entorno.
6. **Funciones SQL.** Las `security definer` fijan `search_path` y comprueban el rol del usuario.
7. **Google.** Solo recibe direcciones: cuando se pide una ruta y cuando el técnico pulsa «Ver mapa» o «Navegar» (abre el mapa del teléfono con la dirección del centro; decisión del 15/12/2026). Nunca teléfonos, emails, NIF ni observaciones.
8. **ERP.** No se escribe en Velneo/Líder: solo se genera un fichero de importación.

## Avisar

Si encuentras una vulnerabilidad, no la describas con detalle en un issue público: avisa a administración por un canal privado.
