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
  const CLAVE_ACCESO = 'app-dietas-acceso';   // la llave que abre la app (la misma que escribe quien tiene un código)
  const CONTACTO = 'nutriciondeportiva7777@gmail.com';
  const VERSION_TEXTO = '2026-11-29-1';        // sube si cambia el texto de «Cómo trato tus datos»; se guarda con cada alta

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
      'Cuánto tiempo: hasta 3 meses después de la fecha de fin de tu mes. Entonces se borran tu nombre, tu correo, tu móvil, tus opiniones y la última vez que abriste la app. Solo quedan las fechas de la prueba y una huella (un código hecho con tu correo y tu móvil), para que no se pueda repetir el mes. Para frenar abusos se guarda unos 2 días una huella de la conexión desde la que te apuntas.',
      'Tus derechos: acceder, corregir, borrar, limitar u oponerte escribiendo a {contacto}, o desde la app con «Mis datos». Si crees que no los trato bien, puedes reclamar ante la AEPD (www.aepd.es).',
      'Tu salud: la prueba solo guarda tu nombre, correo y móvil, tus opiniones y la última vez que abres la app. Lo que escribas en la app (peso, entrenos, alergias…) se queda en tu móvil.',
    ],
    boton: 'Empezar mi mes',
    botonEmpezando: 'Empezando…',
    plazasUna: 'Queda 1 plaza',
    plazasVarias: 'Quedan {n} plazas',
    tengoCodigo: 'Ya tengo un código',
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
    },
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
    cerrar: 'Cerrar',
    datosPropiosTitulo: 'Mis datos',
    datosPropios: 'Guardo tu nombre, correo y móvil, tus opiniones y la última vez que abres la app, para gestionar tu prueba, hasta 3 meses después de la fecha de fin de tu mes. Lo que escribes en la app se queda en tu móvil. Si quieres que los borre ya, pulsa el botón: la prueba termina y no se puede pedir otra (queda solo la huella que lo impide).',
    borrar: 'Borrar mis datos',
    borrarSeguro: 'Sí, borrar y terminar la prueba',
    borrarError: 'No se ha podido borrar. Prueba en un rato o escríbeme a {contacto}.',
  };
  const con = (t, v) => String(t).replace(/\{(\w+)\}/g, (_, k) => (v && v[k] !== undefined ? v[k] : k === 'contacto' ? CONTACTO : `{${k}}`));

  // ---------- Lo guardado en el móvil ----------
  const almacen = () => { try { return g.localStorage; } catch { return null; } };
  const leerJson = (k) => { try { const a = almacen(); const v = a && JSON.parse(a.getItem(k) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  const escribirJson = (k, v) => { try { almacen().setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
  const borrar = (k) => { try { almacen().removeItem(k); } catch { /* nada */ } };
  const leer = () => { const p = leerJson(CLAVE); return p && typeof p.token === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.hasta || '') ? p : null; };
  // #377: la salud y las alergias guardadas en el móvil son de la persona de esa prueba: al terminar, al borrar o si entra otra, se borran.
  const borrarSaludLocal = () => borrar('app-dietas-salud');
  const guardar = (p) => { const previa = leer(); if (previa && p && previa.token !== p.token) borrarSaludLocal(); escribirJson(CLAVE, p); };
  const leerFin = () => leerJson(CLAVE_FIN);
  const guardarFin = (f) => escribirJson(CLAVE_FIN, f);
  const olvidar = () => borrar(CLAVE);

  // Fecha de hoy en la hora del móvil (AAAA-MM-DD) y días que quedan hasta `hasta` (incluido ese día): el último día queda 1.
  const hoy = (d) => { const f = d || new Date(); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };
  const aDia = (s) => { const [a, m, d] = String(s).split('-').map(Number); return Date.UTC(a, m - 1, d) / 86400000; };
  const quedan = (hasta, dia) => Math.round(aDia(hasta) - aDia(dia || hoy())) + 1;
  const vigente = (hasta, dia) => quedan(hasta, dia) >= 1;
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

  // Termina la prueba en este móvil: olvida la llave y deja una marca para enseñar la pantalla de fin (con su token, por si quiere opinar).
  function terminar(motivo) {
    const p = leer();
    const previo = leerFin();
    const fin = p ? { token: p.token, motivo, hasta: p.hasta, opiniones: p.opiniones || [] } : (previo || { motivo, opiniones: [] });
    fin.motivo = motivo;
    guardarFin(fin);
    olvidar();
    borrarSaludLocal();
    borrar(CLAVE_ACCESO);
    return fin;
  }

  // ---------- El servidor ----------
  function falloDe(codigo) { return Object.assign(new Error(codigo), { codigo }); }
  async function llamar(cfg, fn, cuerpo, ms) {
    if (!cfg || !cfg.url || !cfg.clave) throw falloDe('sin-servidor');
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(() => { if (ctl) ctl.abort(); }, ms || 10000);
    try {
      const r = await g.fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
        method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.clave },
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
  const estado = (cfg, token) => llamar(cfg, 'estado_prueba', { p_token: token }, 8000);
  const empezar = (cfg, d) => llamar(cfg, 'empezar_prueba', { p_nombre: d.nombre, p_correo: d.correo, p_movil: d.movil, p_acepto: d.acepto === true, p_version: VERSION_TEXTO, p_web: d.trampa || '' }, 12000);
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
          if (r.estado !== 'borrada' && r.estado !== 'desconocida') throw falloDe('borrar');
          if (datos.alBorrar) datos.alBorrar();
        } catch {
          aviso.textContent = con(T.borrarError); aviso.hidden = false; borrarBtn.disabled = false; seguro = false; borrarBtn.textContent = T.borrar;
        }
      });
      hoja.append(el('p', { clase: 'pr-texto-largo', texto: con(T.datosPropios) }), aviso, borrarBtn, cerrarBtn);
    });
  }

  // La tira fina de dentro de la app: primera cosa del cuerpo, en el flujo (no tapa nada de la app, que tiene cabeceras pegajosas).
  function tira(cfg, dia) {
    const p = leer();
    const T = TEXTOS;
    const previa = doc().getElementById('pr-tira');
    if (previa) previa.remove();
    if (!p || !vigente(p.hasta, dia)) return null;
    const n = quedan(p.hasta, dia);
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
    dt.addEventListener('click', () => abrirMisDatos({ cfg, token: p.token, alBorrar: () => { terminar('quitada'); g.location.reload(); } }));
    const acciones = el('span', { clase: 'pr-tira-acciones' }, op, dt);
    caja.append(acciones);
    doc().body.insertBefore(caja, doc().body.firstChild);
    return caja;
  }

  g.AccesoPrueba = {
    CLAVE, CLAVE_FIN, CLAVE_ACCESO, CONTACTO, VERSION_TEXTO, TEXTOS, con,
    leer, guardar, leerFin, guardarFin, olvidar, terminar,
    hoy, quedan, vigente, diaDePrueba, opinionPendiente,
    llamar, plazas, estado, empezar, opinar, borrarDatos,
    el, abrirOpinion, abrirMisDatos, tira,
  };
})(globalThis);

