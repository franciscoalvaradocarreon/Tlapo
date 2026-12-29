# Jornada ordinaria, extraordinaria, descansos e incidencias

Esta funcionalidad separa las horas trabajadas de una semana en ordinarias y extraordinarias, resta los descansos capturados y permite registrar incidencias sin modificar las marcas originales. **No calcula montos de nómina ni sustituye la determinación del área legal y de recursos humanos.**

## 1. Configuración de la jornada

La jornada efectiva de un empleado se resuelve en este orden:

1. Jornada propia del empleado (`employees.workday_policy`).
2. Jornada del centro asignado al empleado (`employees.site_id` → `sites.workday_policy`).
3. Jornada general de la empresa (`settings.workday_policy`).
4. Valores predeterminados de Tlapo.

Se configura en **Administración → Asistencia → Jornada y turnos → Configurar jornada**, eligiendo el ámbito (empresa, centro o empleado). Los campos son:

| Campo | Significado | Predeterminado |
| --- | --- | --- |
| Horas ordinarias por día | Tope diario antes de considerar tiempo extraordinario | 8 h (480 min) |
| Horas ordinarias por semana | Tope semanal de tiempo ordinario | 48 h (2880 min) |
| Horas extra con pago doble por semana | Horas extraordinarias que se clasifican como dobles; el exceso se clasifica como triple | 9 h (540 min) |
| Aviso de horas extra diarias | Límite para mostrar una advertencia por exceso diario | 3 h (180 min) |
| Días laborables | Días de la semana en que se permite jornada ordinaria; el trabajo en otro día se clasifica como extraordinario | lunes a sábado |
| Inicio y fin de horario de referencia | Horario esperado, solo como referencia visual; no sustituye las marcas reales | 09:00 a 18:00 |

Los valores predeterminados son una configuración inicial editable, no una declaración de cumplimiento. El área laboral debe validar los topes, el horario, los días laborables y la política de descansos antes de usar el sistema en producción.

### Turnos y rotación mensual

En **Administración → Asistencia → Jornada y turnos → Turnos y rotación** se puede definir un catálogo de turnos y asignar rotaciones mensuales:

- Cada turno tiene nombre, hora de inicio, hora de fin, días laborables, horas ordinarias del turno, orden y estado. Si la hora de fin es menor que la de inicio, el turno cruza medianoche.
- El ciclo de una rotación usa **todos los turnos activos en el orden indicado**; por ejemplo, `Turno 1 → Turno 2 → Turno 3` o `Turno 1 → Turno 2`.
- La asignación tiene un **mes de vigencia** y un **turno inicial**. El sistema calcula el turno de cada mes rotando el ciclo: si el ancla es enero de 2026 con Turno 1 y el ciclo tiene tres turnos, enero es Turno 1, febrero Turno 2, marzo Turno 3 y abril vuelve a Turno 1.
- Para un empleado, se usa la asignación con el mes de vigencia más reciente que no sea posterior al mes de la fecha de la jornada. Se pueden crear asignaciones nuevas desde un mes posterior sin reescribir los meses anteriores.
- La asignación guarda una copia del patrón de turnos (nombre, horario, días y horas ordinarias). Modificar o eliminar un turno del catálogo no reescribe las rotaciones ya asignadas; los cambios del catálogo aplican a rotaciones nuevas. Para cambiar un ciclo a partir de un mes, se asigna una nueva rotación con ese mes de vigencia.
- El turno se decide por la **fecha local de inicio**: un Turno 3 que empieza el 31 de enero a las 22:00 y termina el 1 de febrero a las 06:00 pertenece al 31 de enero y se calcula con Turno 3.
- Para los días con turno, su horario, días laborables y horas ordinarias del turno sustituyen esos campos de la jornada general; los topes semanales de horas ordinarias, dobles/triples y los avisos siguen saliendo de la jornada efectiva del empleado. Sin turno asignado se usa la jornada configurada por empleado, centro o empresa.

Las rotaciones se guardan con auditoría (`shift.rotation.created`, `shift.rotation.updated`, `shift.rotation.deleted`). El turno efectivo de cada jornada se incluye en el hash del reporte y en la aceptación.

Cada guardado, incluida la configuración por centro o empleado y su restablecimiento a la herencia, queda en la bitácora con la acción `workday.policy.updated`. Un empleado debe tener `site_id` para heredar la jornada del centro.

## 2. Clasificación del tiempo

Los cálculos se hacen en el servidor con los milisegundos reales de las marcas activas y la zona horaria de la empresa. No se modifica ninguna marca.

