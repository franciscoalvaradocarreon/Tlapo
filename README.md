# Tlapo

Registro electrónico de jornada multiempresa sobre PostgreSQL. Cada empresa tiene su propio subdominio, empleados, ubicaciones, canales de mensajería, reportes y bitácora. Un panel de plataforma permite crear y administrar empresas, sus accesos de administración y las credenciales de WhatsApp y Telegram.

Incluye PWA para el personal, kiosco web en tablet o PC, marcas por WhatsApp y Telegram, geocercas, correcciones con motivo, aceptación semanal del reporte, exportación CSV y auditoría. El kiosco se identifica como equipo de la empresa y no exige ubicación.

> **Marca:** Tlapo es un nombre comercial corto. La raíz nahua relacionada con contar o numerar también se usa en *Tlapoaloni* (contador o contaduría) y *Cahuitlapoaloni* (registro de tiempo o cuenta de días). Tlapo no es una palabra completa en náhuatl; es una abreviatura comercial de esa familia de términos.

## Requisitos

- **Node.js 24 o superior** (usa `node --env-file-if-exists`).
- **PostgreSQL 14 o superior** (probado con PostgreSQL 17). La aplicación usa el paquete `pg`.
- Un dominio con DNS comodín para producción si se van a usar subdominios por empresa.
- Opcional para canales: un bot de Telegram por empresa y/o una cuenta de WhatsApp Business con Meta Cloud API.

## Puesta en marcha

1. Instala dependencias:

   ```powershell
   npm install
   ```

2. Prepara PostgreSQL. El entorno de desarrollo de este proyecto usa la base `TLAPO` y el esquema `Tlapo`; puedes usar otros nombres. El esquema debe existir antes de iniciar la app. Ejemplo:

   ```sql
   CREATE ROLE tlapo_app LOGIN PASSWORD 'una-contraseña-larga';
   CREATE DATABASE tlapo OWNER tlapo_app;
   \c tlapo
   CREATE SCHEMA "Tlapo" AUTHORIZATION tlapo_app;
   ```

   La aplicación crea sus tablas con `CREATE TABLE IF NOT EXISTS` al arrancar. El rol de la app necesita `USAGE` y `CREATE` sobre el esquema.

3. Copia `.env.example` a `.env` y ajusta al menos `DATABASE_URL`, `DB_SCHEMA`, `BASE_DOMAIN`, `APP_ENCRYPTION_KEY` y las credenciales del primer superadministrador.

4. Arranca:

   ```powershell
   npm start
   ```

   El servidor crea el esquema de tablas si hace falta y, si no existe ningún superadministrador, crea uno con `PLATFORM_ADMIN_USERNAME` y `PLATFORM_ADMIN_PASSWORD`. Si no defines la contraseña, se genera una y se imprime una sola vez en la consola.

5. Abre la plataforma y crea la primera empresa. La app muestra la contraseña generada del administrador de la empresa una sola vez. La empresa entra por su subdominio.

## Direcciones y accesos

| Qué | Dónde |
|---|---|
| Plataforma (superadministrador) | Dominio base, `admin.<base>` o `www.<base>`. En desarrollo: `http://localhost:3000` |
| Empresa | `https://<slug>.<base>`. En desarrollo: `http://<slug>.localhost:3000` |
| Login de la empresa | Raíz del subdominio (pestañas Empleado y Administración) |
| Panel de administración de la empresa | `/admin.html` del subdominio |
| PWA del empleado | `/app.html` del subdominio |
| Kiosco | `/kiosk.html` del subdominio |
| Aviso de privacidad | `/privacidad.html` |

En desarrollo, Chrome resuelve subdominios `.localhost`. Otras herramientas (curl, scripts de Node) pueden necesitar una entrada en el archivo `hosts` o enviar la cabecera `Host`; no es un problema de la aplicación.

La plataforma se atiende en el host base, `www.<base>`, `admin.<base>` y en `PLATFORM_HOST` si se define. Las empresas se atienden en `<slug>.<base>`. Un host desconocido responde 404 y una empresa inactiva responde 403 en todo su subdominio. Las rutas `/api/platform/*` no existen en hosts de empresa y las rutas de empresa no existen en el host de plataforma.

Cookies: el login de empresa usa cookies host-only `rc_admin` y `rc_employee`; la plataforma usa `rc_platform`. Las sesiones de empresa incluyen y verifican el `company_id`, de modo que una cookie de una empresa no sirve en otra aunque se copie.

### Tema y portada de acceso

La interfaz tiene versión clara y oscura. El control de tema (sol/luna) está en la cabecera de la marca en las portadas de acceso, empleado, kiosco, plataforma y aviso de privacidad; en Administración está en el pie, a la derecha del usuario. La preferencia se guarda en el navegador para cada origen; si no hay una preferencia guardada, se usa la del sistema operativo. El tema se aplica antes de cargar los estilos para evitar un destello al cambiar de página.

