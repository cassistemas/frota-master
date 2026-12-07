const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'custos-frota.js'), 'utf8');

function iniciar() {
  let caixas = [];
  const tabela = {
    set innerHTML(html) {
      caixas = Array.from(html.matchAll(/cus-pre-selecao" value="([^"]+)"/g), ([, value]) => ({ value, checked: false }));
    },
    querySelectorAll: () => caixas
  };
  const todos = {};
  const preLancamentos = ['a', 'b', 'c', 'd'].map(id => ({
    id, data: '2026-12-10', competencia: '2026-12', categoria: 'Combustível',
    valor: 10, origemChave: 'combustivel:' + id, origemRegistroId: id
  }));
  const db = { preLancamentos, custos: [], custosRecorrentes: [] };
  const alertas = [], gravacoes = [];
  let fimGravacao;
  const gravou = new Promise(resolve => { fimGravacao = resolve; });
  const window = { fmSalvarConfirmacoesPre: () => { gravacoes.push(db.custos.map(c => c.origemRegistroId)); fimGravacao(); return true; } };
  const ctx = vm.createContext({
    window, db, setTimeout, clearTimeout, console, alert: aviso => alertas.push(aviso),
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById: id => ({ cusPreLista: tabela, cusPreTodos: todos })[id] || null,
      querySelectorAll: () => caixas
    }
  });
  vm.runInContext(fonte.replace(/\}\)\(\);\s*$/, 'estado.itensPagina=2; window.paginaTeste=function(p){estado.paginaPreLancamentos=p;renderPreLancamentos()}; })();'), ctx);
  window.paginaTeste(1);
  return { window, todos, db, gravacoes, gravou, alertas, caixas: () => caixas };
}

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
