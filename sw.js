// Service worker de la app instalable (#214). La versión llega en la dirección con la que se registra (sw.js?v=<commit>, la misma que
// publicar-demo.sh pone a los .js): una versión nueva es otro sw.js, se instala, borra las cachés viejas y la siguiente apertura la usa.
//  · La app de las personas (cuestionario.html): si ya la tiene entera guardada (página, scripts y paquete cifrado de esa versión),
//    abre con eso al instante y baja la versión nueva por detrás, entera, para la siguiente apertura (#400 punto 5). Si le falta algo,
//    como antes: primero la red y, si no hay, la caché.
//  · Las demás páginas (centro de control): primero la red; si no hay, la caché.
//  · .js, .css, iconos, manifest: caché con actualización (los que llevan ?v= se sirven de la caché sin más).
//  · Nunca toca lo que no es de esta misma dirección (Supabase, jsdelivr…) ni nada que no sea GET.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `dietas-${VERSION}`;
const PAGINAS = ['cuestionario.html', 'centro.html'];
const BASE = ['manifest.webmanifest', 'centro.webmanifest', 'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/icono-maskable-512.png', 'iconos/apple-touch-icon.png', 'iconos/favicon-32.png', 'iconos/favicon.svg'];
// #400 punto 5 (primera carga y móvil real): tras cada publicación, la app esperaba a bajarse la versión nueva entera (el paquete
// cifrado, ~600 KB) antes de abrir: 3,6 s con 4G y mucho más con poca cobertura (con la red colgada, hasta que el móvil se rindiera).
// Ahora abre con la que tiene y la nueva llega por detrás. Solo en la app de las personas: el centro de Pablo sigue yendo a la red.
const AL_INSTANTE = new Set(['cuestionario.html']);

// Lo que lleva una página: scripts y estilos de esta misma dirección y, en la copia publicada, el paquete cifrado que pide su cáscara
// (`fetch('cuestionario.bin?v=…')`, scripts/acceso-cifrar.mjs).
const recursosDe = (html) => [...new Set([
  ...[...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/fetch\('([^'"#]+\.bin\?v=[^'"]*)'\)/g)].map((m) => m[1]),
])].filter((u) => !/^https?:|^\/\//.test(u));
const esPaquete = (u) => /\.bin(\?|$)/.test(u);
// La versión de una página publicada (la del ?v= de sus scripts). La copia de trabajo (web/ sin publicar) no lleva: null.
const versionDe = (html) => { const m = /(?:acceso|pwa)\.js\?v=([0-9a-z]+)/i.exec(html); return m ? m[1] : null; };
// Cloudflare Pages (docs/venta/dia-de-encender.md) sirve `cuestionario.html` como `/cuestionario` y manda allí con una redirección. Para
// el service worker es la misma página: se guarda siempre con su nombre de fichero, y la copia nunca lleva la marca de «redirigida»
// (una navegación no acepta una respuesta redirigida desde la caché). En GitHub Pages no cambia nada.
const normal = (n) => (PAGINAS.includes(`${n}.html`) ? `${n}.html` : n);
const nombreDe = (url) => normal(new URL(url).pathname.split('/').pop() || 'index.html');
const limpia = async (r) => (r && r.redirected ? new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers }) : r);

self.addEventListener('install', (ev) => {
  ev.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(BASE.map((u) => new Request(u, { cache: 'reload' }))).catch(() => {});
    // Cada página con lo que lleva, con la versión que trae en su dirección: así abre sin red desde la primera vez. La página se guarda
    // la última, cuando ya está lo suyo (si algo falla, al abrir se verá que falta y se irá a la red).
    for (const pagina of PAGINAS) {
      try {
        const r = await limpia(await fetch(pagina, { cache: 'reload' }));
        if (!r.ok) continue;
        const html = await r.clone().text();
        for (const u of recursosDe(html)) {
          // Lo que ya se bajó (por la versión de antes al ponerse al día, o al abrirla) no se vuelve a bajar.
          const ya = /[?&]v=/.test(u) ? await caches.match(u) : undefined;
          if (ya) { await cache.put(u, ya); continue; }
          // El paquete cifrado nunca se baja aquí: quien solo ha visto la pantalla del código no tiene por qué bajárselo.
          if (esPaquete(u)) continue;
          await cache.add(new Request(u, { cache: 'reload' })).catch(() => {});
        }
        await cache.put(pagina, r);
      } catch { /* sin red al instalar: se irán guardando al usarlos */ }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const nombre of await caches.keys()) if (nombre.startsWith('dietas-') && nombre !== CACHE) await caches.delete(nombre);
    await self.clients.claim();
  })());
});