Las portadas de acceso usan una tarjeta de checado con reloj vivo en la empresa y un libro de empresas en la plataforma. Las entradas de los elementos, el sello y la aguja del reloj respetan `prefers-reduced-motion`; el reloj toma la hora y la fecha de `/api/time` y cae a la hora local si el servidor no responde. El formulario de acceso usa un panel de cristal con color sólido de respaldo cuando el navegador no soporta `backdrop-filter`.

## Cómo se opera

### Superadministrador de plataforma

En el panel de plataforma:

- **Empresas**: alta, edición de nombre, nombre corto, logo, color de marca, zona horaria, país, activación o suspensión. Cada empresa muestra su URL, estado, empleados activos, marcas y estado de sus canales. El alta y la edición incluyen razón social, RFC, domicilio, representante legal o responsable, y los datos de contacto de privacidad y ARCO. El logo se acepta en PNG, JPG o WebP de hasta 512 KB y se muestra en Administración, la PWA del empleado, la página de acceso, la recuperación de contraseña y el kiosco; el nombre corto se muestra en el kiosco. Si faltan, se usan las iniciales o el nombre completo. El color de marca es opcional y se aplica a los acentos y enlaces de la interfaz de esa empresa, con contraste calculado para tema claro y oscuro; si queda vacío se usa el color de Tlapo.
- **Accesos**: cada alta crea el primer administrador de la empresa con su correo electrónico. Si no capturas contraseña, se genera y se muestra una vez. Desde **Empresas → Administradores** la plataforma puede agregar más administradores, registrar o cambiar su correo, restablecer su contraseña y desactivarlos o reactivarlos.
- **Superadministradores**: lista de cuentas con acceso a la plataforma. Permite crear cuentas, editar el usuario, restablecer la contraseña (mostrada una sola vez si se genera), desactivar y reactivar. La baja es lógica, conserva el historial y cierra las sesiones activas; la cuenta propia no se puede desactivar. Todas las cuentas comparten el mismo acceso de superadministración.
- **Canales de Tlapo**: credenciales compartidas de WhatsApp y Telegram, número público y usuario del bot. Cada empresa decide después si usa este canal o uno propio.
- **Canales por empresa**: captura de credenciales propias, selección del origen y del modo de Telegram (`polling` o `webhook`), activación y modo de prueba. Las credenciales se cifran con AES-256-GCM usando `APP_ENCRYPTION_KEY`; la interface no vuelve a mostrarlas y la API nunca las devuelve.
- **Seguridad**: las acciones de plataforma quedan en `platform_audit`; las acciones de cada empresa quedan en su propia `audit_log`.
- **Manual de usuario**: el acceso del menú lateral abre, dentro de la plataforma, la guía del superadministrador renderizada desde Markdown (`public/assets/platform-manual.md`). La misma ventana permite abrir el archivo Markdown original.

La empresa no configura tokens desde su panel. Su pantalla **Canales** solo muestra el estado y permite activar o desactivar cada canal. Esto mantiene los secretos fuera de las sesiones de cada cliente.

### Administración de la empresa

