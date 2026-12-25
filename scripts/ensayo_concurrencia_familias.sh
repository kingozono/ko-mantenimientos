#!/usr/bin/env bash
# Ensayo MANUAL con dos sesiones reales: guardar o importar artículos a la vez que se cambia el nombre de su familia (P2-3 de R-111).
# pgTAP no puede: va en una sola sesión. Solo en una base local DESECHABLE con todas las migraciones (escribe datos ficticios, cliente 9001).
#   PGHOST=… PGPORT=… PGUSER=postgres PGDATABASE=… bash scripts/ensayo_concurrencia_familias.sh
# En cada caso, A abre una transacción y guarda F2; B cambia el nombre de la familia; A guarda F1 y confirma. Debe salir: 0 errores y
# ningún artículo con el nombre antiguo. Sin el cerrojo de 20261224130000, «sale de la familia» acaba en «deadlock detected».
set -uo pipefail
Y="'00000000-0000-0000-0000-0000000c0001'"; T=$(mktemp -d); MAL=0
q() { psql -XqAt "$@"; }
q -c "insert into auth.users (id) values ($Y) on conflict do nothing" -c "insert into public.usuarios (id, nombre, rol) values ($Y, 'Administración ficticia (ensayo)', 'administracion') on conflict do nothing"
nombre() { echo "select public.fn_familia_articulos_guardar(gen_random_uuid(), '{\"id\": $F, \"nombre\": \"$1\"}', $Y);"; }
art() { echo "select public.fn_articulo_guardar(gen_random_uuid(), '{\"codigo\": \"9001-$1\", \"descripcion\": \"Pieza ficticia $2\", \"familia_id\": ${3:-$F}}', $Y);"; }
imp() { echo "select public.fn_articulos_importar(gen_random_uuid(), '[{\"codigo\": \"9001-$1\", \"descripcion\": \"Importada $3\"}, {\"codigo\": \"9001-$2\", \"descripcion\": \"Importada $3\", \"familia_id\": $F}]', $Y);"; }
caso() {   # nombre · primera de A · lo de B · segunda de A
  { echo "begin; $2"; sleep 1.5; echo "$4 commit;"; } | q >"$T/a" 2>&1 & sleep 0.7; q -c "$3" >"$T/b" 2>&1; wait
  local e v; e=$(cat "$T/a" "$T/b" | grep -c ERROR); v=$(q -c "select count(*) from public.articulos a join public.familias_articulos f on f.id = a.familia_id where a.familia_nombre is distinct from f.nombre")
  echo "$1: $e errores $(cat "$T/a" "$T/b" | grep -m1 -o 'ERROR.*'), $v con el nombre antiguo"; [ "$e$v" = 00 ] || MAL=1
}
F=$(q -c "select public.fn_familia_articulos_guardar(gen_random_uuid(), '{\"nombre\": \"Familia ficticia $RANDOM\"}', $Y)")
for n in 1 2 3; do q -c "$(art F$n inicial)" >/dev/null; done
caso "guardar dos" "$(art F2 a)" "$(nombre "Uno $RANDOM")" "$(art F1 a)"
caso "guardar dos y F2 sale de la familia" "$(art F2 b null)" "$(nombre "Dos $RANDOM")" "$(art F1 b)"
q -c "$(art F2 c)" >/dev/null
caso "guardar uno e importar dos" "$(art F2 d null)" "$(nombre "Tres $RANDOM")" "$(imp F1 F4 d)"
q -c "$(art F3 e)" >/dev/null
caso "importar dos y guardar otro" "$(imp F1 F5 e)" "$(nombre "Cuatro $RANDOM")" "$(art F3 f)"
caso "primero la familia" "$(nombre "Cinco $RANDOM")" "$(art F3 g)" ""
rm -rf "$T"; [ $MAL = 0 ] && echo "ENSAYO CORRECTO" || { echo "ENSAYO FALLA"; exit 1; }
