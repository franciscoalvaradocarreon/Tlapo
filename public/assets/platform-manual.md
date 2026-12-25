# Manual de usuario para superadministración

Guía para operar la plataforma de Tlapo: crear y mantener empresas, administrar sus accesos y configurar los canales de mensajería.

## 1. Qué se administra desde la plataforma

Tlapo es un registro electrónico de jornada multiempresa. La plataforma vive en el dominio base y cada empresa tiene su propio subdominio, su panel de administración, sus empleados y sus registros de asistencia.

Desde la plataforma, el superadministrador puede:

- Crear, editar, activar y suspender empresas.
- Crear y administrar los administradores de cada empresa.
- Capturar los datos legales que aparecen en el aviso de privacidad de cada empresa.
- Configurar los canales compartidos de Tlapo y las credenciales propias de cada empresa.
- Crear y administrar otras cuentas de superadministración.
- Consultar la actividad reciente de la plataforma.

El personal, las checadas, las ubicaciones, las correcciones y los reportes se administran dentro del panel de cada empresa, no desde este panel.

## 2. Acceso y sesión

1. Abre la dirección de la plataforma en el navegador.
2. Escribe tu nombre de usuario y tu contraseña.
3. Si tu cuenta tiene la autenticación en dos pasos activa, captura el código de seis dígitos de tu aplicación de autenticación o un código de recuperación.

Consideraciones:

- La sesión de plataforma vence después del tiempo configurado, normalmente 8 horas.
- Varios intentos fallidos seguidos pueden bloquear temporalmente el acceso.
- Usa **Cerrar sesión** en la parte inferior de la barra lateral al terminar.
- La sección **Empresas** es la vista inicial. Desde la barra lateral también se abre **Superadministradores** y este **Manual de usuario**.
- El icono de privacidad de la barra lateral abre el aviso de privacidad; el icono de sol o luna cambia entre el tema claro y el oscuro.

## 3. Seguridad de mi cuenta

La tarjeta **Seguridad de mi cuenta** está en la vista **Superadministradores**.

- **Activar 2FA**: muestra una clave para capturar en una aplicación de autenticación. Al confirmar, se muestran los códigos de recuperación una sola vez; guárdalos en un lugar seguro. Si pierdes el dispositivo, cada código permite entrar una vez.
- **Cerrar todas mis sesiones**: cierra las sesiones abiertas de tu cuenta en otros dispositivos. Úsalo si sospechas que alguien más entró a tu cuenta.
- **Sesiones activas**: la tabla muestra la sesión, la dirección IP, el inicio y el vencimiento de cada sesión vigente.

La contraseña de superadministrador debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo. Puedes cambiarla desde la tabla de cuentas de plataforma.

Si pierdes el dispositivo de 2FA, la recuperación se hace por consola con `npm run reset-platform-2fa -- --username <usuario>`; esa acción cierra las sesiones de la cuenta.

## 4. Empresas

### 4.1 Crear una empresa

1. Pulsa **Nueva empresa**.
2. Captura el **Nombre de la empresa**.
3. Escribe el **Identificador**. Solo admite minúsculas, números y guiones, y no se puede cambiar después del alta. La dirección de la empresa será `identificador.dominio-base`; el panel te muestra cuál será.
4. Confirma la **Zona horaria** y el **País**.
5. Define el **Usuario administrador** inicial, su **Correo del administrador** y, si quieres, su **Contraseña**. Si dejas la contraseña vacía, Tlapo la genera y la muestra una sola vez.
6. Completa los datos legales: razón social, RFC, representante legal o responsable y domicilio fiscal o de la empresa. Agrega también el responsable o área de privacidad, el correo de contacto y, opcionalmente, el contacto para derechos ARCO.
7. Pulsa **Crear empresa**.

Al terminar se muestra la dirección de la empresa, el usuario y la contraseña del administrador inicial. Si la contraseña se generó automáticamente, cópiala en ese momento: no se vuelve a mostrar.

