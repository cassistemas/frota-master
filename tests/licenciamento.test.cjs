const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function modulo() {
  const window = {};
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'licenciamento.js'), 'utf8');
  vm.runInNewContext(fonte, { window });
  return window.FMLicenciamento;
}

function dados(alteracoes) {
  return { lveiculo: 'ABC1D23', lvencimento: '2027-03-12', lcompetencia: '2026-12',
    lano: '', lipva: 'R$ 1.200,01', ltaxa: 'R$ 100,02', lmeses: '3', ...alteracoes };
}

test('separa IPVA e taxa e distribui o total em centavos sem alterar o vencimento', () => {
  const api = modulo(), x = dados();
  assert.equal(api.preparar(x, null), '');
  assert.equal(x.lano, '2027');
  assert.equal(x.lvalor, 1300.03);
  assert.equal(x.lipva, 1200.01);
  assert.equal(x.ltaxa, 100.02);
  assert.equal(x.lvencimento, '2027-03-12');
  const linhas = api.distribuir(Math.round(x.lvalor * 100), x.lcompetencia, x.lmeses);
  assert.deepEqual(Array.from(linhas, p => [p.mes, p.centavos]), [
    ['2026-12', 43335], ['2027-01', 43334], ['2027-02', 43334],
  ]);
});

test('permite salvar apenas a taxa em um mês e rejeita valores e datas inválidos', () => {
  const api = modulo(), x = dados({ lipva: '', ltaxa: '39,50', lmeses: '', lcompetencia: '' });
  assert.equal(api.preparar(x, null), '');
  assert.equal(x.lipva, 0);
  assert.equal(x.lvalor, 39.50);
  assert.equal(x.lmeses, 1);
  for (const alteracoes of [{ lipva: '-1,00' }, { lipva: '1,234' },
    { lipva: '0', ltaxa: '0' }, { lvencimento: '2027-02-30' }, { lmeses: '2.5' },
    { lcompetencia: '2026-13' }, { lcompetencia: '9999-12' }, { lipva: '0,01', ltaxa: '' }]) {
    assert.notEqual(api.preparar(dados(alteracoes), null), '');
  }
});

test('preserva o total antigo sem atribuí-lo ao IPVA ou à taxa ao editar', () => {
  const api = modulo(), x = dados({ lipva: '', ltaxa: '' });
  assert.equal(api.preparar(x, { lvalor: 'R$ 345,67' }), '');
  assert.equal(x.lvalor, 345.67);
  assert.equal(x.lipva, null);
  assert.equal(x.ltaxa, null);
});

test('envia um único pré-lançamento e separa competência e vencimento após confirmar', () => {
  const x = dados({ id: 'lic-1' });
  assert.equal(modulo().preparar(x, null), '');
  const db = { licenciamento: [x], preLancamentos: [], custos: [] };
  const window = {};
  const context = vm.createContext({ window, db, document: {
    readyState: 'loading', addEventListener() {}, getElementById: () => null,
  } });
  const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
  vm.runInContext(ler('competencia-despesas.js'), context);
  vm.runInContext(ler('custos-frota.js').replace(/\}\)\(\);\s*$/, 'window.confirmarParaTeste = aplicarConfirmacaoPre; })();'), context);

  window.fmSincronizarPreLancamentos();
  window.fmSincronizarPreLancamentos();
  assert.equal(db.preLancamentos.length, 1);
  const [pre] = db.preLancamentos;
  assert.equal(pre.competencia, '2026-12');
  assert.equal(pre.data, '2027-03-12');
  assert.equal(pre.parcelas, 3);
  assert.match(pre.descricao, /IPVA: R\$\s*1\.200,01.*Taxa De Licenciamento: R\$\s*100,02/);
  assert.equal(window.FMCustosAPI.todosBase().length, 0);

  assert.equal(window.confirmarParaTeste(pre.id, true).ok, true);
  window.fmSincronizarPreLancamentos();
  assert.equal(db.preLancamentos.length, 1);
  assert.equal(db.preLancamentos[0].situacaoPre, 'confirmado');
  assert.equal(db.custos.length, 1);
  const base = window.FMCustosAPI.todosBase();
  assert.deepEqual(Array.from(base, p => [p.competencia, Math.round(p.valor * 100)]), [
    ['2026-12', 43335], ['2027-01', 43334], ['2027-02', 43334],
  ]);
  const filtrar = (modo, ini, fim) => window.FMCustosAPI.filtrados('', { modo, ini, fim }, base);
  assert.equal(filtrar('competencia', '2027-01-01', '2027-01-31')[0].valor, 433.34);
  assert.equal(filtrar('caixa', '2027-01-01', '2027-01-31').length, 0);
  assert.equal(filtrar('caixa', '2027-03-12', '2027-03-12').reduce((soma, p) => soma + Math.round(p.valor * 100), 0), 130003);
});
