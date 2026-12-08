/* Service worker do Portal CMS (07/12/2026): notificações e o "abrir como aplicativo".
   NÃO guarda cache: as páginas vêm sempre da rede, como antes. Ele só responde à abertura de página
   (navegação) para o Chrome reconhecer o Nexo como app instalável (sem isso, o "instalar" virava um
   atalho com o selo do Chrome, aberto dentro do navegador); sem internet, mostra um aviso simples.
   O aviso de notificação chega vazio do worker (Web Push) e o texto é buscado em pegarNotif. */
const WORKER_URL = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';  // a porta do app do Nexo (07/12/2026)

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const SEM_REDE = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>Sem internet</title><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;text-align:center;'
  + 'font-family:system-ui,sans-serif;background:#C4FA28;color:#132000"><div style="padding:24px"><h2 style="margin:0 0 8px">Sem internet</h2>'
  + '<p style="margin:0">Confira a conexão e abra de novo.</p></div></body></html>';
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;   // o resto (worker, fotos, dados) segue direto, sem passar por aqui
  e.respondWith(fetch(e.request).catch(() => new Response(SEM_REDE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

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
    const nexo = abertas.find(c => c.frameType !== 'nested' && (c.url.includes('/apps-oly-v2/nexo/') || c.url.includes('/assistente/')));
    // O aviso pode trazer uma pergunta (?pergunta=…): com o Nexo já aberto, ela vai por mensagem para a
    // tela do Nexo (que, no app, roda dentro da porta); fechado, ele abre já com ela no endereço (08/12/2026).
    const pergunta = new URL(alvo).searchParams.get('pergunta');
    if (nexo) {
      await nexo.focus();
      if (pergunta) { const tela = abertas.find(c => c.url.includes('/assistente/')); if (tela) tela.postMessage({ tipo: 'pergunta', texto: pergunta }); }
      return;
    }
    await self.clients.openWindow(alvo);
  })());
});
