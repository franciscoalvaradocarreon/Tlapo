# Lineamientos internos de registro electrónico de jornada

Plantilla para adaptar con el área legal y de recursos humanos de la empresa.

**Empresa:** [Razón social]  
**Domicilio:** [domicilio]  
**Contacto de recursos humanos:** [nombre, correo, teléfono]  
**Fecha de emisión:** [fecha]  

## 1. Objeto

Establecer las reglas para el registro electrónico de la jornada laboral del personal, en cumplimiento de la Ley Federal del Trabajo y de la política de protección de datos personales de la empresa.

## 2. Alcance

Aplica a [todo el personal / las categorías o centros que se indiquen] de las ubicaciones [lista de centros]. Las excepciones, si las hay, se documentarán por escrito y deberán corresponder a las disposiciones aplicables.

## 3. Medios autorizados

La plataforma se denomina comercialmente **Tlapo**.

WhatsApp y Telegram pueden estar activos al mismo tiempo. Administración decide qué canales están habilitados; el personal debe usar los canales habilitados, la app o el kiosco.

La operación técnica de Tlapo puede estar a cargo de uno o varios superadministradores de plataforma. Ese rol crea empresas y configura las credenciales y el modo de sus canales; no captura marcas ni comparte datos entre empresas. La plataforma puede ofrecer un canal compartido de WhatsApp y Telegram; cada empresa elige usarlo o conservar los propios, y sus empleados vinculan su cuenta desde la app cuando usa el canal compartido. La administración de cada empresa solo activa o desactiva los canales ya configurados. Los datos, sesiones, marcas y bitácoras de una empresa están separados de los de las demás.

1. **App web/PWA:** la persona ingresa con su código y PIN. Al marcar, el navegador solicita su ubicación.
2. **Kiosco:** tablet o PC ubicada en [centro], operada con código y PIN; las marcas se identifican como Kiosco.
3. **WhatsApp:** número registrado por la empresa; la persona envía ENTRADA o SALIDA. Para usar ubicación, comparte primero un pin de ubicación.
4. **Telegram:** la persona vincula su chat con el bot compartiendo su número registrado; después envía ENTRADA o SALIDA y puede compartir su ubicación.
5. **Correcciones de administración:** altas manuales o anulaciones con motivo, registradas en la bitácora.

La hora de cada marca la asigna el servidor del sistema. No se requiere biometría.

## 4. Obligaciones del personal

- Marcar la entrada y la salida conforme a su horario, sin registrar por otra persona.
- Custodiar su código, PIN, teléfono y dispositivo; no compartirlos.
- Revisar sus jornadas en la app y reportar a administración cualquier marca faltante, duplicada o incorrecta.
- Aceptar o solicitar aclaraciones sobre el reporte semanal que corresponda.
- Informar cuando realice una visita exterior, usando la nota de la marca cuando esté disponible.
- Mantener activa la ubicación del dispositivo cuando la empresa haya activado la exigencia de ubicación.
- Respetar el aviso de privacidad.

## 5. Georreferenciación

- La ubicación se obtiene únicamente al marcar, no de forma continua.
- El sistema compara la ubicación con las geocercas configuradas por la empresa y clasifica la marca como **Empresa**, **Visita exterior**, **Kiosco** o **Sin ubicación**.
- Una marca fuera de las geocercas no necesariamente es una falta: puede tratarse de una visita autorizada. La empresa revisará el contexto, la nota y la autorización correspondiente.
- Si la ubicación obligatoria está activa y no se obtiene ubicación, no se podrá marcar desde la app o los canales de mensajería activos; el kiosco es la alternativa.
- Las ubicaciones y los reportes son confidenciales y solo se consultan por administración autorizada.

## 6. Correcciones y revisión

- Las marcas no se borran. Si una marca es incorrecta, se anula con motivo y, cuando corresponda, se agrega una marca manual con motivo.
- Solo administración puede corregir; cada movimiento queda en la bitácora.
- Cada semana la persona revisará su reporte en **Mi semana** y lo aceptará si está de acuerdo. Si no está de acuerdo, solicitará aclaración a [área o correo] antes de aceptarlo.
- La aceptación se registra con la versión del reporte. Si después cambia, se deberá revisar y aceptar de nuevo.
- Cualquier corrección posterior debe seguir el mismo procedimiento y quedar documentada.

### 6.1 Registro alternativo y contingencia

