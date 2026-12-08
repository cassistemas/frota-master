const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const nome = 'Custo por Funcionário';
const cabecalhos = [
  'Funcionário', 'Salário mensal', 'HE 50% R$', 'HE 100% R$', 'HE noturna 50% R$',
  'HE noturna 100% R$', 'DSR variáveis', 'Diárias de viagem', 'Outras verbas tributáveis (Encar. prov)',
  'Outras verbas não tributáveis', 'CPP patronal', 'RAT × FAP', 'Terceiros', 'FGTS mês',
  'Total benefícios', 'Prov. 13º', 'Prov. férias', 'Prov. 1/3 férias', 'Encargos sobre provisões',
  'Prov. multa FGTS (VARIÁVEL)', 'Outras provisões', 'Custo mensal total', 'Custo anual'
];

function planilha() {
  const aba = { '!ref': 'A1:W2' };
  cabecalhos.forEach((v, c) => {
    const letra = String.fromCharCode(65 + c);
    aba[letra + '1'] = { t: 's', v };
    aba[letra + '2'] = { t: 'n', v: 0 };
  });
  Object.assign(aba, {
    A2: { t: 's', v: 'Motorista Teste' }, B2: { t: 'n', v: 1000 },
    V2: { t: 'n', v: 1000 }, W2: { t: 'n', v: 12000 }
  });
  return { SheetNames: [nome], Sheets: { [nome]: aba } };
}

const ctx = {
  window: {}, MutationObserver: function () { this.observe = () => {}; },
  document: { readyState: 'loading', documentElement: {}, addEventListener() {} },
  XLSX: { utils: {
    decode_range: () => ({ e: { r: 1, c: 22 } }),
    encode_cell: ({ r, c }) => String.fromCharCode(65 + c) + (r + 1)
  } }
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'importar-planilha-folha.js'), 'utf8'), ctx);
const ler = ctx.window.FMPlanilhaFolha.ler;

test('folha: identifica abas e colunas ausentes antes da prévia', () => {
  assert.throws(() => ler({ SheetNames: ['Resumo', 'Funcionários'] }), /Abas no arquivo: Resumo, Funcionários/);
  const wb = planilha();
  delete wb.Sheets[nome].C1;
  delete wb.Sheets[nome].W1;
  assert.throws(() => ler(wb), /ausentes na linha 1: HE 50% R\$; Custo anual/);
});

test('folha: informa a célula do Excel sem liberar linhas inconsistentes', () => {
  const wb = planilha();
  const aba = wb.Sheets[nome];
  const [valida] = ler(wb);
  assert.equal(valida.erro, '');
  assert.equal(valida.totalOrigem, 100000);
  assert.equal(valida.selecionado, true);
  aba.V2 = { t: 'n', f: 'SUM(B2:U2)' };
  const [semResultado] = ler(wb);
  assert.match(semResultado.erro, /Custo mensal total \(V2\): resultado ausente/);
  assert.equal(semResultado.selecionado, false);
  aba.V2 = { t: 'e', v: 7, f: '1/0' };
  assert.match(ler(wb)[0].erro, /Custo mensal total \(V2\): a célula contém um erro do Excel/);
  aba.V2 = { t: 'n', v: 1001 };
  const [divergente] = ler(wb);
  assert.match(divergente.erro, /Componentes não conferem.*\(V2\): soma de .*1\.000,00; planilha de .*1\.001,00/);
  assert.equal(divergente.selecionado, false);
});
