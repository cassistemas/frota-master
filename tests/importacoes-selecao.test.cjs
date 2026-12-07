const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Monta a prévia com os eventos reais e injeta apenas os itens já lidos da planilha.
function montar(arquivo, marcador, painel, idMontado, itens, globais = {}) {
  const nos = new Map();
  const eventos = new Map();
  function no(id) {
    if (!nos.has(id)) nos.set(id, {
      value: '', hidden: false, options: [], dataset: {},
      addEventListener(tipo, fn) {
        eventos.set(id + ':' + tipo, fn);
      },
      querySelector: seletor => seletor === '.cus-table-wrap' ? no('tabela') : null,
      querySelectorAll: () => [],
      appendChild() {}, insertBefore() {}, insertAdjacentElement() {}, dispatchEvent() {},
      closest: seletor => seletor === '.table-responsive' ? no('tabela') : null
    });
    return nos.get(id);
  }
  let inserido = false;
  no(painel).insertBefore = no(painel).appendChild = () => { inserido = true; };
  const ctx = {
    setTimeout, confirm: () => true, alert() {}, Event: function () {},
    MutationObserver: function () { this.observe = () => {}; }, addEventListener() {},
    document: {
      readyState: 'loading', documentElement: {},
      addEventListener(tipo, fn) { if (tipo === 'DOMContentLoaded') eventos.set('montar', fn); },
      getElementById(id) { return id === idMontado && !inserido ? null : no(id); },
      createElement: tipo => no(tipo), querySelectorAll: () => []
    }, itensTeste: itens, ...globais
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const fonte = fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
  assert.ok(fonte.includes(marcador));
  vm.runInContext(fonte.replace(marcador, 'itens = itensTeste.slice(); ' + marcador), ctx);
  eventos.get('montar')();
  return { ctx, no, evento: (id, tipo, target = no(id)) => eventos.get(id + ':' + tipo)({ target }) };
}

function conferirTodos(no, id, parcial) {
  assert.equal(no(id).checked, !parcial);
  assert.equal(no(id).indeterminate, parcial);
}

for (const acao of ['lote', 'linha']) test(`combustível (${acao}): desmarcar o ARLA mantém o produto na prévia ao confirmar diesel`, async () => {
  const db = { combustivel: [], veiculos: [{ vplaca: 'ABC-1234' }] };
  const itens = ['Diesel S10', 'Arla32'].map((tipo, i) => ({
    id: i + 1, linha: 2, aba: 'Postos', tipo, colunaProduto: i ? 'arla' : 'combustivel',
    data: '2026-12-01', km: 100, posto: 'Posto', litros: 10, valorLitro: 5, totalCentavos: 5000,
    referencia: String(i + 1)
  }));
  const gravacoes = [];
  const { no, evento } = montar('combustivel-planilha.js', "  if (document.readyState === 'loading')", 'combustivel', 'combPlanArquivo', itens, {
    db,
    FMCombustivelPlanilhaDados: {
      erro: () => '', igual: (x, r) => x.referencia === r.cimportacaoReferencia,
      veiculo: () => db.veiculos[0], agrupar: l => l.length ? [l] : [], normal: String,
      dataBr: String, competenciaBr: String, competencia: d => d.slice(0, 7)
    },
    carregarVeiculosSelect() {}, renderModulo() {}, limparForm() {},
    salvar: (mod, campos, idx, opcoes) => { db.combustivel.push(opcoes.dados); return opcoes.dados; },
    salvarNuvem: async mods => { gravacoes.push(Array.from(mods)); return true; }
  });
  no('section').querySelector = () => no('tabela');
  // O diesel e o ARLA compartilham a linha de origem, mas têm caixas próprias.
  evento('combPlanTodos', 'change', { checked: true });
  conferirTodos(no, 'combPlanTodos', false);
  const linha = { dataset: { grupo: '1' }, querySelector: () => no('confirmarLinha') };
  evento('section', 'change', {
    dataset: {}, checked: false, matches: s => s === '[data-selecionar]',
    closest: s => s === '[data-grupo]' ? linha : { dataset: { item: '2' } }
  });
  conferirTodos(no, 'combPlanTodos', true);
  assert.equal(no('confirmarLinha').disabled, false);
  if (acao === 'linha') {
    await evento('section', 'click', { closest: s => s === '[data-grupo]' ? linha : s === '[data-confirmar]' ? no('confirmarLinha') : null });
  } else await evento('combPlanConfirmar', 'click');
  assert.deepEqual(db.combustivel.map(r => r.cimportacaoReferencia), ['1']);
  assert.equal(gravacoes.length, 1);
  assert.match(no('combPlanLinhas').innerHTML, /Arla32/);
  assert.equal(no('combPlanConfirmar').disabled, true);
});

test('fixos: seleciona todos, desmarca uma prestação e chama o formulário só para a outra', async () => {
  const itens = [1, 2].map(i => ({ data: `2026-12-0${i}`, cents: i * 1000, descricao: `Parcela ${i}` }));
  const db = { custosRecorrentes: [] };
  const { ctx, no, evento } = montar('fixos-importacao.js', 'window.FMFixosImportacao=', 'cusPane-recorrentes', 'cusFixosImport', itens, {
    db, FMFixosDados: { date: Boolean, monthEnd: () => '2026-12-31' },
    cancelarCustoRecorrente() {}, custoCategoriaChange() {}, atualizarValorCustoRecorrente() {}
  });
  no('fixosCategoria').value = 'Financiamento / Leasing';
  no('fixosGeral').checked = true;
  ctx.salvarCustoRecorrente = () => db.custosRecorrentes.push({ descricao: no('cusRecDescricao').value });
  evento('fixosSelTodos', 'change', { checked: true });
  conferirTodos(no, 'fixosSelTodos', false);
  evento('details', 'change', { dataset: { sel: '1' }, checked: false });
  conferirTodos(no, 'fixosSelTodos', true);
  await evento('fixosConfirmarSel', 'click');
  assert.deepEqual(db.custosRecorrentes.map(x => x.descricao), ['Parcela 1']);
  assert.match(no('fixosLinhas').innerHTML, /Parcela 2/);
  assert.equal(no('fixosConfirmarSel').disabled, true);
});

test('folha: só confirma os funcionários que continuam selecionados', async () => {
  const itens = ['Ana', 'Bia'].map((motorista, i) => ({ linha: i + 2, motorista, valores: [10000], selecionado: false }));
  const gravacoes = [];
  const { no, evento } = montar('importar-planilha-folha.js', '  window.FMPlanilhaFolha=', 'cusPane-folha', 'folhaImportArquivo', itens, {
    FMFolhaImportacao: {
      validar: () => '', duplicada: () => false,
      salvar: async x => { gravacoes.push(x.motorista); return true; }
    }
  });
  const marcarTodos = checked => evento('details', 'change', { id: 'folhaImportTodos', checked });
  marcarTodos(true);
  conferirTodos(no, 'folhaImportTodos', false);
  evento('details', 'change', {
    checked: false, dataset: { folhaSelecao: '1' }, hasAttribute: k => k === 'data-folha-selecao'
  });
  conferirTodos(no, 'folhaImportTodos', true);
  await evento('folhaImportConfirmar', 'click');
  assert.deepEqual(gravacoes, ['Ana']);
  assert.match(no('folhaImportLinhas').innerHTML, /Bia/);
  assert.equal(no('folhaImportConfirmar').disabled, true);
  await evento('folhaImportConfirmar', 'click');
  assert.deepEqual(gravacoes, ['Ana']);
});

test('fretes: desmarcar um CT-e em outra página o mantém na prévia', async () => {
  const itens = Array.from({ length: 26 }, (_, i) => ({
    cte: String(101 + i), placa: 'ABC-1234', frete: 10000, origem: 'Curitiba-PR', destino: 'São Paulo-SP',
    competencia: '2026-12', data: '2026-12-01', inicio: '2026-12-01', fim: '2026-12-31',
    viagens: ['123'], linhas: [i + 2], ocorrencias: [{}], selecionado: false
  }));
  const db = { veiculos: [{ vplaca: 'ABC-1234' }], fretes: [] };
  const { ctx, no } = montar('importar-planilha-fretes.js', '  window.FMPlanilhaFretes =', 'subTerFretes', 'frePlanilhaBox', itens, { db });
  no('frePlanilhaEditor').hidden = true;
  ctx.fmAplicarRotaFrete = async rota => { no('freorigem').value = rota.freorigem; no('fredestino').value = rota.fredestino; };
  ctx.salvarFrete = async ({ referencia }) => { db.fretes.push({ freplanilha: referencia }); return { registrado: true, nuvem: true }; };
  no('frePlanilhaTodos').checked = true;
  no('frePlanilhaTodos').onchange();
  conferirTodos(no, 'frePlanilhaTodos', false);
  no('frePlanilhaProxima').onclick();
  assert.match(no('frePlanilhaPagina').textContent, /Página 2 de 2/);
  assert.match(no('frePlanilhaLista').innerHTML, /data-selecao="25"[^>]*checked/);
  no('frePlanilhaLista').onchange({ target: { checked: false, dataset: { selecao: '25' } } });
  conferirTodos(no, 'frePlanilhaTodos', true);
  no('frePlanilhaAnterior').onclick();
  conferirTodos(no, 'frePlanilhaTodos', true);
  await no('frePlanilhaConfirmar').onclick({ type: 'click' });
  assert.deepEqual(db.fretes.map(x => x.freplanilha.cte), itens.slice(0, 25).map(x => x.cte));
  assert.match(no('frePlanilhaLista').innerHTML, /CT-e 126/);
  assert.equal(no('frePlanilhaTodos').checked, false);
  await no('frePlanilhaConfirmar').onclick({ type: 'click' });
  assert.equal(db.fretes.length, 25);
});
