# Manual de usuario para administración de empresa

Guía para operar Tlapo desde el panel de administración de tu empresa. Está dirigida a personas administradoras activas de la empresa.

## 1. Acceso y navegación

1. Abre la dirección de tu empresa en el navegador.
2. En el acceso selecciona **Administración**.
3. Escribe tu usuario y contraseña de administración y pulsa **Entrar**.

Si olvidaste tu contraseña, usa **¿Olvidaste tu contraseña?** en la pantalla de acceso. Tlapo enviará un enlace de un solo uso al correo registrado de la cuenta. Si no tienes acceso al correo, pide a la plataforma de Tlapo que restablezca tu contraseña.

En la barra lateral encontrarás:

- **Asistencia:** Semana, Descansos, Incidencias, Jornada y Turnos.
- **Empleados**, **Ubicaciones** y **Canales**.
- **Comunicados:** Enviar y Grupos.
- **Cumplimiento:** Lineamientos, Expedientes y Aviso de privacidad.
- **Bitácora**.
- **Manual de usuario**, que abre esta guía dentro del panel.

El icono del tema cambia entre claro y oscuro. El icono de kiosco abre el kiosco de la empresa en otra pestaña. **Cerrar sesión** termina tu sesión actual.

## 2. Asistencia → Semana

**Semana** es la vista general del equipo. Muestra la semana seleccionada, el filtro de empleado, las estadísticas semanales, la gráfica de horas por día y la tabla de registros.

- Usa las flechas para moverte entre semanas. No puedes navegar a semanas posteriores a la actual.
- El filtro **Empleado** permite ver a una persona o a todo el equipo.
- Las estadísticas resumen horas de la semana, jornadas abiertas, reportes aceptados y marcas exteriores.
- En la tabla **Checados** están las pestañas **Jornadas** y **Marcas**.
- **Jornadas** muestra cada periodo entrada/salida con turno, desglose de horas ordinarias y extraordinarias, descanso y advertencias. Las jornadas abiertas no suman tiempo.
- **Marcas** muestra las marcas originales, incluidas las anuladas, con origen, ubicación y estado.
- **Detalle CSV** y **Resumen CSV** descargan la información semanal de la vista actual. El resumen incluye horas, descansos, incidencias, aceptación y turnos.
- **Agregar registro** permite corregir una marca faltante con fecha, hora y motivo. Si la marca no se pudo capturar por una contingencia, puede registrarse como **registro alternativo**, con evidencia y responsable; quedará pendiente hasta su regularización.

### Correcciones y anulaciones

- Una marca incorrecta se anula con motivo. No se borra ni se edita en sitio.
- Para anular una marca entra a **Marcas** y usa la acción de anulación disponibles sobre una marca activa.
- Si una anulación deja inválida la secuencia entrada/salida, el sistema la rechaza. Corrige primero las marcas necesarias.
- Las altas manuales, anulaciones y regularizaciones quedan en la bitácora.
- Al cambiar una marca, el hash del reporte semanal cambia. Si el reporte estaba aceptado, la aceptación anterior deja de coincidir y el empleado debe revisar y aceptar de nuevo.

## 3. Empleados

La sección **Empleados** muestra el equipo. Usa **Nuevo empleado** para el alta y **Editar** en la tabla para modificar una persona.

Datos habituales del alta:

- **Código:** identificador de 1 a 8 dígitos. Es único dentro de la empresa.
- **Nombre legal**, **puesto o área** y, si aplica, **teléfono**.
- **Centro de trabajo** al que pertenece, si la empresa usa ubicaciones.
- **PIN** de 4 a 8 dígitos para la app y el kiosco.
- Estado activo o inactivo.

Consideraciones:

- El teléfono y el código no pueden repetirse dentro de la empresa.
- Si cambias el PIN o desactivas a una persona, sus sesiones abiertas se cierran. Si cambias el teléfono o el PIN, sus vínculos de mensajería se revocan y debe volver a vincularlos.
- Un empleado inactivo no recibe comunicados ni puede registrarse en la app, pero su historial se conserva.
- Desde la edición del empleado puedes revocar sus vínculos de WhatsApp y Telegram.

## 4. Ubicaciones