- **Asistencia**: submenú desplegable con **Semana**, **Descansos**, **Incidencias**, **Jornada** y **Turnos**. Jornada abre directamente el formulario de reglas de jornada; Turnos abre directamente el catálogo y las rotaciones. Semana incluye filtro de empleado, jornadas, marcas y exportaciones CSV de resumen y detalle; cada subsección conserva sus altas, consultas y exportaciones propias.
- **Jornada**: horas ordinarias diarias y semanales, horas extra dobles/triples, aviso diario de exceso, días laborables y horario de referencia configurables por empresa, centro o empleado. Incluye catálogo de turnos y rotaciones mensuales con mes de vigencia y turno inicial; el turno efectivo aparece en Mi semana, Administración y exportaciones. Los descansos capturados se restan del tiempo trabajado y las incidencias por rango de fechas se consultan aparte; las marcas originales no se tocan. Ver `docs/jornada.md`.
- **Empleados**: nombre legal, clave o número de trabajador, puesto o área, centro de trabajo asignado, PIN, teléfono y estado. Un empleado inactivo no inicia sesión ni marca.
- **Ubicaciones**: nombre y domicilio del centro de trabajo, geocercas con radio. El alta permite elegir el punto en un mapa con Leaflet autohospedado y teselas de OpenStreetMap; el navegador debe poder acceder a `https://tile.openstreetmap.org`. **Exigir ubicación** se aplica a la app y a los canales de mensajería activos; el kiosco queda exento.
- **Canales**: activa o desactiva WhatsApp y Telegram de forma independiente. Un canal inactivo no registra marcas y avisa al empleado que está desactivado.
- **Comunicados**: submenú con **Enviar** y **Grupos**. Permite crear grupos de empleados (por ejemplo Operaciones, Oficinas o Producción) y enviar por Telegram a todos los empleados activos o a un grupo; los grupos admiten varios grupos por empleado y muestran integrantes activos y destinatarios con Telegram. El envío admite un mensaje de texto (hasta 3000 caracteres) o imagen opcional JPG, PNG o WebP de hasta 5 MB con pie de foto (máximo 1024 caracteres). Admite emojis escritos o pegados y ofrece botones de emojis frecuentes que los insertan en el cursor. Requiere el canal de Telegram configurado, activo y fuera de modo de prueba; no llega a empleados sin vincular ni inactivos. Altas y cambios de grupo y envíos quedan en la bitácora; ver `docs/comunicados.md`.
- **Correcciones**: una marca incorrecta se anula con motivo y, si corresponde, se agrega una marca manual con fecha, hora y motivo. Cuando no es posible marcar por los canales normales, administración puede capturar un registro alternativo con motivo, evidencia y responsable; queda pendiente hasta regularizarse sin modificar el original. No hay borrado definitivo ni edición en sitio; todo queda en la bitácora. Una anulación que rompa la secuencia entrada/salida se rechaza.
- **Reporte semanal**: hash SHA-256 de las marcas, la jornada efectiva, los descansos, las incidencias y la clasificación de horas; el empleado lo acepta. Si después cambia cualquiera de esos datos, la aceptación deja de coincidir y se pide revisar de nuevo.
- **Cumplimiento → Lineamientos**: administración mantiene lineamientos internos versionados por empresa. Un borrador se edita y publica solo con confirmación, aprobador y referencia del área laboral; las versiones publicadas quedan inmutables. El empleado consulta la versión vigente y registra su acuse con versión, hash, fecha, IP y agente; una versión nueva exige nuevo acuse. El acuse es independiente de la aceptación semanal del reporte. Ver `docs/lineamientos-internos.md` y `docs/cumplimiento.md`.
- **Cumplimiento → Expedientes**: expediente formal de jornada por empleado y periodo (`week`, `fortnight` o `month`), o para todos los empleados activos. Descarga en PDF, JSON y CSV con el mismo contenido: empresa, trabajador, jornadas, ordinarias/extraordinarias, descansos, incidencias, correcciones, anulaciones, aceptaciones y hash SHA-256. El empleado descarga su propio expediente desde Mi semana. Ver `docs/expedientes.md`.
- **Bitácora**: accesos, altas, cambios, correcciones, aceptaciones, cambios de canal y exportaciones. Incluye verificación de la cadena de integridad y del hash de reportes semanales; ver `docs/integridad.md`.
- **Acceso de administración**: si el administrador olvidó su contraseña, desde la pantalla de acceso de la empresa puede usar **¿Olvidaste tu contraseña?**. Se envía a su correo registrado un enlace de un solo uso que caduca en `PASSWORD_RESET_MINUTES` minutos; al guardar la nueva contraseña se cierran sus sesiones abiertas. La plataforma también puede restablecerla desde **Empresas → Administradores → Cambiar contraseña**.
- **Manual de usuario:** la barra lateral de administración abre la guía de la empresa dentro de un diálogo, renderizada desde `public/assets/admin-manual.md`; también permite abrir el Markdown original.

### Empleado y kiosco

El empleado entra con código y PIN. La hora de la marca la asigna el servidor. La app puede solicitar geolocalización al marcar; el kiosco se identifica con la etiqueta `Kiosco`, muestra el nombre corto de la empresa y no requiere GPS. Las marcas se ordenan por fecha y hora y se emparejan en jornadas entrada/salida.

La barra lateral de la app del empleado incluye **Manual de usuario**, que abre la guía de empleados desde `public/assets/employee-manual.md`. La guía está disponible para los tres roles: superadministración, administración de empresa y empleado.

## Canales de mensajería

Ambos canales pueden estar activos a la vez. Las credenciales compartidas se configuran en **Plataforma → Canales de Tlapo**. En **Plataforma → Empresas → Canales** se elige por empresa y por canal si usa **Canal de Tlapo** o **Canal propio**; la empresa ve el origen y solo activa o desactiva cada canal. La app y el kiosco funcionan siempre.

Comandos en ambos canales: `ENTRADA`, `SALIDA` (también `1` y `2`), `ESTADO` y compartir ubicación. La ubicación compartida sirve para las marcas de los siguientes 10 minutos. En Telegram, `DESVINCULAR` quita el vínculo del chat.

### Vinculación en canales compartidos

- Cuando el origen es **Canal de Tlapo**, el empleado entra a **Canales** en la app y genera un enlace de un solo uso.
- **Telegram:** el enlace abre el bot compartido con `/start <código>`.
- **WhatsApp:** el enlace abre WhatsApp con el mensaje `VINCULAR <código>`.
- El código vence a los 10 minutos, se guarda hasheado y solo puede usarse una vez.
- Si un mismo chat o teléfono está vinculado a más de una empresa, el último vínculo consumido queda como contexto activo. La app muestra si está vinculado a esa empresa, a otra o sin vincular, y permite generar un enlace nuevo.

### WhatsApp

