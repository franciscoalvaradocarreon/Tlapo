# Evaluación: dominios personalizados por empresa

**Estado:** evaluación técnica y comercial. Los dominios personalizados no están habilitados en producción y este documento no autoriza cambios en el Caddy compartido.

## 1. Punto de partida

- Cada empresa usa un subdominio del dominio base: `https://<slug>.<base>`. El host se resuelve a una empresa por `companies.slug` en la aplicación.
- El nombre, nombre corto, logotipo y color de marca por empresa ya se configuran desde **Plataforma → Empresas**. El color se aplica a los acentos de la interfaz de la empresa; no cambia el neutro ni los botones de peligro.
- En producción, Caddy es compartido con SIH-IA, SIRVE-P y TUM. El bloque de Tlapo de `<base>` y `*.tlapo.<base>` reenvía a `tlapo-app:3000`; el bloque comodín usa certificados **on demand** y el endpoint interno `/api/platform/domain-check` autoriza únicamente subdominios de una empresa existente.
- `/api/platform/domain-check` solo acepta hosts que terminan en `<base>` y cuyo primer segmento es el `slug` de una empresa. Un dominio exterior como `jornada.cliente.mx` no pasa esa validación ni tiene un bloque de sitio en el Caddy actual.
- Los enlaces de recuperación de contraseña y las URLs de empresa se generan con `<slug>.<base>`. Las cookies de sesión son del host, no de todos los subdominios.

## 2. Alcance comercial propuesto

Antes de vender el dominio personalizado conviene acordar:

1. **Producto:** ¿es un complemento de pago, parte de un plan superior o solo una opción para clientes grandes? ¿Incluye `www.`, apex y varios dominios o solo un host canónico por empresa?
2. **Responsabilidad de DNS:** el cliente configura sus registros; Tlapo entrega el destino y un token de comprobación. Tlapo no modifica el DNS del cliente ni garantiza la propagación.
3. **Verificación de propiedad:** antes de permitir que un host llegue a la aplicación se debe comprobar control del dominio con un registro TXT único (por ejemplo `_tlapo.<host>`) o un mecanismo equivalente. La verificación debe caducar o repetirse cuando cambie el token.
4. **Canonical y acceso:** definir si el subdominio de Tlapo sigue funcionando, si redirige al dominio propio y cómo se comportan la app, el kiosco, el aviso de privacidad, el service worker y los enlaces de recuperación. Cambiar de host implica otra sesión porque las cookies son por host.
5. **Operación y soporte:** no ofrecer dominios personalizados sin monitoreo de certificados, alertas de renovación/fallo, procedimiento de retiro del dominio y soporte para errores de DNS del cliente.

**Recomendación comercial:** mantener los dominios personalizados fuera del alcance general hasta validar demanda y precio. El subdominio por empresa y la identidad visual (nombre, logo y color) ya cubren la marca sin riesgo operativo.

## 3. Operación de certificados (TLS)

El Caddy de producción es compartido. No se debe tocar su configuración como parte de una prueba sin ventana y respaldo.

- **Opción A — bloque catch-all HTTPS con on-demand TLS:** un bloque sin host específico, con `tls { on_demand }` y el mismo `ask`, capturaría hosts que no coincidan con otro sitio. El endpoint de autorización tendría que consultar una allowlist de dominios de empresa verificados. Los bloques específicos actuales de SIH-IA, SIRVE-P, TUM y Tlapo siguen ganando por coincidencia de host. Requiere probar el enrutamiento y no dejar que cualquier host desconocido solicite certificados.
- **Opción B — configurar cada dominio verificado:** agregar un bloque de sitio explícito por host (o recargar Caddy de forma dinámica al verificarlo). Es más controlable, pero implica más operación y automatización para altas y bajas.
- En ambos casos, `ask` debe permitir solo hosts verificados y con empresa activa; ante cualquier duda debe responder 404. El endpoint interno actual no debe quedar expuesto públicamente.
- Se debe confirmar que los registros DNS públicos del cliente apuntan al servidor (A/AAAA o CNAME al host base). Para apex suele requerir CNAME aplanado o A/AAAA. No se recomienda prometer comodines del cliente en la primera versión: exigen DNS-01 y un manejo de credenciales del proveedor DNS que Tlapo no tiene.
- ACME/Let's Encrypt impone límites de emisión y de validación fallida por dominio registrado. Caddy ya usa on-demand para los subdominios; agregar dominios de clientes aumenta el volumen, los reintentos y el riesgo de agotar cuotas o de emitir certificados para hosts mal configurados. Se necesita monitoreo, límite de intentos y un procedimiento de diagnóstico limpio (no reiniciar Caddy a ciegas).
- El certificado lo emite y renueva Caddy; la aplicación no debe guardar llaves ni intentar ACME por su cuenta.

## 4. Cambios técnicos que requeriría Tlapo

1. Tabla `company_domains` con `company_id`, host normalizado único, token de verificación, estado, fechas de verificación y de última comprobación; RLS y bitácora de plataforma.
2. Alta/edición/baja solo desde Plataforma, con comprobación DNS y aviso de estado. No autoservicio en la primera fase.
3. Resolver el host de entrada: primero host exacto verificado en `company_domains`; después la lógica actual de subdominios; host desconocido sigue siendo 404. Invalidar cachés al cambiar un dominio.
4. Extender `/api/platform/domain-check` para autorizar hosts verificados de empresas activas sin abrir la puerta a cualquier dominio.
5. Usar el host canónico activo al generar URLs de recuperación y cualquier URL absoluta; decidir redirecciones y conservar el acceso por subdominio o no.
6. Actualizar `manifest.webmanifest`, service worker y enlaces de instalación si el host cambia; verificar que los orígenes de sesión, CSRF y CSP sigan siendo el mismo host.
7. Pruebas de aislamiento: un dominio no puede resolver a dos empresas; un dominio pendiente no resuelve; baja/suspensión retira el acceso; no se emite certificado para un dominio ajeno.
8. Cambio de Caddy en ventana controlada, con respaldo de la configuración, prueba de otros sitios y rollback. No hay que modificar Caddy para el funcionamiento actual.

## 5. Decisión pendiente

- Aprobar o descartar el complemento comercial y el modelo de precios.
- Elegir entre bloque catch-all y configuración individual de sitios en el Caddy compartido.
- Definir el host canónico, si se conserva el subdominio y el plazo de soporte de fallos DNS.
- Asignar responsable de monitoreo de certificados y de atención de incidentes.

Hasta que esas decisiones se tomen, Tlapo sigue operando con subdominios por empresa y marca visual por empresa. Esta evaluación no cambia el despliegue.
