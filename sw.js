/* Service worker do Portal CMS (07/12/2026) — só notificações.
   Ele NÃO intercepta páginas (não há "fetch" aqui): o site continua carregando como sempre,
   sem cache velho. O aviso chega vazio do worker (Web Push) e o texto é buscado em pegarNotif. */
const WORKER_URL = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = './assistente/?agente=1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => e.waitUntil((async () => {
  let msgs = [];
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const r = await fetch(WORKER_URL, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pegarNotif', endpoint: sub ? sub.endpoint : '' }) });
    msgs = ((await r.json()) || {}).msgs || [];
  } catch (_) {}
  // O navegador exige mostrar alguma coisa a cada aviso: sem texto, vai o genérico.
  if (!msgs.length) msgs = [{ titulo: 'Nexo', texto: 'Você tem novidades no Nexo.', url: NEXO }];
  for (const m of msgs.slice(-3)) {
    await self.registration.showNotification(m.titulo || 'Nexo', {
      body: m.texto || '', icon: './assistente/icones/nexo-192.png', badge: './assistente/icones/nexo-64.png', lang: 'pt-BR',
      tag: m.tag || undefined, renotify: !!m.tag, data: { url: m.url || NEXO },
    });
  }
})()));

// Tocar no aviso abre o Nexo (ou traz para a frente a janela que já estiver aberta).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const alvo = new URL((e.notification.data && e.notification.data.url) || NEXO, self.registration.scope).href;
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const nexo = abertas.find(c => c.url.includes('/assistente/'));
    if (nexo) { await nexo.focus(); return; }
    await self.clients.openWindow(alvo);
  })());
});
