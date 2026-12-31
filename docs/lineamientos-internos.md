# Lineamientos internos de registro electrónico de jornada

Plantilla para adaptar y revisar con el área legal y de recursos humanos de la empresa. No sustituye la asesoría legal.

- **Empresa:** [Razón social]
- **Domicilio:** [domicilio]
- **Contacto de recursos humanos:** [nombre, correo, teléfono]
- **Versión:** [versión publicada]
- **Fecha de emisión:** [fecha]
- **Aprobado por:** [nombre y cargo]
- **Referencia de aprobación:** [acta, folio o documento]

## 1. Objeto y base legal

Establecer las reglas para el registro electrónico de la jornada laboral del personal, en cumplimiento del artículo 132, fracción XXXIV de la Ley Federal del Trabajo y de las **Disposiciones de carácter general que determinan el ámbito de aplicación y excepción del Registro Electrónico de la Jornada Laboral**, publicadas en el Diario Oficial de la Federación el **16 de diciembre de 2026** y vigentes desde el **1 de enero de 2027**.

Fuente oficial: [DOF, 16 de diciembre de 2026](https://sidof.segob.gob.mx/notas/5807804).

Este documento debe mantenerse disponible para su consulta. La versión publicada en Tlapo es la vigente y su acuse se registra por separado de la aceptación semanal del reporte de jornada.

## 2. Alcance y excepciones

Aplica a [todo el personal / las categorías o centros que se indiquen] de las ubicaciones [lista de centros], conforme al calendario de implementación:

- empresas grandes, a partir de 251 personas trabajadoras: **1 de mayo de 2027**;
- empresas medianas, de 51 a 250 personas trabajadoras: **1 de enero de 2029**;
- empresas pequeñas, de 11 a 50 personas trabajadoras: **1 de enero de 2030**.

La obligación no aplica a las microempresas de 1 a 10 personas trabajadoras ni a los demás supuestos de excepción de la Disposición Quinta, entre ellos los servicios de autotransporte, el trabajo a domicilio, las trabajadoras del hogar, la industria familiar y cierto personal con autonomía efectiva para organizar su tiempo de trabajo. La excepción no libera a la empresa de las demás obligaciones laborales sobre jornada, descansos, tiempo extraordinario y conservación documental. Una empresa exceptuada puede adoptar este sistema voluntariamente.

[Indicar si la empresa se encuentra en algún supuesto de excepción y la referencia del análisis legal, o eliminar este párrafo si no aplica.]

## 3. Método de registro y sistemas autorizados

La plataforma se denomina comercialmente **Tlapo**. La empresa autoriza los siguientes medios:

1. **App web/PWA:** la persona ingresa con su código y PIN. Al marcar, el navegador puede solicitar su ubicación.
2. **Kiosco:** tablet o PC ubicada en [centro], operada con código y PIN; las marcas se identifican como Kiosco.
3. **WhatsApp:** número registrado por la empresa; la persona envía ENTRADA o SALIDA. Para usar ubicación, comparte primero un pin de ubicación.
4. **Telegram:** la persona vincula su chat con el bot compartiendo su número registrado; después envía ENTRADA o SALIDA y puede compartir su ubicación.
5. **Correcciones de administración:** altas manuales o anulaciones con motivo, registradas en la bitácora.

La hora de cada marca la asigna el servidor del sistema. El sistema identifica individualmente a la persona trabajadora mediante su cuenta y credenciales; no se requiere biometría. Si en el futuro la empresa incorpora datos biométricos, serán datos personales sensibles, deberán ser estrictamente necesarios, estar informados en el aviso de privacidad y no usarse para otros fines.

La operación técnica de Tlapo puede estar a cargo de uno o varios superadministradores de plataforma. Ese rol crea empresas y configura las credenciales y el modo de sus canales; no captura marcas ni comparte datos entre empresas. Cada empresa elige usar el canal compartido de Tlapo o conservar el propio. Los datos, sesiones, marcas y bitácoras de una empresa están separados de los de las demás.

### Contenido del registro

Tlapo debe documentar, por cada jornada:

- fecha y hora de inicio y de finalización;
- horas ordinarias y horas extraordinarias;
- incidencias y, en su caso, periodos de descanso;
- nombre o razón social de la empresa, RFC o registro patronal;
- nombre de la persona trabajadora, CURP, puesto o categoría.

La empresa mantiene actualizados [razón social, RFC o registro patronal] y los datos de identificación de la persona trabajadora.

## 4. Obligaciones del personal

- Marcar la entrada y la salida conforme a su horario, sin registrar por otra persona.
- Custodiar su código, PIN, teléfono y dispositivo; no compartirlos.
- Revisar sus registros y reportes en la app y reportar a administración cualquier marca faltante, duplicada o incorrecta.
- Consultar los lineamientos vigentes y registrar su acuse; cuando se publique una versión nueva, revisarla y acusarla de nuevo.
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

## 6. Correcciones, consulta y aclaraciones

- Las marcas no se borran. Si una marca es incorrecta, se anula con motivo y, cuando corresponda, se agrega una marca manual con motivo.
- Solo administración puede corregir; cada movimiento queda en la bitácora y conserva el historial.
- La persona trabajadora puede **consultar sus registros** y solicitar la **aclaración o corrección** de inconsistencias dentro de los **15 días siguientes** a la fecha del registro que pretenda aclarar o corregir, conforme al contrato individual de trabajo, contrato colectivo o reglamento interior de trabajo.
- La solicitud de aclaración debe indicar la persona, la fecha o el registro afectado, el motivo y, si existe, la evidencia. Administración debe responder y, si procede, corregir sin borrar el registro original.
- Cada semana la persona revisará su reporte en **Mi semana** y lo aceptará si está de acuerdo. Si no está de acuerdo, solicitará aclaración a [área o correo] antes de aceptarlo.
- La aceptación semanal se registra con el hash del reporte. Si después cambia una marca, el hash cambia y se debe revisar y aceptar de nuevo.
- El acuse de estos lineamientos no sustituye la aceptación semanal del reporte ni la solicitud formal de aclaración.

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
- Si la empresa opera varios turnos, administración mantiene el catálogo de turnos (horario, días laborables y horas ordinarias) y asigna a cada persona una rotación mensual con mes de vigencia y turno inicial. El turno se determina por la fecha local de inicio y los cambios de rotación se registran con el mes desde el que aplican.
- Las pausas, comidas y descansos se capturan con fecha, inicio, fin y tipo en **Administración → Asistencia → Descansos**. Se restan del tiempo trabajado únicamente cuando se traslapan con una jornada cerrada; no se edita ni borra una marca original para descontarlos.
- Las vacaciones, incapacidades, permisos, comisiones, faltas justificadas y demás tipos aprobados se registran en **Administración → Asistencia → Incidencias** con rango de fechas inclusivo, tipo, motivo y evidencia.
- El sistema muestra horas ordinarias, extraordinarias dobles y triples como clasificación para revisión; no calcula montos de nómina. Las advertencias de exceso son señales para revisión, no una autorización para exceder la ley.
- Cualquier cambio de jornada, descanso o incidencia queda en la bitácora y modifica el hash del reporte; si el reporte ya se aceptó, la persona debe revisarlo y aceptarlo nuevamente.
- El procedimiento detallado y los límites de la configuración están en `docs/jornada.md`.

## 7. Conservación, seguridad y protección de datos

- Los registros se conservan al menos durante el **último año de la relación laboral y un año después de su terminación**, o el plazo mayor que resulte aplicable. La empresa conserva los respaldos y la trazabilidad de correcciones.
- Los documentos electrónicos deben ser auténticos, íntegros, confidenciales y con no repudio. Cualquier modificación o actualización posterior queda registrada, sin borrar el original.
- Los datos se usan para el registro de jornada, control de asistencia, cálculo de horas, atención de aclaraciones y fines laborales relacionados, además de los previstos en el aviso de privacidad.
- Administración restringirá el acceso, resguardará las credenciales y los respaldos, y atenderá las solicitudes de derechos ARCO.
- El aviso de privacidad vigente estará disponible en [URL o medio de consulta]. El aviso debe corresponder a la empresa responsable.
- La empresa debe conservar evidencia de que la persona trabajadora conoce este método de registro y estos lineamientos.

## 8. Incidencias

El uso indebido del código, PIN, teléfono o dispositivo, el registro de marcas por otra persona o la alteración no autorizada de información se atenderán conforme al reglamento interior de trabajo, las políticas internas y la legislación aplicable, según corresponda.

## 9. Vigencia, versiones y acuse

La presente versión entra en vigor el [fecha] y podrá actualizarse cuando cambien las operaciones o la normativa aplicable. La versión vigente y su historial se publican en **Tlapo → Administración → Cumplimiento → Lineamientos**.

Cuando se publique una versión nueva, la persona trabajadora deberá consultarla y acusarla nuevamente. El acuse electrónico guarda la versión, el hash del texto, la fecha, la IP y el agente del navegador. El acuse de una versión anterior se conserva como historial.

He leído y entiendo estos lineamientos en su versión vigente.

| Nombre | Código | Firma | Fecha |
|---|---|---|---|
| | | | |