// La página guardada, solo si está entera: publicada (con versión) y con todo lo suyo en la caché. Si no, null y se va a la red.
async function guardadaEntera(pagina) {
  const r = await caches.match(pagina);
  if (!r) return null;
  const html = await r.clone().text();
  if (!versionDe(html)) return null;
  for (const u of recursosDe(html)) if (!(await caches.match(u))) return null;
  return r;
}

// Baja por detrás la versión publicada de la página y, si es otra, todo lo que lleva; solo al final cambia la página guardada, de
// golpe: la siguiente apertura encuentra la versión nueva entera o la de antes entera, nunca media. El paquete cifrado nuevo solo se
// baja si el de la versión guardada estaba (es decir, si en este móvil ya se ha entrado con un código). Devuelve la versión guardada.
const poniendose = new Map();
function ponerAlDia(pagina) {
  if (!poniendose.has(pagina)) {
    poniendose.set(pagina, (async () => {
      try {
        const cache = await caches.open(CACHE);
        const antes = await caches.match(pagina);
        const htmlAntes = antes ? await antes.text() : '';
        const r = await limpia(await fetch(pagina, { cache: 'no-store' }));
        if (!r.ok) return versionDe(htmlAntes);
        const html = await r.clone().text();
        const v = versionDe(html);
        if (!v) return versionDe(htmlAntes);
        if (v === versionDe(htmlAntes)) return v;
        const dentro = (await Promise.all(recursosDe(htmlAntes).filter(esPaquete).map((u) => caches.match(u)))).some(Boolean);
        for (const u of recursosDe(html)) {
          if (await caches.match(u)) continue;
          if (esPaquete(u) && !dentro) continue;
          const x = await fetch(new Request(u, { cache: 'reload' }));
          if (!x.ok) return versionDe(htmlAntes);
          await cache.put(u, x);
        }
        await cache.put(pagina, r);
        return v;
      } catch {
        return null; // sin red o con la red cortada a medias: se queda la de antes, entera
      } finally {
        poniendose.delete(pagina);
      }
    })());
  }
  return poniendose.get(pagina);
}

// pwa.js, al ver que hay versión nueva con la app abierta, pide que se prepare antes de recargar (así la recarga ya no espera a la red).
self.addEventListener('message', (ev) => {
  const d = ev.data || {};
  if (d.tipo !== 'poner-al-dia' || !ev.ports[0]) return;
  d.pagina = normal(String(d.pagina || ''));
  if (!AL_INSTANTE.has(d.pagina)) { ev.ports[0].postMessage({ prepara: false }); return; } // las demás páginas recargan como siempre
  ev.waitUntil(ponerAlDia(d.pagina).then((version) => ev.ports[0].postMessage({ version }), () => ev.ports[0].postMessage({ version: null })));
});

// Primero la red; si no hay, la caché. Las páginas se guardan con su nombre a secas (sin ?ir=hoy ni nada detrás), una sola copia por
// página, y solo si lo suyo ya está guardado: si no, se queda la de antes, que sí abre entera sin red.
async function redPrimero(req, pagina) {
  try {
    const r = await fetch(req);
    if (r.ok) {
      const c = await caches.open(CACHE);
      if (!pagina) c.put(req, r.clone()).catch(() => {});
      else limpia(r.clone()).then((x) => guardarSiEntera(c, pagina, x)).catch(() => {});
    }
    return r;
  } catch {
    return (pagina && (await caches.match(pagina))) || (await caches.match(req, { ignoreSearch: true })) || (await caches.match('cuestionario.html')) || Response.error();
  }
}
async function guardarSiEntera(cache, pagina, r) {
  const html = await r.clone().text();
  if (versionDe(html)) for (const u of recursosDe(html)) if (!(await caches.match(u))) return; // la copia de trabajo (sin versión), siempre
  await cache.put(pagina, r);
}

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;
  const esHtml = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  const pagina = nombreDe(req.url);
  if (req.mode === 'navigate' && AL_INSTANTE.has(pagina)) {
    const guardada = guardadaEntera(pagina).catch(() => null);
    ev.respondWith(guardada.then((r) => r || redPrimero(req, pagina)));
    ev.waitUntil(guardada.then((r) => (r ? ponerAlDia(pagina) : null)));
    return;
  }
  // El manifest (nombre e iconos) también va primero a la red: quien ya tiene la app instalada recibe el nombre y el icono nuevos (#383).
  if (esHtml || url.pathname.endsWith('.webmanifest')) {
    ev.respondWith(redPrimero(req, esHtml ? pagina : null));
    return;
  }
  ev.respondWith((async () => {
    const c = await caches.open(CACHE);
    // Lo versionado puede estar en la caché de otra versión (lo guarda la propia página al bajar su paquete: scripts/acceso/cliente.js).
    const guardado = (await c.match(req)) || (url.searchParams.has('v') ? await caches.match(req) : undefined);
    // Con la versión en la dirección (?v=<commit>) el contenido no cambia nunca: se usa lo guardado sin volver a bajarlo (antes se
    // rebajaba todo en cada apertura, medio megabyte de datos del móvil y de CPU en segundo plano).
    // #396: web/vendor (Tesseract, ~6 MB) no cambia dentro de una versión: tampoco se vuelve a bajar en cada uso.
    if (guardado && (url.searchParams.has('v') || url.pathname.includes('/vendor/'))) return guardado;
    const red = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }).catch(() => undefined);
    return guardado || (await red) || Response.error();
  })());
});