- **Canal de Tlapo:** usa la cuenta compartida. Configura credenciales y número público en Plataforma → Canales de Tlapo; registra en Meta el webhook `https://<base>/webhooks/whatsapp` y el campo `messages`.
- **Canal propio:** usa credenciales de la empresa. Configúralas en Plataforma → Empresas → Canales y registra en Meta el webhook `https://<slug>.<base>/webhooks/whatsapp`.
- El webhook valida la firma `X-Hub-Signature-256`.
- En Canal propio, el teléfono del empleado debe coincidir con el número de WhatsApp que escribe; se normaliza el formato mexicano (52/521 + 10 dígitos). En Canal de Tlapo la vinculación se hace desde la app.

### Telegram

- **Canal de Tlapo:** un bot y un poller compartidos. Configura token, usuario del bot, secreto y modo en Plataforma → Canales de Tlapo. Para webhook, registra la URL con:

   ```powershell
   npm run set-telegram-webhook -- --platform --url https://<base>/webhooks/telegram
   ```

- **Canal propio:** cada empresa usa su bot (token de BotFather). Por defecto `modo: polling`: el servidor mantiene un poller por empresa; no requiere URL pública ni webhook.
- Para webhook de un canal propio: cambia el modo en Plataforma → Empresas → Canales y registra la URL con:

   ```powershell
   npm run set-telegram-webhook -- --company <slug> --url https://<slug>.<base>/webhooks/telegram
   ```

   El script usa el token y el secreto del canal; el servidor valida `X-Telegram-Bot-Api-Secret-Token`. Para quitar el webhook: `npm run set-telegram-webhook -- --company <slug> --delete`.

- En **Canal propio**, el empleado abre el chat del bot, envía `/start` y comparte su número con el botón **Compartir mi número**. El contacto debe ser del propio usuario y el número debe coincidir con el registrado en la empresa.
- En **Canal de Tlapo**, el empleado genera el enlace desde **Canales** en la app; no comparte su número con el bot.
- Cada `update_id` se procesa una sola vez por empresa. Solo se atienden chats privados; los grupos reciben un aviso.
- En modo polling el servidor llama a `deleteWebhook` y descarta actualizaciones pendientes al arrancar. No uses polling y webhook a la vez.

Los mensajes de canal inactivo responden un aviso. Un canal activo pero sin credenciales queda marcado como **Falta configurar** y no registra marcas.

## Variables de entorno

Copia `.env.example` y ajusta:

| Variable | Uso | Valor por defecto |
|---|---|---|
| `PORT` | Puerto HTTP | `3000` |
| `HOST` | Interfaz de escucha | `127.0.0.1` |
| `BASE_DOMAIN` | Dominio base; las empresas usan `<slug>.<BASE_DOMAIN>` | `localhost` |
| `PLATFORM_HOST` | Host adicional para la plataforma | vacío |
| `DOMAIN_CHECK_HOST` | Host interno de Caddy para verificar TLS on-demand | vacío |
| `APP_TZ` | Zona horaria por defecto para empresas nuevas | `America/Mexico_City` |
| `APP_COUNTRY` | País por defecto para empresas nuevas | `MX` |
| `DATABASE_URL` | Conexión PostgreSQL | — |
| `DB_SCHEMA` | Esquema existente de las tablas | `public` |
| `PG_POOL_MAX` | Conexiones máximas del pool | `10` |
| `PLATFORM_ADMIN_USERNAME` | Usuario del primer superadministrador | `superadmin` |
| `PLATFORM_ADMIN_PASSWORD` | Contraseña del primer superadministrador | se genera |
| `APP_ENCRYPTION_KEY` | Clave estable para cifrar credenciales de canales | — |
| `SESSION_ADMIN_HOURS` | Duración de sesión de administración de empresa | `8` |
| `SESSION_EMPLOYEE_DAYS` | Duración de sesión de empleado | `30` |
| `SESSION_PLATFORM_HOURS` | Duración de sesión de plataforma | `8` |
| `COOKIE_SECURE` | `1`, `0` o `auto` | `auto` |
| `TRUST_PROXY` | `1` detrás de un proxy confiable | `0` |
| `ADMIN_BACKDATE_DAYS` | Días hacia atrás para marcas manuales | `90` |
| `AUTH_MAX_FAILURES` / `AUTH_WINDOW_MINUTES` | Límite de intentos fallidos | `10` / `15` |
| `PASSWORD_RESET_MINUTES` | Vigencia del enlace de recuperación de contraseña | `30` |
| `SMTP_HOST` | Servidor SMTP para enviar los enlaces de recuperación | vacío |
| `SMTP_PORT` | Puerto SMTP | `587` |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | Credenciales SMTP | vacío |
| `SMTP_FROM` | Remitente de los correos | usuario SMTP |
| `SMTP_SECURE` / `SMTP_STARTTLS` | `1` para TLS directo / `1` para STARTTLS en el puerto 587 | `0` / `1` |
| `TEST_DATABASE_URL` | Base separada para pruebas | — |
| `PG_DUMP` | Ruta a `pg_dump` si no está en PATH | se autodetecta |

