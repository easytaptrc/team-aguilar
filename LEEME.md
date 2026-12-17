# Team Aguilar — App web (PWA + Firebase)

Nutrición y entrenamiento: reservas, plan de alimentación, **contador de macros**, rutina, progreso y chat con el coach.
Funciona en teléfono y computadora y se puede **instalar como app** (Android, iPhone y escritorio) desde el navegador.

## Estructura

```
index.html              Página única (PWA instalable)
css/styles.css          Estilos base
css/nutrition.css       Estilos del contador de macros y panel de nutrición
css/theme.css           Tema "espacio" (se carga al final): negro, blancos y grises, minimalista
js/stars.js             Fondo de estrellas + horizonte terrestre (sin imágenes externas)
js/firebase.js          Configuración de Firebase (proyecto ssas-pos) ← aquí va la VAPID_KEY para push
js/ui.js                Utilidades, iconos, configuración por defecto, notificaciones, pase/QR
js/app.js               Router (#/, #/reserva, #/team, #/app, #/admin)
js/foods.js             Base de 190+ alimentos (comida mexicana incluida), búsqueda, texto libre y código de barras
js/nutrition.js         Contador de macros del socio (anillo de calorías, comidas, agua, semana, sugerencias)
js/nutrition-admin.js   Panel del coach: diarios, catálogo de alimentos y calculadora de macros
js/views/home.js        Portada: RESERVA / TEAM y redes
js/views/reserva.js     Reserva pública → pase con QR
js/views/team.js        Login con ID + contraseña / crear contraseña con código de activación
js/plan-model.js        Formato de protocolos, sesiones y semana (lee también los planes anteriores)
js/plan-parser.js       Lector de nutrición; separa lo que es de entrenamiento y se lo pasa a routine-parser
js/routine-parser.js    Lector de programas de entrenamiento: sesiones, días, descansos, cardio e indicaciones
js/exercise-line.js     Un ejercicio ↔ seis campos (nombre, series, reps, descanso, técnica, notas)
js/plan-import.js       Ventana de importar: texto o archivo → vista previa editable → borrador o publicar
js/plan-review.js       Totales, semana completa y avisos de datos faltantes
js/plan-core.js         Editor por pestañas · js/plan-editor.js programa del cliente · js/plan-view.js vista del cliente
js/views/client.js      Panel del socio (Inicio, Macros, Dieta, Rutina, Coach, progreso, reservas, perfil)
js/views/admin.js       Panel del coach
js/views/backup.js      Respaldos (descargar / restaurar)
sw.js                   Service worker (offline + push)
firestore.rules         Reglas de seguridad
functions/              Cloud Functions opcionales (push con la app cerrada, recordatorios, respaldos nocturnos, Wallet)
pruebas/                Pruebas automáticas de las reglas de seguridad (emulador)
```

## Puesta en marcha (una sola vez) — console.firebase.google.com → proyecto **ssas-pos**

1. **Authentication → Método de acceso → Correo electrónico/contraseña → Habilitar.**
2. **Authentication → Usuarios → Agregar usuario** (cuenta del coach):
   - Correo: `aguilar@teamaguilar.app`
   - Contraseña: la que tú elijas.
   En la app el coach entra en **Acceso coach** con usuario **aguilar** (el `@teamaguilar.app` se agrega solo).
   No se envían correos a ese dominio: solo es el nombre interno de la cuenta.
3. **Firestore Database → Crear base de datos** (modo producción, región `us-central` o `nam5`).
4. **Firestore → Reglas** → pega el contenido de `firestore.rules` → **Publicar** (o `firebase deploy --only firestore`).
5. Publica la app:
   ```
   npm i -g firebase-tools
   firebase login
   firebase deploy --only hosting,firestore --project ssas-pos
   ```
   Quedará en `https://ssas-pos.web.app` (en Hosting puedes conectar tu propio dominio).
6. Entra a **Acceso coach → Configuración** y llena: WhatsApp, ubicación, redes, servicios, horarios y planes.

Probar local: `npx http-server . -p 5180` y abrir http://localhost:5180

## Versión 2 — coaching online (diciembre 2026)
Diseño completo en `docs/DISENO-v2.md`. Resumen:
- **Roles:** Director/Admin (todo), Coach (solo sus clientes asignados: programas, progreso, checks), Asistente administrativo
  (altas, pagos, vencimientos, renovaciones, riesgo; no toca programas) y Cliente. Lo hacen cumplir las reglas de Firestore.
