// Navegador de dentro de otra aplicación (#400, 08/12/2026: Pablo manda el enlace por WhatsApp). Al tocar un enlace en WhatsApp,
// Instagram, Facebook, TikTok… la página se abre en un navegador pequeño de esa aplicación: no deja instalar la app y lo que se
// guarda puede perderse al cerrarlo. Este aviso lo dice y ofrece abrirla en el navegador de verdad. Va en un fichero aparte y
// público (PUBLICOS en scripts/acceso-cifrar.mjs) porque lo carga también la pantalla de acceso por código, que es lo primero
// que ve quien recibe el enlace; al entrar, la app lo vuelve a cargar y, si el aviso ya no está, lo vuelve a pintar.
// No depende de nada de la página: se pinta solo, arriba del todo. Una prueba puede fingir otro móvil con
// window.__WEBVIEW_PRUEBA = { ua, instalada }.
(function () {
  'use strict';
  // Segunda carga (la pantalla de acceso ya lo trajo y ahora lo trae la app): solo se repinta si el aviso ya no está.
  if (window.__navegadorIncrustado) { window.__navegadorIncrustado.pintar(); return; }
  const APLICACIONES = [
    ['Instagram', /Instagram/i], ['Messenger', /Messenger|Orca-Android/i], ['Facebook', /FBAN|FBAV|FB_IAB|FBIOS/i],
    ['WhatsApp', /WhatsApp/i], ['TikTok', /musical_ly|Bytedance|TikTok/i], ['LinkedIn', /LinkedInApp/i], ['X', /Twitter/i],
    ['Snapchat', /Snapchat/i], ['Line', /\bLine\//i], ['Telegram', /Telegram/i],
  ];
  // Devuelve null (navegador normal, app instalada u ordenador) o { app, sistema }; app es '' si no se sabe cuál.
  function navegadorIncrustado(ua, instalada) {
    const u = String(ua || '');
    const ios = /iPhone|iPad|iPod/i.test(u);
    const android = !ios && /Android/i.test(u);
    if (instalada || (!ios && !android)) return null;
    const hallada = APLICACIONES.find(([, marca]) => marca.test(u));
    // Sin marca de aplicación: en Android, los navegadores incrustados llevan «; wv)»; en iPhone, les falta «Safari/».
    const generico = android ? /;\s*wv\)/.test(u) : (/AppleWebKit/i.test(u) && !/Safari\//i.test(u));
    if (!hallada && !generico) return null;
    return { app: hallada ? hallada[0] : '', sistema: ios ? 'ios' : 'android' };
  }
  // Dirección que saca la página al navegador del móvil. En iPhone, el esquema de Safari; en Android, un «intent» de ver una web.
  function direccionFuera(sistema, href) {
    const u = new URL(href);
    if (!/^https?:$/.test(u.protocol)) return '';
    if (sistema === 'ios') return 'x-safari-' + u.href;
    return 'intent://' + u.host + u.pathname + u.search + u.hash.replace(/#/g, '%23')
      + '#Intent;scheme=' + u.protocol.replace(':', '') + ';action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=' + encodeURIComponent(u.href) + ';end';
  }

  const CLAVE = 'app-dietas-aviso-webview-cerrado'; // sessionStorage: vuelve a salir la próxima vez que se abra el enlace
  const prueba = window.__WEBVIEW_PRUEBA || null;
  const leer = () => { try { return sessionStorage.getItem(CLAVE) === '1'; } catch { return false; } };
  const guardar = () => { try { sessionStorage.setItem(CLAVE, '1'); } catch { /* sin almacén: se cierra solo por esta vez */ } };
  function pintar() {
    if (document.getElementById('aviso-webview') || !document.body) return;
    let instalada = false;
    try { instalada = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch { /* navegador viejo */ }
    if (prueba && 'instalada' in prueba) instalada = Boolean(prueba.instalada);
    const donde = navegadorIncrustado(prueba && prueba.ua ? prueba.ua : navigator.userAgent, instalada);
    if (!donde || leer()) return;
    const fuera = direccionFuera(donde.sistema, location.href);
    const navegador = donde.sistema === 'ios' ? 'Safari' : 'tu navegador';
    const caja = document.createElement('div');
    caja.id = 'aviso-webview';
    caja.setAttribute('role', 'region');
    caja.setAttribute('aria-label', 'Aviso: estás dentro de otra aplicación');
    caja.style.cssText = 'box-sizing:border-box;max-width:44rem;margin:0.6rem auto;padding:0.8rem 1rem;border-radius:12px;border:1px solid var(--nota-borde,#e0c36a);background:var(--nota,#fff6d8);color:var(--texto,#1f2933);font:inherit;line-height:1.4;position:relative;z-index:5';
    const boton = 'box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0.5rem 0.9rem;margin:0.5rem 0.5rem 0 0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;';
    const titulo = document.createElement('p');
    titulo.id = 'aviso-webview-titulo';
    titulo.style.cssText = 'margin:0 0 0.3rem;font-weight:700';
    titulo.textContent = donde.app ? `Estás dentro de ${donde.app}` : 'Estás dentro de otra aplicación';
    const texto = document.createElement('p');
    texto.id = 'aviso-webview-texto';
    texto.style.cssText = 'margin:0';
    texto.textContent = `Aquí no se puede instalar la app y lo que guardes se puede perder al cerrar. Ábrela en ${navegador} y úsala desde allí.`;
    caja.append(titulo, texto);
    if (fuera) {
      const abrir = document.createElement('a');
      abrir.id = 'aviso-webview-abrir';
      abrir.href = fuera;
      abrir.rel = 'noopener';
      abrir.style.cssText = boton + 'background:var(--acento-cta,#1f6f54);color:#fff;border:1px solid transparent';
      abrir.textContent = donde.sistema === 'ios' ? 'Abrir en Safari' : 'Abrir en mi navegador';
      caja.append(abrir);
    }
    const copiar = document.createElement('button');
    copiar.type = 'button';
    copiar.id = 'aviso-webview-copiar';
    copiar.style.cssText = boton + 'background:transparent;color:inherit;border:1px solid currentColor';
    copiar.textContent = 'Copiar el enlace';
    const seguir = document.createElement('button');
    seguir.type = 'button';
    seguir.id = 'aviso-webview-seguir';
    seguir.style.cssText = boton + 'background:transparent;color:inherit;border:1px solid transparent;text-decoration:underline;font-weight:400';
    seguir.textContent = 'Seguir aquí';
    const estado = document.createElement('p');
    estado.id = 'aviso-webview-estado';
    estado.setAttribute('role', 'status');
    estado.style.cssText = 'margin:0.5rem 0 0;font-size:0.92em';
    estado.textContent = fuera
      ? `Si el botón no hace nada: toca los tres puntos (⋯) de arriba o de abajo y elige «Abrir en el navegador», o copia el enlace y pégalo en ${navegador}.`
      : `Toca los tres puntos (⋯) de arriba o de abajo y elige «Abrir en el navegador», o copia el enlace y pégalo en ${navegador}.`;
    caja.append(copiar, seguir, estado);
    const copiado = () => { estado.textContent = `Enlace copiado. Ahora abre ${donde.sistema === 'ios' ? 'Safari' : 'tu navegador'} y pégalo arriba, en la barra de direcciones.`; };
    const aMano = () => { // sin permiso para copiar: se enseña el enlace para copiarlo con el dedo
      let campo = document.getElementById('aviso-webview-enlace');
      if (!campo) {
        campo = document.createElement('input');
        campo.id = 'aviso-webview-enlace'; campo.readOnly = true; campo.value = location.href;
        campo.setAttribute('aria-label', 'Enlace de la app');
        campo.style.cssText = 'box-sizing:border-box;width:100%;min-height:44px;margin-top:0.5rem;padding:0.4rem 0.6rem;font:inherit;border:1px solid currentColor;border-radius:8px;background:#fff;color:#1f2933';
        caja.insertBefore(campo, estado);
      }
      campo.focus(); campo.select();
      let hecho = false;
      try { hecho = document.execCommand('copy'); } catch { hecho = false; }
      if (hecho) copiado(); else estado.textContent = 'Mantén el dedo sobre el enlace, elige «Copiar» y pégalo en ' + navegador + '.';
    };
    copiar.addEventListener('click', () => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') navigator.clipboard.writeText(location.href).then(copiado, aMano);
      else aMano();
    });
    // La pantalla de acceso por código es una capa fija que lo tapa todo: mientras esté, el aviso va fijo arriba, por encima de
    // ella, y la capa baja su contenido lo que mide el aviso. Al entrar (la capa se quita), el aviso vuelve a su sitio en la página.
    const ENFLUJO = { position: 'relative', top: '', left: '', right: '', margin: '0.6rem auto', maxWidth: '44rem', borderRadius: '12px', zIndex: '5' };
    const FIJO = { position: 'fixed', top: '0', left: '0', right: '0', margin: '0', maxWidth: 'none', borderRadius: '0 0 12px 12px', zIndex: '2147483050' };
    let puertaTocada = null;
    const soltarPuerta = () => { if (puertaTocada) { puertaTocada.style.paddingTop = ''; puertaTocada.style.justifyContent = ''; puertaTocada = null; } };
    const colocar = () => {
      if (!caja.isConnected) { soltarPuerta(); return; }
      const puerta = document.getElementById('acceso');
      if (puerta && puerta.isConnected) {
        Object.assign(caja.style, FIJO);
        puertaTocada = puerta;
        puerta.style.justifyContent = 'flex-start';
        puerta.style.paddingTop = (Math.ceil(caja.getBoundingClientRect().height) + 16) + 'px';
      } else { soltarPuerta(); Object.assign(caja.style, ENFLUJO); }
    };
    const vigia = new MutationObserver(colocar);
    seguir.addEventListener('click', () => { guardar(); caja.remove(); vigia.disconnect(); soltarPuerta(); });
    document.body.insertBefore(caja, document.body.firstChild);
    colocar();
    vigia.observe(document.body, { childList: true });
    copiar.addEventListener('click', () => setTimeout(colocar, 50));
    window.addEventListener('resize', colocar);
  }
  window.__navegadorIncrustado = { detectar: navegadorIncrustado, direccionFuera, pintar };
  if (document.body) pintar(); else document.addEventListener('DOMContentLoaded', pintar);
})();
