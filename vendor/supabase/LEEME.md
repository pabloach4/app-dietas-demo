# supabase-js servido desde la propia app (seguridad, 24/12/2026)

La librería de Supabase ya no se baja de jsDelivr: va dentro de la app. Así la app de tienda abre sin depender de otro sitio (Apple no pone
pegas por código descargado), la web no depende de que jsDelivr esté en pie y la política de las páginas solo deja scripts propios.

- `supabase-2.117.2.js`: `@supabase/supabase-js@2.117.2` (npm), `dist/umd/supabase.js` tal cual, sin tocar un byte. MIT (`LICENSE-supabase-js`).
- Huella (SRI): `sha384-Rj26LVGvoeRVR6+mwQmFfcR3QOBEwT+ZmuCWpuiqeTzJpCs0ER4ITAWGb4Hiy3Ok`, la misma que ya se usaba con jsDelivr. Las
  cuatro cargas (`web/nube.js`, `web/centro.js`, `web/cuenta.js`, `web/entrar-tienda.js`) la comprueban, y `tests/libreria-supabase.test.ts`
  comprueba que el fichero de aquí la tiene.
- Se baja solo cuando hace falta (al conectar con Pablo, entrar en la cuenta, el centro o la app de tienda); el service worker la guarda
  al usarla, como cualquier otro script de esta dirección.

Para actualizar: `npm pack @supabase/supabase-js@<versión>` en una carpeta aparte, copiar `package/dist/umd/supabase.js` con el nombre
nuevo y su `LICENSE`, y cambiar a la vez el nombre y la huella en los cuatro ficheros y en el test.
