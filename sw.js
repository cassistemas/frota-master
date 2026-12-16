/* Frota Master — service worker
   Objetivo: permitir instalar e abrir o sistema como programa.
   Regra de ouro: NADA de dados é armazenado aqui. Tudo que é banco
   (Firebase/Firestore/Google) passa direto pela rede, para o programa
   instalado e o site usarem sempre os mesmos dados sincronizados. */

const CACHE = 'frota-master-v2';

// Somente os arquivos do próprio sistema (telas e códigos), nunca dados.
const ARQUIVOS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './pro-ui.css',
  './estoque-pro.css',
  './relatorios-ui.css',
  './fretes-terceiros.css',
  './custos-frota.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => Promise.allSettled(ARQUIVOS.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('push', (event) => {
  let dados;
  try { dados = event.data && event.data.json(); } catch (e) { return; }
  if (!dados || !['reserva-criada', 'reserva-teste'].includes(dados.tipo) ||
      typeof dados.id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(dados.id)) return;
  const teste = dados.tipo === 'reserva-teste';
  event.waitUntil(self.registration.showNotification(
    teste ? 'Frota Master — teste de notificações' : 'Nova solicitação de saída de veículo', {
      body: teste ? 'Este aparelho recebe notificações do Frota Master.' : 'Abra o Frota Master para consultar a solicitação.',
      tag: dados.tipo + ':' + dados.id,
      renotify: false,
      icon: new URL('./icon-192.png', self.registration.scope).href,
      data: { modulo: 'saidaVeiculos' }
    }
  ));
});

self.addEventListener('notificationclick', (event) => {
  if (!event.notification.data || event.notification.data.modulo !== 'saidaVeiculos') return;
  event.notification.close();
  const destino = new URL('./#saidaVeiculos', self.registration.scope);
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = janelas.find((client) => {
      const url = new URL(client.url);
      return url.origin === destino.origin && (url.pathname === destino.pathname || url.pathname === destino.pathname + 'index.html');
    });
    if (app) {
      await app.focus();
      app.postMessage({ tipo: 'fm:abrir-saida-veiculos' });
    } else {
      await self.clients.openWindow(destino.href);
    }
  })());
});

function ehDados(url) {
  return /firebase|firestore|googleapis|gstatic|google\.com|identitytoolkit|securetoken/i.test(url.href);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Banco, login e APIs: sempre rede, sem cache algum.
  if (ehDados(url)) return;

  // Mesmo domínio: rede primeiro (versão sempre atualizada),
  // cache apenas como reserva quando a internet cai.
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copia = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || caches.match('./index.html'))
        )
    );
  }
});
