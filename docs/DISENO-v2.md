# Team Aguilar v2 — Diseño (coaching online)

Fuente: brief «Optimización de módulos» (dic 2026). Principio: simple, funcional, eficiente.
Todo es JavaScript sin compilar (módulos ES en el navegador) + Firebase (Auth + Firestore). Textos en español.
Compatibilidad: ya hay datos reales (1 socio TA1001). Nada de lo nuevo debe romper documentos existentes:
todo campo nuevo es opcional y tiene un valor por defecto en el código.

## 1. Roles

| Rol | Cómo se identifica | Ve | Puede |
|---|---|---|---|
| **admin** (Director) | `aguilar@teamaguilar.app` (dueño, siempre admin) o `staff/{uid}.role == "admin"` | Todo | Todo: equipo, configuración, finanzas, reportes, asignar clientes |
| **coach** | `staff/{uid}.role == "coach"` | Solo socios con `members.coachId == su uid` | Ficha clínica, programas (dieta/rutina), progreso, revisar checks, comentar diarios, sus pendientes, plantillas, alimentos |
| **asistente** | `staff/{uid}.role == "asistente"` | Todos los socios (datos administrativos) | Altas, datos de contacto, pagos, vencimientos, renovaciones, pendientes administrativos, clientes en riesgo. **No** modifica programas, progreso ni checks |
| **cliente** (socio) | correo interno `ta1001-1@teamaguilar.app` | Solo lo suyo | Ver programas, registrar diario, enviar checks, ver avisos, editar contacto/foto |

- Cuentas del equipo: correo interno `<usuario>@teamaguilar.app`. El usuario es solo letras/números/punto, 3–20, y **no** puede empezar con `ta` + dígito (ese patrón es de socios).
- Un correo es de socio si coincide con `^ta\d+-\d+@teamaguilar\.app$`. Cualquier otro correo con sesión se trata como equipo y se busca su `staff/{uid}` (el dueño no necesita documento).
- `staff/{uid}`: `{ name, user, email, role: "admin"|"coach"|"asistente", phone, active: true, createdAt }`.
- Permisos en el código: `js/roles.js` exporta `ROLE` actual y `can(perm)`. Permisos: `team` (equipo), `config`, `finance` (pagos/ingresos), `reports`, `assign` (asignar coach), `members.create`, `members.delete`, `programs` (dieta/rutina/plantillas), `progress`, `checks.review`, `tasks.all` (ver pendientes de todos), `announce` (avisos), `backups`.
  - admin: todos. coach: `programs, progress, checks.review`. asistente: `finance, members.create, tasks.all, announce`.

## 2. Datos (Firestore)

### `members/{id}` (campos nuevos, todos opcionales)
- `coachId` (uid del coach asignado, o null), `coachName`, `coachPhone` (WhatsApp del coach, para el botón del cliente; el cliente no puede leer `staff`).
- `checkEvery` (días entre checks; vacío = `config.automation.checkEveryDays`).
- `lastCheckAt` (Timestamp del último check **enviado**), `lastCheckReviewedAt`.
- `service` (ya existe: nombre del servicio contratado), `plan`, `paidUntil` (ya existen).
- `lastSeen` (ya existe: última vez que abrió la app).
- `clientStatus` lo **calcula** el código (no se guarda como fuente de verdad):
  - `inactivo` si `status != "activo"` (dado de baja / bloqueado).
  - `vencido` si `paidUntil` < hoy.
  - `riesgo` si cumple criterio de riesgo (ver §4).
  - `activo` en otro caso.
  - Función compartida `classify(member, cfg, now)` en `js/coaching.js`.

### `members/{id}/checks/{checkId}` (nuevo) — evaluación que envía el cliente
`{ date: "AAAA-MM-DD", weight, waist, hip, adhDiet (0-10), adhTrain (0-10), energy (0-10), sleep (h), hunger (0-10), comment (≤600), photos: [{label: "Frente"|"Perfil"|"Espalda", data: dataURL ≤ 180 KB}] (≤3), status: "enviado"|"revisado", createdAt, reviewedAt, reviewedBy, coachNote (≤1000) }`
- El cliente crea (status "enviado", sin campos de revisión). Después no lo edita.
- El coach asignado o admin actualiza solo `status:"revisado", reviewedAt, reviewedBy, coachNote`. Al revisarlo puede «Pasar al progreso» (crea registro en `progress` con weight/waist/hip y `by:"check"`).
- Al enviarlo, el cliente actualiza en su ficha `lastCheckAt` (permitido por reglas).

