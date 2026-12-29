# Tesseract.js servido desde la propia app (#396)

«Subir mis datos» (Perfil › Mi seguimiento) lee en el móvil la foto de la app de la báscula. Nada se envía a ningún sitio:
estos ficheros se bajan solo al pulsar el botón (unos 6 MB la primera vez) y el service worker los guarda.

- `tesseract.min.js`, `worker.min.js`: tesseract.js 7.0.0 (npm), Apache-2.0 (`LICENSE-tesseract.js.md`). Sin la línea del sourcemap.
- `tesseract-core-lstm.js` + `.wasm`: tesseract.js-core 7 (solo LSTM, sin SIMD: vale en cualquier navegador con WebAssembly), Apache-2.0.
- `eng.traineddata.gz`: @tesseract.js-data/eng 1.0.0, `4.0.0_best_int` (tessdata de Google, Apache-2.0). Inglés: basta para cifras y
  nombres como «Peso», «IMC» o «Grasa corporal»; los números se sacan con `Motor.leerDatosBascula`.

Sin WebAssembly (p. ej. Edge con «seguridad mejorada») no se carga nada: se abre la pantalla para escribir los números a mano.
Para actualizar: `npm i --ignore-scripts tesseract.js @tesseract.js-data/eng` en una carpeta aparte y copiar estos mismos ficheros.
