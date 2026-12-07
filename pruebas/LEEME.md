# Pruebas automáticas de Team Aguilar

No se publican (no van en `publicar`). Necesitan los emuladores de Firebase.

1. En `C:\rocha`: `npx firebase-tools@13 emulators:start --only auth,firestore --project ssas-pos`
2. En `C:\rocha\pruebas` (la primera vez `npm install`):
   - `node reglas.test.mjs` → reglas de seguridad (socios, reservas, punto de venta, cortes, gastos).
   - `node imports.mjs` → revisa que todos los módulos del sitio se importen bien.
3. Para probar el sitio contra los emuladores (sin tocar datos reales): abre `http://localhost:5180/?emu=1`.
