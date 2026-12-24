# Pruebas de carga multiempresa

Prueba controlada contra un esquema temporal de PostgreSQL. **No debe ejecutarse contra producción.**

## Ejecución

```powershell
npm run test:load
```

Usa `TEST_DATABASE_URL` (o `LOAD_DATABASE_URL`) del entorno. Rechaza ejecutarse si esa URL es igual a `DATABASE_URL`. Al terminar elimina el esquema temporal que creó.

Variables opcionales:

| Variable | Valor por defecto | Uso |
| --- | ---: | --- |
| `LOAD_COMPANIES` | `10` | Empresas sembradas; cada una tiene su poller de Telegram |
| `LOAD_EMPLOYEES` | `2` | Empleados por empresa |
| `LOAD_CONCURRENCY` | `8` | Peticiones HTTP concurrentes de la fase de lectura |
| `LOAD_DURATION_SECONDS` | `5` | Duración de la fase de lectura |
| `LOAD_POLL_DELAY_MS` | `50` | Latencia simulada de `getUpdates` en el servidor falso de Telegram |

Ejemplo con más empresas:

```powershell
$env:LOAD_COMPANIES='20'; $env:LOAD_DURATION_SECONDS='10'; npm run test:load
```

## Qué mide

1. Crea empresas, administradores, empleados y canales de Telegram en modo `polling` usando cifrado real de credenciales.
2. Sustituye únicamente `fetch` hacia `api.telegram.org` por un servidor falso: cada bot llama `deleteWebhook` y luego `getUpdates` de forma concurrente. No sale a internet ni usa bots reales.
3. Inicia sesión como administrador y como cada empleado en el subdominio de su empresa.
4. Hace dos checadas concurrentes por empleado (`entrada` y `salida`) y exige HTTP 200.
5. Ejecuta carga HTTP concurrente contra `/api/admin/employees`, `/api/admin/week`, `/api/me/overview` y `/api/me/report` de todas las empresas mientras los pollers siguen consultando.
6. Reporta peticiones, RPS, latencias p50/p95/p99/máx, errores por tipo, checadas exitosas y concurrencia observada de pollers. Falla si hay errores HTTP, checadas fallidas o si no se observan todos los pollers concurrentes.

## Resultado de referencia (2026-12-24, local)

Windows, Node v24.15.0, PostgreSQL 17 local, valores por defecto:

```text
Empresas: 10 · empleados: 2 · pollers Telegram concurrentes: 10
Checadas: 40/40 OK en 238 ms
HTTP: 2739 peticiones en 5 s · 546.7 req/s · 0 errores
Latencia: p50 14.6 ms · p95 26.1 ms · p99 36.1 ms · máx 56.4 ms
Pollers: 10/10 concurrentes · 1000 getUpdates durante la carga
```

Es una referencia orientativa del equipo de desarrollo, no un compromiso de capacidad para producción. La prueba corre el servidor y el generador de carga en el mismo proceso; sirve para detectar regresiones de concurrencia, aislamiento y pollers, no para dimensionar infraestructura.

## Limitaciones

- No prueba la API real de Telegram ni el envío de WhatsApp; solo simula la recepción de `getUpdates`.
- No satura enlaces de red reales porque el generador y el servidor comparten proceso.
- No mide memoria, CPU ni disco del servidor.
- No sustituye una prueba de capacidad en staging con tráfico y datos realistas.