**Ubicaciones** administra los centros de trabajo y las geocercas.

- Cada ubicación tiene nombre, dirección y, si se usa geolocalización, coordenadas y radio de referencia.
- El mapa permite ajustar el punto; también puedes editar las coordenadas manualmente si el mapa no carga.
- **Exigir ubicación al marcar desde la app** obliga a obtener ubicación para registrar la marca desde la app o los canales de mensajería activos. El kiosco sigue disponible como alternativa.
- Las marcas se clasifican como **Empresa**, **Visita exterior**, **Kiosco** o **Sin ubicación**.
- Una marca exterior no es automáticamente una falta: administración debe revisar la nota, el contexto y la autorización.
- La geolocalización se obtiene solo al marcar, no de forma continua.

## 5. Descansos e incidencias

### Descansos

En **Asistencia → Descansos** se registran comidas, pausas y descansos con:

- empleado;
- fecha;
- hora de inicio y hora de fin;
- tipo: comida, pausa o descanso;
- nota opcional.

Los descansos se restan del tiempo trabajado cuando se traslapan con una jornada cerrada. No se edita ni borra una marca original para descontarlos. Eliminar un descanso o registrar uno nuevo queda en la bitácora y modifica el hash del reporte de la semana correspondiente.

### Incidencias

En **Asistencia → Incidencias** se registran vacaciones, incapacidades, permisos, comisiones, faltas justificadas y otros tipos aprobados por la empresa.

- El rango de fechas es inclusivo: puede ser un solo día o varios.
- Indica el tipo, el motivo y la evidencia o referencia.
- Puedes escribir un tipo nuevo en el formulario; se incorporará al catálogo de la empresa.
- Una incidencia que cruza semanas aparece en cada semana que abarca.
- La incidencia no modifica las marcas originales. Su eliminación queda en la bitácora.

Las pausas y las incidencias son registros administrativos de apoyo; no son marcas en tiempo real.

## 6. Asistencia → Jornada

El submenú **Jornada** abre directamente el formulario de reglas de jornada.

### Ámbito

Elige el nivel que quieres configurar:

- **Empresa:** política general.
- **Centro:** excepción para una ubicación.
- **Empleado:** excepción individual.

La herencia es **empleado → centro → empresa → valores predeterminados de Tlapo**. Si un empleado o centro no tiene configuración propia, recibe la de su nivel superior.

### Campos

- **Horas ordinarias por día** y **horas ordinarias por semana**.
- **Horas extra con pago doble por semana**.
- **Aviso de horas extra diarias**: umbral para mostrar una advertencia.
- **Días laborables:** lunes a domingo.
- **Inicio y fin del horario de referencia**.

Guarda con **Guardar jornada**. El botón de quitar o restablecer desaparece cuando el ámbito no tiene configuración propia y hereda la superior.

Las horas se clasifican como ordinarias, extraordinarias dobles o extraordinarias triples según los topes configurados. Tlapo no calcula montos de nómina. Los valores predeterminados son editables y no constituyen asesoría legal; valida los topes con tu asesor laboral antes de usarlos. Cada cambio de jornada queda en la bitácora y afecta el hash del reporte semanal.

## 7. Asistencia → Turnos

El submenú **Turnos** abre directamente el catálogo, la asignación de rotaciones y la tabla de rotaciones existentes.

### Catálogo de turnos

Usa **Agregar turno** o **Editar** en la tabla:

- **Nombre** del turno.
- **Hora de inicio** y **hora de fin**. Si el fin es menor que el inicio, el turno cruza medianoche.
- **Días laborables**.
- **Horas ordinarias del turno**.
- **Orden** del ciclo: número menor va primero.
- Estado activo o inactivo.

Los turnos inactivos no participan en ciclos nuevos. Las rotaciones ya asignadas guardan una copia del nombre, horario, días y horas ordinarias del turno, de modo que editar o eliminar un turno del catálogo no reescribe lo ya asignado.

### Asignar rotación mensual

En **Asignar rotación mensual** elige:

1. **Empleado**.
2. **Vigente desde el mes**.
3. **Turno en ese mes**.

