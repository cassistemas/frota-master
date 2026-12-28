const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function carregar(ctx, arquivo, inicio, fim) {
  const fonte = fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
  const de = fonte.indexOf(inicio);
  const ate = fonte.indexOf(fim, de + inicio.length);
  assert.ok(de >= 0 && ate > de, 'trecho existente em ' + arquivo);
  vm.runInContext(fonte.slice(de, ate), ctx, { filename: arquivo });
}

function gestao() {
  const avisos = [];
  const estado = { itensPagina: 15, paginaLancamentos: 1 };
  const ctx = vm.createContext({ estado, fmAvisarCadastroFiltrado: () => avisos.push(true) });
  carregar(ctx, 'custos-frota.js', 'function ordenarHistorico(', 'function classeStatusCusto(');
  carregar(ctx, 'custos-frota.js', 'function chaveLancamento(', 'function renderTabela(');
  return { ctx, estado, avisos };
}

test('Lançamentos: um cadastro retroativo confirmado abre a página que ganhou só um registro', async () => {
  const { ctx, estado } = gestao();
  ctx.antigos = Array.from({ length: 14 }, (_, id) => ({ id, competencia: '2026-06' }));
  ctx.novo = { id: 'retroativo', competencia: '2026-01' };
  ctx.projecao = { id: 'projecao', automatico: true };
  await vm.runInContext(`
    var gravados = antigos.concat(novo);
    var listaFiltrada = [novo, projecao].concat(antigos.slice().reverse());
    var paginaMostrada;
    aposCadastroGestao(Promise.resolve(true), true, function () {
      abrirPaginaCadastro(listaFiltrada, 'paginaLancamentos', function (item) { return item.id === novo.id; });
      var listaVisual = ordenarHistorico(listaFiltrada, gravados, chaveLancamento);
      paginaMostrada = paginar(listaVisual, 'paginaLancamentos');
    });
  `, ctx);
  assert.equal(estado.paginaLancamentos, 2);
  assert.equal(ctx.paginaMostrada.itens.length, 1);
  assert.equal(ctx.paginaMostrada.itens[0], ctx.novo);
  assert.equal(ctx.listaFiltrada[0], ctx.novo);
  assert.equal(ctx.gravados.length, 15);
});

test('Gestão: só solicita a última página depois que o banco confirma a gravação', async () => {
  const { ctx, estado } = gestao();
  let confirmar;
  ctx.gravacao = new Promise(resolve => { confirmar = resolve; });
  const resultado = vm.runInContext(`aposCadastroGestao(gravacao, true, function () {
    abrirPaginaCadastro([{ id: 'novo' }], 'paginaLancamentos', function (item) { return item.id === 'novo'; });
  })`, ctx);
  assert.equal(estado.paginaLancamentos, 1);
  confirmar(true);
  assert.equal(await resultado, true);
  assert.equal(estado.paginaLancamentos, Infinity);
});

test('Gestão: edição, falha e cadastro fora do filtro preservam a página', async () => {
  const { ctx, estado, avisos } = gestao();
  const executar = (ok, novo) => vm.runInContext(`aposCadastroGestao(Promise.resolve(${ok}), ${novo}, function () {
    abrirPaginaCadastro([], 'paginaLancamentos', function () { return true; });
  })`, ctx);
  await executar(false, true);
  await executar(true, false);
  assert.equal(avisos.length, 0);
  await executar(true, true);
  assert.equal(avisos.length, 1);
  assert.equal(estado.paginaLancamentos, 1);
});

