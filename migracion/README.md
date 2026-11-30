# Migración

Aquí solo va el **código** del script de carga. Los datos nunca entran en el repositorio.

- Origen: el Excel de control V1.4.0 v7b. Se lee una **copia**; el original no se abre en escritura.
- Destino: la base de datos de Supabase, escritura directa, sin ficheros intermedios en el repositorio.
- El script se prueba con un Excel **ficticio** generado por `generar_excel_ficticio.py` (planes `9001-…`).
- Antes de cargar el primer dato real se tiene que cumplir la puerta de `docs/DECISIONES.md`: acceso con usuario y contraseña, RLS probada y web de pruebas sin acceso público.
- El resultado del cuadre (diferencias por plan) no se sube a GitHub.
