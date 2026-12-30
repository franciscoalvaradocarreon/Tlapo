# Comunicados y grupos de empleados

## 1. Organización

**Administración → Comunicados** tiene dos subsecciones:

- **Enviar**: redacta y envía un comunicado por Telegram a todos los empleados activos o a un grupo.
- **Grupos**: crea, edita y elimina grupos de empleados.

El envío a **Todos** es un destino integrado: incluye a todos los empleados activos de la empresa con Telegram vinculado. No hace falta crear un grupo para usarlo y no se puede crear un grupo llamado `Todos`.

## 2. Grupos de empleados

Un grupo tiene nombre único por empresa y una lista de empleados. Un empleado puede pertenecer a varios grupos.

- El formulario usa dos cajas: **Todos los empleados** y **En este grupo**. Ambas tienen búsqueda por nombre, código o puesto. Selecciona personas y usa **Agregar →** o **← Quitar**; **Pasar todos →** y **← Quitar todos** mueven la lista completa. Con una búsqueda activa, los botones masivos cambian a **Pasar visibles →** y **← Quitar visibles**. También se puede hacer doble clic en una persona para moverla.
- El nombre es obligatorio, de hasta 80 caracteres; no distingue mayúsculas de minúsculas para evitar duplicados.
- Solo administradores activos de la empresa pueden crear, editar o eliminar grupos.
- Al eliminar un grupo se eliminan sus membresías, nunca los empleados.
- El catálogo muestra integrantes, integrantes activos y cuántos tienen Telegram vinculado. Los empleados inactivos pueden formar parte del grupo, pero no reciben comunicados.
- La lista de destinatarios se calcula al consultar la audiencia y otra vez al enviar; un cambio de empleados o de vínculos de Telegram se refleja en el siguiente envío.

Los grupos viven en `employee_groups` y `employee_group_members`, aislados por `company_id` con RLS. Cada alta, cambio o eliminación queda en la bitácora (`employee_group.created`, `employee_group.updated`, `employee_group.deleted`). El envío registra el grupo usado en `telegram.broadcast`.

## 3. Envío

En **Comunicados → Enviar** se elige el destino:

- **Todos los empleados activos**.
- Uno de los grupos creados.

La audiencia muestra `destinatarios de empleados activos del ámbito` y el origen del canal. Si un grupo no tiene empleados activos con Telegram vinculado, se muestra el aviso correspondiente y no se permite enviar. El mensaje admite las mismas reglas que antes: texto de hasta 3000 caracteres o 1024 si lleva imagen; imagen opcional JPG, PNG o WebP de hasta 5 MB; emojis; y requiere el canal de Telegram configurado, activo y fuera de modo de prueba.

El envío no duplica destinatarios aunque un empleado esté en varios grupos: cada envío usa un solo destino y selecciona a cada empleado una vez.

## 4. API administrativa

Todas las rutas requieren sesión de administrador de la empresa y usan CSRF:

- `GET /api/admin/employee-groups`: lista de grupos con `memberIds`, conteos y `telegramRecipients`.
- `POST /api/admin/employee-groups`: `{ name, employeeIds: [] }`.
- `PATCH /api/admin/employee-groups/:id`: `{ name?, employeeIds? }`; si se envía `employeeIds`, reemplaza la membresía.
- `DELETE /api/admin/employee-groups/:id`.
- `GET /api/admin/telegram/audience?groupId=<id>`: conteo filtrado por grupo; sin `groupId` cuenta a toda la empresa.
- `POST /api/admin/telegram/broadcast`: acepta `groupId` opcional además de `message` e `imageDataUrl`.

## 5. Límites

- Los grupos son de empleados, no de centros de trabajo ni de puestos; los empleados se eligen manualmente. Si se requiere agrupar por centro o puesto, se puede hacer un grupo con ese nombre.
- Los grupos no tienen jerarquía ni subgrupos.
- El envío actual es solo por Telegram; WhatsApp y los demás canales no reciben comunicados.
- Si cambia la membresía de un grupo, no se reescriben envíos anteriores: la bitácora conserva el grupo y el conteo usados en cada envío.