- Cuando por una causa justificada no sea posible usar la app, el kiosco, WhatsApp o Telegram, una persona administradora activa podrá capturar un **registro alternativo** desde Administración → Asistencia → Semana → Agregar registro.
- El alta debe indicar la fecha y hora reales de la entrada o salida, el motivo de la contingencia, la evidencia disponible (reporte de falla, correo, folio o constancia) y el nombre de la persona responsable de la captura.
- El registro alternativo se distingue de una corrección ordinaria y queda marcado como **pendiente de regularización**. Se usa solo como excepción; no sustituye la marcación normal.
- Cuando el sistema vuelva a operar, administración revisará cada registro pendiente y lo **regularizará** con una nota. La regularización es un movimiento posterior: no edita ni borra el registro original ni su evidencia.
- Si el registro alternativo no procede, se anula con motivo conforme a la sección 6; no se elimina.
- Solo las personas administradoras activas de la empresa pueden capturar o regularizar estos registros. Empleados, kiosco y usuarios de otras empresas no tienen acceso a esas acciones; cada alta y regularización queda en la bitácora.
- Los reportes y exportaciones muestran si una marca es alternativa y si está pendiente o regularizada. La aceptación semanal aplica una vez revisado el reporte.

### 6.2 Jornada, descansos e incidencias

- Antes de usar la clasificación, el área laboral revisa y aprueba la jornada ordinaria diaria y semanal, los días laborables, el horario de referencia, el límite de horas extraordinarias dobles y el umbral de aviso diario. Los valores predeterminados de Tlapo son editables y no constituyen asesoría legal.
- Administración configura la jornada general de la empresa y, si corresponde, excepciones por centro de trabajo o por empleado en **Administración → Asistencia → Jornada y turnos → Configurar jornada**. Un empleado hereda la jornada de su centro asignado; si no tiene centro, la de la empresa.
- Si la empresa opera varios turnos, administración mantiene el catálogo de turnos (horario, días laborables y horas ordinarias) y asigna a cada persona una rotación mensual con mes de vigencia y turno inicial. El ciclo usa los turnos activos en el orden indicado; por ejemplo, tres turnos rotan Turno 1 → Turno 2 → Turno 3 cada mes. El turno se determina por la fecha local de inicio y los cambios de rotación se registran con el mes desde el que aplican.
- Las pausas, comidas y descansos se capturan con fecha, inicio, fin y tipo en **Administración → Asistencia → Descansos**. Se restan del tiempo trabajado únicamente cuando se traslapan con una jornada cerrada; no se edita ni borra una marca original para descontarlos.
- Las vacaciones, incapacidades, permisos, comisiones, faltas justificadas y demás tipos aprobados se registran en **Administración → Asistencia → Incidencias** con rango de fechas inclusivo, tipo, motivo y evidencia. Se puede crear un tipo nuevo desde el mismo formulario cuando el área lo autorice.
- El sistema muestra horas ordinarias, extraordinarias dobles y triples como clasificación para revisión; no calcula montos de nómina. Las advertencias de exceso son señales para revisión, no una autorización para exceder la ley.
- Cualquier cambio de jornada, descanso o incidencia queda en la bitácora y modifica el hash del reporte; si el reporte ya se aceptó, la persona debe revisarlo y aceptarlo nuevamente.
- El procedimiento detallado y los límites de la configuración están en `docs/jornada.md`.

## 7. Protección de datos y conservación

- Los datos se usan para el registro de jornada, control de asistencia, cálculo de horas y fines laborales relacionados, además de los previstos en el aviso de privacidad.
- La empresa conservará los registros durante la relación laboral y al menos un año después de su terminación, o el plazo mayor que resulte aplicable.
- Administración restringirá el acceso, resguardará las credenciales y los respaldos, y atenderá las solicitudes de derechos ARCO.
- El aviso de privacidad vigente estará disponible en [URL o medio de consulta].
- El aviso de privacidad debe corresponder a la empresa responsable. Si el sistema se opera para varias empresas, cada una debe publicar su propio aviso y, cuando aplique, formalizar el tratamiento de datos con el operador de la plataforma. La plantilla incluida no debe publicarse sin completar los datos de la empresa.

## 8. Incidencias

El uso indebido del código, PIN, teléfono o dispositivo, el registro de marcas por otra persona o la alteración no autorizada de información se atenderán conforme al reglamento interior de trabajo, las políticas internas y la legislación aplicable, según corresponda.

## 9. Vigencia y acuse

La presente política entra en vigor el [fecha] y podrá actualizarse cuando cambien las operaciones o la normativa aplicable.

He leído y entiendo estos lineamientos.

| Nombre | Código | Firma | Fecha |
|---|---|---|---|
| | | | |
