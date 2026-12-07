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

## Lo nuevo de Team Aguilar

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
- **Calculadora de macros** en la pestaña *Dieta y metas* del cliente: peso, gasto diario (GET), déficit/superávit,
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
cd pruebas && npm install && node reglas.test.mjs     (62 pruebas de seguridad)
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
