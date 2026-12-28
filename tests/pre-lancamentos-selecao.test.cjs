const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'custos-frota.js'), 'utf8');

function iniciar(ids = ['a', 'b', 'c', 'd']) {
  let caixas = [];
  const rolagens = [];
  const tabela = {
    rows: [],
    set innerHTML(html) {
      caixas = Array.from(html.matchAll(/cus-pre-selecao" value="([^"]+)"/g), ([, value]) => ({ value, checked: false }));
      this.rows = caixas.map(({ value }) => ({ scrollIntoView: opcoes => rolagens.push([value, opcoes.block]) }));
    },
    querySelectorAll: () => caixas
  };
  const todos = {};
  const preLancamentos = ids.map(id => ({
    id, data: '2026-12-10', competencia: '2026-12', categoria: 'Combustível',
    valor: 10, origemChave: 'combustivel:' + id, origemRegistroId: id
  }));
  const db = { preLancamentos, custos: [], custosRecorrentes: [] };
  const alertas = [], gravacoes = [];
  let fimGravacao;
  const gravou = new Promise(resolve => { fimGravacao = resolve; });
  const window = {
    fmModuloCarregado: () => false,
    fmSalvarConfirmacoesPre: () => { gravacoes.push(db.custos.map(c => c.origemRegistroId)); fimGravacao(); return true; }
  };
  const elementos = { custos: {}, cusPreLista: tabela, cusPreTodos: todos, cusLista: {} };
  const ctx = vm.createContext({
    window, db, setTimeout, clearTimeout, console, alert: aviso => alertas.push(aviso),
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById: id => elementos[id] || null,
      querySelector: () => null,
      querySelectorAll: () => caixas
    }
  });
  vm.runInContext(fonte.replace(/\}\)\(\);\s*$/, 'estado.itensPagina=2; window.paginaTeste=function(p){estado.paginaPreLancamentos=p;renderPreLancamentos()}; })();'), ctx);
  window.paginaTeste(1);
  return { window, todos, db, gravacoes, gravou, alertas, rolagens, caixas: () => caixas };
}

test('pré-lançamentos: a paginação rola até o primeiro registro, inclusive na página com um só', () => {
  const { window, caixas, rolagens } = iniciar(['a', 'b', 'c', 'd', 'e']);
  const mudar = pagina => window.mudarPaginaGestao('paginaPreLancamentos', pagina);
  window.selecionarPreLancamentos(true);
  mudar(2); // Próxima
  caixas()[0].checked = false;
  caixas()[0].onchange();
  mudar(3); // Última
  assert.deepEqual(caixas().map(c => [c.value, c.checked]), [['e', true]]);
  mudar(2); // Anterior
  assert.deepEqual(caixas().map(c => [c.value, c.checked]), [['c', false], ['d', true]]);
  mudar(1); // Primeira
  assert.deepEqual(caixas().map(c => [c.value, c.checked]), [['a', true], ['b', true]]);
  mudar(1); // Sem troca de página
  window.mudarPaginaGestao('paginaLancamentos', 2);
  assert.deepEqual(rolagens, [['c', 'center'], ['e', 'center'], ['c', 'center'], ['a', 'center']]);
});

test('pré-lançamentos: a confirmação respeita as caixas individuais em todas as páginas', async () => {
  const { window, todos, db, gravacoes, gravou, caixas } = iniciar();
  window.selecionarPreLancamentos(true);
  assert.equal(todos.checked, true);
  window.paginaTeste(2);
  assert.deepEqual(caixas().map(c => [c.value, c.checked]), [['c', true], ['d', true]]);
  caixas()[0].checked = false;
  caixas()[0].onchange();
  assert.equal(todos.checked, false);
  assert.equal(todos.indeterminate, true);
  window.paginaTeste(1);
  window.paginaTeste(2);
  assert.deepEqual(caixas().map(c => c.checked), [false, true]);
  window.confirmarPreLancamentosSelecionados();
  await gravou;
  assert.deepEqual(gravacoes, [['a', 'b', 'd']]);
  assert.deepEqual(db.preLancamentos.filter(x => x.situacaoPre !== 'confirmado').map(x => x.id), ['c']);
});

test('pré-lançamentos: desmarcar todos impede qualquer gravação', () => {
  const { window, todos, db, gravacoes, alertas } = iniciar();
  window.selecionarPreLancamentos(true);
  window.selecionarPreLancamentos(false);
  assert.equal(todos.checked, false);
  assert.equal(todos.indeterminate, false);
  window.confirmarPreLancamentosSelecionados();
  assert.match(alertas[0], /Selecione ao menos um/);
  assert.equal(db.custos.length, 0);
  assert.equal(gravacoes.length, 0);
});
