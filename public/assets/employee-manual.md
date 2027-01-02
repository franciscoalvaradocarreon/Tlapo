# Manual de usuario para empleados

Guía para usar Tlapo desde la app web/PWA. En ella puedes registrar tu entrada y salida, revisar tu semana, aceptar el reporte, consultar los lineamientos de tu empresa y descargar tu expediente de jornada.

## 1. Acceso

1. Abre en el navegador la dirección de tu empresa.
2. Escribe tu **código** y tu **PIN**.
3. Pulsa **Entrar**.

Tu código y PIN son personales. No los compartas ni registres marcas por otra persona.

La sesión puede permanecer abierta en tu dispositivo. Usa **Cerrar sesión** cuando uses un equipo compartido o ajeno. El icono de sol o luna cambia entre tema claro y oscuro.

Si no recuerdas tu PIN o no puedes entrar, contacta a administración de tu empresa. Siempre que sea posible, no compartas tu PIN por mensajería.

## 2. Mi checado

**Mi checado** es la pantalla principal para registrar tu jornada.

- El reloj y la fecha se muestran con la hora del servidor: la hora de tu dispositivo no decide la marca.
- El botón principal cambia entre **Marcar entrada** y **Marcar salida** según tu situación.
- Antes de marcar puedes escribir una **nota** opcional, por ejemplo una visita a cliente.
- Si tu empresa lo solicita, el navegador pedirá permiso de ubicación al marcar. Concede el permiso para usar la app.
- La ubicación se obtiene únicamente al marcar; no se comparte de forma continua.
- La tarjeta de la derecha resume tu jornada abierta o el estatus de tu checado.
- La app necesita conexión a internet para registrar una marca; si no la tienes, usa el kiosco u otro medio autorizado o pide una corrección.

### Qué hacer si olvidaste una marca

Informa a administración lo antes posible. Una marca faltante se puede corregir con un alta manual o un **registro alternativo**. El registro alternativo queda pendiente hasta su regularización. Las marcas originales no se borran; si una marca está equivocada se anula con motivo. Todo movimiento queda en la bitácora.

## 3. Otros medios de registro

### Kiosco

El kiosco es una tablet o computadora de la empresa. Se usa capturando tu código y PIN. Las marcas registradas desde ahí aparecen identificadas como **Kiosco**. Consulta en tu empresa dónde está instalado y quién puede apoyarte.

### WhatsApp

Si tu empresa usa WhatsApp, envía desde tu teléfono registrado los mensajes **ENTRADA** o **SALIDA**. Para usar ubicación, comparte primero un pin de ubicación. El número y el modo de uso los define la empresa.

### Telegram

Si tu empresa usa Telegram, vincula tu chat desde **Canales** en la app. Después del vínculo envía **ENTRADA** o **SALIDA**, y comparte ubicación cuando se requiera. Cada chat queda vinculado a tu cuenta.

Los canales deben estar activos. Si uno está desactivado, no registra marcas. Si la ubicación es obligatoria y no se obtiene, el canal de mensajería y la app no permitirán marcar; el kiosco sigue disponible.

## 4. Mi semana

**Mi semana** muestra la semana seleccionada. Puedes moverte con las flechas a semanas anteriores y volver a la semana actual.

En la parte superior verás:

- **Horas completadas**, **Días con registro** y el estado de **Jornada abierta**.
- El aviso de que no tienes registros si aún no hay marcas.
- La gráfica **Horas por día**.
- La tabla **Jornadas**, donde cada renglón muestra turno, entrada, salida, tiempo ordinario, extras dobles o triples, descanso, total trabajado, incidencias y advertencias.

Las horas ordinarias y extraordinarias son una clasificación para revisar tu jornada; Tlapo no calcula pagos de nómina. Las advertencias son señales para revisar con administración.

### Aceptar el reporte semanal

Después de revisar tu semana, pulsa **Aceptar reporte** si estás de acuerdo. La aceptación guarda la fecha, el hash del reporte, la IP y el navegador.

Si posteriormente se agrega o anula una marca, se corrige un descanso o se registra una incidencia, el hash cambia y la aceptación deja de coincidir. La app avisará que debes revisar y aceptar de nuevo. La aceptación no es una firma electrónica avanzada.

Si no estás de acuerdo con algún registro, solicita una aclaración a administración o recursos humanos antes de aceptar. La solicitud puede hacerse dentro de los 15 días siguientes a la fecha del registro que quieras aclarar o corregir, por el medio que indiquen tus lineamientos internos.

