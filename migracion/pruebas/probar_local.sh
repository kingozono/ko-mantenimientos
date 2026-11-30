#!/usr/bin/env bash
# KO-MTO · Prueba local completa de la carga desde el Excel, sin Supabase ni Docker.
#
#   1. Levanta un Postgres temporal (se borra al acabar).
#   2. Aplica lo mínimo de Supabase (stub_supabase.sql) y todas las migraciones.
#   3. Pasa todas las pruebas pgTAP de supabase/tests/.
#   4. Genera el Excel ficticio (planes 9001) y prueba la carga de punta a punta
#      (migracion/pruebas/test_carga.py).
#
# Uso:  bash migracion/pruebas/probar_local.sh
# Necesita: binarios de Postgres (PG_BIN), pgTAP y pg_prove, Python 3 con openpyxl y psycopg.
# Repositorio público: aquí no hay datos; el Excel ficticio se crea en una carpeta temporal.
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PUERTO="${PUERTO:-54329}"
TMP="$(mktemp -d)"

# initdb no se ejecuta como root: en ese caso se usa el usuario postgres.
if [ "$(id -u)" -eq 0 ]; then
  chown postgres "$TMP"
  PG() { runuser -u postgres -- "$@"; }
else
  PG() { "$@"; }
fi

parar() {
  PG "$PG_BIN/pg_ctl" -D "$TMP/datos" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap parar EXIT

PG "$PG_BIN/initdb" -D "$TMP/datos" -U postgres -A trust --locale=C.UTF-8 >/dev/null
PG "$PG_BIN/pg_ctl" -D "$TMP/datos" -l "$TMP/postgres.log" -w \
  -o "-p $PUERTO -k $TMP -c listen_addresses=''" start >/dev/null

export PGHOST="$TMP" PGPORT="$PUERTO" PGUSER=postgres PGDATABASE=postgres
PSQL=(psql -X -q -v ON_ERROR_STOP=1)

echo "== Migraciones"
"${PSQL[@]}" -f "$RAIZ/migracion/pruebas/stub_supabase.sql"
for f in "$RAIZ"/supabase/migrations/*.sql; do
  echo "   $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done

echo "== Pruebas pgTAP"
pg_prove -q "$RAIZ"/supabase/tests/*.sql

echo "== Carga desde el Excel ficticio"
KO_MTO_DB_URL="host=$TMP port=$PUERTO user=postgres dbname=postgres" \
  python3 "$RAIZ/migracion/pruebas/test_exportar.py"
  python3 "$RAIZ/migracion/pruebas/test_carga.py"

echo "Prueba local: OK"
