# Expediente formal de registro de jornada

## Qué incluye

Tlapo genera un **expediente por empresa, empleado y periodo** para descarga administrativa o del propio trabajador. El mismo contenido se ofrece en tres formatos:

- **JSON**: documento estructurado, con todos los datos y el bloque `integrity`.
- **PDF**: versión legible del mismo expediente, con encabezado, secciones por trabajador y hash al pie.
- **CSV**: versión tabular del mismo expediente, separada en secciones `EMPLEADOS`, `JORNADAS`, `DESCANSOS`, `INCIDENCIAS`, `CORRECCIONES`, `ANULACIONES`, `ACEPTACIONES_SEMANALES` y `RESUMEN`.

Las exportaciones CSV semanales existentes en Asistencia se conservan y no cambian de significado.

## Periodos

La fecha de referencia resuelve el periodo en la zona horaria de la empresa:

- **Semana** (`week`): lunes a domingo que contiene la fecha de referencia.
- **Quincena** (`fortnight`): del día 1 al 15, o del 16 al último día del mes que contiene la fecha de referencia.
- **Mes** (`month`): del primer al último día del mes que contiene la fecha de referencia.

Los viajes se incluyen por la fecha local de inicio de la jornada. La clasificación de horas diarias, semanales, extraordinarias dobles/triples y descansos se calcula por semana completa para respetar los topes; después se conservan las jornadas, descansos, incidencias, correcciones y aceptaciones que corresponden al periodo solicitado. El resumen del expediente suma esas jornadas incluidas. Para un periodo que empieza a media semana, un día posterior puede recibir una clasificación condicionada por los días previos de esa misma semana, aunque esos días no estén dentro del periodo descargado.

## Contenido del JSON

El documento incluye:

- `format`: `tlapo.expediente-jornada`; `formatVersion`: `1.0`.
- `generatedAt`, `generatedAtLocal`, `timezone` y `generatedBy` (rol, id y etiqueta de quien exporta).
- `period`: tipo, fecha de inicio, fecha final, fecha de referencia y etiqueta legible.
- `company`: nombre comercial, razón social, RFC, domicilio y representante legal.
- `employees`: uno o varios trabajadores con `id`, `code`, `name`, `role`, `active`.
- `summary`: totales de jornadas, abiertas, brutas, descansos, trabajadas, ordinarias y extraordinarias.
- `journeys`: fecha local, timestamps de entrada y salida, hora local, cruce de día, apertura, día laborable, bruto, descanso, trabajado, ordinarias, extraordinarias y su desglose doble/triple, origen de las marcas y turno si existe.
- `breaks`: fecha, inicio, fin, minutos, tipo y nota.
- `incidents`: rango de fechas, tipo, motivo y evidencia.
- `punches`: todas las marcas del periodo, incluidas las anuladas, con origen, estado, nota, alternativa, regularización, anulación y ubicación.
- `corrections`: marcas administrativas, alternativas o regularizadas.
- `voidedPunches`: marcas anuladas con motivo y fecha de anulación.
- `acceptances`: aceptaciones semanales vigentes o históricas del periodo, con hash, fecha, método y `matches`.
- `weeklyReports`: huella de cada reporte semanal y su aceptación.
- `warnings`: advertencias de jornada o exceso dentro del periodo.
- `integrity`: algoritmo, canonicalización, ámbito y hash SHA-256.

## Integridad

El hash es **SHA-256 del JSON canónico del documento sin el bloque `integrity`**, con las claves de los objetos ordenadas de forma estable y los arreglos en su orden original. El mismo valor aparece en el JSON, en el PDF, en el CSV y en los encabezados HTTP `X-Tlapo-Expediente-Hash` y `X-Tlapo-Expediente-Version`.

Para verificar un JSON descargado:

```js
const formalExport = require('./src/formal_export');
const doc = require('./expediente.json');
formalExport.verifyDocument(doc); // true si el contenido coincide con integrity.hash
```

Cada descarga se genera con su propia hora `generatedAt`; dos descargas del mismo periodo en momentos distintos pueden tener hashes distintos aunque la información subyacente sea igual. El hash permite detectar alteraciones del documento generado y relacionarlo con los reportes semanales y la bitácora. No es una firma electrónica avanzada ni un sello de tiempo de un tercero.

## Dónde se descarga

- **Administración → Cumplimiento → Expedientes**: selecciona empleado, periodo y fecha de referencia; botones **Expediente PDF**, **Expediente JSON** y **Expediente CSV**.
- Si no se elige un empleado, se genera un **expediente completo con todos los empleados activos** de la empresa.
- **Empleado → Mi semana → Expediente formal**: elige periodo y fecha de referencia; solo puede descargar su propio registro.

## API

Todas las rutas requieren sesión, CSRF y respetan RLS:

- `GET /api/admin/export/formal?format=pdf|json|csv&period=week|fortnight|month&date=YYYY-MM-DD[&employeeId=ID]`
- `GET /api/me/export/formal?format=pdf|json|csv&period=week|fortnight|month&date=YYYY-MM-DD`

En la ruta de empleado, si se envía `employeeId` de otra persona la respuesta es `403`. La ruta administrativa solo acepta empleados de la propia empresa; un `employeeId` de otra empresa devuelve `404`.

Cada descarga registra un evento `export.formal` en la bitácora con actor, formato, periodo, fechas, empleados incluidos, hash, número de empleados y filtros usados. Las rutas `admin` y de empleado no exponen datos de otra empresa ni permiten que un empleado consulte los de otra persona.

## Límites actuales

- El expediente usa los datos legales capturados en Tlapo: empresa (nombre, razón social, RFC, domicilio, representante legal) y trabajador (nombre, código, puesto/área). Tlapo **todavía no captura la CURP del trabajador** ni un registro patronal distinto del RFC; deben completarse antes de usar el expediente como entrega formal ante la autoridad si el caso lo exige.
- El PDF y el JSON no sustituyen la firma, el acuerdo ni la valoración legal que correspondan; conservan evidencia trazable y hashes para el procedimiento de la empresa.
- La exportación formal está diseñada para periodos semanales, quincenales o mensuales; no incluye un rango libre.
- La conservación y borrado de los datos exportados se coordinan con las políticas de retención de TLAPO-28; el sistema registra la exportación, no controla copias ya descargadas.