La vista previa muestra el ciclo. Por ejemplo, con tres turnos activos y Turno 1 como inicio, el ciclo será Turno 1 → Turno 2 → Turno 3 y se repetirá cada tres meses. La asignación guarda una copia del patrón.

- Una asignación nueva con otro mes de vigencia no reescribe los meses anteriores.
- Para un empleado se usa la asignación más reciente cuyo mes no sea posterior al mes de la jornada.
- El turno se determina por la fecha local de inicio de la jornada. Un turno que empieza el último día del mes a las 22:00 pertenece a ese día aunque termine el siguiente mes.
- En **Rotaciones asignadas** puedes consultar y quitar una asignación. Quitar una rotación recalcula las semanas desde su mes de vigencia sin turno.
- El turno efectivo de una jornada aparece en **Semana**, en Mi semana del empleado y en las exportaciones.

## 8. Canales

**Canales** muestra los canales de mensajería de la empresa y permite activarlos o desactivarlos. Las credenciales del canal y del bot las configura la plataforma de Tlapo; desde administración no se capturan secretos.

- **WhatsApp:** el empleado usa su teléfono registrado para marcar con ENTRADA o SALIDA.
- **Telegram:** el empleado vincula su chat desde la app; después puede enviar ENTRADA o SALIDA.
- Un canal desactivado no registra marcas y avisa al empleado.
- Si un canal está activo pero le faltan credenciales, aparece como **Falta configurar**.
- Si **Exigir ubicación** está activo en Ubicaciones, el empleado debe compartir ubicación antes de marcar por los canales activos.
- El estado vinculado/no vinculado de cada empleado se consulta en **Empleados**.

## 9. Comunicados

### Enviar

En **Comunicados → Enviar**:

1. Elige destinatarios: **Todos los empleados activos** o un grupo.
2. Escribe el mensaje. Sin imagen admite hasta 3000 caracteres; con imagen, hasta 1024.
3. Puedes insertar emojis frecuentes o adjuntar una imagen JPG, PNG o WebP de hasta 5 MB.
4. Pulsa **Enviar comunicado** y confirma los destinatarios.

Tlapo muestra cuántos empleados activos tienen Telegram vinculado. Solo reciben quienes estén activos y vinculados; los inactivos o sin vínculo no reciben. El envío requiere que el canal de Telegram esté configurado, activo y fuera de modo de prueba. El resultado y los fallos quedan en la bitácora.

### Grupos

En **Comunicados → Grupos** puedes crear, editar y eliminar grupos de empleados.

- Un grupo tiene nombre único y una lista de empleados.
- En la ventana de edición hay dos cajas: **Todos los empleados** y **En este grupo**.
- Ambas cajas tienen búsqueda por nombre, código o puesto.
- Selecciona personas y usa **Agregar →** o **← Quitar**. Usa **Pasar todos →** y **← Quitar todos** para mover la lista completa; si hay búsqueda activa, los botones cambian a **Pasar visibles →** y **← Quitar visibles**.
- También puedes hacer doble clic en una persona para moverla.
- Un empleado puede estar en varios grupos. El grupo no se elimina al desactivar a la persona; simplemente deja de ser destinataria.
- **Todos los empleados activos** sigue disponible sin crear un grupo. No se puede crear un grupo llamado `Todos`.
- Eliminar un grupo no elimina empleados.
- La tabla muestra integrantes, activos y cuántos tienen Telegram vinculado.

## 10. Cumplimiento → Lineamientos

En **Cumplimiento → Lineamientos** administras la versión vigente de los lineamientos internos de registro electrónico de jornada.

- **Nuevo borrador** crea una versión editable. Escribe la versión, el título y el texto.
- Los borradores se pueden editar y eliminar. Una versión publicada es inmutable; para cambiarla se crea una versión nueva.
- **Publicar** exige confirmar que el área laboral revisó y aprobó el texto, registrar quién aprobó y la referencia de aprobación.
- Al publicar una versión nueva, la anterior queda histórica y todo el personal activo debe aceptar la nueva.
- **Acuses del personal** muestra por empleado el estado **Al día**, **Pendiente** o **Versión anterior**, la última versión aceptada y la fecha.
- **Acuses CSV** descarga el historial de acuses con versión, hash, fecha, método, IP y agente.
- El botón **Ver aviso de privacidad** abre la plantilla de privacidad de la empresa.
- Cada publicación y cada acuse queda en la bitácora.

