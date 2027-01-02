# Datos legales de empresa, centro de trabajo y trabajador

Este documento describe los datos de identificación que Tlapo captura para el Registro Electrónico de la Jornada Laboral y su uso en reportes y exportaciones. La referencia de la disposición es la publicada en el DOF el 16/12/2026: <https://sidof.segob.gob.mx/notas/5807804>.

## Campos y responsabilidad

### Empresa

Se capturan en **Plataforma → Empresas** (alta y edición). La edición queda en `platform_audit` con la acción `company.updated`.

| Campo | Uso | Obligatorio al crear |
| --- | --- | --- |
| Nombre de la empresa | Nombre comercial y subdominio | Sí |
| Razón social (`legalName`) | Identificación legal de la empleadora y aviso de privacidad | Sí |
| RFC (`rfc`) | Identificación fiscal de la empresa en México; formato de 12 o 13 caracteres | Sí |
| Domicilio (`legalAddress`) | Domicilio fiscal o de la empresa; también alimenta el aviso de privacidad | Sí |
| Representante legal o responsable (`legalRepresentative`) | Persona o área responsable de la empresa | Sí |
| Responsable o área de privacidad (`privacyContactName`) | Contacto del aviso de privacidad | Sí |
| Correo de contacto de privacidad (`privacyEmail`) | Contacto del aviso de privacidad | Sí |
| Contacto ARCO (`arcoContact`) | Medio de contacto para derechos ARCO | No |

### Centro de trabajo

Se capturan en **Administración → Ubicaciones**. El nombre y el domicilio son datos de identificación del centro; las coordenadas, el radio y el estado son datos operativos de la geocerca.

| Campo | Uso | Obligatorio al crear |
| --- | --- | --- |
| Nombre del centro (`name`) | Identificación del centro de trabajo | Sí |
| Domicilio del centro (`address`) | Domicilio del centro de trabajo | Sí |

### Persona trabajadora

Se capturan en **Administración → Empleados**. Los mismos campos que ya usa la operación se consideran ahora la identificación legal del trabajador.

| Campo | Uso | Obligatorio |
| --- | --- | --- |
| Nombre legal (`name`) | Nombre de la persona trabajadora en reportes y exportaciones | Sí |
| Clave o número de trabajador (`code`) | Identificador interno de la persona | Sí |
| Puesto o área (`role`) | Puesto, área o función | Sí |

No se agregan CURP, RFC personal ni NSS de los trabajadores. La disposición pide minimizar datos personales; estos datos solo se incorporarían si el área legal y de recursos humanos lo determina y se documenta su base legal.

## Base y proporcionalidad

- Los datos de empresa, centro y trabajador identifican a los sujetos del registro laboral y permiten relacionar una marca con la persona y el centro correspondientes.
- El RFC de la empresa se usa para la identificación patronal; no se solicita RFC de la persona trabajadora.
- El aviso de privacidad por empresa sigue siendo el de TLAPO-25. Sigue usando razón social, domicilio, responsable o área de privacidad, correo de contacto y medio ARCO; el RFC y el representante legal se capturan para el registro laboral y no reemplazan esos datos.
- Los campos son por empresa y están aislados por `company_id`; una sesión de administración solo consulta los de su empresa. Los campos de empresa solo los edita la plataforma.

## Reportes y exportaciones

- Las exportaciones CSV de resumen y de marcas incluyen al final las columnas de identidad de la empresa (`Razón social`, `RFC`, `Domicilio de la empresa`, `Representante legal`), del trabajador (`Puesto o área`) y del centro cuando aplica (`Centro de trabajo`, `Domicilio del centro`, y `Centros de trabajo` en el resumen).
- Las respuestas JSON de `/api/admin/week` y `/api/me/report` incluyen el objeto `company` con `legalName`, `rfc`, `legalAddress`, `legalRepresentative` y `name`. El empleado ve los datos de la empresa de su propia sesión.
- La exportación formal en PDF, JSON y CSV está en **TLAPO-50** (implementada en v0.1.32): incluye los mismos campos legales, la identificación del trabajador disponible, la zona horaria de la empresa y el hash de integridad del expediente. Ver `docs/expedientes.md`. Tlapo todavía no captura la CURP del trabajador.

## Migración y registros anteriores

- Las columnas nuevas son nullable para permitir la migración de empresas y centros existentes. Las nuevas altas exigen RFC y representante legal en la empresa, domicilio en cada centro y puesto o área en cada trabajador.
- Las empresas, centros y empleados creados antes de este cambio deben completarse desde la plataforma o la administración. El sistema no inventa ni completa esos valores.
- Los cambios de empresa se auditan en `platform_audit`; los de trabajador y centro en `audit_log`, con valores anteriores en `previousValues`. Los datos legales no se borran al desactivar una empresa o un empleado.
