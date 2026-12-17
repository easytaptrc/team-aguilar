# Pruebas automáticas de Team Aguilar

No tocan datos reales. Estas no necesitan nada encendido:

- `node pruebas/entrenamiento.test.mjs` → importar programas de entrenamiento. Incluye 40 programas ficticios completos (`muestras/`, cada texto con su resultado esperado); para agregar un caso basta copiar ahí un `.txt` y su `.json`.
- `node pruebas/planes.test.mjs` → lector de nutrición, protocolos y semana.
- `node pruebas/imports.mjs` → revisa que todos los módulos importen bien.

Las de reglas de seguridad necesitan los emuladores de Firebase:

1. En `C:\team aguilar`: `npx firebase-tools@13 emulators:start --only auth,firestore --project ssas-pos`
2. En `C:\team aguilar\pruebas` (la primera vez `npm install`):
   - `node reglas.test.mjs` → reglas de seguridad (232 pruebas).
3. Para probar el sitio contra los emuladores (sin tocar datos reales): abre `http://localhost:5180/?emu=1`.