### `members/{id}/foodlog/{AAAA-MM-DD}` (existente) — campo nuevo
- `done: { "<índice de comida>": true }` (comidas del plan marcadas como hechas; índice = posición en `plan/diet.meals`).
- `mealsTotal`: número de comidas del plan ese día (para calcular % aunque cambie el plan).
- % de cumplimiento del día = comidas marcadas / `mealsTotal`. Semanal = promedio de los 7 días (días sin registro = 0 %).
- `items` (registro libre de alimentos) se conserva como opcional: «¿Comiste algo fuera del plan?».

### `tasks/{taskId}` (nuevo) — pendientes
`{ type, title, memberId, memberName, coachId, assignedTo (uid o null), assignedRole ("coach"|"asistente"|"admin"), due: "AAAA-MM-DD", status: "pendiente"|"hecha", auto: bool, autoKey, note, createdAt, createdBy, doneAt, doneBy, doneByName }`
- `type`: `check` (check por enviar), `check_late` (check no enviado), `check_review` (check recibido por revisar), `program` (programa por actualizar), `renewal` (renovación próxima), `expired` (cliente vencido), `risk` (seguimiento a cliente en riesgo), `manual`.
- Automáticas: id determinista `auto_<type>_<memberId>_<clave>` (clave = fecha o id del check) → nunca se duplican aunque varias personas abran el panel.
- Atrasado = `status == "pendiente"` y `due < hoy`.

### `payments/{id}` (existente) — campo nuevo
- `kind: "nueva" | "renovacion"`: al registrar, si el socio no tiene pagos previos → "nueva", si no → "renovacion". Pagos viejos sin `kind`: el reporte lo infiere (primer pago del socio = nueva).
- `service` (nombre del servicio), `coachId` del socio al momento del pago.

### `stats/{AAAA-MM}` (nuevo) — foto mensual para el histórico
`{ month, active, expired, inactive, risk, total, newClients, at }` — lo escribe el barrido automático una vez al día (se sobrescribe el mes en curso).

### `templates/{id}` (existente) — `{ kind: "diet"|"routine", name, data, at }` + nuevos `{ description, updatedAt, createdBy }`.
- Asignar a cliente = **copiar** `data` a `members/{id}/plan/{diet|routine}`. La plantilla nunca cambia al editar el plan del cliente.

### `config/app` (existente) — se quitan opciones de gimnasio, se agrega:
- `services: [{ name, price, days }]` (reemplaza `plans` y `classes`; se lee `plans` viejo si no hay `services`).
- `automation: { checkEveryDays: 7, checkGraceDays: 2, reviewWithinDays: 2, programUpdateDays: 28, renewNoticeDays: 5, riskNoCheckDays: 14, riskInactiveDays: 10 }`.
- Se eliminan del UI: horarios, días cerrados, servicios con cupo, bloqueo por inactividad, Wallet, enlaces de tiendas.

### Se eliminan (UI y reglas de escritura)
- Reservas públicas, pases, cupos (`reservations`, `slots`): solo admin puede leer/borrar lo que ya existe.
- Chat (`chats`): solo admin puede leer/borrar lo que ya existe. El canal es WhatsApp (botón directo).
- Asistencias/check-in con QR (concepto de gimnasio).

## 3. Reglas de seguridad (resumen)
- `isRoot()` = correo del dueño. `staffDoc()` = `get(staff/uid)`. `isStaff()` = root o staff activo. `role()`.
- `isAdmin()` root o role admin. `isAsst()`, `isCoach()`. `office()` = admin o asistente.
- `coachOf(id)` = isCoach y `members/{id}.coachId == uid`.
- `members`: leer office / coach si `resource.data.coachId == uid` / dueño. Crear y borrar: office. Actualizar: office (sin tocar campos clínicos de programa) / coachOf (sin tocar `coachId, coachName, paidUntil, plan, status, uid`) / socio (contacto, foto, lastSeen, lastCheckAt).
- `members/{id}/plan|progress|photos`: leer office, coachOf, dueño. Escribir admin o coachOf.
- `members/{id}/checks`: leer office, coachOf, dueño. Crear: dueño con status "enviado" y campos válidos. Actualizar: admin o coachOf solo campos de revisión.
- `members/{id}/foodlog`: como hoy + `done`, `mealsTotal`; `coachNote` lo escribe admin o coachOf.
- `tasks`: leer office o `assignedTo == uid` o `coachId == uid`. Crear: staff. Actualizar: office o asignado o coach del cliente. Borrar: admin.
- `payments`, `stats`, `counters`, `activations`, `logins` (escritura): office. `stats` también lo escribe cualquier staff (barrido).
- `staff`: leer staff; escribir admin.
- `templates`, `foods` (escritura): admin o coach. Leer: staff (`foods` también socios).
- `config`: leer todos; escribir admin. `announcements`: office.
- `notifications`: `to:"admin"` = bandeja del equipo, la lee cualquier staff.

