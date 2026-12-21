# Pruebas automáticas de Team Aguilar

No tocan datos reales. Estas no necesitan nada encendido:

- `node pruebas/entrenamiento.test.mjs` → importar programas de entrenamiento. Incluye 40 programas ficticios completos (`muestras/`, cada texto con su resultado esperado); para agregar un caso basta copiar ahí un `.txt` y su `.json`.
- `node pruebas/planes.test.mjs` → lector de nutrición, protocolos y semana.
- `node pruebas/nutricion.test.mjs` → nutrición 2.0: ingredientes y unidades, opciones, registro de comidas, lista del súper, equivalencias, tipo de día, adherencia, migración y validación de la IA.
- `node pruebas/checks.test.mjs` → calendario de checks por cliente: próximo check, fecha reprogramada (solo un check), frecuencia y riesgo.
- `node pruebas/imports.mjs` → revisa que todos los módulos importen bien y que su sintaxis sea válida.

Las de reglas de seguridad necesitan los emuladores de Firebase:

1. En `C:\team aguilar`: `npx firebase-tools@13 emulators:start --only auth,firestore --project ssas-pos`
2. En `C:\team aguilar\pruebas` (la primera vez `npm install`):
   - `node reglas.test.mjs` → reglas de seguridad (283 pruebas).
   - `node semilla-emulador.mjs` → crea datos ficticios (coach «aguilar», atletas TA9001 con plan nuevo y TA9002 con plan del formato anterior; contraseñas de prueba dentro del archivo).
3. Para probar el sitio contra los emuladores (sin tocar datos reales): abre `http://localhost:5180/?emu=1`.
