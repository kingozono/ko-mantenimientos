# Ensayo de concurrencia por clave de operación

Complementa a `supabase/tests/074_cerrojo_por_clave.sql`: pgTAP solo mira el catálogo y no puede lanzar dos sesiones a la vez. Este ensayo (`scripts/ensayo_concurrencia.py`) sí lo hace, con dos sesiones PostgreSQL reales y una tercera conexión que observa.

## Qué comprueba

| Escenario | Esperado |
|---|---|
| E1 · `fn_trabajo_abrir`, misma clave | B espera a A y recibe el mismo trabajo; queda un trabajo y un evento |
| E2 · `fn_movil_enviar`, misma clave y datos | B espera a A y recibe la misma respuesta; queda un trabajo y un evento |
| E3 · claves distintas, planes distintos | B no espera (el cerrojo es por clave) |
| E4 · claves distintas, mismo plan, dos MTO | B se rechaza (índice `trabajos_uno_abierto_idx`) y queda un solo MTO abierto |
| E4b · dos REP, claves distintas, mismo plan | las dos valen: dos trabajos abiertos (dos averías = dos T) |
| E4c · un MTO y una REP a la vez, mismo plan | las dos valen |
| E4d · reintento de la clave rechazada al cerrarse el MTO | vale: el rechazo no dejó evento |
| E5 · `fn_evento_existente` suelta, misma clave | B espera a A y después ve su evento |
| E6 · `fn_transporte_prever`, misma clave | B espera a A y recibe el mismo transporte; queda un transporte y un evento (transportes, #SEG) |
| E7 · `fn_transporte_enviar`, misma clave | B espera a A y recibe el mismo resultado; un solo evento de envío, una sola entrega y el transporte en camino |
| E10 · `fn_plan_centro_anadir`, misma clave y datos | B espera a A y recibe la misma cobertura; queda una cobertura y un evento (plan multicentro, #590) |
| E11 · `fn_plan_centro_anadir`, misma clave y otros datos | B espera a A y se rechaza («ya se usó con otros datos»), no con «ya cubre ese centro» |
| E12 · `fn_plan_centro_quitar`, misma clave y datos | B espera a A y recibe la misma cobertura; una sola baja y un evento |
| E13 · `fn_plan_centro_quitar`, misma clave y otros datos | B espera a A y se rechaza («ya se usó con otros datos»), no con «no cubre ese centro» |
| E14 · vuelta atrás de `20261222110000` con un alta sin confirmar | la vuelta espera al alta y, al confirmarse, se niega («plan_centros tiene 1 fila(s)»); la tabla, la fila y las funciones siguen. B nunca confirma. Necesita `plan_centros` vacía al empezar (base nueva): si no, se omite y lo dice |

«Espera» se decide con `pg_blocking_pids`, no con tiempos. En E1 y E2 la espera sola no distingue «con cerrojo» de «sin cerrojo» (sin él, B también espera al índice único y después falla); lo que distingue es el resultado: con el cerrojo B recibe lo de A, sin él recibe un error de clave duplicada. Por eso el ensayo comprueba las dos cosas.

## Cómo ejecutarlo

Solo en un Postgres local y desechable con todas las migraciones aplicadas:

```
pip install psycopg2-binary
PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres \
  python3 scripts/ensayo_concurrencia.py
```

Salida: una línea por comprobación y `total ok/total`; código de salida 0 solo si todo está bien.

## Límites de seguridad

- Se niega a correr si `PGHOST` no es local (vacío, `localhost`, `127.0.0.1`, `::1` o una ruta de socket). Nunca se conecta a un proyecto de Supabase.
- Se niega también si están puestas `PGHOSTADDR`, `PGSERVICE` o `PGSERVICEFILE` (libpq las acepta y pueden apuntar a otro servidor con `PGHOST` vacío), y, ya conectado, si `inet_server_addr()` no es un socket ni una dirección de bucle local.
- Se niega a correr si la base tiene algún plan o cliente que no sea 9001.
- Usa solo datos ficticios 9001 y los deja en esa base: no la reutilices para otra cosa. No recibe ninguna credencial de Supabase.
- No está en GitHub Actions: añadirlo exige tocar `.github/workflows/`, que requiere el «aprobado» de administración.

## Cómo verlo fallar (control en rojo)

Aplica todas las migraciones **salvo** `20261215130000_cerrojo_por_clave.sql` y ejecuta el ensayo: E1 y E2 devuelven el error `trabajos_uno_abierto_idx` y E5 no espera ni ve el evento. Con la migración de transportes aplicada, sin el cerrojo de `fn_evento_existente` también fallan E6 (error de clave duplicada de `transportes`) y E7 (B recibe «ya no está previsto»). E6 y E7 necesitan `20261215170000_transportes.sql`; sin ella el ensayo se detiene al intentar crear el transporte.

E10-E14 necesitan `20261222110000_plan_centros.sql` (si falta, se omiten y lo dicen). Control en rojo (comprobado el 23/12/2026 con las funciones y la vuelta de 458a858): sin la línea `pg_advisory_xact_lock` de las dos funciones, B espera al cerrojo del plan y falla con «El plan … ya cubre ese centro» (E10, E11) o «El plan … no cubre ese centro» (E12, E13); con la vuelta antigua (cuenta sin bloquear la tabla), B espera al alta en el `drop table`, la vuelta PASA y se llevaría la fila ya confirmada (E14).