`PLATFORM_ADMIN_PASSWORD` y `PLATFORM_ADMIN_USERNAME` solo se usan si no existe ningún superadministrador. Después, las altas y los cambios de usuario o contraseña se hacen desde la vista **Superadministradores** de la plataforma; `npm run set-platform-password` queda como recuperación por consola. Lo mismo aplica a los administradores de empresa: `PLATFORM_ADMIN_*` no reemplaza el alta de una empresa. `APP_ENCRYPTION_KEY` debe ser estable; si cambia, las credenciales de canales guardadas no podrán descifrarse y habrá que capturarlas de nuevo. Genera una con:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Para la recuperación de contraseñas por correo, captura en `SMTP_*` las mismas credenciales del SMTP compartido de SIH/Tum (Gmail: `smtp.gmail.com`, puerto `587`, usuario y contraseña de aplicación, mismo correo como remitente). Si `SMTP_HOST` está vacío, la aplicación arranca sin envío de correos y el endpoint de recuperación responde que no está disponible. Las contraseñas SMTP nunca se guardan en la base.

## Base de datos

- `companies` define cada empresa (`slug`, nombre, nombre corto, logo, zona horaria, país, estado). El logo se guarda como data URL validada en la base y se sirve por `/api/company/logo` sin sesión dentro del subdominio de la empresa, para mostrarlo en el acceso, la recuperación de contraseña, la PWA y el kiosco; `/api/kiosk/branding` devuelve el nombre corto y `logoUrl`.
- Las tablas de negocio (`admins`, `employees`, `sites`, `settings`, `punches`, `acceptances`, `audit_log`, `sessions`, `whatsapp_*`, `telegram_*`) llevan `company_id`. `admins.email` guarda el correo para recuperación; los enlaces de recuperación se guardan como hash en `admin_password_reset_tokens`, son de un solo uso y se invalidan al expirar, al cambiar la contraseña, al cambiar el correo o al desactivar la cuenta.
- `platform_admins`, `platform_sessions`, `platform_audit` son independientes de las empresas.
- `company_channels` guarda `enabled`, `mode` y la configuración cifrada por empresa. El secreto cifrado incluye `company_id` y canal como datos autenticados, de modo que no se puede trasplantar entre empresas.
- Las claves foráneas compuestas de `punches`, `acceptances` y `telegram_links` impeden referencias cruzadas entre empresas.
- La aplicación usa Row-Level Security en todas las tablas con `company_id`. Cada request de empresa fija `app.company_id` dentro de una transacción corta; las rutas de plataforma y los procesos de fondo usan `app.is_platform=on`. Las políticas se aplican también al rol dueño de las tablas (`FORCE ROW LEVEL SECURITY`), por lo que el rol de la aplicación no debe ser superusuario ni tener `BYPASSRLS`. El filtro por `company_id` en las consultas y las sesiones ligadas a la empresa se conservan como primera línea de defensa. La suite incluye un rol de prueba no privilegiado que verifica lectura y escritura cruzada.

## Operación y seguridad

- **Respaldos**: en local `npm run backup` usa `pg_dump` y crea un archivo comprimido personalizado en `data/backups/tlapo-<fecha>.dump`; en producción `deploy/backup-tlapo.sh` corre diario a las 02:30 UTC con retención local de 14 días y copia externa de 30 días. Restaura con `pg_restore --no-owner --no-privileges --dbname <DATABASE_URL> <archivo>`. El respaldo cubre toda la base (todas las empresas). Consulta `docs/respaldos.md` para programación, RTO medido, simulacro y responsables.
- **Contraseñas**:
    - Superadministrador de plataforma: usa la vista **Superadministradores** del panel de plataforma para crear cuentas, editar el usuario, restablecer la contraseña y desactivar o reactivar. Las contraseñas de superadministrador requieren al menos 12 caracteres, mayúscula, minúscula, número y símbolo. La autenticación de dos factores es opcional y cada cuenta la activa o desactiva desde **Seguridad de mi cuenta**. Si se pierde el dispositivo, se puede usar un código de recuperación o restablecer 2FA con `npm run reset-platform-2fa -- --username <usuario>` (cierra todas sus sesiones). La tarjeta **Actividad de plataforma** muestra accesos, 2FA y cambios recientes. Como recuperación por consola: `npm run set-platform-password -- --username superadmin --password "..."`. Si no existe y no hay otros, lo crea; no crea usuarios nuevos si ya hay otros.
  - Administrador de una empresa: puede cambiar su propia contraseña desde el panel con el botón de llave. Si la olvidó, la plataforma la restablece en **Empresas → Administradores → Cambiar contraseña** o desde consola con `npm run set-admin-password -- --company <slug> --username <usuario> --password "..."`. La consola crea el administrador si no existe dentro de la empresa.