- **Equipo** (menú, solo director): agregar coaches/asistentes con usuario y contraseña temporal, cambiar rol, desactivar.
  Todos entran por «Acceso coach» con su usuario.
- **Pendientes automáticos** (`js/tasks.js`): checks por enviar / no enviados / por revisar, programas por actualizar,
  renovaciones, vencidos y clientes en riesgo. Se generan al abrir el panel (máx. cada 6 h; botón «Actualizar» en Pendientes),
  se cierran solos cuando se resuelven y se pueden crear a mano con responsable y fecha límite. Criterios en Configuración → Automatizaciones.
- **Inicio:** Pendientes de hoy, clientes activos / vencidos / en riesgo y Agenda de hoy con check para completar.
- **Clientes:** filtros activos / en riesgo / vencidos / inactivos y por coach; próximo check y vencimiento; pestaña Seguimiento con
  WhatsApp, coach asignado, pendientes e historial (checks, tareas y notas).
- **Checks:** el cliente envía su evaluación (peso, medidas, apego, fotos) y el coach la revisa, comenta y la pasa al progreso.
- **Diario simplificado:** el cliente marca cada comida del plan; se ve el % de cumplimiento diario y semanal. El contador de macros queda como opción.
- **Plantillas**: programas integrales, planes y protocolos de nutrición, programas y sesiones de entrenamiento. Buscar, filtrar, duplicar, editar y asignar a varios clientes (siempre se copia: la plantilla no cambia).
- **Programa por pestañas** (cliente → *Nutrición* y *Entrenamiento*): cada protocolo o sesión es una pestaña con sus días de la semana.
  1. *Pegar o importar*: pega el programa completo (de ChatGPT, Claude, WhatsApp…) o arrastra PDF, Word, Excel o foto. Se separa con reglas, en tu dispositivo, sin IA y sin costo.
     La *vista previa* muestra la semana completa, las indicaciones por tema y los datos por revisar; cada aviso te lleva al campo exacto. Nunca inventa un dato: si falta, queda vacío y avisa.
     Desde ahí: *Publicar al cliente* (un solo paso) o *Dejar como borrador*. Si el texto dice «Día 1, Día 2» sin día de la semana, tú eliges los días o usas *Repartir en orden desde el lunes*.
     Para agregar después un modo con IA se registra otro motor en `ENGINES` (js/plan-import.js); pasa por la misma vista previa y por `verify()`, que avisa si aparece una cifra que no está en el texto.
  2. Revisa, corrige y elige los días. Los renglones que no se pudieron clasificar aparecen aparte.
  3. *Publicar*: hasta ese momento el cliente no ve nada. El borrador vive solo en esa pestaña del navegador.
- El cliente ve automáticamente lo que le toca según el día de la semana, y puede consultar los demás días.
- **Alimentos** con grupos y equivalentes SMAE.
- **Reportes** de coaching online (ingresos por nuevas/renovaciones/servicio, tasas de renovación, retención y abandono; filtros por periodo, servicio y coach).
- **Se quitaron:** reservas, pases, chat interno, check-in con QR, asistencias y opciones de gimnasio. WhatsApp es el canal.

## Lo nuevo de Team Aguilar (versión 1)

### Para el socio (Team)
- **Contador de macros (pestaña «Macros»)** — para cuando no pudo comer lo de la dieta:
  - **Escribir lo que comí** en palabras normales: «2 tacos de pastor, una coca y medio aguacate» → calcula calorías, proteína,
    carbohidratos y grasa de cada cosa, y deja ajustar el alimento o los gramos antes de agregar.
  - **Buscar** en 190+ alimentos (tortillas, frijoles, tacos, tamales, chilaquiles, pollo, frutas, bebidas…) + los del coach + los propios.
  - **Escanear código de barras** de productos empaquetados (base pública Open Food Facts). Si no existe, se crea desde la etiqueta.
  - **Crear alimento** con los datos de la etiqueta (por 100 g o por porción); queda en «mis alimentos».
  - Anillo de **calorías restantes**, barras de proteína / carbs / grasa contra las metas del plan.
  - **Sugerencias** de qué comer con lo que le falta (prioriza el macro más bajo).
  - **Agua** (vasos de 250 ml), notas del día, **copiar el día anterior**, editar o mover alimentos entre comidas.
  - **Últimos 7 días** con colores de apego a la meta y promedio.
  - Ve el **comentario de su coach** en cada día.
  - Si el coach aún no pone metas, usa una **meta estimada** con su perfil (Mifflin-St Jeor + actividad + objetivo).