### 4.2 Editar una empresa

En la fila de la empresa pulsa **Editar**. Desde ahí puedes cambiar:

- El nombre y el nombre corto que se muestra en el kiosco.
- El logo (PNG, JPG o WebP de hasta 512 KB) o quitarlo.
- El color de marca opcional (hexadecimal `#RRGGBB`) o restablecer el color de Tlapo.
- La zona horaria y el país.
- Los datos legales de la empresa (razón social, RFC, representante legal y domicilio) y los datos de contacto del aviso de privacidad.
- El estado de la empresa.

El identificador y el subdominio no se editan desde este formulario.

### 4.3 Suspender o reactivar una empresa

Desmarca **Empresa activa** para suspenderla. Una empresa suspendida responde con un aviso de empresa inactiva en todo su subdominio y se cierran sus sesiones. La información no se borra. Para devolverle el acceso, vuelve a marcar **Empresa activa** y guarda.

No existe el borrado definitivo de empresas desde la plataforma; las empresas se suspenden para conservar su historial.

### 4.4 La tabla de empresas

Cada fila muestra la empresa y su dirección, su estado, el número de empleados activos sobre el total, las marcas registradas, el estado de WhatsApp y Telegram, y los accesos a **Editar**, **Administradores**, **Canales** y **Abrir** para entrar a la empresa.

## 5. Administradores de la empresa

Pulsa **Administradores** en la fila de una empresa. La ventana muestra los usuarios, su correo, su estado, la fecha de alta y las acciones disponibles.

### 5.1 Crear un administrador

1. Pulsa **Nuevo administrador**.
2. Escribe el **Usuario** (de 3 a 32 caracteres; letras, números, punto, guion o guion bajo).
3. Captura su **Correo electrónico**. Es obligatorio y se usa para recuperar la contraseña.
4. Si quieres, define la contraseña. Si la dejas vacía, se genera y se muestra una sola vez.
5. Pulsa **Crear administrador**.

Cada administrador entra a su empresa con su usuario y contraseña desde el acceso de administración del subdominio de esa empresa.

### 5.2 Registrar o cambiar el correo

En la fila del administrador pulsa **Registrar correo** o **Cambiar correo**. El correo debe ser distinto al de otro administrador de la misma empresa. Si cambias el correo, se invalidan los enlaces de recuperación que se hubieran enviado antes.

### 5.3 Restablecer la contraseña desde la plataforma

Pulsa **Cambiar contraseña** en la fila del administrador. Puedes escribir una contraseña nueva (mínimo 10 caracteres) o dejarla vacía para que Tlapo la genere y la muestre una sola vez. Las sesiones abiertas de ese administrador se cierran.

### 5.4 Recuperación por el propio administrador

Si el administrador olvidó su contraseña:

1. Abre el acceso de la empresa y elige la pestaña **Administración**.
2. Pulsa **¿Olvidaste tu contraseña?**.
3. Escribe el correo registrado del administrador.
4. Si el correo pertenece a un administrador activo, recibirá un enlace de un solo uso. El enlace caduca a los 30 minutos.
5. Al abrir el enlace, define la nueva contraseña y confírmala. Debe tener al menos 10 caracteres.
6. Al guardarla se cierran las sesiones abiertas del administrador y los enlaces pendientes dejan de servir.

La pantalla responde siempre que el enlace se enviará si el correo corresponde a un administrador activo; así no se revela qué correos están registrados. Si el administrador no tiene correo capturado, la recuperación por correo no envía nada; en ese caso registra su correo o restablece la contraseña desde la plataforma.

### 5.5 Desactivar o reactivar

- **Desactivar** bloquea el acceso del administrador y cierra sus sesiones. La cuenta y su historial se conservan y pueden reactivarse después.
- **Reactivar** devuelve el acceso al administrador.
- Una empresa debe conservar al menos un administrador activo. Si solo queda uno, la plataforma impide desactivarlo.

