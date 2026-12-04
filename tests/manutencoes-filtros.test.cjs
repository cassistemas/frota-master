const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');

function montar() {
  const elementos = new Map();
  const elemento = () => ({
    dataset: {}, classList: { add() {} }, value: '', innerHTML: '',
    setAttribute() {}, addEventListener() {}
  });
  const get = id => elementos.get(id) || null;
  const criar = (id, props) => {
    const el = Object.assign(elemento(), { id }, props);
    elementos.set(id, el);
    return el;
  };
  const filtrosBusca = { filtroManVeiculo: 'ABC1D23', filtroManFornecedor: 'Oficina A' };
  for (const [id, value] of Object.entries({ ...filtrosBusca, mveiculo: 'DEF4G56', mfornecedor: 'Oficina B' })) {
    criar(id, {
      value, selectedIndex: 1, options: [{ value: '' }, { value, textContent: value }],
      parentNode: { classList: { add() {} }, insertBefore(el) { elementos.set(el.id, el); } }
    });
  }
  criar('filtroManDataIni', { value: '2026-12-01' });
  criar('filtroManDataFim', { value: '2026-12-31' });
  for (const id of ['totalManutencoesQtd', 'totalManutencoesValor', 'ticketMedioManutencao',
    'ultimaManutencao', 'listaManutencao', 'paginacaoManutencoes']) criar(id);

  const manutencoes = [
    { mveiculo: 'ABC1D23', mfornecedor: 'Oficina A', mdata: '2026-12-01', mvalor: '100' },
    { mveiculo: 'ABC1D23', mfornecedor: 'Oficina A', mdata: '2026-11-01', mvalor: '50' },
    ...Array.from({ length: 14 }, () => ({
      mveiculo: 'DEF4G56', mfornecedor: 'Oficina B', mdata: '2026-12-10', mvalor: '10'
    }))
  ];
  const ctx = vm.createContext({
    document: { getElementById: get, createElement: elemento, querySelector: () => null, addEventListener() {} },
    MutationObserver: class { observe() {} },
    db: { manutencoes },
    FMManutencaoTipos: { tipo: () => 'Preventiva' },
    moedaParaFloat: Number, floatParaMoeda: valor => valor.toFixed(2), addEventListener() {}
  });
  ctx.window = ctx;
  vm.runInContext(ler('paginacao.js'), ctx);
  vm.runInContext(ler('campos-busca.js'), ctx);
  return { ctx, get, filtrosBusca };
}

test('Limpar apaga veículo, fornecedor e período, restaura a lista e mantém o formulário', () => {
  const { ctx, get, filtrosBusca } = montar();
  vm.runInContext('PAGINACAO.paginas.manutencoes = 2', ctx);
  ctx.aplicarFiltroManutencoes();
  assert.equal(get('totalManutencoesQtd').innerText, 1);
  assert.equal(get('totalManutencoesValor').innerText, '100.00');
  assert.match(get('listaManutencao').innerHTML, /ABC1D23/);
  for (const [id, value] of Object.entries(filtrosBusca)) {
    assert.equal(get(id + '-busca').value, value);
    get('fm-lista-' + id).hidden = false;
  }
  get('mveiculo-busca').value = 'Rascunho da placa';
  get('mfornecedor-busca').value = 'Rascunho do fornecedor';

  ctx.limparFiltroManutencoes();

  for (const id of Object.keys(filtrosBusca)) {
    assert.equal(get(id).value, '');
    assert.equal(get(id + '-busca').value, '');
    assert.equal(get('fm-lista-' + id).hidden, true);
  }
  assert.equal(get('filtroManDataIni').value, '');
  assert.equal(get('filtroManDataFim').value, '');
  assert.equal(get('totalManutencoesQtd').innerText, 16);
  assert.equal(get('totalManutencoesValor').innerText, '290.00');
  assert.match(get('listaManutencao').innerHTML, /DEF4G56/);
  assert.equal(vm.runInContext('PAGINACAO.paginas.manutencoes', ctx), 2);
  assert.equal(get('mveiculo').value, 'DEF4G56');
  assert.equal(get('mveiculo-busca').value, 'Rascunho da placa');
  assert.equal(get('mfornecedor').value, 'Oficina B');
  assert.equal(get('mfornecedor-busca').value, 'Rascunho do fornecedor');
});

test('Limpar funciona antes de Filtrar e apaga texto sem seleção', () => {
  const { ctx, get } = montar();
  get('filtroManVeiculo').value = '';
  get('filtroManVeiculo-busca').value = 'ABC';

  ctx.limparFiltroManutencoes();

  assert.equal(get('filtroManVeiculo-busca').value, '');
  assert.equal(get('totalManutencoesQtd').innerText, 16);
});
