// Cáscara de acceso, cambio de dirección (src/motor/mudanza.ts, docs/CAMBIO-DE-DIRECCION.md). Va la PRIMERA en acceso.js, antes de
// decidir si se pide código: si la página llega con «#mudanza=<portero>.<copia>», pone la llave de acceso y la prueba de un mes que trae
// la persona de la dirección vieja, para que entre sin volver a escribir nada. Nunca pisa una llave o una prueba que ya haya aquí, solo
// acepta estas cuatro claves con textos razonables, y deja el resto del enlace a la app (web/mudanza.js), que es quien lo borra de la barra.
(function () {
  'use strict';
  var CLAVES = ['app-dietas-acceso', 'app-dietas-prueba', 'app-dietas-prueba-fin', 'app-dietas-prueba-perdido']; // = CLAVES_PORTERO_MUDANZA
  try {
    var h = String(location.hash || '');
    if (h.indexOf('#mudanza=') !== 0) return;
    // Quien llega en pausa (su mes terminó): la cáscara no deja que la app escriba lo suyo (scripts/acceso/prueba.js, instalarPausa).
    // Pero lo que trae es SUYO, igual que «Recuperar» una copia, que en pausa también se puede. Antes de que la pausa cambie nada, se
    // guarda la forma normal de escribir, solo en esta visita con «#mudanza=». web/mudanza.js la usa para dejar sus datos y la borra.
    try { var S = Storage.prototype; window.__mudanzaAlmacen = { poner: S.setItem, quitar: S.removeItem }; } catch (e) { /* sin Storage */ }
    var portero = h.slice(9).split('.')[0];
    if (!portero || !/^[A-Za-z0-9_-]+$/.test(portero) || portero.length > 60000) return;
    var b = atob(portero.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((portero.length + 3) % 4));
    var bytes = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
    var o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    for (var j = 0; j < CLAVES.length; j++) {
      var k = CLAVES[j];
      var v = o[k];
      if (typeof v === 'string' && v && v.length <= 8192 && localStorage.getItem(k) === null) localStorage.setItem(k, v);
    }
  } catch (e) { /* un enlace roto no impide entrar como siempre */ }
})();

// Núcleo del acceso por código a la demo publicada (28/11/2026; orden de la directora: «Pablo quiere el enlace capado»).
// Lo usan las dos partes con el mismo código: scripts/acceso-cifrar.mjs (Node, al publicar) y acceso.js (el navegador, al entrar).
// Sin servidor: la app publicada va cifrada con una clave K nueva en cada publicación, y cada código activo lleva su copia de K
// envuelta con una clave que solo sale de ese código. Sin un código de la lista no se puede descifrar nada.
//  · Código: 12 caracteres del alfabeto de Crockford (sin I, L, O ni U), unos 60 bits: no se adivina ni probando en un ordenador.
//  · Del código sale, con PBKDF2 (200.000 vueltas, SHA-256), una maestra de 32 bytes; de ella, el id público de la entrada y la clave
//    que envuelve K. El id no dice nada del código sin repetir las 200.000 vueltas por cada intento.
//  · La caducidad va dentro de los datos autenticados: cambiarla en el fichero publicado rompe el descifrado.
// Sin import ni export: en el navegador es un script normal y en Node se carga con import() y deja globalThis.AccesoNucleo.
(function (g) {
  'use strict';
  const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const SAL = 'app-dietas/acceso/v1';
  const VUELTAS = 200000;
  const LARGO = 12;
  const enc = new TextEncoder();
  const subtle = () => {
    if (!g.crypto || !g.crypto.subtle) throw new Error('sin-cripto');
    return g.crypto.subtle;
  };

  // Lo que escribe la persona: mayúsculas, sin espacios ni guiones, y las letras que se confunden (O, I, L) como sus cifras.
  function normalizar(codigo) {
    return String(codigo || '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  }
  function valido(codigo) {
    const n = normalizar(codigo);
    return n.length === LARGO && [...n].every((c) => ALFABETO.includes(c));
  }
  function formatear(codigo) {
    return (normalizar(codigo).match(/.{1,4}/g) || []).join('-');
  }
  // Uno nuevo, con el azar criptográfico del sistema (256 es múltiplo de 32: cada carácter sale con la misma probabilidad).
  function generar() {
    return formatear([...g.crypto.getRandomValues(new Uint8Array(LARGO))].map((x) => ALFABETO[x % 32]).join(''));
  }

  const aB64 = (bytes) => { let s = ''; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return g.btoa(s); };
  const deB64 = (b64) => Uint8Array.from(g.atob(b64), (c) => c.charCodeAt(0));
  const aHex = (bytes) => [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const unir = (...partes) => { const t = partes.reduce((n, p) => n + p.length, 0); const r = new Uint8Array(t); let o = 0; for (const p of partes) { r.set(p, o); o += p.length; } return r; };
  const sha256 = async (bytes) => new Uint8Array(await subtle().digest('SHA-256', bytes));

  // La parte lenta (200.000 vueltas): se hace una vez por código y el navegador guarda el resultado junto al código.
  async function maestra(codigo) {
    if (!valido(codigo)) throw new Error('codigo-mal-escrito');
    const base = await subtle().importKey('raw', enc.encode(normalizar(codigo)), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', salt: enc.encode(SAL), iterations: VUELTAS, hash: 'SHA-256' }, base, 256));
  }
  // De la maestra salen el id público de la entrada y la clave que envuelve K (rápido).
  async function llaves(m) {
    const id = aHex(await sha256(unir(enc.encode('id|'), m))).slice(0, 16);
    const kek = await subtle().importKey('raw', await sha256(unir(enc.encode('kek|'), m)), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { id, kek };
  }
  const aadEntrada = (id, caduca) => enc.encode(`acceso-v1|${id}|${caduca || 'nunca'}`);
  const aadPaquete = (pagina, version) => enc.encode(`paquete-v1|${pagina}|${version}`);

  async function envolver(k, kek, id, caduca) {
    const iv = g.crypto.getRandomValues(new Uint8Array(12));
    const c = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aadEntrada(id, caduca) }, kek, k);
    return { id, caduca: caduca || null, iv: aB64(iv), k: aB64(c) };
  }
  async function desenvolver(entrada, kek) {
    const k = await subtle().decrypt({ name: 'AES-GCM', iv: deB64(entrada.iv), additionalData: aadEntrada(entrada.id, entrada.caduca) }, kek, deB64(entrada.k));
    return new Uint8Array(k);
  }
  // Paquete de una página: [iv de 12 bytes][cifrado]. La página y la versión van autenticadas: no se puede mezclar uno con otro.
  async function cifrarPaquete(k, bytes, pagina, version) {
    const clave = await subtle().importKey('raw', k, 'AES-GCM', false, ['encrypt']);
    const iv = g.crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aadPaquete(pagina, version) }, clave, bytes));
    return unir(iv, c);
  }
  async function descifrarPaquete(k, buf, pagina, version) {
    const u = new Uint8Array(buf);
    const clave = await subtle().importKey('raw', k, 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: aadPaquete(pagina, version) }, clave, u.subarray(12)));
  }

  // Fecha de hoy en la hora del móvil, como AAAA-MM-DD. Un código vale hasta el final del día de su caducidad.
  function hoy(d) {
    const f = d || new Date();
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  }
  const vigente = (caduca, dia) => !caduca || String(dia || hoy()) <= String(caduca);

  g.AccesoNucleo = { ALFABETO, LARGO, VUELTAS, normalizar, valido, formatear, generar, maestra, llaves, envolver, desenvolver, cifrarPaquete, descifrarPaquete, hoy, vigente, aB64, deB64 };
})(globalThis);