## 6. Canales de mensajería

Los canales son opcionales. La aplicación y el kiosco funcionan aunque no se configuren.

### 6.1 Origen del canal

Cada empresa puede usar por separado, para WhatsApp y para Telegram:

- **Canal de Tlapo**: usa las credenciales compartidas que se configuran en **Canales de Tlapo**. La empresa no captura credenciales.
- **Canal propio**: usa las credenciales de la empresa. Se capturan en **Empresas → Canales**.

El administrador de la empresa solo puede activar o desactivar cada canal. No captura credenciales desde su panel.

### 6.2 Canales de Tlapo (compartidos)

Pulsa **Canales de Tlapo** en la página de Empresas para configurar las credenciales compartidas de WhatsApp y Telegram. Los campos vacíos conservan el valor guardado y, por seguridad, los valores guardados no se vuelven a mostrar.

Cada canal puede quedar **Sin configurar**, **Falta configurar** o configurado. El estado indica qué datos faltan.

### 6.3 Canales por empresa

Abre **Empresas → Canales** en la fila de la empresa.

- Elige el **Origen del canal** para WhatsApp y Telegram.
- Si usas **Canal de Tlapo**, los campos de credenciales propios quedan ocultos.
- Si usas **Canal propio**, captura las credenciales. Los campos vacíos conservan el valor ya guardado.
- Marca **Canal activo** para permitir las checadas por ese canal.
- Marca **No enviar mensajes reales** para hacer pruebas sin enviar respuestas reales.
- El enlace del webhook se muestra en la misma tarjeta.

Los campos secretos no se muestran de nuevo después de guardarlos. Si un secreto se pierde, hay que generar uno nuevo y registrarlo de nuevo en el proveedor.

### 6.4 WhatsApp

Para un **Canal propio**, la dirección del webhook es:

`https://<identificador>.<dominio-base>/webhooks/whatsapp`

Los datos que se capturan son:

- **Verify token**: una cadena que tú eliges. Debe coincidir con la que registras en Meta.
- **App Secret**: el secreto de la aplicación de Meta; se usa para validar la firma `X-Hub-Signature-256`.
- **Access token**: el token de acceso de la API de Cloud de Meta.
- **Phone number ID**: el identificador del número de WhatsApp.
- **API version**: normalmente `v21.0`.
- **Número público de WhatsApp** (en el canal compartido): se usa para los enlaces de vinculación de empleados.

Registra en Meta el webhook y el campo `messages`. El webhook debe ser HTTPS público.

### 6.5 Telegram

Para un **Canal propio**, la dirección del webhook es:

`https://<identificador>.<dominio-base>/webhooks/telegram`

Los datos que se capturan son:

- **Bot token**: el token que entrega BotFather.
- **Secreto del webhook**: una cadena aleatoria que tú inventas. Telegram la reenvía en la cabecera `X-Telegram-Bot-Api-Secret-Token` y Tlapo la valida. No es un valor que entregue Telegram ni Tlapo.
- **Modo**: **Long polling** o **Webhook**.
- **Usuario del bot** (en el canal compartido): se usa para los enlaces de vinculación de empleados.

Con **Long polling** no se necesita webhook ni secreto del webhook, pero el servidor debe poder salir a internet. Con **Webhook** se necesita HTTPS público y el secreto es obligatorio.

Para registrar el webhook de una empresa con el token y el secreto ya guardados:

```powershell
npm run set-telegram-webhook -- --company <identificador> --url https://<identificador>.<dominio-base>/webhooks/telegram
```

Para registrar el webhook del canal compartido:

```powershell
npm run set-telegram-webhook -- --platform --url https://<dominio-base>/webhooks/telegram
```

Para quitar el webhook agrega `--delete`. No uses polling y webhook al mismo tiempo.