La aceptación de lineamientos es independiente de la aceptación semanal del reporte.

## 11. Cumplimiento → Expedientes

El expediente formal reúne la evidencia de jornada de uno o varios trabajadores para un periodo.

1. Elige **Empleado** o deja **Todos los empleados activos**.
2. Elige el **Periodo**: semana, quincena o mes.
3. Indica una **Fecha de referencia** dentro del periodo que quieres exportar.
4. Pulsa **Expediente PDF**, **Expediente JSON** o **Expediente CSV**.

La **semana** va de lunes a domingo; la **quincena** del 1 al 15 o del 16 al fin de mes; el **mes** es calendario. El expediente incluye:

- datos de la empresa y del trabajador;
- jornadas con entrada, salida, ordinarias y extraordinarias dobles/triples;
- descansos e incidencias;
- marcas originales, correcciones y anulaciones;
- aceptaciones semanales y huellas de los reportes;
- metadatos de generación, formato, versión, zona horaria y hash SHA-256.

El mismo contenido se ofrece en los tres formatos y el hash se muestra en el pie del PDF y en los encabezados de la descarga. Cada descarga queda en la bitácora como `export.formal`. Un expediente completo de todos los empleados activos requiere más tiempo y ocupa más páginas.

Los datos de identidad disponibles son los capturados en Tlapo. La CURP del trabajador y un registro patronal distinto del RFC aún deben completarse antes de usar el archivo como entrega formal ante la autoridad cuando el caso lo exija.

## 12. Bitácora

**Bitácora** muestra los movimientos administrativos recientes.

- **Verificar bitácora** recalcula la cadena de integridad y compara cada eslabón con el anterior.
- La tarjeta **Verificar un reporte semanal** comprueba un hash de 64 caracteres contra los datos actuales del empleado y del lunes de la semana.
- Si el reporte cambió después de la aceptación, la verificación indica que no coincide.
- Los accesos, altas, cambios, correcciones, aceptaciones y exportaciones quedan registrados. La bitácora es de solo consulta y no se puede editar desde el panel.

## 13. Buenas prácticas

- Usa contraseñas distintas y no compartas tu cuenta. Cada persona administradora debe tener su propio acceso.
- Captura los datos legales completos antes de publicar avisos o expedientes.
- Valida con el área laboral los topes de jornada, los días laborables y la política de descansos antes de usarlos en producción.
- Publica lineamientos solo cuando el texto esté aprobado y conserva la referencia de aprobación.
- Revisa la bitácora y verifica la integridad periódicamente.
- Antes de cerrar sesión en un equipo compartido, confirma que no quede ninguna sesión de administración abierta.
- Las descargas ya obtenidas viven fuera de Tlapo; su resguardo y eliminación deben seguir la política de retención de la empresa.

## 14. Ayuda rápida

- **No puedo entrar:** verifica usuario, contraseña y que tu cuenta esté activa. Usa la recuperación de contraseña o pide apoyo a la plataforma.
- **No veo a un empleado:** revisa que esté creado y activo en la empresa.
- **No se puede marcar:** revisa que el empleado esté activo, que el canal esté habilitado y, si la ubicación es obligatoria, que el dispositivo la permita. El kiosco es la alternativa.
- **Un reporte aparece pendiente o cambiado:** las marcas o la configuración cambiaron; el empleado debe revisar y aceptar de nuevo.
- **No aparece un turno al asignar una rotación:** revisa que esté activo y que su orden sea el correcto.
- **No llega un comunicado:** verifica que el destinatario esté activo, tenga Telegram vinculado y que el canal esté configurado, activo y sin modo de prueba.
- **No se puede publicar un lineamiento:** completa versión, título, texto, quién aprobó, referencia y la confirmación de revisión del área laboral.
- **Dudas de un expediente:** el JSON permite verificar el hash con `src/formal_export.js`; el mismo hash debe aparecer en el PDF y el CSV.

Para detalles de configuración de la plataforma, consulta el **Manual de usuario para superadministración** desde el panel de plataforma.
