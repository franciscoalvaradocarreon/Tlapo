# Registro electrónico de jornada: notas de cumplimiento

Actualizado el 15 de diciembre de 2026. Esta nota resume fuentes públicas y no sustituye la asesoría de un abogado laboral.

## Qué exige la ley

La reforma publicada en el Diario Oficial de la Federación el **1 de mayo de 2026** adicionó la fracción XXXIV al artículo 132 de la Ley Federal del Trabajo:

> Registrar de manera electrónica la jornada laboral de cada persona trabajadora, incluyendo el horario de inicio y finalización; así como proporcionarlo a la autoridad cuando se le requiera.

La misma fracción prevé que la STPS expedirá disposiciones generales sobre el ámbito de aplicación y las excepciones, y que el contenido del registro hará prueba plena si se acredita que fue acordado entre la persona trabajadora y la empleadora.

Fuente: [DOF, texto del decreto](https://diariooficial.gob.mx/nota_detalle_popup.php?codigo=5786537).

## Fechas

- **1 de mayo de 2026:** entrada en vigor del decreto. El transitorio tercero abre del 1 de mayo al 31 de diciembre de 2026 como periodo para ajustar procesos de trabajo.
- **1 de enero de 2027:** entrada en vigor de las disposiciones generales de la STPS (transitorio quinto).
- La reducción de la jornada máxima semanal es gradual: 48 horas en 2026, 46 en 2027, 44 en 2028, 42 en 2029 y 40 en 2030.
- Al **15 de diciembre de 2026** no localicé en el DOF las disposiciones generales de la STPS; notas del 11 y 15 de diciembre las seguían reportando pendientes. La entrada en vigor de esas disposiciones está prevista para el 1 de enero de 2027. Hay que revisar el DOF antes de dar por cerrados los requisitos operativos (ámbito, excepciones, especificaciones técnicas, descansos y plazos de adaptación).

Fuentes: [DOF, transitorios](https://diariooficial.gob.mx/nota_detalle_popup.php?codigo=5786537); [Infobae, 11 de diciembre de 2026](https://www.infobae.com/mexico/2026/12/11/reforma-laboral-registro-de-asistencia-horas-extra-y-multas-las-disposiciones-que-entran-en-vigor-a-partir-de-enero-de-2027/); [IBERO, checador obligatorio y vacío de lineamientos](https://prensa.ibero.mx/es-MX/nota/checador-obligatorio-en-el-trabajo-para-2027-stps-no-ha-dicho-como-cumplirlo-alerta-academico-ibero); [El Diario MX, 15 de diciembre de 2026](https://eldiariomx.com/2026/12/15/buscan-exentar-a-microempresas-del-reloj-checador/); [Bermúdez Abogados, 29 de octubre de 2026](https://www.bermudezabogados.mx/registro-electronico-de-la-jornada-laboral-lo-que-deben-preparar-las-empresas-ante-los-nuevos-lineamientos/).

## Horas extraordinarias y jornada semanal

La misma reforma modificó los artículos 58, 59, 61, 66, 67, 68, 69 y 71 de la LFT. La STPS resume el modelo final así: la jornada ordinaria baja de 48 a 40 horas semanales de forma gradual entre 2027 y 2030; las horas extraordinarias son voluntarias, comienzan a contarse desde la hora 41 y tienen un tope de hasta 12 horas pagadas al doble y 4 al triple por semana, con un máximo de 56 horas semanales; además, se prohíbe que personas menores de edad realicen horas extraordinarias. Los transitorios establecen la gradualidad.

Tlapo hoy:

- registra marcas, las empareja en jornadas y suma horas;
- separa horas ordinarias, extra dobles y extra triples según una jornada configurable por empresa, centro o empleado;
- registra descansos y los resta del tiempo trabajado; registra incidencias con motivo y evidencia;
- muestra advertencias configurables de posible exceso diario y semanal;
- todavía no valida automáticamente la gradualidad por año, la jornada diurna, nocturna o mixta, la edad del trabajador ni una autorización específica para horas extraordinarias.

Los topes predeterminados son editables y deben validarse con el área legal. Tlapo clasifica horas; no calcula montos de nómina.

Esto no impide cumplir con la obligación mínima del artículo 132, fracción XXXIV —registrar inicio y finalización—, pero sí limita la evidencia para acreditar el cumplimiento de los límites de jornada y horas extra.

Fuentes: [STPS, boletín 15/2026](https://www.gob.mx/stps/prensa/stps-reforma-laboral-de-40-horas-reduce-jornada-sin-disminuir-salarios-y-establece-limites-claros-a-horas-extra); [STPS, preguntas frecuentes sobre la jornada de 40 horas](https://www.gob.mx/stps/documentos/reduccion-de-la-jornada-laboral-a-40-horas-preguntas-frecuentes).

## No se exige un aparato específico

- El artículo 132, fracción XXXIV, habla de registro **electrónico**; no impone biometría, cámara, lector de huella, marca ni modelo de reloj.
- La prensa especializada resume que el registro puede hacerse con un reloj físico, una aplicación, un PIN o un sistema biométrico. Si se usa biometría, se trata de datos sensibles y conviene revisar autorización escrita y aviso de privacidad.
- La ubicación y el uso de canales de mensajería (WhatsApp o Telegram) son decisiones de implementación, no requisitos expresos de la reforma. Deben tratarse con base en la Ley Federal de Protección de Datos Personales en Posesión de los Particulares y el aviso de privacidad de la empresa.

Fuentes: [Infobae](https://www.infobae.com/mexico/2026/12/11/reforma-laboral-registro-de-asistencia-horas-extra-y-multas-las-disposiciones-que-entran-en-vigor-a-partir-de-enero-de-2027/); [DLVM Abogados](https://www.dlvmr.com.mx/blog/registro-electronico-de-jornada-laboral-la-nueva-obligacion-que-transformara-el-control-de-tiempo-en-las-empresas-mexicanas).

## Prueba plena y acuerdo

El texto legal condiciona la prueba plena a que se acredite que el contenido del registro fue acordado entre las partes. Un análisis recomienda documentar el sistema y obtener la aceptación del reporte de cada periodo; la NOM-151 acredita integridad y fecha de un archivo, no la conformidad del trabajador.

Implementación en este sistema:

- cada reporte semanal tiene un **hash SHA-256** calculado con las marcas del periodo;
- el empleado puede revisar y aceptar el reporte desde la app, guardando fecha, hash, IP y navegador;
- si después se agrega o anula una marca, el hash cambia y la aceptación anterior deja de coincidir; la app avisa y pide revisar de nuevo;
- las correcciones se hacen con alta manual o anulación, siempre con motivo y registro en bitácora; no se edita ni se borra el registro original.

La aceptación electrónica de este sistema es un botón dentro de la sesión, no una firma electrónica avanzada. Para una estrategia probatoria más robusta, se puede complementar con la firma del trabajador sobre el reporte y conservación con NOM-151, según el criterio de tu asesor.

Fuente: [Mifiel, 11 de noviembre de 2026](https://blog.mifiel.com/registro-electronico-asistencia-acuerdo-trabajador/).

## Sanciones y conservación

- Artículo 994, fracción IV Bis: multa de **250 a 5,000 UMA** a la persona empleadora obligada que incumpla.
- Con la UMA diaria de 2026 de **$117.31**, el rango aproximado es **$29,327.50 a $586,550.00**. La cantidad aplicable depende del supuesto y del procedimiento; no es una multa automática por cada trabajador.
- El artículo 804 ya obliga a conservar y exhibir los controles de asistencia durante el último año de la relación laboral y un año después de su terminación.

Fuentes: [DOF](https://diariooficial.gob.mx/nota_detalle_popup.php?codigo=5786537); [INEGI UMA](https://www.inegi.org.mx/temas/uma/); [Montes y Montes, 9 de julio de 2026](https://montesymontes.mx/articulos/registro-electronico-asistencia-nueva-obligacion-patronal/).

## Lo que falta confirmar con la STPS

Cuando se publiquen las disposiciones generales, revisa al menos:

- ámbito de aplicación y excepciones por sector, tamaño o modalidad de trabajo;
- requisitos técnicos de los sistemas y formatos de entrega a la autoridad;
- tratamiento de descansos y periodos de alimentación;
- plazos de adaptación adicionales y reglas para trabajo remoto, campo o por objetivos;
- criterios de conservación, correcciones y aceptación.

## Decisiones de este sistema

- **Hora del servidor** en todas las marcas; la hora del dispositivo no es la fuente de verdad.
- **Registro inmutable:** anulaciones con motivo, altas manuales justificadas y bitácora de cada movimiento.
- **Turnos y rotación mensual:** catálogo de turnos y asignaciones con vigencia mensual; un turno que cruza medianoche se atribuye a su fecha local de inicio. El turno es una clasificación operativa y no sustituye la interpretación legal de jornada nocturna o mixta ni el cálculo de nómina.
- **Geolocalización solo al marcar**, con geocercas configurables, con opción de exigirla para app y canales de mensajería activos, y etiqueta de kiosco para equipos de la empresa.
- **Sin biometría** por defecto; el PIN y el teléfono registrado son factores de identificación.
- **Aviso de privacidad por empresa:** la plantilla incluida en `public/privacidad.html` se llena con los datos legales capturados al crear o editar la empresa en Plataforma (razón social, domicilio, responsable o área y contacto). El texto completo sigue siendo una plantilla y el contrato de encargado del tratamiento está pendiente.

## Brechas de Tlapo frente a la reforma

- **Registro mínimo:** cubierto con marcas electrónicas, hora del servidor, inicio y finalización, correcciones con motivo, bitácora y exportación CSV.
- **Horas extra y jornada gradual:** el desglose, descansos y advertencias configurables ya existen; falta validar los topes legales y la gradualidad por año, distinguir tipo de jornada y edad, y registrar autorización de horas extraordinarias.
- **Entrega a la autoridad:** el CSV y el resumen son útiles, pero aún no existe un formato oficial. Conviene preparar un expediente descargable por periodo.
- **Acuerdo:** la aceptación semanal con hash es evidencia; conviene complementarla con lineamientos internos firmados y una constancia de aceptación del método de registro.
- **Descansos y comidas:** administración puede registrar pausas, comidas y descansos que se restan del tiempo trabajado sin alterar las marcas. No son marcas en tiempo real y la STPS debe confirmar el tratamiento aplicable.
- **Retención y privacidad:** falta un procedimiento documentado de conservación y el contrato de encargado; el aviso ya usa los datos legales por empresa, pero el texto debe revisarse con el área legal.
- **Coherencia del aviso de privacidad:** ya existen cálculo de horas ordinarias, extraordinarias y descansos, e incidencias; siguen pendientes los cálculos de retardos y otros conceptos que el aviso deba mencionar. El texto debe revisarse con el área legal.
- **Pendientes externos:** ámbito, excepciones, gradualidad, especificaciones técnicas y posible registro o formato de entrega ante la STPS siguen sin publicarse.

## Operación multiempresa

- Cada empresa es responsable de los datos personales de su personal. El operador de la plataforma actúa como encargado del tratamiento y debe formalizar ese papel por escrito; el aviso de privacidad de cada empresa debe identificar a su propio responsable.
- El aislamiento técnico se hace por `company_id`, por subdominio y por sesiones ligadas a la empresa. Las pruebas automatizadas cubren que una sesión y una marca no crucen de una empresa a otra.
- Las credenciales de los canales de mensajería se guardan cifradas con AES-256-GCM y no se devuelven en las respuestas de estado. La clave de cifrado debe custodiarse; si se pierde, las credenciales deben capturarse de nuevo.
- Si una empresa usa el canal compartido de Tlapo, la plataforma opera técnicamente el bot o el número como encargado del tratamiento. Los códigos de vinculación son de un solo uso, vencen a los 10 minutos y se guardan hasheados; cada chat o teléfono mantiene un solo contexto activo y las marcas siguen separadas por `company_id`.
- Los accesos y cambios de los superadministradores quedan en una bitácora de plataforma independiente de la bitácora de cada empresa. La baja de un superadministrador es lógica: cierra sus sesiones, conserva el historial y no permite desactivar la cuenta propia. La plataforma no tiene una pantalla para consultar las marcas de una empresa.
- Los respaldos son de toda la base; la retención y la eliminación por empresa todavía son procesos manuales. Antes de operar a gran escala conviene añadir políticas de retención, borrado y, si se requiere, Row-Level Security en PostgreSQL.
- Al añadirse Tlapo a la operación de un cliente, se debe revisar el tratamiento de datos con su área legal y de recursos humanos. Este documento no sustituye esa revisión.