### 6.6 Problemas frecuentes de canales

- **Falta configurar**: revisa qué campos faltan; suelen ser token, secreto, App Secret o Access token.
- **El webhook de Telegram no entrega mensajes**: confirma que el modo sea Webhook, que el secreto esté guardado y que el webhook se haya registrado con el script. También confirma que la URL sea HTTPS pública.
- **Los mensajes de WhatsApp no llegan**: revisa el Verify token, el App Secret, que el webhook de Meta apunte a la URL correcta y que el número público esté configurado para los enlaces.
- **Cambié de Canal propio a Canal de Tlapo**: las credenciales propias se conservan pero dejan de usarse; al volver a Canal propio se retoman.

## 7. Superadministradores

En la vista **Superadministradores**, la tabla **Cuentas de plataforma** muestra el usuario, el estado, si tiene 2FA activa y la fecha de alta.

- **Nuevo superadministrador**: crea una cuenta con usuario y contraseña opcional. Si no escribes contraseña, se genera y se muestra una sola vez.
- **Editar**: cambia el nombre de usuario.
- **Cambiar contraseña**: define una nueva o deja vacío para generarla. Se cierran las sesiones de esa cuenta.
- **Desactivar** / **Reactivar**: la baja es lógica; conserva el historial y cierra las sesiones. No puedes desactivar tu propia cuenta ni dejar la plataforma sin ningún superadministrador activo.

Todas las cuentas de superadministración tienen el mismo alcance.

## 8. Actividad de plataforma

La tarjeta **Actividad de plataforma** muestra los últimos 100 eventos de la bitácora: inicios de sesión, intentos fallidos, códigos 2FA, cierres de sesión, cambios de superadministradores, altas y cambios de empresas, administradores, canales y correos.

Cada fila incluye fecha, actor, acción, detalle e IP. La bitácora es de consulta; no se edita desde la interfaz. Hoy la revisión es manual: no hay alertas automáticas por correo o mensajería de estos eventos.

## 9. Buenas prácticas

- Usa una cuenta por persona; no compartas usuarios ni contraseñas.
- Activa 2FA en tu cuenta y guarda los códigos de recuperación fuera del equipo.
- Desactiva las cuentas que ya no se usan en lugar de reutilizarlas.
- Usa contraseñas largas y distintas; las contraseñas generadas se muestran una sola vez.
- Cuando una empresa deje de operar, suspéndela para bloquear el acceso sin perder su historial.
- Antes de dar soporte a un administrador de empresa, confirma su identidad y revisa su correo registrado.
- Revisa **Actividad de plataforma** después de cambios importantes.
- Configura los datos legales completos de cada empresa antes de que use el aviso de privacidad.

## 10. Ayuda rápida

- **No puedo entrar**: verifica usuario, contraseña y código 2FA; si es necesario, otro superadministrador puede restablecer tu contraseña o reactivar tu cuenta.
- **No llegó el correo de recuperación**: confirma que el correo del administrador esté escrito correctamente y sea el registrado; revisa spam. Si el problema continúa, restablece la contraseña desde la plataforma.
- **El enlace de recuperación ya no sirve**: los enlaces caducan en 30 minutos y son de un solo uso. Solicita uno nuevo.
- **No puedo desactivar a un administrador de empresa**: es el último activo. Crea o reactiva otro administrador primero.
- **No puedo desactivar a un superadministrador**: es tu propia cuenta o es el último activo.
- **No se muestra una contraseña o un secreto**: por seguridad solo se muestran al generarlos o capturarlos. Hay que restablecerlos o reemplazarlos.

Para tareas técnicas de servidor existen los comandos `npm run set-platform-password`, `npm run reset-platform-2fa`, `npm run set-admin-password` y `npm run set-telegram-webhook`. Su uso se documenta en el README del proyecto.

**Última actualización: 24 de diciembre de 2026.**