## 4. Automatizaciones (barrido diario, `js/coaching.js` → `runAutomation(S)`)
Se ejecuta al abrir el panel (una vez cada 6 h por navegador) sobre los socios que el usuario puede ver. Criterios configurables (§2 config.automation).
1. **Check por enviar**: próximo check = `lastCheckAt` (o alta) + `checkEvery`. Si hoy ≥ próximo → tarea `check` (asignada al coach, vence ese día).
2. **Check no enviado**: hoy > próximo + `checkGraceDays` sin check nuevo → tarea `check_late` (coach).
3. **Check por revisar**: cada check `enviado` → tarea `check_review` (coach, vence enviado + `reviewWithinDays`). Se completa sola al revisarlo.
4. **Programa por actualizar**: `plan/diet.updatedAt` más viejo que `programUpdateDays` → tarea `program` (coach).
5. **Renovación próxima**: `paidUntil` dentro de `renewNoticeDays` → tarea `renewal` (asistente).
6. **Vencido**: `paidUntil` < hoy → tarea `expired` (asistente) y el cliente cuenta como vencido.
7. **En riesgo** (cualquiera): sin check en `riskNoCheckDays` días, o sin abrir la app en `riskInactiveDays` días → tarea `risk` (coach).
8. Foto mensual en `stats/{mes}`.
Tareas sin coach asignado van a admin.

## 5. Pantallas
### Panel (admin / coach / asistente)
- **Inicio**: KPIs «Pendientes de hoy» (pendientes con due ≤ hoy), «Clientes activos», «Clientes vencidos», «En riesgo». «Agenda de hoy» = lista de pendientes de hoy y atrasados con check para completar. Acciones rápidas. Clientes en riesgo. Clientes vencidos (con WhatsApp).
- **Pendientes** (menú): todos / míos / atrasados / historial (hechas); crear tarea manual con responsable y fecha límite.
- **Clientes**: filtro activos/vencidos/inactivos/en riesgo, coach asignado, próximo check, vencimiento. Ficha con botón WhatsApp, asignar coach (admin), próximos checks/vencimientos, historial de seguimiento (tareas hechas + checks + notas).
- **Checks** (pestaña del cliente): lista de checks con fotos, revisar, comentar, pasar al progreso.
- **Progreso**, **Rutina**: igual que hoy.
- **Dieta y metas**: igual + plantillas.
- **Plantillas** (menú): menús y rutinas preestablecidos; crear, duplicar, editar, borrar, asignar a uno o varios clientes (copia).
- **Diarios de comida**: % de cumplimiento por cliente.
- **Alimentos**: base con grupos (SMAE), equivalentes, porciones; agregar/editar propios.
- **Reportes**: indicadores comerciales y de clientes; filtros por periodo, servicio y coach.
- **Ingresos**, **Avisos**, **Respaldos**: igual.
- **Equipo** (solo admin): alta de coaches/asistentes/admins, rol, activar/desactivar.
- **Configuración** (solo admin): identidad, contacto, servicios y precios, automatizaciones.
- Se eliminan: Reservas, Chat, check-in QR, asistencias.

### App del cliente
- Pestañas: **Inicio**, **Hoy** (checklist de comidas + % día/semana), **Dieta**, **Rutina**, **Check**.
- Perfil por el ícono de arriba. Progreso y Ejercicios por tarjetas del inicio. Botón WhatsApp a su coach.
- El contador de macros queda como opción secundaria («¿Comiste algo fuera del plan?»).

### Portada pública
- Sin «Reservar»: botón principal «Quiero unirme» → WhatsApp con mensaje; secundario «Team» (acceso de clientes); «Acceso coach».