## 5. Canales

En **Canales** puedes vincular tu cuenta con WhatsApp y Telegram cuando tu empresa use los canales habilitados.

- Tlapo muestra si el canal está configurado, habilitado y vinculado.
- Para Telegram, comparte tu número registrado con el bot o usa el enlace de vinculación que muestre la app.
- Para WhatsApp, tu teléfono debe ser el registrado por la empresa.
- Si el canal está configurado como propio de la empresa, el vínculo se administra conforme a ese modo.
- Administración o tú, según corresponda, pueden revocar vínculos. Al cambiar tu teléfono, PIN o al desactivar tu cuenta, se cierran sesiones y se revocan vínculos para proteger tu identidad.

La app y el kiosco funcionan aunque los canales de mensajería estén desactivados.

## 6. Lineamientos

**Lineamientos** muestra la versión vigente publicada por tu empresa. Cuando hay una versión nueva pendiente de aceptar, verás un aviso en la parte superior de la app.

1. Abre el aviso o el menú **Lineamientos**.
2. Lee el texto completo.
3. Pulsa **He leído y acepto**.

El acuse guarda la versión, el hash del texto, la fecha, IP y agente del navegador. Cuando la empresa publica una versión nueva, el acuse anterior queda en tu **Historial de acuses** y se te pedirá aceptar la nueva.

El acuse de lineamientos es distinto de la aceptación del reporte semanal. El enlace **Ver aviso de privacidad** abre el aviso de tu empresa.

## 7. Expediente formal

En **Mi semana**, al final, está la tarjeta **Expediente formal**. Permite descargar tu propio registro de jornada en **PDF**, **JSON** o **CSV**.

1. Elige el **Periodo**: semana, quincena o mes.
2. Indica una **Fecha de referencia** dentro del periodo.
3. Pulsa el formato que quieras descargar.

La semana va de lunes a domingo; la quincena se divide en días 1 a 15 o 16 al fin de mes; el mes es calendario. El archivo incluye tu identificación, jornadas con entrada y salida, horas ordinarias y extraordinarias, descansos, incidencias, correcciones, anulaciones y aceptaciones.

Cada descarga genera un documento con su hora de generación y un hash SHA-256. El mismo hash aparece en PDF, JSON y los encabezados de descarga. Cada descarga queda registrada en la bitácora. Una descarga del mismo periodo en otro momento puede tener un hash distinto porque cambia la hora de generación; conserva el archivo que necesites.

## 8. Seguridad y privacidad

- **PIN:** cámbialo desde el icono de llave de la barra lateral. Usa de 4 a 8 dígitos y no lo compartas.
- **Sesiones:** al cambiar el PIN se cierran tus otras sesiones. Vuelve a iniciar sesión si es necesario.
- **Ubicación:** se usa solo al marcar. Consulta el aviso de privacidad de tu empresa para conocer el tratamiento de datos.
- **Instalar la app:** si el navegador lo permite, usa la opción de instalación; Tlapo funciona como PWA.
- **Kiosco:** si no puedes usar tu dispositivo, el kiosco de la empresa es la alternativa autorizada.
- **Derechos ARCO y contacto de privacidad:** consulta el enlace **Ver aviso de privacidad** de tu empresa.

## 9. Preguntas frecuentes

**No aparece el botón de entrada o salida.** Revisa que tu cuenta esté activa y vuelve a iniciar sesión. Si el problema continúa, avisa a administración.

**No me deja marcar por ubicación.** Verifica que el navegador tenga permiso de ubicación y que tengas señal. Si tu empresa exige ubicación y no la obtienes, puedes usar el kiosco. Una ubicación fuera de la geocerca no es automáticamente una falta: administración revisará el contexto.

**Mi semana no muestra una marca reciente.** Actualiza la página o revisa que estés en la semana correcta. Si la marca fue rechazada o anulada, administración puede explicarte el motivo.

**Acepté mi reporte y ahora aparece como cambiado.** Es normal si se modificó una marca, descanso o incidencia. Revisa de nuevo y acepta el reporte actualizado.

**No veo lineamientos.** La empresa aún no ha publicado una versión vigente; cuando lo haga aparecerá el aviso y el menú **Lineamientos**.

**Necesito una copia de mi registro.** Usa **Mi semana → Expediente formal** y elige PDF, JSON o CSV. También puedes pedir apoyo a administración para exportar un expediente de un periodo determinado.