- Tarjeta «Mis macros de hoy» en el inicio y metas (kcal, P, C, G, agua) en «Mi dieta».
- Funciona sin conexión: lo registrado se guarda al volver el internet.

### Para el coach / nutriólogo
- **Calculadora de macros** en la pestaña *Nutrición* del cliente: peso, gasto diario (GET), déficit/superávit,
  proteína en g/kg y % de grasa → kcal, P, C, G y agua. Un clic las coloca como metas del plan.
- Metas numéricas del plan (kcal, proteína, carbohidratos, grasa, agua) con verificación de que los macros cuadren con las calorías.
- **Diario de comidas** de cada cliente: 14 días, promedio, días en meta, cada comida con sus alimentos, nota del cliente,
  y **comentario del coach** por día (le llega notificación).
- **Diarios de comida** (menú): todos los clientes de un día, quién registró, % de apego, macros, agua y botón de
  **recordatorio por WhatsApp** a quien no ha registrado.
- **Alimentos** (menú): tu propio catálogo (productos, recetas, porciones exactas, sinónimos, código de barras) que tus clientes ven al buscar.

### Lo que se conserva del sistema original (sin punto de venta)
Reservas con cupo y pase QR, confirmación de asistencia y liberación automática, alta de clientes con ID + código de activación
por WhatsApp, ficha clínica completa, progreso con gráficas y fotos antes/ahora, rutina con biblioteca de ejercicios en 3D,
dieta con importar/exportar (PDF, Excel, Word, foto), PDF del plan, chat, notificaciones, pagos y vigencias, reportes,
avisos masivos, bloqueo por inactividad, respaldos y configuración de marca/colores.
**Se quitó por completo el punto de venta** (inventario, ventas, caja, gastos).

## Notificaciones con la app cerrada (opcional)
1. Firebase → Configuración del proyecto → **Cloud Messaging** → Certificados push web → **Generar par de claves**.
   Copia la clave pública en `VAPID_KEY` de `js/firebase.js` y vuelve a publicar.
2. Cambia el proyecto al **plan Blaze** (pago por uso; normalmente queda en la capa gratuita).
3. `cd functions && npm install && cd .. && firebase deploy --only functions --project ssas-pos`

Con esto también se activan los respaldos automáticos nocturnos y los recordatorios de cita.
Sin esto la app funciona igual: avisos dentro de la app y respaldo manual (Respaldos → Descargar).
En iPhone las notificaciones requieren instalar la app en la pantalla de inicio (iOS 16.4+).

## Pruebas automáticas
```
firebase emulators:start --only auth,firestore --project ssas-pos
cd pruebas && npm install && node reglas.test.mjs     (232 pruebas de seguridad)
node pruebas/planes.test.mjs                           (lector de planes, protocolos y semana)
node pruebas/entrenamiento.test.mjs                    (importar programas de entrenamiento: formatos, campos, avisos)
node pruebas/imports.mjs                               (revisa que todos los módulos importen bien)
```
Para probar la app sin tocar datos reales: con los emuladores encendidos abre `http://localhost:5180/?emu=1`.

## Diseño
- Estética espacial minimalista: campo de estrellas que titila, horizonte terrestre luminoso, solo negro, blancos y grises.
  Tipografía Barlow en mayúsculas espaciadas, botones planos (blanco sólido / contorno).
- Portada adaptable: en teléfono todo va centrado en una columna; en computadora el texto queda a la izquierda y el tigre a la derecha.
- Si el coach sube una foto de portada (Configuración), se muestra en blanco y negro detrás del inicio; «Quitar foto» vuelve a las estrellas.
- Las barras de macros usan tonos de gris (proteína blanca, carbohidratos gris claro, grasa gris oscuro). Verde, ámbar y rojo
  apagados solo se usan para avisos y apego a la meta.

## Notas
- Los valores de la base de alimentos son promedios aproximados (USDA / SMAE / etiquetas). Para exactitud, el coach puede crear sus propias versiones.
- El horario de recordatorios usa la hora del centro de México (UTC-6).
- Fotos de progreso y logo se comprimen y se guardan en Firestore (no requiere Storage).