// #400 (Pablo, 09/12): al tocar la notificación de «Se te ha pasado apuntar las comidas en la app», se abre «Hoy» (o se trae al frente la
// app si ya está abierta). La notificación la pide la propia página con la app abierta o en segundo plano; con la app cerrada no llega
// (para eso hace falta el servidor de avisos de docs/AVISOS.md, #454).
self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const destino = new URL((ev.notification.data && ev.notification.data.url) || 'cuestionario.html?ir=hoy', self.registration.scope).href;
  ev.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Primero una ventana de esa misma página (el panel, para la alerta importante; la app, para lo demás); si no, la app abierta.
    const misma = abiertas.find((c) => new URL(c.url).pathname === new URL(destino).pathname && 'focus' in c);
    const app = misma || (/\/centro\.html$/.test(new URL(destino).pathname) ? null : abiertas.find((c) => c.url.startsWith(self.registration.scope) && 'focus' in c));
    if (app) return app.focus();
    return self.clients.openWindow ? self.clients.openWindow(destino) : undefined;
  })());
});

// Recordatorios con la app cerrada (lote 23; Pablo, 29/12: «lo suyo es que suene con la app cerrada tambien»). El servidor
// (docs/supabase/073-avisos-servidor.sql y la función `enviar-avisos`) solo manda el identificador del recordatorio y su hora: el texto lo
// pone aquí el propio móvil, con la copia que guarda la app en IndexedDB (web/avisos-servidor.js; el service worker no puede leer
// localStorage). Si ya no está en la copia (se borró sin conexión), un texto genérico: un aviso sin notificación lo castigan los navegadores.
// Los textos son los de src/motor/avisos-servidor.ts (TEXTOS_AVISOS_SERVIDOR): si cambian allí, aquí también.
const AVISO_TITULO = 'Nutri a Medida';
const AVISO_GENERICO = 'Tienes un recordatorio.';
// La alerta importante del panel (077-alerta-movil.sql; TEXTOS_ALERTA_MOVIL.aviso): siempre la misma frase, sin decir de quién ni de qué.
const AVISO_ALERTA = 'Tienes una alerta importante en tu panel.';
const esAvisoAlerta = (id) => /^alerta(-r[12])?$/.test(id);
function copiaAvisos() {
  return new Promise((ok) => {
    try {
      const pide = indexedDB.open('dietas-avisos', 1);
      pide.onupgradeneeded = () => pide.result.createObjectStore('copia');
      pide.onerror = () => ok(null);
      pide.onsuccess = () => {
        try {
          const lee = pide.result.transaction('copia', 'readonly').objectStore('copia').get('recordatorios');
          lee.onsuccess = () => { ok(lee.result || null); pide.result.close(); };
          lee.onerror = () => { ok(null); pide.result.close(); };
        } catch { ok(null); }
      };
    } catch { ok(null); }
  });
}
self.addEventListener('push', (ev) => {
  let dato = null;
  try { dato = ev.data ? ev.data.json() : null; } catch { dato = null; }
  ev.waitUntil((async () => {
    const id = dato && typeof dato.id === 'string' ? dato.id : '';
    if (esAvisoAlerta(id)) {
      await self.registration.showNotification(AVISO_TITULO, {
        body: AVISO_ALERTA, tag: 'alerta-panel', renotify: true, icon: 'iconos/icono-192.png', badge: 'iconos/favicon-32.png', data: { url: 'centro.html' },
      });
      return;
    }
    const copia = await copiaAvisos();
    const textos = copia && copia.textos && typeof copia.textos === 'object' ? copia.textos : {};
    const cuerpo = (id && Object.prototype.hasOwnProperty.call(textos, id) && typeof textos[id] === 'string' && textos[id]) || AVISO_GENERICO;
    await self.registration.showNotification(AVISO_TITULO, {
      body: cuerpo,
      tag: id ? `recordatorio-${id}` : 'recordatorio',
      icon: 'iconos/icono-192.png',
      badge: 'iconos/favicon-32.png',
      data: { url: 'cuestionario.html?ir=hoy' },
    });
  })());
});