function terceiros({ idx = '', ok = true, busca = '', status = '', planilha = false, origem = 'Porto' } = {}) {
  const chamadas = [];
  const fretes = Array.from({ length: 15 }, (_, i) => ({ _fid: String(i), freorigem: 'Porto' }));
  const ctx = vm.createContext({
    window: { proPaginar: (...args) => chamadas.push(args), limparFormFrete() {}, dispatchEvent() {} },
    db: {}, fretes, Event: class {}, alert() {},
    coletar: () => ({ freorigem: origem, fredestino: 'São Paulo', frestatus: 'Disponível', fredata: '2024-01-01' }),
    val: (campo) => ({ fre_idx: idx, filtroFreBusca: busca, filtroFreStatus: status }[campo]),
    novoId: () => 'novo', persistir: () => Promise.resolve(ok), renderFretes() {},
    fmAvisarCadastroFiltrado: () => chamadas.push('filtrado')
  });
  carregar(ctx, 'fretes-terceiros.js', 'window.salvarFrete = function', 'window.limparFormFrete = function');
  carregar(ctx, 'fretes-terceiros.js', 'function fretePassaFiltros(', 'window.renderFretes = function renderFretes(');
  return ctx.window.salvarFrete({ planilha }).then((resultado) => ({ chamadas, fretes, resultado }));
}

test('Fretes: abre a última página somente no cadastro manual novo, confirmado e visível', async () => {
  const normal = await terceiros({ busca: 'PORTO', status: 'Disponível' });
  assert.deepEqual(normal.chamadas, [['listaFretes', 'ultima']]);
  assert.equal(normal.fretes.at(-1)._fid, 'novo');
  assert.deepEqual((await terceiros({ status: 'Fechado' })).chamadas, ['filtrado']);
  assert.deepEqual((await terceiros({ idx: '0' })).chamadas, []);
  assert.deepEqual((await terceiros({ ok: false })).chamadas, []);
  assert.deepEqual((await terceiros({ planilha: true })).chamadas, []);
  assert.deepEqual((await terceiros({ busca: 'Santos' })).chamadas, ['filtrado']);
});

test('Fretes: o paginador exibe só o novo registro retroativo quando ele abre a segunda página', async () => {
  const { chamadas, fretes } = await terceiros();
  const tbody = { rows: fretes.map(registro => ({ registro, style: {}, getAttribute: () => null })) };
  const barra = { innerHTML: '' };
  const ctx = vm.createContext({
    window: {},
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById: id => ({ listaFretes: tbody, proPager_listaFretes: barra }[id])
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'paginacao-universal.js'), 'utf8'), ctx);
  ctx.window.proPaginar('listaFretes', 1);
  chamadas.forEach(args => ctx.window.proPaginar(...args));
  assert.match(barra.innerHTML, /Página 2 de 2/);
  assert.deepEqual(tbody.rows.filter(r => r.style.display !== 'none').map(r => r.registro._fid), ['novo']);
  ctx.window.proPaginar('listaFretes', 1);
  assert.match(barra.innerHTML, /Página 1 de 2/);
});

test('Produção e Depreciação: só a confirmação de um cadastro visível pede a última página', async () => {
  const estado = { paginaProducao: 1, paginaDepreciacao: 2 };
  const avisos = [];
  const ctx = vm.createContext({ estado, fmAvisarCadastroFiltrado: () => avisos.push(true) });
  carregar(ctx, 'resultado-frota.js', 'function aposCadastroResultado(', 'function filtros(');
  await vm.runInContext(`
    (async function () {
      var novaProducao = { id: 'prod-retroativa' };
      function mostrarProducao() { mostrarCadastroResultado([novaProducao], 'paginaProducao', novaProducao.id); }
      await aposCadastroResultado(Promise.resolve(false), true, mostrarProducao);
      await aposCadastroResultado(Promise.resolve(true), false, mostrarProducao);
      var paginaAntesDoCadastro = estado.paginaProducao;
      await aposCadastroResultado(Promise.resolve(true), true, mostrarProducao);
      await aposCadastroResultado(Promise.resolve(true), true, function () {
        mostrarCadastroResultado([{ id: 'outra-depreciacao' }], 'paginaDepreciacao', 'fora-do-filtro');
      });
      this.paginaAntesDoCadastro = paginaAntesDoCadastro;
    })()
  `, ctx);
  assert.equal(ctx.paginaAntesDoCadastro, 1);
  assert.equal(estado.paginaProducao, Infinity);
  assert.equal(estado.paginaDepreciacao, 2);
  assert.equal(avisos.length, 1);
});