// Acceso de prueba de un mes (29/11/2026, encargo de Pablo): textos, llamadas al servidor y las piezas que se ven DENTRO de la app
// (la tira «Versión de prueba · te quedan N días», «Dar mi opinión» y «Mis datos»). Lo usan tres partes con el mismo código:
// scripts/acceso-cifrar.mjs (Node, pinta la pantalla de entrada con TEXTOS), acceso.js (la cáscara pública del navegador) y las pruebas.
// Solo existe en la copia publicada si acceso/prueba.json dice `activa: true` (ver docs/ACCESO-PRUEBA.md). Sin import ni export:
// en el navegador es un script normal y en Node se carga con import() y deja globalThis.AccesoPrueba.
// El servidor es el Supabase de siempre (docs/supabase/015-prueba-un-mes.sql): solo se llama a cinco funciones con la clave pública.
(function (g) {
  'use strict';
  const CLAVE = 'app-dietas-prueba';          // { token, llave, desde, hasta, opiniones: ['dia7', …] } mientras la prueba está viva
  const CLAVE_FIN = 'app-dietas-prueba-fin';  // { token, motivo, hasta, opiniones } cuando terminó o la quitaron (para la pantalla de fin)
  const CLAVE_PERDIDO = 'app-dietas-prueba-perdido'; // { desde, hasta, opiniones } cuando el servidor ya no reconoce el token de este móvil (no es el fin: se vuelve a entrar con correo y móvil)
  const CLAVE_ACCESO = 'app-dietas-acceso';   // la llave que abre la app (la misma que escribe quien tiene un código)
  const CONTACTO = 'nutriciondeportiva7777@gmail.com';
  const VERSION_TEXTO = '2026-12-16-1';        // sube si cambia el texto de «Cómo trato tus datos»; se guarda con cada alta

  // Los textos que ve la persona. Para que los apruebe Pablo están copiados literalmente en docs/ACCESO-PRUEBA.md
  // (tests/prueba-un-mes.test.ts lo exige). {contacto} se sustituye por el correo de Pablo.
  const TEXTOS = {
    ante: 'Versión de prueba',
    titulo: 'Un mes gratis, con todo',
    texto: 'Esto es una versión de prueba: puede fallar y irá cambiando. Úsala un mes con todas sus funciones y, a cambio, cuéntame qué mejorarías.',
    etiquetaNombre: 'Tu nombre',
    etiquetaCorreo: 'Tu correo',
    etiquetaMovil: 'Tu móvil',
    casilla: 'Tengo 18 años o más y acepto que se guarden mi nombre, correo y móvil para gestionar la prueba.',
    datosTitulo: 'Cómo trato tus datos',
    datos: [
      'Responsable: Pablo Aragón Chaves, Técnico superior en Dietética y Nutrición Deportiva ({contacto}).',
      'Para qué: solo para darte y gestionar tu mes de prueba, saber cuánta gente la usa y pedirte tu opinión.',
      'Dónde: en un servidor de Supabase en Frankfurt (Unión Europea), que trabaja para mí como encargado del tratamiento. No se ceden a nadie ni se usan para publicidad.',
      'Cuánto tiempo: hasta 12 meses después de la fecha de fin de tu mes. Entonces se borran tu nombre, tu correo, tu móvil, tus opiniones y la última vez que abriste la app. Solo quedan las fechas de la prueba y una huella (un código hecho con tu correo y tu móvil), para que no se pueda repetir el mes. Para frenar abusos se guarda unos 2 días una huella de la conexión desde la que te apuntas.',
      'Tus derechos: acceder, corregir, borrar, limitar u oponerte escribiendo a {contacto}, o desde la app con «Mis datos». Si crees que no los trato bien, puedes reclamar ante la AEPD (www.aepd.es).',
      'Tu salud: la prueba solo guarda tu nombre, correo y móvil, tus opiniones y la última vez que abres la app. Lo que escribas en la app (peso, entrenos, alergias…) se queda en tu móvil.',
    ],
    boton: 'Empezar mi mes',
    botonEmpezando: 'Empezando…',
    plazasUna: 'Queda 1 plaza',
    plazasVarias: 'Quedan {n} plazas',
    tengoCodigo: 'Ya tengo un código',
    // #551: en la app del icono de un iPhone, que guarda sus datos aparte de Safari. Quien ya se apuntó entra con sus mismos datos.
    iconoTitulo: '¿Ya te apuntaste en Safari?',
    iconoTexto: 'Escribe el mismo nombre, correo y móvil y sigues con tu mes; no empieza otro. Para traer también tu plan: en Safari, en Perfil › Instálala, pulsa «Copiar mis datos para el icono» y después, aquí:',
    pegarBoton: 'Pegar mis datos',
    pegarEtiqueta: 'Pega aquí lo que copiaste en Safari',
    pegarVacio: 'Mantén pulsado este cuadro, elige «Pegar» y vuelve a pulsar el botón.',
    pegarMal: 'Eso no son tus datos de la app. Cópialos otra vez en Safari y pégalos aquí.',
    volverPrueba: 'Probar un mes gratis',
    errores: {
      nombre: 'Escribe tu nombre.',
      correo: 'Revisa el correo.',
      movil: 'Revisa el móvil: 9 cifras, por ejemplo 612 345 678.',
      acepto: 'Marca la casilla para poder empezar.',
      repetido: 'Ese correo o ese móvil ya tiene una prueba: entra con los mismos datos que pusiste.',
      frenado: 'Demasiados intentos. Prueba de nuevo dentro de un rato.',
      'sin-servidor': 'Ahora no podemos darte de alta, prueba en un rato. Si sigue igual, escríbeme a {contacto}.',
      'sin-red': 'No hay conexión. Conéctate a internet para empezar tu mes.',
      'sin-abrir': 'Tu acceso está listo, pero la app no se ha podido abrir. Recarga la página para volver a intentarlo.',
      // 051, la puerta con código al correo (apagada hasta que Pablo ponga la cuenta de correo; textos propuestos, los lee Pablo):
      'codigo-mal': 'Ese código no vale o ha caducado. Mira el último correo que te ha llegado o pide otro.',
      'codigo-espera': 'Acabamos de mandarte uno. Espera un minuto antes de pedir otro.',
      'codigo-envio': 'No hemos podido mandarte el código. Revisa el correo o prueba en un rato.',
    },
    correoTitulo: 'Mira tu correo',
    correoTexto: 'Te hemos mandado un código de 6 cifras a {correo}. Escríbelo aquí para empezar tu mes. Si no lo ves, mira en «Spam» o «Promociones».',
    etiquetaCodigo: 'Código del correo',
    botonCodigo: 'Empezar mi mes',
    codigoOtro: 'Mandarme otro código',
    codigoEnviado: 'Te hemos mandado otro código.',
    codigoCambiar: 'Cambiar el correo',
    esperaTitulo: 'Ahora mismo no hay plaza',
    espera: 'La prueba está completa o cerrada por ahora. Escríbeme a {contacto} y te aviso cuando haya sitio.',
    finTitulo: 'Tu mes de prueba ha terminado',
    fin: 'Gracias por probarla. Si quieres seguir usándola, escríbeme a {contacto} y lo vemos.',
    finOpinion: 'Contarte qué me ha parecido',
    tira: 'Versión de prueba · te quedan {n} días',
    tiraUno: 'Versión de prueba · último día',
    tiraOpinion: 'Dar mi opinión',
    tiraDia7: '¿Qué tal la primera semana? Cuéntamelo en un minuto',
    tiraDia25: 'Se acaba tu mes: cuéntame qué mejorarías',
    tiraDatos: 'Mis datos',
    opinionTitulo: 'Tu opinión',
    opinionNota: 'Del 1 al 5, ¿qué nota le pones?',
    opinionGusta: '¿Qué es lo que más te gusta?',
    opinionCambiarias: '¿Qué cambiarías?',
    opinionSeguirias: '¿Seguirías usándola?',
    opinionSi: 'Sí',
    opinionQuizas: 'Quizás',
    opinionNo: 'No',
    opinionEnviar: 'Enviar',
    opinionEnviando: 'Enviando…',
    opinionGracias: 'Gracias, de verdad. Lo leo todo.',
    opinionError: 'No se ha podido enviar. Prueba en un rato.',
    pausa: 'Tu mes de prueba ha terminado y tu app está en pausa: puedes ver tu último plan, tus recetas y tu compra. No se ha borrado nada.',
    pausaSinPlan: 'Tu mes de prueba ha terminado y tu app está en pausa. No se ha borrado nada.',
    pausaEscribir: 'Escribirme para seguir',
    pausaCodigo: 'Tengo un código',
    pausaAviso: 'Tu app está en pausa: puedes mirar tu plan, pero no cambiarlo.',
    pausaAvisoSinPlan: 'Tu app está en pausa.',
    doce: 'Un cambio: ahora guardo tu nombre, tu correo y tu móvil hasta 12 meses después de acabar tu prueba (antes, 3). Si prefieres que los borre, está en «Mis datos».',
    doceVale: 'Vale',
    apartada: 'En este móvil hay datos de salud guardados de antes. ¿Son tuyos?',
    apartadaSi: 'Sí, recuperarlos',
    apartadaNo: 'No, borrarlos',
    cerrar: 'Cerrar',
    datosPropiosTitulo: 'Mis datos',
    datosPropios: 'Guardo tu nombre, correo y móvil, tus opiniones y la última vez que abres la app, para gestionar tu prueba, hasta 12 meses después de la fecha de fin de tu mes. Lo que escribes en la app se queda en tu móvil. Si quieres que los borre ya, pulsa el botón: la prueba termina y no se puede pedir otra (queda solo la huella que lo impide).',
    borrar: 'Borrar mis datos',
    borrarSeguro: 'Sí, borrar y terminar la prueba',
    borrarError: 'No se ha podido borrar. Prueba en un rato o escríbeme a {contacto}.',
    borrarOtroMovil: 'Por seguridad, tus datos solo se borran desde el móvil con el que te apuntaste. Si ya no lo tienes, escríbeme a {contacto} y te los borro yo.',
  };
  const con = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => (v && v[k] !== undefined ? v[k] : k === 'contacto' ? CONTACTO : `{${k}}`));

  // ---------- Lo guardado en el móvil ----------
  const almacen = () => { try { return g.localStorage; } catch { return null; } };
  const leerJson = (k) => { try { const a = almacen(); const v = a && JSON.parse(a.getItem(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  const escribirJson = (k, v) => { try { almacen().setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
  const borrar = (k) => { try { almacen().removeItem(k); } catch { /* nada */ } };
  const leer = () => { const p = leerJson(CLAVE); return p && typeof p.token === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.hasta || '') ? p : null; };
  // #377: la salud y las alergias guardadas en el móvil son de la persona de esa prueba. Solo se borran si la persona lo pide («Borrar mis
  // datos») o si entra otra con otro correo u otro móvil. Nunca por acabar la prueba ni porque el servidor haya perdido sus tablas (auditoría
  // del 16/12, G3 y M6). Si no se puede saber si es la misma persona, se apartan: la app no las lee y se le pregunta si son suyas.
  const CLAVE_SALUD = 'app-dietas-salud';
  const CLAVE_APARTADA = 'app-dietas-salud-apartada';
  const borrarSaludLocal = () => borrar(CLAVE_SALUD);
  const apartarSalud = () => {
    try { const a = almacen(); const v = a.getItem(CLAVE_SALUD); if (v === null) return; a.setItem(CLAVE_APARTADA, v); a.removeItem(CLAVE_SALUD); } catch { /* sin almacenamiento */ }
  };
  const haySaludApartada = () => { try { return almacen().getItem(CLAVE_APARTADA) !== null; } catch { return false; } };
  const recuperarSalud = () => {
    try { const a = almacen(); const v = a.getItem(CLAVE_APARTADA); if (v === null) return; a.setItem(CLAVE_SALUD, v); a.removeItem(CLAVE_APARTADA); } catch { /* sin almacenamiento */ }
  };
  const leerPerdido = () => { const p = leerJson(CLAVE_PERDIDO); return p && /^\d{4}-\d{2}-\d{2}$/.test(p.hasta || '') ? p : null; };
  // `quien` es una huella del correo y el móvil con los que se apuntó, hecha en el móvil. Con ella se sabe si vuelve la misma persona
  // (también con otras fechas, si el servidor perdió sus tablas) o entra otra. Sin ella (altas de antes del 16/12) valen el token o las fechas.
  const guardar = (p) => {
    const previa = leer(); const antes = previa || leerPerdido();
    if (antes && p) {
      if (antes.quien && p.quien) { if (antes.quien !== p.quien) borrarSaludLocal(); }
      else if (previa ? previa.token !== p.token : !(antes.desde && antes.desde === p.desde && antes.hasta === p.hasta)) apartarSalud();
    }
    borrar(CLAVE_PERDIDO);
    escribirJson(CLAVE, p);
  };
  const leerFin = () => leerJson(CLAVE_FIN);
  const guardarFin = (f) => escribirJson(CLAVE_FIN, f);
  const olvidar = () => borrar(CLAVE);

  // Fecha de hoy en la hora del móvil (AAAA-MM-DD) y días que quedan hasta `hasta` (incluido ese día): el último día queda 1.
  const hoy = (d) => { const f = d || new Date(); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };
  const aDia = (s) => { const [a, m, d] = String(s).split('-').map(Number); return Date.UTC(a, m - 1, d) / 86400000; };
  const quedan = (hasta, dia) => Math.round(aDia(hasta) - aDia(dia || hoy())) + 1;
  const vigente = (hasta, dia) => quedan(hasta, dia) >= 1;
  // Sin red y pasada la fecha guardada: se abre igual unos días (la fecha puede haberse alargado en el servidor y el móvil aún no lo sabe).
  const GRACIA_DIAS = 7;
  const dentroDeGracia = (hasta, dia) => quedan(hasta, dia) > -GRACIA_DIAS;
  // Qué día de la prueba es hoy (el primero, 1).
  const diaDePrueba = (desde, dia) => Math.round(aDia(dia || hoy()) - aDia(desde)) + 1;
  // La opinión que toca ofrecer: la del día 7 desde el 7, la del 25 desde el 25; nunca dos veces la misma.
  function opinionPendiente(p, dia) {
    const hechas = (p && p.opiniones) || [];
    const n = diaDePrueba(p.desde || p.hasta, dia);
    if (n >= 25 && !hechas.includes('dia25')) return 'dia25';
    if (n >= 7 && !hechas.includes('dia7')) return 'dia7';
    return null;
  }

  // El mes se acabó: la app se queda en pausa (decisión de Pablo del 08/12), con su llave y con todo lo suyo. Devuelve false si este móvil
  // no tiene la llave con la que abrirla.
  function pausar() {
    const p = leer();
    if (!p || !p.llave) return false;
    if (!p.pausa) escribirJson(CLAVE, { ...p, pausa: true });
    return true;
  }
  const enPausa = () => { const p = leer(); return Boolean(p && p.pausa); };

  // Cierra el acceso de este móvil: olvida la llave y deja una marca para enseñar la pantalla de fin (con su token, por si quiere opinar).
  // Lo guardado en el móvil se queda, salvo que la persona haya pedido borrar sus datos (`conSalud`).
  function terminar(motivo, conSalud) {
    const p = leer();
    const previo = leerFin();
    const fin = p ? { token: p.token, motivo, hasta: p.hasta, opiniones: p.opiniones || [] } : (previo || { motivo, opiniones: [] });
    fin.motivo = motivo;
    guardarFin(fin);
    olvidar();
    borrar(CLAVE_PERDIDO);
    if (conSalud) { borrarSaludLocal(); borrar(CLAVE_APARTADA); }
    borrar(CLAVE_ACCESO);
    return fin;
  }

  // El servidor ya no reconoce el token de este móvil («desconocida»: por ejemplo, la persona entró desde muchos móviles). NO es el fin de la
  // prueba: no se borran la salud ni las alergias ni se enseña la pantalla de fin; se olvida solo el token y la llave y se vuelve a pedir
  // el acceso con el correo y el móvil (el alta devuelve la misma prueba, con las mismas fechas, si es la misma persona).
  function perderToken() {
    const p = leer();
    if (p) escribirJson(CLAVE_PERDIDO, { desde: p.desde || null, hasta: p.hasta, opiniones: p.opiniones || [], quien: p.quien || null });
    olvidar();
    borrar(CLAVE_ACCESO);
  }

  // ---------- El servidor ----------
  function falloDe(codigo) { return Object.assign(new Error(codigo), { codigo }); }
  async function llamar(cfg, fn, cuerpo, ms, sesion) {
    if (!cfg || !cfg.url || !cfg.clave) throw falloDe('sin-servidor');
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, ms || 10000);
    try {
      const r = await g.fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.clave, ...(sesion ? { authorization: `Bearer ${sesion}` } : {}) },
        body: JSON.stringify(cuerpo || {}), signal: ctl ? ctl.signal : undefined,
      });
      if (!r.ok) throw falloDe('sin-servidor');
      const j = await r.json();
      if (!j || typeof j !== 'object') throw falloDe('sin-servidor');
      return j;
    } catch (e) {
      if (e && e.codigo) throw e;
      throw falloDe(g.navigator && g.navigator.onLine === false ? 'sin-red' : 'sin-servidor');
    } finally { clearTimeout(t); }
  }
  const plazas = (cfg) => llamar(cfg, 'plazas_prueba', {}, 8000);
  // A quien tiene el mes acabado el servidor le da la llave de pausa (031): la del mes cambia y la vieja acaba dejando de abrir.
  const estado = (cfg, token) => llamar(cfg, 'estado_prueba', { p_token: token }, 8000).then((r) => {
    if (r.estado === 'terminada' && typeof r.llave_pausa === 'string') {
      const p = leer();
      if (p && p.token === token && p.llave !== r.llave_pausa) escribirJson(CLAVE, { ...p, llave: r.llave_pausa, llaveAntes: p.llave });
    }
    return r;
  });
  const empezar = (cfg, d, sesion) => llamar(cfg, 'empezar_prueba', { p_nombre: d.nombre, p_correo: d.correo, p_movil: d.movil, p_acepto: d.acepto === true, p_version: VERSION_TEXTO, p_web: d.trampa || '' }, 12000, sesion);
  // 051: el código al correo es el de entrar de Supabase (el mismo que usan las cuentas). Solo se pide cuando el servidor contesta
  // «codigo» (el interruptor `codigo_correo` encendido); con él apagado nunca se llama a esto.
  async function auth(cfg, ruta, cuerpo) {
    if (!cfg || !cfg.url || !cfg.clave) throw falloDe('sin-servidor');
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, 12000);
    try {
      const r = await g.fetch(`${cfg.url}/auth/v1/${ruta}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.clave }, body: JSON.stringify(cuerpo), signal: ctl ? ctl.signal : undefined });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, j: j && typeof j === 'object' ? j : {} };
    } catch {
      throw falloDe(g.navigator && g.navigator.onLine === false ? 'sin-red' : 'sin-servidor');
    } finally { clearTimeout(t); }
  }
  async function pedirCodigo(cfg, correo) {
    const r = await auth(cfg, 'otp', { email: String(correo || '').trim(), create_user: true });
    if (r.ok) return true;
    throw falloDe(r.status === 429 ? 'codigo-espera' : 'codigo-envio');
  }
  /** Devuelve la sesión (el token de acceso) si el código vale; si no, lanza «codigo-mal». */
  async function comprobarCodigo(cfg, correo, codigo) {
    const limpio = String(codigo || '').replace(/\D/g, '');
    if (limpio.length < 6 || limpio.length > 10) throw falloDe('codigo-mal');
    const r = await auth(cfg, 'verify', { type: 'email', email: String(correo || '').trim(), token: limpio });
    if (r.ok && typeof r.j.access_token === 'string' && r.j.access_token) return r.j.access_token;
    throw falloDe(r.status === 429 ? 'codigo-espera' : 'codigo-mal');
  }
  const opinar = (cfg, token, o) => llamar(cfg, 'opinion_prueba', { p_token: token, p_momento: o.momento || 'libre', p_nota: o.nota, p_gusta: o.gusta || '', p_cambiarias: o.cambiarias || '', p_seguirias: o.seguirias }, 10000);
  const borrarDatos = (cfg, token) => llamar(cfg, 'borrar_prueba', { p_token: token }, 10000);

  // ---------- Piezas de pantalla (sin innerHTML con nada que escriba la persona) ----------
  const doc = () => g.document;
  function el(tag, atributos, ...hijos) {
    const e = doc().createElement(tag);
    for (const [k, v] of Object.entries(atributos || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'texto') e.textContent = v; else if (k === 'clase') e.className = v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const h of hijos) if (h) e.append(h);
    return e;
  }
  let abierto = null; // el diálogo que hay abierto
  function dialogo(titulo, construir) {
    if (abierto) abierto.cerrar();
    const previo = doc().activeElement;
    const velo = el('div', { clase: 'pr-velo', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pr-titulo' });
    const hoja = el('div', { clase: 'pr-hoja' }, el('h2', { id: 'pr-titulo', clase: 'pr-titulo', texto: titulo }));
    velo.append(hoja);
    const cerrar = () => { velo.remove(); doc().removeEventListener('keydown', tecla, true); abierto = null; try { if (previo && previo.focus) previo.focus(); } catch { /* ya no existe */ } };
    const tecla = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(); return; }
      if (ev.key !== 'Tab') return;
      // El foco se queda dentro del diálogo mientras está abierto.
      const dentro = [...velo.querySelectorAll('button, textarea, input')].filter((x) => !x.disabled && !x.hidden);
      if (!dentro.length) return;
      const primero = dentro[0]; const ultimo = dentro[dentro.length - 1];
      if (!velo.contains(doc().activeElement)) { ev.preventDefault(); primero.focus(); }
      else if (ev.shiftKey && doc().activeElement === primero) { ev.preventDefault(); ultimo.focus(); }
      else if (!ev.shiftKey && doc().activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
    };
    velo.addEventListener('click', (ev) => { if (ev.target === velo) cerrar(); });
    doc().addEventListener('keydown', tecla, true);
    construir(hoja, cerrar);
    doc().body.append(velo);
    abierto = { cerrar };
    const primero = hoja.querySelector('button, textarea, input');
    if (primero) primero.focus({ preventScroll: true });
    return { cerrar, hoja };
  }

  // La opinión: 4 preguntas. `datos` = { cfg, token, momento, alTerminar }.
  function abrirOpinion(datos) {
    const T = TEXTOS;
    let nota = 0; let seguirias = '';
    dialogo(T.opinionTitulo, (hoja, cerrar) => {
      const botones = (clase, opciones, alElegir) => {
        const fila = el('div', { clase: `pr-fila ${clase}`, role: 'group' });
        for (const [valor, texto] of opciones) {
          const b = el('button', { type: 'button', clase: 'pr-opcion', 'aria-pressed': 'false', 'data-valor': String(valor), texto });
          b.addEventListener('click', () => { fila.querySelectorAll('.pr-opcion').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); alElegir(valor); revisar(); });
          fila.append(b);
        }
        return fila;
      };
      const gusta = el('textarea', { id: 'pr-gusta', clase: 'pr-area', maxlength: '1000', rows: '2', autocomplete: 'off' });
      const cambiarias = el('textarea', { id: 'pr-cambiarias', clase: 'pr-area', maxlength: '1000', rows: '2', autocomplete: 'off' });
      const enviar = el('button', { type: 'button', clase: 'pr-boton', id: 'pr-enviar', disabled: true, texto: T.opinionEnviar });
      const aviso = el('p', { clase: 'pr-aviso', role: 'alert', hidden: true });
      const revisar = () => { enviar.disabled = !(nota && seguirias); };
      hoja.append(
        el('p', { clase: 'pr-pregunta', texto: T.opinionNota }),
        botones('pr-notas', [1, 2, 3, 4, 5].map((n) => [n, String(n)]), (v) => { nota = v; }),
        el('label', { clase: 'pr-pregunta', for: 'pr-gusta', texto: T.opinionGusta }), gusta,
        el('label', { clase: 'pr-pregunta', for: 'pr-cambiarias', texto: T.opinionCambiarias }), cambiarias,
        el('p', { clase: 'pr-pregunta', texto: T.opinionSeguirias }),
        botones('pr-seguirias', [['si', T.opinionSi], ['quizas', T.opinionQuizas], ['no', T.opinionNo]], (v) => { seguirias = v; }),
        aviso, enviar,
        (() => { const c = el('button', { type: 'button', clase: 'pr-texto', texto: T.cerrar }); c.addEventListener('click', cerrar); return c; })(),
      );
      enviar.addEventListener('click', async () => {
        if (enviar.disabled) return;
        enviar.disabled = true; enviar.textContent = T.opinionEnviando; aviso.hidden = true;
        try {
          const r = await opinar(datos.cfg, datos.token, { momento: datos.momento, nota, seguirias, gusta: gusta.value, cambiarias: cambiarias.value });
          if (r.estado !== 'ok' && r.estado !== 'demasiadas') throw falloDe('opinion');
          if (datos.momento && datos.momento !== 'libre' && datos.alTerminar) datos.alTerminar(datos.momento);
          hoja.replaceChildren(el('h2', { clase: 'pr-titulo', texto: T.opinionGracias }),
            (() => { const c = el('button', { type: 'button', clase: 'pr-boton', texto: T.cerrar }); c.addEventListener('click', cerrar); return c; })());
          hoja.querySelector('button').focus({ preventScroll: true });
        } catch {
          aviso.textContent = con(T.opinionError); aviso.hidden = false;
          enviar.disabled = false; enviar.textContent = T.opinionEnviar; revisar();
        }
      });
    });
  }

  // «Mis datos»: qué se guarda y borrar ya (con confirmación). `datos` = { cfg, token, alBorrar }.
  function abrirMisDatos(datos) {
    const T = TEXTOS;
    dialogo(T.datosPropiosTitulo, (hoja, cerrar) => {
      const aviso = el('p', { clase: 'pr-aviso', role: 'alert', hidden: true });
      const borrarBtn = el('button', { type: 'button', clase: 'pr-boton pr-peligro', id: 'pr-borrar', texto: T.borrar });
      const cerrarBtn = el('button', { type: 'button', clase: 'pr-texto', texto: T.cerrar });
      cerrarBtn.addEventListener('click', cerrar);
      let seguro = false;
      borrarBtn.addEventListener('click', async () => {
        if (!seguro) { seguro = true; borrarBtn.textContent = T.borrarSeguro; return; }
        borrarBtn.disabled = true;
        try {
          const r = await borrarDatos(datos.cfg, datos.token);
          if (r.estado === 'otro_movil') { aviso.textContent = con(T.borrarOtroMovil); aviso.hidden = false; borrarBtn.hidden = true; return; }
          if (r.estado !== 'borrada' && r.estado !== 'desconocida') throw falloDe('borrar');
          if (datos.alBorrar) datos.alBorrar();
        } catch {
          aviso.textContent = con(T.borrarError); aviso.hidden = false; borrarBtn.disabled = false; seguro = false; borrarBtn.textContent = T.borrar;
        }
      });
      hoja.append(el('p', { clase: 'pr-texto-largo', texto: con(T.datosPropios) }), aviso, borrarBtn, cerrarBtn);
    });
  }

  // En pausa la app se ve, pero no se cambia: lo que la app intente guardar o quitar de lo suyo no se escribe, y los botones de cambiar
  // o de hacer un plan nuevo avisan. Se puede tocar lo de «Mis datos en este móvil» (descargar y borrar), la letra, el estilo y las alergias
  // (los avisos de seguridad siguen).
  const ZONAS_LIBRES = ['movil', 'alergias', 'letra', 'estilo'];
  function zonaLibre() {
    const e = doc().getElementById('panel-perfil');
    return Boolean(e && !e.hidden && ZONAS_LIBRES.includes(e.dataset.vista));
  }
  // ¿La app está enseñando un plan? A quien acabó el mes sin llegar a hacerlo no se le habla de «tu plan».
  const hayPlan = () => Boolean(doc().body && doc().body.classList.contains('vista-resultado'));
  let pausaPuesta = false;
  function instalarPausa() {
    const S = g.Storage && g.Storage.prototype;
    if (pausaPuesta || !S) return;
    pausaPuesta = true;
    const libre = (st, k) => st !== almacen() || !/^app-dietas-/.test(k) || /^app-dietas-(prueba|acceso|letra|estilo|sonda)/.test(k) || zonaLibre();
    const poner = S.setItem; const quitar = S.removeItem;
    S.setItem = function (k, v) { if (libre(this, String(k))) poner.call(this, k, v); };
    S.removeItem = function (k) { if (libre(this, String(k))) quitar.call(this, k); };
    let t = null;
    const avisar = () => {
      let a = doc().getElementById('pr-pausa-aviso');
      if (!a) { a = el('div', { id: 'pr-pausa-aviso', clase: 'pr-pausa-aviso', role: 'status', texto: TEXTOS.pausaAviso }); doc().body.append(a); }
      a.textContent = hayPlan() ? TEXTOS.pausaAviso : TEXTOS.pausaAvisoSinPlan;
      a.hidden = false; clearTimeout(t); t = setTimeout(() => { a.hidden = true; }, 4000);
    };
    doc().addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest && ev.target.closest('button, [role="button"]');
      if (!b || zonaLibre() || b.closest('#pr-tira, .pr-velo, #tabs-app')) return;
      const texto = (b.textContent || '').trim();
      if (b.matches('.hoy-accion[data-vista="cambiar"], .fija-elegir, #btn-dias-fuera, #btn-pareja') || /^(cambiar|preparar|rehacer|generar)/i.test(texto)) {
        ev.preventDefault(); ev.stopImmediatePropagation(); avisar();
      }
    }, true);
  }

  function botonTira(id, texto, alPulsar, suave) {
    const b = el('button', { type: 'button', clase: `pr-tira-boton${suave ? ' pr-tira-suave' : ''}`, id, texto });
    b.addEventListener('click', alPulsar);
    return b;
  }
  function tiraPausa(cfg, p) {
    const T = TEXTOS;
    const caja = el('div', { id: 'pr-tira', clase: 'pr-tira pr-tira-pausa', role: 'region', 'aria-label': 'Versión de prueba' });
    const dicho = el('span', { clase: 'pr-tira-texto' });
    const decir = () => { dicho.textContent = hayPlan() ? T.pausa : T.pausaSinPlan; };
    decir();
    if (g.MutationObserver) new g.MutationObserver(decir).observe(doc().body, { attributes: true, attributeFilter: ['class'] });
    caja.append(dicho);
    const acciones = el('span', { clase: 'pr-tira-acciones' },
      el('a', { clase: 'pr-tira-boton pr-tira-destaca', id: 'pr-escribir', href: `mailto:${CONTACTO}`, texto: T.pausaEscribir }),
      (p.opiniones || []).includes('fin') ? null : botonTira('pr-opinar', T.tiraOpinion, () => abrirOpinion({
        cfg, token: p.token, momento: 'fin',
        alTerminar: (m) => { const q = leer(); if (q) { q.opiniones = [...new Set([...(q.opiniones || []), m])]; guardar(q); } tira(cfg); },
      })),
      botonTira('pr-datos', T.tiraDatos, () => abrirMisDatos({ cfg, token: p.token, alBorrar: () => { terminar('quitada', true); g.location.reload(); } }), true),
      botonTira('pr-pausa-codigo', T.pausaCodigo, () => {
        try { g.sessionStorage.setItem('app-dietas-pedir-codigo', '1'); } catch { /* sin almacenamiento */ }
        borrar(CLAVE_ACCESO); g.location.reload();
      }, true));
    caja.append(acciones);
    avisoDoce(caja, p);
    doc().body.insertBefore(caja, doc().body.firstChild);
    return caja;
  }
  // A quien se apuntó con el texto que decía 3 meses (sus altas no llevan `texto`) se le dice una vez que ahora son 12.
  function avisoDoce(caja, p) {
    if (p.texto || p.doce) return;
    const T = TEXTOS;
    const dicho = el('span', { clase: 'pr-tira-pide', id: 'pr-doce', texto: T.doce });
    const acciones = el('span', { clase: 'pr-tira-acciones' });
    acciones.append(botonTira('pr-doce-vale', T.doceVale, () => {
      const q = leer(); if (q) escribirJson(CLAVE, { ...q, doce: true });
      dicho.remove(); acciones.remove();
    }));
    caja.append(dicho, acciones);
  }
  function preguntaApartada(caja) {
    const T = TEXTOS;
    if (!haySaludApartada()) return;
    caja.append(el('span', { clase: 'pr-tira-pide', id: 'pr-apartada', texto: T.apartada }),
      el('span', { clase: 'pr-tira-acciones' },
        botonTira('pr-apartada-si', T.apartadaSi, () => { recuperarSalud(); g.location.reload(); }),
        botonTira('pr-apartada-no', T.apartadaNo, () => { borrar(CLAVE_APARTADA); doc().getElementById('pr-apartada').nextSibling.remove(); doc().getElementById('pr-apartada').remove(); }, true)));
  }

  // La tira fina de dentro de la app: primera cosa del cuerpo, en el flujo (no tapa nada de la app, que tiene cabeceras pegajosas).
  function tira(cfg, dia) {
    const p = leer();
    const T = TEXTOS;
    const previa = doc().getElementById('pr-tira');
    if (previa) previa.remove();
    if (p && p.pausa) return tiraPausa(cfg, p);
    if (!p || !(vigente(p.hasta, dia) || dentroDeGracia(p.hasta, dia))) return null;
    const n = Math.max(1, quedan(p.hasta, dia));
    const pendiente = opinionPendiente(p, dia);
    const caja = el('div', { id: 'pr-tira', clase: 'pr-tira', role: 'region', 'aria-label': 'Versión de prueba' });
    caja.append(el('span', { clase: 'pr-tira-texto', texto: n === 1 ? T.tiraUno : con(T.tira, { n }) }));
    if (pendiente) caja.append(el('span', { clase: 'pr-tira-pide', texto: pendiente === 'dia25' ? T.tiraDia25 : T.tiraDia7 }));
    const op = el('button', { type: 'button', clase: `pr-tira-boton${pendiente ? ' pr-tira-destaca' : ''}`, id: 'pr-opinar', texto: T.tiraOpinion });
    op.addEventListener('click', () => abrirOpinion({
      cfg, token: p.token, momento: pendiente || 'libre',
      alTerminar: (m) => { const q = leer(); if (q) { q.opiniones = [...new Set([...(q.opiniones || []), m])]; guardar(q); } tira(cfg, dia); },
    }));
    const dt = el('button', { type: 'button', clase: 'pr-tira-boton pr-tira-suave', id: 'pr-datos', texto: T.tiraDatos });
    dt.addEventListener('click', () => abrirMisDatos({ cfg, token: p.token, alBorrar: () => { terminar('quitada', true); g.location.reload(); } }));
    const acciones = el('span', { clase: 'pr-tira-acciones' }, op, dt);
    caja.append(acciones);
    avisoDoce(caja, p);
    preguntaApartada(caja);
    doc().body.insertBefore(caja, doc().body.firstChild);
    return caja;
  }

  g.AccesoPrueba = {
    CLAVE, CLAVE_FIN, CLAVE_PERDIDO, CLAVE_ACCESO, GRACIA_DIAS, dentroDeGracia, CONTACTO, VERSION_TEXTO, TEXTOS, con,
    leer, guardar, pausar, enPausa, instalarPausa, haySaludApartada, recuperarSalud, leerFin, guardarFin, leerPerdido, perderToken, olvidar, terminar,
    hoy, quedan, vigente, diaDePrueba, opinionPendiente,
    llamar, plazas, estado, empezar, opinar, borrarDatos, pedirCodigo, comprobarCodigo,
    el, abrirOpinion, abrirMisDatos, tira,
  };
})(globalThis);

globalThis.ACCESO_DATOS = {"formato":1,"version":"f576b354","paginas":{"cuestionario.html":"cuestionario.bin","centro.html":"centro.bin"},"entradas":[{"id":"0c8b9cd506b08050","caduca":null,"iv":"y7M3gCicIPckJh6+","k":"vyJzkFothGE6PzE0CXXDYNtJll8C+3/67DNlWHWdGWDWLjsxiIa4yIcOPscoPeSb"},{"id":"23263dbd6bfc7a57","caduca":null,"iv":"6omFmPbhSXRmjNeK","k":"TLmP8CNIGBO950wXZ2lSuydYjXc3WnXBoJZOnXaw7lJ+GxAucc9j2xtD0f5KndXC"}],"prueba":{"url":"https://jqfvamnpqaahsriidamu.supabase.co","clave":"sb_publishable_UlfEUswhQTf5uOjIV3Csgg_h-jHtJhV","paginas":["cuestionario.html"]}};
// Pantalla de acceso de la demo publicada (28/11/2026). scripts/acceso-cifrar.mjs la publica como acceso.js, detrás de nucleo.js
// y de ACCESO_DATOS (versión, páginas y una entrada por código activo, sin nombres). Va en la cabeza, sin esperar a nada:
//  · con un código guardado en este móvil, abre la app directamente (empieza a bajar el paquete antes de pintar nada);
//  · sin código, o si el guardado ya no vale, enseña la pantalla que pide el código de Pablo.
// La app descifrada se monta en el mismo orden que la página original: el HTML del cuerpo y cada script, uno detrás de otro.
// Lo que la persona tiene guardado en el móvil (perfil, favoritas, lista de la compra…) no se toca: es la misma dirección.
(function () {
  'use strict';
  const N = globalThis.AccesoNucleo;
  const D = globalThis.ACCESO_DATOS;
  const html = document.documentElement;
  const CLAVE = 'app-dietas-acceso';
  const yo = document.currentScript;
  const pagina = (yo && yo.dataset.pagina) || 'cuestionario.html';
  const urlPaquete = `${D.paginas[pagina]}?v=${D.version}`;
  // Acceso de prueba de un mes (scripts/acceso/prueba.js): solo si la publicación lo lleva y esta página lo ofrece.
  const P = globalThis.AccesoPrueba;
  const CFG = P && D.prueba && D.prueba.paginas.includes(pagina) ? D.prueba : null;
  const MENSAJES = {
    'codigo-mal-escrito': 'Revisa el código: son 12 letras y números, tal como te lo pasó nuestro nutricionista.',
    'no-vale': 'Ese código no da acceso. Revísalo o pídele uno nuevo a nuestro nutricionista.',
    'ya-no-vale': 'Tu código ya no da acceso. Pídele uno nuevo a nuestro nutricionista.',
    caducado: 'Tu código ha caducado. Pídele uno nuevo a nuestro nutricionista.',
    'sin-red': 'No hay conexión. Conéctate a internet y vuelve a intentarlo.',
    viejo: 'Tu navegador es demasiado antiguo para abrir la app. Actualízalo y vuelve a intentarlo.',
    otro: 'No se ha podido abrir la app. Recarga la página y vuelve a intentarlo.',
  };

  const soportado = Boolean(globalThis.crypto && crypto.subtle && typeof DecompressionStream === 'function' && typeof TextDecoder === 'function');
  const leer = () => { try { const g = JSON.parse(localStorage.getItem(CLAVE) || 'null'); return g && typeof g.codigo === 'string' ? g : null; } catch { return null; } };
  const guardar = (g) => { try { localStorage.setItem(CLAVE, JSON.stringify(g)); } catch { /* sin almacenamiento: habrá que escribirlo cada vez */ } };
  const olvidar = () => { try { localStorage.removeItem(CLAVE); } catch { /* nada */ } };
  const estado = (e) => { html.dataset.acceso = e; };
  const vista = (v) => { html.dataset.vista = v; }; // con la prueba de un mes: prueba, codigo, espera, fin o correo (el código del correo, 051)
  const vistaActual = () => html.dataset.vista || '';
  const cuandoListo = (f) => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f, { once: true }); else f(); };
  const marca = (n) => { try { performance.mark(n); } catch { /* sin marcas */ } };

  // El paquete cifrado de esta página. Se pide una sola vez por carga y, si hay service worker, queda en su caché de esta versión
  // (la misma que usa sw.js), para que la app abra sin red desde la primera vez.
  let pedido = null;
  function pedirPaquete() {
    if (!pedido) {
      // Con un código ya guardado, la cáscara empezó a bajar el paquete antes de cargar este script (un viaje de red menos).
      const previo = globalThis.__paquetePrevio; globalThis.__paquetePrevio = null;
      pedido = (previo || fetch(urlPaquete)).then(async (r) => {
        if (!r.ok) throw Object.assign(new Error('sin-red'), { codigo: 'sin-red' });
        const copia = r.clone();
        const buf = await r.arrayBuffer();
        try { if ('caches' in globalThis) (await caches.open(`dietas-${D.version}`)).put(urlPaquete, copia).catch(() => {}); } catch { /* sin caché */ }
        return buf;
      }, () => { throw Object.assign(new Error('sin-red'), { codigo: 'sin-red' }); });
      pedido.catch(() => { pedido = null; });
    }
    return pedido;
  }
  const fallo = (codigo) => Object.assign(new Error(codigo), { codigo });

  // `vig`: la pregunta «¿sigue viva mi prueba?» que se hizo en paralelo (solo con prueba de un mes). Si llega antes de montar la app y
  // dice que terminó o la quitaron, no se monta; si llega después, se borra la llave y se recarga para enseñar la pantalla de fin.
  const esFin = (r) => Boolean(r) && (r.estado === 'quitada' || r.estado === 'terminada');
  // «desconocida»: el servidor no reconoce el token de este móvil. No es el fin: no se borra nada de la persona y se vuelve a entrar con el correo y el móvil.
  const esPerdido = (r) => Boolean(r) && r.estado === 'desconocida';
  // Si el mes se acabó, la app se abre en pausa con la llave que ya tiene este móvil. Si la quitaron, o no hay llave con la que abrir, se
  // enseña la pantalla de fin. En ninguno de los dos casos se borra nada de la persona.
  function cerrarPrueba(motivo) {
    if (motivo === 'terminada' && P.pausar()) { abrirEnPausa(); return; }
    P.terminar(motivo); verFin();
  }
  function abrirEnPausa() {
    estado('abriendo');
    olvidar();
    abrir(P.leer().llave).catch((e) => { if (!e || e.codigo !== 'prueba-fin') verFin(); });
  }
  // La huella de con qué correo y qué móvil se apuntó (ver `guardar` en prueba.js). No sale del móvil.
  async function quienEs(d) {
    try {
      const t = `${d.correo.trim().toLowerCase()}|${d.movil.replace(/\D/g, '').slice(-9)}`;
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
      return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { return null; }
  }
  // ¿Se está abriendo con la llave de una prueba en pausa? (con un código de Pablo, no hay pausa)
  let codigoAbierto = null;
  const pausaAqui = () => { const p = P && P.leer && P.leer(); return Boolean(p && p.pausa && p.llave && [p.llave, p.llaveAntes].some((k) => k && N.formatear(k) === codigoAbierto)); };
  async function abrir(codigo, maestraGuardada, vig) {
    if (!N.valido(codigo)) throw fallo('codigo-mal-escrito');
    codigoAbierto = N.formatear(codigo);
    // El paquete está cifrado: empezar a bajarlo ya no revela nada y se solapa con el cálculo de la clave (PBKDF2, medio segundo en un móvil normal).
    pedirPaquete().catch(() => {});
    const m = maestraGuardada ? N.deB64(maestraGuardada) : await N.maestra(codigo);
    const { id, kek } = await N.llaves(m);
    const entrada = D.entradas.find((e) => e.id === id);
    if (!entrada) throw fallo('no-vale');
    if (!N.vigente(entrada.caduca)) throw fallo('caducado');
    let k;
    try { k = await N.desenvolver(entrada, kek); } catch { throw fallo('no-vale'); }
    marca('acceso-llaves');
    const buf = await pedirPaquete();
    marca('acceso-paquete');
    let partes;
    try {
      const claro = await N.descifrarPaquete(k, buf, pagina, D.version);
      marca('acceso-descifrado');
      const texto = await new Response(new Blob([claro]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      marca('acceso-descomprimido');
      partes = JSON.parse(texto).partes;
      marca('acceso-json');
    } catch { throw fallo('otro'); }
    if (vig && esFin(vig.resultado) && !(vig.resultado.estado === 'terminada' && P.pausar())) { P.terminar(vig.resultado.estado); verFin(); throw fallo('prueba-fin'); }
    if (vig && esPerdido(vig.resultado) && !P.enPausa()) { P.perderToken(); entradaPrueba(); throw fallo('prueba-fin'); }
    guardar({ codigo: N.formatear(codigo), m: N.aB64(m) });
    await montar(partes);
    if (vig) vig.promesa.then((r) => {
      if (r && r.estado === 'terminada' && P.leer() && P.leer().llave) { const ya = P.enPausa(); P.pausar(); if (!ya) location.reload(); return; }
      if (esFin(r)) { P.terminar(r.estado); location.reload(); return; }
      if (esPerdido(r)) { if (!P.enPausa()) { P.perderToken(); location.reload(); } return; }
      const p = P.leer();
      if (r && r.estado === 'viva' && p && p.pausa) { P.guardar({ ...p, pausa: undefined, hasta: r.hasta || p.hasta, llave: r.llave || p.llave }); location.reload(); return; }
      if (r && r.estado === 'viva' && p) { P.guardar({ ...p, hasta: r.hasta || p.hasta, llave: r.llave || p.llave }); P.tira(CFG); }
    });
  }
  // La pregunta al servidor, sin esperar: llega mientras se abre la app.
  function vigilar(trial) {
    const v = { resultado: null, promesa: null };
    // Cuando la página ya ha leído su cuerpo (milisegundos): hasta la app pasan más de un segundo de bajada, así que no retrasa nada,
    // y no compite con la carga de la cabeza (en WebKit, una petición a otro sitio lanzada ahí a veces ni sale).
    v.promesa = new Promise((ok) => cuandoListo(() => ok(P.estado(CFG, trial.token).then((r) => { v.resultado = r; return r; }, () => null))));
    return v;
  }
  // Con una prueba viva, si la llave guardada ya no abre (se cambió la llave), el servidor da la nueva.
  async function recuperarLlave(trial) {
    try {
      const r = await P.estado(CFG, trial.token);
      if (r.estado === 'viva' && r.llave) { P.guardar({ ...trial, hasta: r.hasta || trial.hasta, llave: r.llave }); olvidar(); await abrir(r.llave); return true; }
      if (esFin(r)) { cerrarPrueba(r.estado); return true; }
      if (esPerdido(r)) { P.perderToken(); entradaPrueba(); return true; }
    } catch { /* sin red o sin servidor: se enseña lo que toque */ }
    return false;
  }

  // Mismo orden que la página original. Los scripts cifrados corren al insertarlos (uno detrás de otro, como en la página);
  // los públicos (pwa.js) se cargan por su dirección y se espera a que terminen antes de seguir.
  async function montar(partes) {
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    if (CFG && pausaAqui()) P.instalarPausa();
    const cuerpo = document.body;
    for (const p of partes) {
      if (p.html !== undefined) cuerpo.insertAdjacentHTML('beforeend', p.html);
      else if (p.codigo !== undefined) {
        const s = document.createElement('script');
        s.textContent = p.codigo;
        cuerpo.appendChild(s);
        marca(`acceso-script-${(p.codigo.match(/sourceURL=([\w.-]+)\s*$/) || [])[1] || 'en-linea'}`);
      } else if (p.src) {
        await new Promise((listo) => {
          const s = document.createElement('script');
          s.src = p.src; s.async = false; s.onload = listo; s.onerror = listo;
          cuerpo.appendChild(s);
        });
      }
    }
    estado('listo');
    if (CFG && P.leer() && (!P.enPausa() || pausaAqui())) P.tira(CFG);
    const capa = document.getElementById('acceso');
    if (capa) setTimeout(() => capa.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400);
  }

  // ---------- La pantalla ----------
  function pedir(motivo, codigoPrevio) {
    estado('pedir');
    if (CFG) vista('codigo');
    const pintar = () => {
      const form = document.getElementById('acceso-form');
      const campo = document.getElementById('acceso-codigo');
      const error = document.getElementById('acceso-error');
      const boton = document.getElementById('acceso-entrar');
      if (!form || form.dataset.listo) return;
      form.dataset.listo = '1';
      const avisar = (m) => {
        error.textContent = m ? (MENSAJES[m] || MENSAJES.otro) : '';
        error.hidden = !m;
        if (m) campo.setAttribute('aria-invalid', 'true'); else campo.removeAttribute('aria-invalid');
      };
      if (codigoPrevio) campo.value = N.formatear(codigoPrevio);
      avisar(motivo);
      if (!soportado) { avisar('viejo'); campo.disabled = true; boton.disabled = true; return; }
      campo.addEventListener('input', () => {
        if (campo.selectionStart === campo.value.length) campo.value = N.formatear(campo.value).slice(0, 14);
        if (!error.hidden) avisar(null);
      });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (boton.disabled) return;
        const codigo = campo.value;
        if (!N.valido(codigo)) { avisar('codigo-mal-escrito'); campo.focus(); return; }
        boton.disabled = true; campo.readOnly = true; boton.textContent = 'Comprobando…';
        try {
          await abrir(codigo);
        } catch (e) {
          avisar((e && e.codigo) || 'otro');
          boton.disabled = false; campo.readOnly = false; boton.textContent = 'Entrar';
          campo.focus(); campo.select();
        }
      });
      if (!codigoPrevio && matchMedia('(hover: hover)').matches) campo.focus();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar, { once: true }); else pintar();
  }

  // ---------- La prueba de un mes ----------
  const $ = (id) => document.getElementById(id);
  const texto = (t) => P.con(t);
  function verEspera() { estado('espera'); vista('espera'); }
  function verFin() {
    estado('fin'); vista('fin');
    cuandoListo(() => {
      const f = P.leerFin();
      const b = $('pr-fin-opinion');
      if (b) b.hidden = !(f && f.token && !(f.opiniones || []).includes('fin'));
    });
  }
  // #551: la app del icono de un iPhone guarda sus datos aparte de Safari. Ahí, quien ya se apuntó no debe ver «lista de espera» ni pensar
  // que le piden un código: se le dice que entre con sus mismos datos o que pegue los de Safari (el enlace de «Llevar mis datos», #529).
  const esIcono = () => { try { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; } };
  function pegarDeSafari() {
    const campo = $('pr-pegar-texto'); const err = $('pr-e-pegar');
    const seguir = (t) => {
      t = String(t || '').trim();
      const i = t.indexOf('#mudanza=');
      if (i < 0) { campo.hidden = false; campo.focus(); err.textContent = t ? P.TEXTOS.pegarMal : P.TEXTOS.pegarVacio; err.hidden = false; return; }
      // El portapapeles lleva su salud: se vacía en cuanto lo pegado vale, para que no acabe pegado en otro sitio (directora, 23/12).
      campo.value = '';
      const destino = t.slice(i).replace(/\s+/g, '');
      let ido = false;
      const ir = () => { if (ido) return; ido = true; window.location.hash = destino; window.location.reload(); }; // al volver a cargar, scripts/acceso/mudanza.js pone la llave y la prueba, y la app trae la copia
      try { window.navigator.clipboard.writeText('').then(ir, ir); } catch (e) { /* sin permiso */ }
      setTimeout(ir, 600);
    };
    if (campo.value.trim()) { seguir(campo.value); return; }
    try { window.navigator.clipboard.readText().then(seguir, () => seguir('')); } catch (e) { seguir(''); }
  }
  function verFormulario() {
    estado('prueba'); vista('prueba');
    cuandoListo(() => {
      const form = $('pr-form');
      const icono = esIcono();
      if (icono && $('pr-icono')) $('pr-icono').hidden = false;
      // Cuántas plazas quedan, en segundo plano. Si no hay o está cerrada, directamente la lista de espera (si aún no ha escrito nada).
      // En el icono no: casi siempre es alguien que ya se apuntó en Safari, y con sus mismos datos entra aunque no queden plazas.
      P.plazas(CFG).then((r) => {
        if (!form.dataset.tocado && !icono && (!r.abierta || r.quedan <= 0)) { verEspera(); return; }
        const e = $('pr-plazas');
        if (r.abierta && r.quedan > 0) { e.textContent = r.quedan === 1 ? P.TEXTOS.plazasUna : P.con(P.TEXTOS.plazasVarias, { n: r.quedan }); e.hidden = false; }
      }, () => { /* sin servidor: se dirá al pulsar el botón */ });
    });
  }
  // Pantalla de entrada cuando no hay llave guardada: una prueba que se puede recuperar, el fin, o el formulario.
  async function entradaPrueba() {
    const trial = P.leer();
    if (trial) {
      estado('abriendo');
      try {
        const r = await P.estado(CFG, trial.token).catch((e) => { if (trial.pausa) return null; throw e; });
        if (trial.pausa && (!r || (r.estado !== 'viva' && r.estado !== 'quitada'))) { abrirEnPausa(); return; }
        if (r.estado === 'viva' && r.llave) { P.guardar({ ...trial, pausa: undefined, hasta: r.hasta || trial.hasta, llave: r.llave }); await abrir(r.llave); return; }
        if (esFin(r)) { cerrarPrueba(r.estado); return; }
        if (esPerdido(r)) P.perderToken(); // sigue al formulario, sin pantalla de fin
      } catch (e) {
        // Sin poder preguntar: si la fecha del móvil dice que sigue viva y hay llave, se abre con ella.
        if (trial.llave && P.vigente(trial.hasta)) { try { await abrir(trial.llave); return; } catch { /* a la pantalla */ } }
      }
    }
    if (P.leerFin()) { verFin(); return; }
    verFormulario();
  }
  let preparado = false;
  function preparar() {
    if (preparado) return;
    preparado = true;
    cuandoListo(() => {
      const form = $('pr-form');
      if (!form) return;
      const campos = { nombre: $('pr-nombre'), correo: $('pr-correo'), movil: $('pr-movil'), acepto: $('pr-acepto') };
      const general = $('pr-error');
      const boton = $('pr-empezar');
      const marcar = (campo, mensaje) => {
        const e = $(`pr-e-${campo}`); const c = campos[campo];
        e.textContent = mensaje || ''; e.hidden = !mensaje;
        if (mensaje) c.setAttribute('aria-invalid', 'true'); else c.removeAttribute('aria-invalid');
      };
      const limpiar = () => { Object.keys(campos).forEach((k) => marcar(k, '')); general.hidden = true; general.textContent = ''; };
      const avisar = (clave) => { general.textContent = texto(P.TEXTOS.errores[clave] || P.TEXTOS.errores['sin-servidor']); general.hidden = false; };
      form.addEventListener('focusin', () => { form.dataset.tocado = '1'; pedirPaquete().catch(() => {}); }, { once: true });
      form.addEventListener('input', (ev) => { if (ev.target && ev.target.id && campos[ev.target.id.slice(3)]) marcar(ev.target.id.slice(3), ''); general.hidden = true; });
      form.addEventListener('change', (ev) => { if (ev.target === campos.acepto) marcar('acepto', ''); });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (boton.disabled) return;
        limpiar();
        const d = { nombre: campos.nombre.value.trim(), correo: campos.correo.value.trim(), movil: campos.movil.value.trim(), acepto: campos.acepto.checked, trampa: $('pr-trampa').value };
        const E = P.TEXTOS.errores;
        let primero = null;
        const falla = (c) => { marcar(c, E[c]); primero = primero || campos[c]; };
        if (d.nombre.length < 2) falla('nombre');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(d.correo)) falla('correo');
        if (d.movil.replace(/\D/g, '').length < 9) falla('movil');
        if (!d.acepto) falla('acepto');
        if (primero) { primero.focus(); return; }
        boton.disabled = true; boton.textContent = P.TEXTOS.botonEmpezando;
        pedirPaquete().catch(() => {}); // cifrado: bajarlo ya no revela nada y se solapa con la respuesta del servidor
        const reabrir = () => { boton.disabled = false; boton.textContent = P.TEXTOS.boton; };
        try {
          await tratar(await P.empezar(CFG, d), d);
        } catch (e) {
          reabrir();
          avisar(e && e.codigo === 'sin-red' ? 'sin-red' : 'sin-servidor');
        }
      });
      // Lo que contesta el servidor al pedir la prueba (con el código del correo o sin él).
      async function tratar(r, d) {
        const reabrir = () => { boton.disabled = false; boton.textContent = P.TEXTOS.boton; };
        const E = P.TEXTOS.errores;
        if (r.estado === 'ok') {
          P.guardar({ token: r.token, llave: r.llave, desde: r.desde, hasta: r.hasta, opiniones: (P.leer() || P.leerPerdido() || {}).opiniones || [], quien: await quienEs(d), texto: P.VERSION_TEXTO });
          try { await abrir(r.llave); } catch { verFormulario(); avisar('sin-abrir'); reabrir(); }
          return;
        }
        reabrir();
        if (r.estado === 'codigo') { await verCorreo(d); return; }
        if (vistaActual() !== 'prueba') verFormulario();
        if (r.estado === 'datos') { if (campos[r.campo]) { marcar(r.campo, E[r.campo] || E.correo); campos[r.campo].focus(); } else avisar('sin-servidor'); return; }
        if (r.estado === 'repetido') { avisar('repetido'); return; }
        if (r.estado === 'terminada') { P.terminar('terminada'); verFin(); return; }
        if (r.estado === 'lista_espera') { verEspera(); return; }
        if (r.estado === 'frenado') { avisar('frenado'); return; }
        avisar('sin-servidor');
      }
      // 051: la puerta con código al correo. Solo se llega aquí si el servidor tiene el interruptor encendido.
      let pendiente = null; // los datos del formulario mientras se espera el código
      const fCodigo = $('pr-form-codigo'); const cCodigo = $('pr-codigo'); const bCodigo = $('pr-codigo-ok');
      const errCodigo = (clave) => { const e = $('pr-codigo-error'); e.textContent = clave ? texto(P.TEXTOS.errores[clave] || P.TEXTOS.errores['sin-servidor']) : ''; e.hidden = !clave; if (clave) cCodigo.setAttribute('aria-invalid', 'true'); else cCodigo.removeAttribute('aria-invalid'); };
      const nota = (t) => { const n = $('pr-codigo-nota'); n.textContent = t || ''; n.hidden = !t; };
      async function verCorreo(d) {
        pendiente = d;
        errCodigo(''); nota(''); cCodigo.value = '';
        $('pr-correo-texto').textContent = P.con(P.TEXTOS.correoTexto, { correo: d.correo });
        estado('prueba'); vista('correo');
        try { await P.pedirCodigo(CFG, d.correo); } catch (e) { errCodigo((e && e.codigo) || 'codigo-envio'); }
        cCodigo.focus();
      }
      fCodigo.addEventListener('input', () => errCodigo(''));
      fCodigo.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (bCodigo.disabled || !pendiente) return;
        errCodigo(''); nota('');
        bCodigo.disabled = true; bCodigo.textContent = P.TEXTOS.botonEmpezando;
        const volver = () => { bCodigo.disabled = false; bCodigo.textContent = P.TEXTOS.botonCodigo; };
        try {
          const sesion = await P.comprobarCodigo(CFG, pendiente.correo, cCodigo.value);
          const r = await P.empezar(CFG, pendiente, sesion);
          volver();
          if (r.estado === 'codigo') { errCodigo('codigo-mal'); cCodigo.focus(); return; }
          await tratar(r, pendiente);
        } catch (e) {
          volver();
          const c = e && e.codigo;
          errCodigo(c === 'codigo-mal' || c === 'codigo-espera' || c === 'sin-red' ? c : 'sin-servidor');
          cCodigo.focus(); cCodigo.select();
        }
      });
      $('pr-codigo-otro').addEventListener('click', async () => {
        if (!pendiente) return;
        errCodigo(''); nota('');
        try { await P.pedirCodigo(CFG, pendiente.correo); nota(P.TEXTOS.codigoEnviado); } catch (e) { errCodigo((e && e.codigo) || 'codigo-envio'); }
      });
      $('pr-codigo-cambiar').addEventListener('click', () => { pendiente = null; verFormulario(); campos.correo.focus(); campos.correo.select(); });
      const aCodigo = () => pedir(null);
      $('pr-tengo-codigo').addEventListener('click', aCodigo);
      if ($('pr-pegar')) $('pr-pegar').addEventListener('click', pegarDeSafari);
      $('pr-espera-codigo').addEventListener('click', aCodigo);
      $('pr-fin-codigo').addEventListener('click', aCodigo);
      $('pr-volver-prueba').addEventListener('click', () => { if (P.leerFin()) verFin(); else verFormulario(); });
      $('pr-fin-opinion').addEventListener('click', () => {
        const f = P.leerFin();
        if (!f || !f.token) return;
        P.abrirOpinion({ cfg: CFG, token: f.token, momento: 'fin', alTerminar: () => { f.opiniones = [...new Set([...(f.opiniones || []), 'fin'])]; P.guardarFin(f); verFin(); } });
      });
    });
  }

  if (!soportado) { if (CFG) { preparar(); } pedir('viejo'); return; }
  if (CFG) preparar();
  let quiereCodigo = false;
  try { quiereCodigo = sessionStorage.getItem('app-dietas-pedir-codigo') === '1'; sessionStorage.removeItem('app-dietas-pedir-codigo'); } catch { /* sin almacenamiento */ }
  if (quiereCodigo) { pedir(null); return; }
  const guardado = leer();
  if (!guardado) { if (CFG) entradaPrueba(); else pedir(null); return; }
  estado('abriendo');
  pedirPaquete().catch(() => {});
  const trial0 = CFG ? P.leer() : null;
  function lanzar(trial) {
    const vig = trial ? vigilar(trial) : null;
    abrir(guardado.codigo, guardado.m, vig).catch(async (e) => {
      const c = (e && e.codigo) || 'otro';
      if (c === 'prueba-fin') return;
      if (trial && (c === 'no-vale' || c === 'caducado') && await recuperarLlave(trial)) return;
      if (c === 'no-vale' || c === 'caducado') { olvidar(); pedir(c === 'no-vale' ? 'ya-no-vale' : c); return; }
      pedir(c, guardado.codigo);
    });
  }
  if (trial0 && !trial0.pausa && !P.vigente(trial0.hasta)) {
    // La fecha guardada en el móvil dice que acabó, pero el servidor puede haberla alargado (las pruebas se renuevan mes a mes mientras la
    // app se termina de pulir): antes de darla por terminada (y dejarla en pausa) se le pregunta. Si el servidor dice que sigue
    // viva, se recoge la fecha nueva y se abre. Sin red, se abre hasta 7 días después de la fecha guardada; pasado ese plazo, termina.
    P.estado(CFG, trial0.token).then((r) => {
      if (r && r.estado === 'viva') { P.guardar({ ...trial0, hasta: r.hasta || trial0.hasta, llave: r.llave || trial0.llave }); lanzar(P.leer()); return; }
      if (esPerdido(r)) { P.perderToken(); entradaPrueba(); return; }
      if (esFin(r)) { cerrarPrueba(r.estado); return; }
      cerrarPrueba('terminada');
    }, () => { if (P.dentroDeGracia(trial0.hasta)) lanzar(trial0); else cerrarPrueba('terminada'); });
    return;
  }
  lanzar(trial0);
})();
