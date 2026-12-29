// App instalable (#214): registra el service worker (solo con http/https: desde file:// no) y deja instalar en Android desde Perfil.
// La versión sale de la de los scripts de la propia página (publicar-demo.sh se la pone a cada .js): una versión nueva es un sw.js nuevo.
(function () {
  'use strict';
  // El manifest también solo con http/https: desde file:// Safari lo bloquea (origen null) y la página da error al cargar.
  const enWeb = /^https?:$/.test(location.protocol);
  const meta = document.querySelector('meta[name="app-manifest"]');
  if (enWeb && meta) { const l = document.createElement('link'); l.rel = 'manifest'; l.href = meta.content; document.head.appendChild(l); }
  if ('serviceWorker' in navigator && enWeb) {
    const propio = document.querySelector('script[src*="pwa.js"]');
    const v = propio && /[?&]v=([0-9a-f]+)/.exec(propio.getAttribute('src'));
    const registrar = () => navigator.serviceWorker.register('sw.js' + (v ? '?v=' + v[1] : '')).catch(() => { /* sin service worker la app funciona igual */ });
    if (document.readyState === 'complete') registrar(); else window.addEventListener('load', registrar);
    if (v) vigilarVersion(v[1]);
  }
  // #400 (08/12, la app instalada en iPhone seguía con la versión vieja): una app de la pantalla de inicio casi nunca se «abre» de
  // nuevo; el sistema la deja dormida y al volver enseña la misma página, a veces durante días. Y esa página no puede enterarse sola de
  // que hay versión nueva: su sw.js lleva la versión vieja en la dirección. Por eso, al volver a la app tras un rato fuera, se pregunta
  // a la red qué versión lleva la página publicada y, si es otra, se recarga (la recarga trae la página nueva, que registra su sw.js
  // y borra las cachés viejas). Nunca se recarga con un diálogo abierto o escribiendo en un campo: se deja para la vuelta siguiente.
  // Una misma versión solo se intenta una vez (apuntada en sessionStorage): si la recarga no la trae, no hay bucle.
  function vigilarVersion(miVersion) {
    const prueba = window.__PWA_PRUEBA || {}; // solo las pruebas: tiempos a cero
    const MIN_FUERA = prueba.minFuera ?? 5 * 60 * 1000; // menos de esto no es «volver a la app»
    const MIN_ENTRE = prueba.minEntre ?? 10 * 60 * 1000; // como mucho una pregunta a la red cada tanto
    const CLAVE = 'app-dietas-recarga-version';
    let fueraDesde = 0; let ultima = 0; let enCurso = false;
    const versionPublicada = async () => {
      const pagina = location.pathname.split('/').pop() || 'cuestionario.html';
      // «Accept: text/html» para que el service worker la pida a la red (así trata las páginas) y no conteste con su copia.
      const r = await fetch(pagina, { cache: 'no-store', headers: { Accept: 'text/html' } });
      if (!r.ok) return null;
      const m = /(?:acceso|pwa)\.js\?v=([0-9a-z]+)/i.exec(await r.text());
      return m ? m[1] : null;
    };
    // La versión que el service worker deja lista (sw.js, «poner-al-dia»); undefined si no hay service worker o no prepara esta página
    // (se recarga como siempre); null si no ha podido.
    const prepararNueva = () => new Promise((ok) => {
      const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!sw || typeof MessageChannel !== 'function') { ok(undefined); return; }
      const canal = new MessageChannel();
      const tope = setTimeout(() => ok(null), prueba.esperaSw ?? 90 * 1000);
      canal.port1.onmessage = (e) => { clearTimeout(tope); const d = e.data || {}; ok(d.prepara === false ? undefined : (d.version || null)); };
      sw.postMessage({ tipo: 'poner-al-dia', pagina: location.pathname.split('/').pop() || 'cuestionario.html' }, [canal.port2]);
    });
    const ocupada = () => {
      if (document.querySelector('dialog[open]')) return true;
      if (document.body.classList.contains('calculando')) return true; // #662: un plan a medias (por trozos y en el Worker) no se corta con una recarga; se deja para la vuelta siguiente
      const a = document.activeElement;
      return Boolean(a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable));
    };
    const comprobar = async () => {
      if (enCurso || navigator.onLine === false || Date.now() - ultima < MIN_ENTRE) return;
      enCurso = true; ultima = Date.now();
      try {
        const nueva = await versionPublicada();
        if (!nueva || nueva === miVersion) return;
        if (sessionStorage.getItem(CLAVE) === nueva) return; // ya se intentó con esta
        if (document.visibilityState !== 'visible' || ocupada()) { ultima = 0; return; } // a la próxima vuelta
        // #400 punto 5: con service worker, la versión nueva se baja entera por detrás ANTES de recargar, y la recarga abre al
        // instante (antes, la recarga esperaba a bajarse el paquete: segundos con 4G). Si no ha podido (sin red a medias), a la próxima.
        const lista = await prepararNueva();
        if (lista !== undefined && lista !== nueva) { ultima = 0; return; }
        if (document.visibilityState !== 'visible' || ocupada()) { ultima = 0; return; }
        sessionStorage.setItem(CLAVE, nueva); // si no se puede apuntar, salta al catch y no se recarga
        location.reload();
      } catch { /* sin red o sin almacenamiento: la app sigue como está */ } finally { enCurso = false; }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { fueraDesde = Date.now(); return; }
      if (fueraDesde && Date.now() - fueraDesde >= MIN_FUERA) comprobar();
    });
    window.addEventListener('pageshow', (ev) => { if (ev.persisted) comprobar(); }); // vuelve de la memoria del navegador
  }
  let promptInstalar = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault(); promptInstalar = ev;
    const b = document.getElementById('instalar-boton'); if (b) b.hidden = false;
  });
  const b = document.getElementById('instalar-boton');
  if (b) b.addEventListener('click', async () => {
    if (!promptInstalar) return;
    promptInstalar.prompt();
    try { await promptInstalar.userChoice; } catch { /* cerrado sin elegir */ }
    promptInstalar = null; b.hidden = true;
  });
})();
