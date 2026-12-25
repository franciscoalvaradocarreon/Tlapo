# Respaldos y restauración de Tlapo

## Alcance

Los respaldos cubren la base PostgreSQL `TLAPO` completa, esquema `Tlapo`, con todas las empresas. Los archivos usan el formato comprimido personalizado de PostgreSQL y contienen datos personales; no se versionan ni se comparten fuera del servidor y del bucket privado.

## Programación y retención

| Proceso | Frecuencia | Destino / retención |
| --- | --- | --- |
| Respaldo `deploy/backup-tlapo.sh` | Diario, 02:30 UTC (20:30 hora de Ciudad de México) | Local en `/opt/tlapo/respaldos`, 14 días; copia en OCI `sirve-sih-respaldos/tlapo/base`, 30 días |
| Guardia de respaldos | Diario, 06:00 UTC desde GitHub Actions | Comprueba antigüedad máxima de 48 h, tamaño, lectura completa con `pg_restore` y presencia en el bucket |
| Simulacro de restauración | Diario, al terminar la guardia | Restaura el último respaldo del bucket en una base temporal y la elimina al terminar |

Las tablas de Tlapo tienen RLS con `FORCE`, así que `tlapo_app` no puede exportarlas: el respaldo diario ejecuta `pg_dump` con el superusuario local del clúster (`User_app`, con confianza por socket dentro del contenedor). El archivo se escribe primero como `.tmp`, se lee completo con `pg_restore` antes de subirlo y solo entonces se renombra; si `pg_dump` falla, el archivo temporal se elimina y no queda un respaldo parcial aparentemente válido.

La guardia también lee completo el archivo, no solo su listado de objetos, porque un archivo truncado puede conservar el listado y aun así no restaurar. La retención se aplica tanto en el servidor como en el bucket; los respaldos locales tienen permisos `600` dentro de un directorio `700`.

La alerta operativa es el fallo del workflow **Guardia de respaldos** en GitHub Actions. Un fallo debe revisarse en la pestaña Actions y en `/opt/tlapo/respaldos/backup.log`; la notificación depende de la configuración de notificaciones de GitHub del propietario del repositorio.

## Simulacro de restauración

El script `deploy/restore-tlapo-test.sh`:

1. Toma el último respaldo local o, con `--bucket`, descarga el último respaldo de OCI.
2. Crea una base temporal `TLAPO_restore_test_<timestamp>` propiedad de `tlapo_app`.
3. Ejecuta `pg_restore --no-owner --no-acl --exit-on-error`.
4. Comprueba que la lista de tablas del esquema `Tlapo` coincide con producción y lee cada tabla restaurada.
5. Elimina la base temporal y el archivo temporal, incluso si falla.

No se comparan conteos de filas contra producción porque la base sigue recibiendo marcas y cambios después de las 02:30 UTC; esa comparación daría falsos negativos. La prueba valida que el respaldo se restaura completo, conserva el esquema y permite leer todas las tablas.

Después de restaurar, ejecuta `npm run verify:integrity` con el `.env` de la base restaurada para comprobar la cadena de la bitácora y su sello actual. El procedimiento y sus límites están en `docs/integridad.md`.

Comandos manuales:

```bash
/opt/tlapo/deploy/restore-tlapo-test.sh
/opt/tlapo/deploy/restore-tlapo-test.sh --bucket
```

## Tiempo de recuperación medido

Medición del 2026-12-21 con el respaldo `TLAPO-20261221-023001.dump` (82,728 bytes, 21 tablas):

| Origen | Tiempo | Resultado |
| --- | --- | --- |
| Respaldo local | 16 segundos | Restauración correcta de las 21 tablas |
| Bucket OCI | 19 segundos | Restauración correcta de las 21 tablas |

El RTO medido es el tiempo de descarga, restauración y verificación de la base; no incluye la decisión, la conmutación de la aplicación ni la validación funcional posterior. El RPO es de hasta 24 horas, porque el respaldo es diario. El tiempo crecerá con el tamaño de la base y debe volver a medirse después de cambios importantes de volumen o esquema.

## Responsables

- **Operación y revisión rutinaria:** superadministrador de la plataforma Tlapo; revisa la guardia diaria y los logs de respaldo.
- **Ejecución del simulacro y seguimiento de fallos:** el mismo operador de plataforma o el administrador de turno.
- **Aprobación de una restauración real y escalamiento:** administración de Tlapo / propietario del repositorio.

Una restauración sobre la base de producción requiere aprobación de administración, idealmente con la aplicación sin recibir escrituras, y debe conservarse el respaldo previo. El simulacro en base temporal no requiere detener producción.