globalThis.ACCESO_DATOS = {"formato":1,"version":"a6fe397","paginas":{"cuestionario.html":"cuestionario.bin","centro.html":"centro.bin"},"entradas":[{"id":"0c8b9cd506b08050","caduca":null,"iv":"W6AqrDfubr37nxsi","k":"Ai6VWHXYHdG5aNqIVjClJRA4dX6htbde8BAovEACnbMbxhRbqYj/hFSnhfSZml+z"},{"id":"23263dbd6bfc7a57","caduca":null,"iv":"TMD+U2VsQ3yQy/Zn","k":"tcs8JpS+VRKBb2nTYtNz5JUAyEhqKxDwRtahWHievISgbS3fholhRyFQ9haV3X77"}],"prueba":{"url":"https://jqfvamnpqaahsriidamu.supabase.co","clave":"sb_publishable_UlfEUswhQTf5uOjIV3Csgg_h-jHtJhV","paginas":["cuestionario.html"]}};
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
    'codigo-mal-escrito': 'Revisa el código: son 12 letras y números, tal como te lo pasó Pablo.',
    'no-vale': 'Ese código no da acceso. Revísalo o pídele uno nuevo a Pablo.',
    'ya-no-vale': 'Tu código ya no da acceso. Pídele uno nuevo a Pablo.',
    caducado: 'Tu código ha caducado. Pídele uno nuevo a Pablo.',
    'sin-red': 'No hay conexión. Conéctate a internet y vuelve a intentarlo.',
    viejo: 'Tu navegador es demasiado antiguo para abrir la app. Actualízalo y vuelve a intentarlo.',
    otro: 'No se ha podido abrir la app. Recarga la página y vuelve a intentarlo.',
  };

  const soportado = Boolean(globalThis.crypto && crypto.subtle && typeof DecompressionStream === 'function' && typeof TextDecoder === 'function');
  const leer = () => { try { const g = JSON.parse(localStorage.getItem(CLAVE) || 'null'); return g && typeof g.codigo === 'string' ? g : null; } catch { return null; } };
  const guardar = (g) => { try { localStorage.setItem(CLAVE, JSON.stringify(g)); } catch { /* sin almacenamiento: habrá que escribirlo cada vez */ } };
  const olvidar = () => { try { localStorage.removeItem(CLAVE); } catch { /* nada */ } };
  const estado = (e) => { html.dataset.acceso = e; };
  const vista = (v) => { html.dataset.vista = v; }; // con la prueba de un mes: prueba, codigo, espera o fin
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
  const esFin = (r) => Boolean(r) && (r.estado === 'quitada' || r.estado === 'terminada' || r.estado === 'desconocida');
  function cerrarPrueba(motivo) { P.terminar(motivo); verFin(); }
  async function abrir(codigo, maestraGuardada, vig) {
    if (!N.valido(codigo)) throw fallo('codigo-mal-escrito');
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
    if (vig && esFin(vig.resultado)) { cerrarPrueba(vig.resultado.estado); throw fallo('prueba-fin'); }
    guardar({ codigo: N.formatear(codigo), m: N.aB64(m) });
    await montar(partes);
    if (vig) vig.promesa.then((r) => {
      if (esFin(r)) { P.terminar(r.estado); location.reload(); return; }
      const p = P.leer();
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
    } catch { /* sin red o sin servidor: se enseña lo que toque */ }
    return false;
  }

  // Mismo orden que la página original. Los scripts cifrados corren al insertarlos (uno detrás de otro, como en la página);
  // los públicos (pwa.js) se cargan por su dirección y se espera a que terminen antes de seguir.
  async function montar(partes) {
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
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
    if (CFG && P.leer()) P.tira(CFG);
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
  function verFormulario() {
    estado('prueba'); vista('prueba');
    cuandoListo(() => {
      const form = $('pr-form');
      // Cuántas plazas quedan, en segundo plano. Si no hay o está cerrada, directamente la lista de espera (si aún no ha escrito nada).
      P.plazas(CFG).then((r) => {
        if (!form.dataset.tocado && (!r.abierta || r.quedan <= 0)) { verEspera(); return; }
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
        const r = await P.estado(CFG, trial.token);
        if (r.estado === 'viva' && r.llave) { P.guardar({ ...trial, hasta: r.hasta || trial.hasta, llave: r.llave }); await abrir(r.llave); return; }
        if (esFin(r)) { cerrarPrueba(r.estado); return; }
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
          const r = await P.empezar(CFG, d);
          if (r.estado === 'ok') {
            P.guardar({ token: r.token, llave: r.llave, desde: r.desde, hasta: r.hasta, opiniones: (P.leer() || {}).opiniones || [] });
            try { await abrir(r.llave); } catch { avisar('sin-abrir'); reabrir(); }
            return;
          }
          reabrir();
          if (r.estado === 'datos') { if (campos[r.campo]) { marcar(r.campo, E[r.campo] || E.correo); campos[r.campo].focus(); } else avisar('sin-servidor'); return; }
          if (r.estado === 'repetido') { avisar('repetido'); return; }
          if (r.estado === 'terminada') { P.terminar('terminada'); verFin(); return; }
          if (r.estado === 'lista_espera') { verEspera(); return; }
          if (r.estado === 'frenado') { avisar('frenado'); return; }
          avisar('sin-servidor');
        } catch (e) {
          reabrir();
          avisar(e && e.codigo === 'sin-red' ? 'sin-red' : 'sin-servidor');
        }
      });
      const aCodigo = () => pedir(null);
      $('pr-tengo-codigo').addEventListener('click', aCodigo);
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
  const guardado = leer();
  if (!guardado) { if (CFG) entradaPrueba(); else pedir(null); return; }
  estado('abriendo');
  pedirPaquete().catch(() => {});
  const trial = CFG ? P.leer() : null;
  let vig = null;
  if (trial) {
    if (!P.vigente(trial.hasta)) { cerrarPrueba('terminada'); return; } // por la fecha del móvil: sin red también termina
    vig = vigilar(trial);
  }
  abrir(guardado.codigo, guardado.m, vig).catch(async (e) => {
    const c = (e && e.codigo) || 'otro';
    if (c === 'prueba-fin') return;
    if (trial && (c === 'no-vale' || c === 'caducado') && await recuperarLlave(trial)) return;
    if (c === 'no-vale' || c === 'caducado') { olvidar(); pedir(c === 'no-vale' ? 'ya-no-vale' : c); return; }
    pedir(c, guardado.codigo);
  });
})();