- **Vínculos de mensajería**: al desactivar o reactivar un empleado, restablecer su PIN o cambiar su teléfono se eliminan sus vínculos de WhatsApp/Telegram y los códigos de vinculación pendientes. Administración también puede usar **Desvincular** en la tabla de empleados.
- **Webhook de Telegram**: el script de la sección de canales. Los webhooks deben usar HTTPS público.
- **CSRF**: todas las rutas `/api/*` que no son GET/HEAD/OPTIONS requieren la cabecera interna `X-Requested-With: reloj-checador`, que envían las interfaces. Los webhooks verifican su propia firma o secreto.
- **Sesiones y contraseñas**: PIN y contraseñas con hash scrypt y verificación asíncrona en inicios de sesión; sesiones en base con token hasheado. Las sesiones de empleado y administración se revocan al cambiar o restablecer credenciales, al desactivar o reactivar empleados y al desactivar o reactivar una empresa; en cambios propios se conserva la sesión actual. En plataforma, desactivar una cuenta o restablecer su contraseña cierra sus sesiones; lo mismo aplica al desactivar o restablecer la contraseña de un administrador de empresa. Los inicios de sesión tienen límites por IP, identificador y cuenta, además del límite de intentos por credencial.
- **Recuperación por correo**: el enlace de recuperación se envía con el SMTP configurado, caduca a los 30 minutos por defecto y solo puede usarse una vez. La respuesta de solicitud es la misma exista o no la cuenta, para no revelar correos registrados. La solicitud y el restablecimiento quedan en la bitácora de la empresa (`admin.password_reset_requested` y `admin.password_reset`).
- **Cifrado**: las credenciales de canales se cifran con AES-256-GCM; los secretos no se devuelven en las respuestas de estado.
- **Privacidad**: el aviso de `public/privacidad.html` se publica por empresa. Los datos legales (razón social, domicilio, responsable o área, correo de contacto y contacto ARCO) se capturan al crear la empresa en Plataforma y se pueden corregir en Editar empresa; el aviso de cada subdominio los sustituye. Las empresas existentes conservan los marcadores hasta que se completen. Sigue pendiente formalizar el contrato como encargado del tratamiento y revisar el texto con el área legal.

## Pruebas

```powershell
npm test
```

La suite crea un esquema temporal por prueba en `TEST_DATABASE_URL` y lo elimina al terminar. La base de pruebas debe ser distinta de la base de producción y el usuario debe poder crear esquemas. La suite no usa la red de Telegram ni de WhatsApp: configura los canales con un `encryptionKey` de prueba, usa webhooks y captura los envíos con funciones inyectadas. Los correos de recuperación se capturan con una función `sendMail` inyectada; no se conecta al SMTP real durante las pruebas. Cubre plataforma, empresas, empleados, checadas por app y kiosco, PIN, geocercas, ubicación obligatoria, correcciones, registro alternativo y contingencia, jornada ordinaria/extraordinaria, turnos y rotación mensual, descansos e incidencias, reportes y aceptación, canales, WhatsApp, Telegram, grupos de empleados, comunicados por Telegram y acuses de lineamientos versionados, expedientes formales en PDF/JSON/CSV, manuales por rol, color de marca por empresa, datos legales de empresa, centro y trabajador, integridad y restauración de la bitácora, recuperación de contraseña de administradores, aislamiento entre empresas, CSRF y archivos estáticos. Las sesiones de plataforma y de empresa no cruzan hosts.

Pruebas de extremo a extremo con Playwright:

```powershell
npm run test:e2e
```

Usan `E2E_BASE_URL`, `BASE_DOMAIN`, `PLATFORM_ADMIN_USERNAME` y `PLATFORM_ADMIN_PASSWORD`, y necesitan un PostgreSQL propio con el esquema creado. Cubren login de plataforma, alta de empresa, manual y correo de administradores, configuración de canales de WhatsApp y Telegram, acceso al subdominio de la empresa, alta de empleado, checadas de entrada y salida, aceptación del reporte semanal y aislamiento entre dos empresas con el mismo código y PIN. En GitHub se ejecutan en `.github/workflows/e2e.yml` con PostgreSQL efímero.

Prueba de carga multiempresa:

```powershell
npm run test:load
```

Usa `TEST_DATABASE_URL`, crea un esquema temporal y lo elimina al finalizar. Siembra varias empresas con empleados y canales de Telegram en modo polling, sustituye solo las llamadas a `api.telegram.org` por un servidor falso local, ejecuta checadas concurrentes y carga HTTP de administración y PWA. Reporta RPS, latencias, errores, checadas y pollers concurrentes. En GitHub corre en `.github/workflows/carga.yml`. Detalles y resultado de referencia en `load/README.md`.

## Datos legales

El registro laboral incluye la identidad de la empresa (razón social, RFC, domicilio y representante legal), de cada centro de trabajo (nombre y domicilio) y de la persona trabajadora (nombre legal, clave o número y puesto o área); ver `docs/datos-legales.md`. Los campos se capturan por empresa, están aislados por `company_id` y las exportaciones CSV y respuestas JSON de reportes ya los incluyen. No se solicitan CURP, RFC personal ni NSS de los trabajadores.

## Integridad

