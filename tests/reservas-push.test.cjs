const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const codigo = (arquivo) => readFileSync(join(__dirname, '..', arquivo), 'utf8');

test('o alerta local ignora pedidos anteriores e atualizações, e não duplica o som do push', async () => {
  const faixas = [], tons = [];
  function Audio() { this.state = 'running'; this.currentTime = 0; }
  Audio.prototype.createOscillator = () => ({ frequency: {}, connect() {}, stop() {}, start() { tons.push(1); } });
  Audio.prototype.createGain = () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
  const window = { AudioContext: Audio };
  const document = {
    addEventListener() {},
    createElement() { const campos = { b: {}, span: {}, button: {} }; return { campos, setAttribute() {}, querySelector: (s) => campos[s] }; },
    body: { appendChild(el) { faixas.push(el.campos.b.textContent); } }
  };
  vm.runInNewContext(codigo('avisos-reserva.js'), { window, document, navigator: {}, setTimeout() {} });
  const avisos = window.FMAvisos;
  await avisos.testar();
  faixas.length = tons.length = 0;
  const anterior = { id: 'antiga', status: 'Pendente' };
  const nova = { id: 'nova', status: 'Pendente' };
  avisos.admin([anterior]);
  assert.deepEqual(faixas, []);
  avisos.admin([anterior, nova]);
  avisos.admin([anterior, { ...nova, destino: 'Atualizado' }]);
  avisos.admin([{ ...anterior, status: 'Em aprovação' }, nova]);
  avisos.admin([anterior, nova]);
  assert.deepEqual(faixas, ['Nova solicitação de reserva']);
  assert.equal(tons.length, 2); // Um toque de duas notas.
  window.FMReservasPush = { ativo: () => true };
  avisos.admin([anterior, nova, { id: 'mais-uma', status: 'Pendente' }]);
  assert.equal(faixas.length, 2);
  assert.equal(tons.length, 2);
});

test('worker mostra o push sem aba aberta e leva o administrador à saída no clique', async () => {
  const eventos = {}, notificacoes = [], destinos = [];
  const self = {
    addEventListener: (tipo, fn) => { eventos[tipo] = fn; },
    registration: { scope: 'https://frota.test/app/', async showNotification(...args) { notificacoes.push(args); } },
    clients: { async matchAll() { return []; }, async openWindow(url) { destinos.push(url); } }
  };
  vm.runInNewContext(codigo('sw.js'), { self, URL });
  let trabalho;
  const emitir = (tipo, dados) => { trabalho = undefined; eventos[tipo]({ ...dados, waitUntil(p) { trabalho = p; } }); return trabalho; };
  assert.equal(emitir('push', { data: { json: () => ({ tipo: 'inválido', id: 'r1' }) } }), undefined);
  await emitir('push', { data: { json: () => ({ tipo: 'reserva-criada', id: 'r1', placa: 'XYZ' }) } });
  const [titulo, opcoes] = notificacoes[0];
  assert.match(titulo, /Nova solicitação/);
  assert.equal(opcoes.tag, 'reserva-criada:r1');
  assert.equal(opcoes.renotify, false);
  assert.doesNotMatch(JSON.stringify(opcoes), /XYZ/);
  await emitir('notificationclick', { notification: { data: opcoes.data, close() {} } });
  assert.deepEqual(destinos, ['https://frota.test/app/#saidaVeiculos']);
});
