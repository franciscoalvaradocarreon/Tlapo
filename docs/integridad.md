# Inalterabilidad y verificación de integridad

Este procedimiento cubre las marcas de jornada y la bitácora administrativa de Tlapo. Su objetivo es que una corrección quede como un movimiento posterior y que cualquier alteración de los datos sea detectable.

## Garantías actuales

- **Marcas originales:** no existe una operación de la aplicación para editar ni borrar una marca. Una marca activa solo puede anularse; la anulación escribe `status = voided`, motivo, fecha y administrador. Los demás campos de la marca son inalterables.
- **Controles de base de datos:** un trigger de `punches` rechaza cualquier `DELETE` y cualquier `UPDATE` que no sea la transición de `active` a `voided` de los campos de anulación. Otra marca se agrega como un registro nuevo con motivo y autor.
- **Bitácora solo anexo:** un trigger de `audit_log` rechaza `UPDATE`, `DELETE` y `TRUNCATE`. La aplicación no tiene ruta para modificar una entrada existente.
- **Cadena de integridad:** cada evento de `audit_log` guarda `chain_seq`, `prev_hash` y `entry_hash`. El primero de cada empresa usa un hash génesis de 64 ceros; cada entrada siguiente se calcula con el `entry_hash` de la anterior.
- **Sello actual:** la tabla `integrity_heads` conserva, por empresa, el último `chain_seq` y el último `entry_hash`. Así se detecta también un borrado de las últimas entradas de la cadena.
- **Actor, fecha y valores anterior/nuevo:** cada entrada identifica actor, fecha y acción. Las anulaciones guardan `previousStatus` y `newStatus`; las actualizaciones de empleado guardan `previousValues`; los cambios de canal guardan `previousEnabled`; los ajustes de ubicación guardan `previousRequireLocation`.
- **Reportes semanales:** Tlapo ya calcula un SHA-256 del reporte semanal (empleado, semana, total, jornada abierta y pares con sus IDs, horas y ubicaciones). El resumen CSV incluye ese hash y la aceptación semanal lo usa para detectar cambios posteriores. La aceptación semanal no sustituye la verificación de la bitácora.

## Cálculo del hash de un evento

Para cada entrada, el hash es:

```text
entry_hash = SHA-256( prev_hash + "\n" + payload_canónico )
```

`payload_canónico` es un arreglo JSON en este orden:

```text
[1, companyId, chainSeq, at, actorType, actorId, actorLabel,
 action, entity, entityId, details, ip]
```

`details` es el texto JSON tal como se guardó en la bitácora. El primer elemento (`1`) identifica la versión del formato. Los valores nulos se conservan como `null`; `entityId` se guarda como texto.

## Verificación desde la administración

En **Administración → Bitácora**:

1. Pulsa **Verificar bitácora**. Se recorre toda la cadena de la empresa y se recalcula cada eslabón. El resultado muestra el número de eventos y el **sello actual**.
2. Copia el sello actual y guárdalo fuera de la base (por ejemplo en el acta de la revisión). Ese sello es la referencia externa para detectar un borrado futuro de las últimas entradas.
3. Para un reporte, toma el **Hash del reporte** del resumen CSV de la semana y pégalo en **Verificar un reporte semanal**, junto con el empleado y el lunes de esa semana. Si el hash coincide, los datos actuales son los mismos que se exportaron; si no, el reporte cambió después de la exportación.

Guardar un sello dentro de la misma base no protege contra alguien con control total de PostgreSQL. La garantía externa es conservar el sello o el hash en otro medio y volver a verificarlo después.

## Verificación por línea de comandos

Requiere `DATABASE_URL` y, si se usa esquema propio, `DB_SCHEMA` (los toma de `.env`).

```bash
# Todas las empresas: solo cadena de la bitácora
npm run verify:integrity

# Una empresa
npm run verify:integrity -- --company enercover

# Sello de la bitácora y hash de un reporte semanal
npm run verify:integrity -- --company enercover --employee 101 --week 2026-12-21 --hash <sha256-del-resumen>
```

El comando es de lectura: no modifica datos. Devuelve código de salida 1 si alguna cadena o algún reporte no coincide. `--week` acepta una semana ISO o la fecha del lunes; `--employee` es el código del empleado.

En el servidor también se puede ejecutar dentro del contenedor:

```bash
docker exec -i tlapo-app npm run verify:integrity
```

## Respaldo, restauración y actualización

- `ensureSchema` crea las columnas y los triggers de integridad. En la primera actualización de una base con bitácora anterior, si **todas** las entradas existentes carecen de sello, las sella una sola vez en orden por empresa y crea los sellos actuales.
- Si una base ya tiene entradas selladas, un arranque posterior **no recalcula ni repara** la cadena. Una alteración existente seguirá siendo detectada por el verificador.
- Un respaldo incluye `audit_log` y `integrity_heads`. Después de restaurar, inicia la aplicación con el código actual y ejecuta `npm run verify:integrity`; todas las cadenas deben resultar `OK`.
- No ejecutes actualizaciones masivas sobre `audit_log` ni `punches`: el trigger las rechaza. Para una corrección funcional usa la anulación o el alta manual desde la aplicación.
- La prueba automatizada de restauración copia la empresa, la bitácora sellada y su sello a un esquema nuevo y verifica que la cadena sigue siendo válida.

## Pruebas automatizadas

`tests/integrity.test.js` cubre:

- rechazo de edición y borrado de marcas originales;
- rechazo de edición, borrado y truncado de la bitácora;
- anulación válida con valores anterior y nuevo en la bitácora;
- detección de una entrada alterada y del truncado de la cadena;
- varias escrituras de bitácora concurrentes en la misma empresa con secuencia única;
- aislamiento de la cadena entre dos empresas;
- verificación de un reporte semanal con su hash antes y después de una corrección;
- restauración de la cadena en un esquema nuevo.

## Límites de la garantía

La cadena es evidencia de integridad lógica, no una notaría externa. Un superusuario de PostgreSQL puede desactivar los triggers o modificar tablas directamente; por eso el sello debe conservarse fuera de la base. Tlapo no usa todavía firmas digitales ni sellado de tiempo externo. Cualquier cambio en los triggers, el formato del payload o las columnas usadas en el hash requiere incrementar la versión del formato y documentar la migración.