Las marcas originales no se pueden editar ni borrar: PostgreSQL rechaza esas operaciones y solo permite anular una marca activa. La bitácora es de solo anexo y cada entrada se encadena con SHA-256 por empresa; `integrity_heads` guarda el sello actual. En **Administración → Bitácora** se puede verificar la cadena y comprobar el hash de un reporte semanal contra los datos actuales. El comando `npm run verify:integrity` realiza la misma verificación para todas las empresas o para una. El procedimiento, alcance y límites están en `docs/integridad.md`.

## Despliegue en un servidor

El repositorio incluye `Dockerfile` y `docker-compose.yml`. El host no necesita Node si se usa el contenedor.

- Requisitos: Docker + Compose, PostgreSQL y un proxy con HTTPS (Caddy). El contenedor corre con Node 24, usuario sin privilegios y healthcheck; por defecto solo publica `127.0.0.1:13000`.
- Usa una base y un rol propios de Tlapo; no reutilices el rol de otra aplicación. El esquema se crea en la base antes de iniciar y la app aplica sus tablas al arrancar.
- Crea DNS para el host base y para las empresas:
  - dominio propio: `A`/`AAAA` para `<base>` y comodín `*.<base>`;
  - sin dominio propio: un nombre `*.sslip.io` sirve para DNS, pero los certificados de las empresas se emiten on-demand, uno por host.
- Caddy debe reenviar `Host` y `X-Forwarded-Proto`. Configura `HOST=0.0.0.0`, `PORT=3000`, `TRUST_PROXY=1` y `COOKIE_SECURE=auto`.
- Define `BASE_DOMAIN` sin protocolo ni puerto, por ejemplo `tlapo.example.com`. La plataforma queda en `https://tlapo.example.com` y cada empresa en `https://<slug>.tlapo.example.com`.
- Para TLS on-demand en el proxy, agrega al bloque global de Caddy:

  ```caddyfile
  {
      on_demand_tls {
          ask http://tlapo-app:3000/api/platform/domain-check
      }
  }
  ```

  y un sitio para el host base y otro para los subdominios de empresa:

  ```caddyfile
  tlapo.example.com {
      reverse_proxy tlapo-app:3000
  }

  *.tlapo.example.com {
      tls {
          on_demand
      }
      reverse_proxy tlapo-app:3000
  }
  ```

- El endpoint `/api/platform/domain-check` solo responde en el host interno configurado con `DOMAIN_CHECK_HOST` (por ejemplo `tlapo-app`) y únicamente autoriza hosts de empresas existentes. No lo configures como host público.
- `docker-compose.yml` usa por defecto la red externa `sih-ia_default`; ajusta `RED_EXTERNA` si tu proxy está en otra red. Si el proxy está en otro host, publica el puerto solo en una IP privada y protege la red.
- Inicia con `docker compose up -d --build`. El contenedor se llama `tlapo-app`. El endpoint `/api/health` sirve para monitoreo básico; configura respaldos programados y revisa logs.
- No expongas PostgreSQL a internet. Usa red privada, firewall y contraseñas fuertes.
- Con muchas empresas y Telegram, prefiere webhooks por empresa sobre polling; cada bot en polling mantiene su poller en el proceso.

## CI/CD y respaldos

- **CI**: se ejecuta en push a `main`, pull requests y manualmente. Usa Node 24 y PostgreSQL 17 para revisar secretos versionados, validar sintaxis, correr la suite y aplicar el esquema en limpio. No publica paquetes con código fuente.
- **Release**: al publicar un tag `v*` construye y publica la imagen en `ghcr.io/franciscoalvaradocarreon/tlapo` y llama al despliegue. No adjunta paquetes con código fuente; la imagen contiene solo el runtime necesario para ejecutar la aplicación.
- **CD**: reutilizable y también manual. Entra por SSH a `/opt/tlapo`, fija el tag en `.env`, actualiza el contenedor y verifica salud e imagen.
- **E2E**: Playwright con PostgreSQL efímero; cubre inicio de sesión de plataforma, alta de empresa, correo de administradores, manual, canales, acceso al subdominio, alta de empleado, checadas, aceptación y aislamiento entre empresas.
- **Carga**: workflow `Carga (multiempresa)` en cada push a `main`; siembra empresas y canales de Telegram en polling con un servidor falso de Telegram, ejecuta checadas y carga HTTP concurrente y reporta latencias, errores y pollers.
- **Dependabot / Dependency review**: actualiza npm, GitHub Actions y Docker; revisa las dependencias nuevas en cada pull request.
- **Uptime Tlapo**: consulta `/api/health` y la portada cada 15 minutos desde GitHub.
- **Guardia de respaldos**: comprueba diariamente el respaldo local, su integridad con una lectura completa de `pg_restore`, la copia en OCI y ejecuta el simulacro de restauración en una base temporal. Ver `docs/respaldos.md`.
- **Respaldos Tlapo**: `deploy/backup-tlapo.sh` corre diariamente a las 02:30 del servidor; conserva 14 días en `/opt/tlapo/respaldos` y 30 días en `sirve-sih-respaldos/tlapo/base`.
- **Secretos del repo**: `SSH_HOST`, `SSH_USER` y `SSH_KEY`. GHCR y la publicación del release usan el `GITHUB_TOKEN` automático.