1. Para cada jornada cerrada: `grossMs = out - in`; `breakMs` es la suma de los traslapes de los descansos registrados; `workedMs = max(0, grossMs - breakMs)`.
2. Si la fecha local de inicio es un día laborable, se asigna tiempo ordinario hasta el tope diario y el restante queda como extraordinario. El límite semanal de tiempo ordinario se reparte en orden cronológico.
3. Las horas extraordinarias se clasifican como **dobles** hasta agotar el límite semanal configurado; las restantes se clasifican como **triples**. El sistema no calcula importes: solo guarda/exporta la clasificación de horas.
4. Las jornadas abiertas no suman tiempo, ordinarias, extraordinarias ni descansos mientras no tengan salida. Una jornada abierta no puede aceptarse como tiempo trabajado y el reporte indica que está en curso.
5. Se generan advertencias cuando las horas extraordinarias de un día superan el aviso diario, cuando se trabaja en un día no laborable configurado y cuando el total extraordinario semanal supera el límite de horas dobles. Las advertencias no bloquean el registro; sirven para revisión.

La semana del reporte va de lunes a domingo en la zona horaria de la empresa. Una jornada que empieza en un día y termina al siguiente conserva la fecha local de inicio; los traslapes de descanso se calculan con marcas absolutas, no con horas escritas a mano. El reporte semanal se recalcula cuando cambian marcas, descansos, incidencias o la política efectiva.

## 3. Descansos

Se registran en **Administración → Asistencia → Descansos** con empleado, fecha, hora de inicio, hora de fin, tipo (comida, pausa o descanso) y nota opcional.

- El descanso debe traslaparse con una jornada activa registrada. Si la hora de fin es menor que la de inicio, se interpreta como del día siguiente; no se permiten inicio y fin iguales.
- Los descansos viven en `workday_breaks`, separados de `punches`; se pueden consultar en la pestaña **Descansos** y quitar con su propio registro de bitácora. Nunca se edita una marca original para introducir un descanso.
- Un descanso abierto o futuro no es una marca y no suma tiempo por sí mismo. El descuento solo aplica por traslape con una jornada cerrada; la pestaña de marcas conserva las marcas originales sin cambios.

## 4. Incidencias

Se registran en **Administración → Asistencia → Incidencias** con empleado, **rango de fechas inclusivo** (inicio y fin), tipo, motivo y evidencia (texto de referencia: folio, justificante o correo). Una incidencia de un solo día usa la misma fecha de inicio y fin; una de varios días aparece en cada semana que su rango cruza. El catálogo se crea por empresa con tipos iniciales: Vacaciones, Incapacidad, Permiso, Comisión y Falta justificada. Al capturar una incidencia se puede elegir **Otro tipo** y escribir el nombre de un tipo nuevo; el catálogo lo incorpora para los siguientes registros.

Las incidencias viven en `incidents` y `incident_types`, separadas de las marcas. Se pueden consultar en la pestaña **Incidencias** y quitar con bitácora. No bloquean la marcación ni cambian la secuencia entrada/salida. Una semana con solo incidencias también se puede aceptar como reporte.

## 5. Mi semana, reportes y aceptación

- **Mi semana** muestra por jornada: descanso restado, horas ordinarias, horas extraordinarias con desglose doble/triple y total trabajado después de descansos. También muestra incidencias y advertencias de la semana.
- **Mi semana** muestra además el turno asignado y su horario de referencia en cada jornada; si no hay turno asignado, indica la jornada general.
- El reporte administrativo usa las mismas cifras por empleado y por jornada, y las pestañas **Descansos** e **Incidencias** listan los registros de la semana. La tabla de jornadas incluye el turno y su horario.
- El hash del reporte y la aceptación incluyen la política efectiva, los descansos, las incidencias con su rango, los totales y las clasificaciones. Si cambia cualquiera de ellos después de aceptar, la aceptación queda **No vigente** y se debe revisar y aceptar de nuevo.
- Para no invalidar aceptaciones anteriores sin motivo, mientras la empresa no haya configurado una política explícita ni existan descansos o incidencias en la semana, el hash conserva el formato anterior. En cuanto se usa cualquiera de estas funciones, el hash incorpora el desglose completo.
- En el servidor, `/api/admin/week` y `/api/me/report` incluyen `summary`, `workdayPolicy`, `workdayPolicySource`, `warnings`, `breaks`, `incidents` y las cifras por jornada.
- Las exportaciones CSV existentes añaden horas ordinarias, extraordinarias dobles/triples, descanso e incidencias; el resumen incluye los turnos usados en la semana y el detalle de marcas incluye **Turno** y **Horario del turno**. Se añadieron dos exportaciones dedicadas: `?type=breaks` y `?type=incidents` (con fecha inicial y fecha final).

## 6. Permisos y límites

- Solo administradores activos de la empresa pueden configurar la jornada, descansos e incidencias. Los empleados solo consultan su propio reporte y aceptan; no capturan ni editan estos datos.
- Todos los registros están aislados por `company_id`. Las consultas de empleado no pueden ver datos de otro empleado o de otra empresa.
- Las horas son una clasificación para revisión y exportación. La regla de negocio, los topes legales, la jornada especial, las horas dobles/triples y la política de descansos deben validarse con el área legal antes de producción. Véase `docs/lineamientos-internos.md` y el contexto de las disposiciones publicado en <https://sidof.segob.gob.mx/notas/5807804>.