## Estructura

```text
server.js                 punto de entrada
Dockerfile / docker-compose.yml
.github/workflows/        CI, CD, release, E2E, carga, respaldos, uptime y dependency review
src/app.js                servidor HTTP, resolución por host, rutas, panel y APIs
src/db.js                 esquema PostgreSQL, pool, transacciones y placeholders
src/channels.js           credenciales cifradas y estado de canales por empresa
src/domain.js             checadas, secuencias, reportes, aceptación y bitácora
src/integrity.js          cadena de integridad y verificación de la bitácora
src/auth.js               hash de PIN/contraseña, sesiones y cookies
src/mail.js               envío SMTP y plantilla del correo de recuperación
src/whatsapp.js           webhook, comandos y ubicación por WhatsApp
src/telegram.js           bot de Telegram: polling, webhook, comandos, contacto y ubicación
src/geo.js                geocercas y etiquetas de ubicación
src/time.js               zona horaria y llaves de semana
src/rateLimit.js          límite de intentos fallidos
public/                   PWA, kiosco, administración, plataforma y recuperación de contraseña
scripts/backup-db.js      respaldo con pg_dump
scripts/verify-integrity.js  verificador de la cadena y de hashes de reportes
scripts/check-schema.js   QA del esquema en CI
deploy/backup-tlapo.sh    respaldo diario y copia en OCI
deploy/check-backups.sh   guardia de respaldos
e2e/                      pruebas Playwright
load/                     prueba de carga multiempresa y pollers
playwright.config.js
scripts/set-platform-password.js / set-admin-password.js
scripts/set-telegram-webhook.js
tests/                    pruebas automatizadas
docs/integridad.md        procedimiento de verificación para auditoría
docs/datos-legales.md      campos legales y su uso en reportes
docs/dominios-personalizados.md  evaluación de dominios propios y TLS
docs/jornada.md            jornada, horas extra, descansos e incidencias
docs/comunicados.md       grupos de empleados y envíos por Telegram
docs/cumplimiento.md      marco legal, obligaciones y brechas
docs/lineamientos-internos.md  plantilla y acuse de lineamientos
docs/expedientes.md       expediente formal de jornada PDF/JSON/CSV
```

## Límites conocidos

- No hay autoservicio de alta de empresas: las crea el superadministrador. Tampoco hay facturación ni planes.
- No hay borrado definitivo de empresas; se activan o suspenden. La eliminación de datos por empresa y la retención automatizada están pendientes.
- No hay borrado físico de superadministradores; se desactivan para conservar la bitácora y se pueden reactivar. Una cuenta desactivada conserva su usuario.
- Un mismo chat o teléfono solo puede tener una empresa activa a la vez en un canal compartido; para cambiar de empresa se genera un vínculo nuevo desde la app correspondiente.
- La empresa no captura credenciales de canal; lo hace la plataforma. Los administradores de empresa se crean, desactivan, reactivan y restablecen desde **Empresas → Administradores** de la plataforma; la cuenta no puede desactivar al último administrador activo. Las cuentas de superadministración se crean, editan, desactivan y reactivan desde la vista Superadministradores de la plataforma.
- El logo, el nombre corto y el color de marca de cada empresa se configuran desde Plataforma; la cuenta de administración de la empresa no los edita.
- El aviso de privacidad usa los datos legales capturados por empresa; no hay editor de texto libre ni contrato de encargado.
- La jornada clasifica horas y descansos para revisión; no calcula montos de nómina. Los topes predeterminados deben validarse con el área legal antes de usarse en producción.
- No hay Row-Level Security en PostgreSQL; el aislamiento es por `company_id`, sesiones y pruebas de aplicación.
- Solo hay subdominios por empresa; no hay dominios personalizados habilitados. La evaluación técnica y comercial está en `docs/dominios-personalizados.md`.
- No hay monitoreo, métricas ni alertas integradas, ni cola de trabajos. Los pollers de Telegram viven en el proceso de la app.
- El modo `polling` de Telegram no requiere URL pública, pero el servidor necesita salida a internet. Los webhooks de WhatsApp y Telegram necesitan HTTPS público.

## Cumplimiento y aviso de privacidad

El sistema implementa los elementos técnicos del registro de jornada: hora del servidor, conservación de la bitácora, correcciones justificadas, aceptación del reporte semanal y exportación. No es asesoría legal ni una certificación. Revisa `docs/cumplimiento.md` y adapta `docs/lineamientos-internos.md`; ambos documentos son plantillas y deben revisarse con el área legal y de recursos humanos de cada empresa. La reforma al artículo 132, fracción XXXIV de la LFT y las disposiciones generales de la STPS son el marco que debe confirmarse antes de operar con personal real.
