/* Executar: node --test tests/importar-rastreamento-pdf.test.cjs
 * Para incluir o PDF real, aponte FM_PDFJS_BUILD para build/pdf.js do pdfjs-dist 3.11.174,
 * com pdf.worker.js ao lado (mesma versão usada pelo navegador).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fonte = fs.readFileSync(path.join(__dirname, '..', 'importar-rastreamento-pdf.js'), 'utf8');
function ambiente() {
  const campos = {}, salvos = [], avisos = [], eventos = {};
  let painel;
  const ctx = {
    document: { readyState: 'loading', addEventListener() {},
      createElement: () => ({ addEventListener: (tipo, fn) => { eventos[tipo] = fn; } }),
      getElementById(id) {
        if (id === 'cusPane-lancamentos') return { insertBefore: box => { painel = box; } };
        if (id === 'cusRastArquivo' && !painel) return null;
        return campos[id] ||= { hidden: false, textContent: '', innerHTML: '', addEventListener(tipo, fn) { eventos[id + ':' + tipo] = fn; } };
      } },
    db: { custos: [], custosRecorrentes: [], veiculos: [{ vplaca: 'ABC-1234' }, { vplaca: 'DEF-5G67' }] },
    setTimeout() {}, alert: msg => avisos.push(msg), confirm: () => true,
    fmModuloCarregado: () => true,
    salvarNuvem: async mods => { salvos.push(mods); return true; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const acesso = `window.iniciarRastTeste = iniciar;
  window.rastTeste = { interpretar:interpretar, linhasPdf:linhasPdf, lancar:lancar, desenhar:desenhar, bloqueio:bloqueioConferencia,
    carregar:function(linhas) { var r = interpretar(linhas); conferencia = r; totalPdf = r.total;
      grupos = r.grupos.slice(); arquivo = 'teste.pdf'; competenciaPdf = r.competencia;
      grupos.forEach(function(g) { g.data = r.competencia + '-01'; }); return r; },
    grupos:function() { return grupos; }, excluir:function() { grupos.shift(); },
    editar:function(c) { grupos[0].cents = c; }
  };`;
  vm.runInContext(fonte.replace('  function iniciar() {', acesso + '\n  function iniciar() {'), ctx);
  return { ctx, api: ctx.rastTeste, campos, salvos, avisos, eventos,
    iniciar() { ctx.iniciarRastTeste(); return painel; } };
}
const cab = 'COMPETÊNCIA: 10/2026';
const item = (valor = '4.482,43', contrato = 'G123-1') =>
  `${contrato} 01/10/2026 123 123456789012 ABC-1234 1 Plano mensal 01/10/2026 31/10/2026 0,00 ${valor}`;
const resumo = valor => ['RESUMO', 'ABC-1234 1 4.482,43', `TOTAIS 2 ${valor}`];

test('sintaxe do importador permanece válida', () => { new vm.Script(fonte); });
test('exibe o texto extraído mesmo quando a conferência falha e limpa na próxima importação', async () => {
  const { ctx, campos, eventos, avisos, salvos, iniciar } = ambiente();
  assert.match(iniciar().innerHTML, /<details id="cusRastDiagnostico"[^>]* hidden>/);
  const linha = 'ABC-1234 <b> Licença Pendente 5';
  ctx.pdfjsLib = {
    GlobalWorkerOptions: {},
    getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({
      getTextContent: async () => ({ items: [{ str: linha, transform: [1, 0, 0, 1, 0, 50] }] })
    }) }) })
  };
  const mudar = eventos['cusRastArquivo:change'];
  mudar({ target: { files: [{ name: 'teste.pdf', size: 10, arrayBuffer: async () => new ArrayBuffer(10) }] } });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(avisos[0], /Competência não encontrada/);
  assert.equal(campos.cusRastDiagnostico.hidden, false);
  assert.equal(campos.cusRastTextoPdf.value, linha);
  assert.equal(campos.cusRastTextoPdf.innerHTML, '');
  assert.equal(campos.cusRastPrevia.hidden, true);
  assert.equal(ctx.db.custos.length, 0);
  assert.equal(salvos.length, 0);
  mudar({ target: { files: [{ name: 'outro.txt', size: 10 }] } });
  assert.equal(campos.cusRastDiagnostico.hidden, true);
  assert.equal(campos.cusRastTextoPdf.value, '');
});
test('completa leitura parcial sem repetir os itens já reconhecidos ou o resumo', () => {
  const { api, ctx } = ambiente();
  const r = api.interpretar([cab, item(), 'DEF 5G67 Serviço adicional 103,45', ...resumo('4.585,88')]);
  assert.equal(r.grupos.length, 2);
  assert.equal(r.soma, 458588);
  assert.equal(r.total, 458588);
  assert.equal(r.diferenca, 0);
  assert.equal(r.alternativas, 1);
  assert.equal(r.pendencias.length, 0);
  assert.equal(r.grupos[0].itens.length, 1);
  assert.match(r.grupos[1].itens[0].linhaOriginal, /103,45/);
  assert.equal(ctx.db.custos.length, 0);
});
test('reconhece as duas licenças com uma casa decimal e confere R$ 4.585,88', () => {
  const { api, ctx } = ambiente();
  const r = api.carregar([cab, item('4.536,68'),
    item('1,5', 'G123-2').replace('Plano mensal', 'Licença Acesso Gestor'),
    item('47,7', 'G123-3').replace('Plano mensal', 'Licença de Uso Omnisafe'),
    ...resumo('4.585,88')]);
  assert.equal(r.grupos.length, 1);
  assert.equal(r.grupos[0].itens.length, 3);
  assert.equal(r.grupos[0].itens[1].valor, 1.5);
  assert.equal(r.grupos[0].itens[2].valor, 47.7);
  assert.equal(r.soma, 458588);
  assert.equal(r.total, 458588);
  assert.equal(r.diferenca, 0);
  assert.equal(r.pendencias.length, 0);
  assert.equal(api.bloqueio(), '');
  assert.equal(ctx.db.custos.length, 0);
});
test('reconhece R$ 5,00, R$ 5,00 e R$ 159,00 e confere o total de R$ 4.880,43', () => {
  const { api, ctx, campos } = ambiente();
  const totalPdf = resumo('4.880,43');
  assert.equal(api.interpretar([cab, item('4.711,43'), ...totalPdf]).diferenca, 16900);
  const r = api.carregar([cab, item('4.711,43'),
    item('5', 'G123-2'), item('5', 'G123-3'), item('159', 'G123-4'),
    ...totalPdf]);
  api.desenhar();
  assert.match(campos.cusRastResumo.textContent, /Leitura conferida com o total do PDF/);
  assert.equal(r.total, 488043);
  assert.equal(r.soma, 488043);
  assert.equal(r.diferenca, 0);
  assert.equal(r.pendencias.length, 0);
  assert.equal(r.alternativas, 0);
  assert.deepEqual(Array.from(r.grupos[0].itens, detalhe => detalhe.valor), [4711.43, 5, 5, 159]);
  assert.equal(api.bloqueio(), '');
  assert.equal(ctx.db.custos.length, 0);
});
test('lê totais inteiros com códigos de contrato e colunas de identificação variadas', () => {
  const { api, ctx, campos } = ambiente();
  const r = api.carregar([
    cab, item('4.711,43'),
    'G 123 - A 01/10/2026 345 ANT-12 TRP-2H05 1 Licença Acesso Gestor 01/10/2026 31/10/2026 10 0 5',
    '124/2 01/10/2026 TRP - 2H05 1 Licença Adicional 01/10/2026 31/10/2026 R$ 8,50 R$ 5',
    'C125', '01/10/2026 EQ-123 TRP 2H05 1 Telemetria Total',
    '01/10/2026 31/10/2026 180,00', '159',
    ...resumo('4.880,43')
  ]);
  api.desenhar();
  const trp = r.grupos.find(g => g.placa === 'TRP2H05');
  assert.deepEqual(Array.from(trp.itens, d => d.valor), [5, 5, 159]);
  assert.deepEqual(Array.from(trp.itens, d => d.contrato), ['G123-A', '124/2', 'C125']);
  assert.equal(trp.cents, 16900);
  assert.equal(r.soma, 488043);
  assert.equal(r.diferenca, 0);
  assert.equal(r.pendencias.length, 0);
  assert.match(campos.cusRastResumo.textContent, /Diferença \(PDF − reconhecido\): R\$\s*0,00/);
  assert.equal(ctx.db.custos.length, 0);
});

const pdfjsBuild = process.env.FM_PDFJS_BUILD;
test('extrai e confere o GetRelatorioDemonstrativo.pdf com o leitor usado no navegador', {
  skip: !pdfjsBuild && 'Informe FM_PDFJS_BUILD para rodar a regressão com o PDF real'
}, async () => {
  const { api, ctx, campos, salvos } = ambiente();
  ctx.pdfjsLib = require(path.resolve(pdfjsBuild));
  const pdf = fs.readFileSync(path.join(__dirname, '.fixtures', 'GetRelatorioDemonstrativo.pdf'));
  const linhas = await api.linhasPdf(Uint8Array.from(pdf));
  const r = api.carregar(linhas);
  api.desenhar();
  const trp = r.grupos.find(g => g.placa === 'TRP2H05');
  assert.deepEqual(Array.from(r.pendencias), []);
  assert.equal(r.total, 488043);
  assert.equal(r.soma, 488043);
  assert.equal(r.diferenca, 0);
  assert.ok(trp, 'O demonstrativo deve vincular as cobranças à TRP-2H05');
  const valores = Array.from(trp.itens, d => d.valor);
  assert.equal(valores.filter(v => v === 5).length, 2);
  assert.ok(valores.includes(159));
  assert.match(campos.cusRastResumo.textContent, /Diferença \(PDF − reconhecido\): R\$\s*0,00/);
  assert.equal(api.bloqueio(), '');
  assert.equal(ctx.db.custos.length, 0);
  assert.equal(salvos.length, 0);
});

test('valor inteiro ambíguo permanece pendente e impede gravação mesmo com o total conferido', async () => {
  for (const linha of [
    'G123-2 01/10/2026 123 ABC-1234 1 Plano mensal 5',
    item('5', 'G123-2').replace('0,00 5', '5'),
    item('5', 'C124/2').replace('0,00 5', '5,00'),
    'DEF-5G67 Serviço adicional 5'
  ]) {
    const { api, ctx, salvos } = ambiente();
    const r = api.carregar([cab, item(), linha, ...resumo('4.482,43')]);
    assert.equal(r.diferenca, 0);
    assert.equal(r.pendencias.length, 1);
    assert.match(api.bloqueio(), /pendentes/);
    await api.lancar(api.grupos());
    assert.equal(ctx.db.custos.length, 0);
    assert.equal(salvos.length, 0);
  }
});
test('não duplica o mesmo contrato quando o valor inteiro reaparece com centavos', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, item('5'), item('5,00'), ...resumo('10,00')]);
  assert.equal(r.soma, 500);
  assert.equal(r.pendencias.length, 1);
  assert.match(r.pendencias[0].motivo, /repetido/);
});
test('aceita uma casa decimal na leitura alternativa e ignora subtotal e resumo', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, 'ABC-1234 Licença Acesso Gestor 1,5',
    'DEF-5G67 Licença de Uso Omnisafe 47,7', 'SUBTOTAL ABC-1234 1,5',
    'RESUMO', 'ABC-1234 1 1,5', 'DEF-5G67 1 47,7', 'TOTAIS 2 49,2']);
  assert.equal(r.soma, 4920);
  assert.equal(r.total, 4920);
  assert.equal(r.diferenca, 0);
  assert.equal(r.alternativas, 2);
  assert.equal(r.pendencias.length, 0);
  assert.equal(r.grupos[0].itens.length, 1);
  assert.equal(r.grupos[1].itens.length, 1);
});
test('lê contrato quebrado com uma casa decimal sem duplicar a continuação', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, 'G123-1 01/10/2026 123 123456789012 ABC-1234 1 Licença Acesso Gestor',
    '01/10/2026 31/10/2026 0,00 1,5', 'RESUMO', 'TOTAIS 1 1,50']);
  assert.equal(r.soma, 150);
  assert.equal(r.pendencias.length, 0);
  assert.equal(r.grupos[0].itens.length, 1);
});
test('uma casa decimal não libera contratos incompletos nem valores com três casas', () => {
  const { api } = ambiente();
  for (const linha of [
    'G123-1 01/10/2026 123 ABC-1234 1 Licença Acesso Gestor 1,5',
    item('1,555')
  ]) {
    const r = api.carregar([cab, linha, 'RESUMO', 'TOTAIS 1 1,50']);
    assert.equal(r.soma, 0);
    assert.equal(r.pendencias.length, 1);
    assert.notEqual(api.bloqueio(), '');
  }
});
test('não duplica a mesma licença quando o zero final reaparece', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, item('1,5'), item('1,50'), 'RESUMO', 'TOTAIS 2 3,00']);
  assert.equal(r.soma, 150);
  assert.equal(r.grupos[0].itens.length, 1);
  assert.equal(r.pendencias.length, 1);
  assert.match(r.pendencias[0].motivo, /repetido/);
});
test('lê um contrato quebrado em duas linhas sem somar duas vezes', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, 'G123-1 01/10/2026 123 123456789012 ABC-1234 1 Plano mensal',
    '01/10/2026 31/10/2026 0,00 103,45', 'RESUMO', 'TOTAIS 1 103,45']);
  assert.equal(r.soma, 10345);
  assert.equal(r.pendencias.length, 0);
  assert.equal(r.grupos[0].itens.length, 1);
});
test('não soma subtotais e mantém leitura alternativa fora do resumo', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, 'ABC1234 Mensalidade 1234,56', 'SUBTOTAL ABC1234 1234,56',
    'TOTAL GERAL 1.234,56']);
  assert.equal(r.soma, 123456);
  assert.equal(r.total, 123456);
  assert.equal(r.pendencias.length, 0);
});
test('diferença de R$ 103,45 aparece e bloqueia qualquer gravação', async () => {
  const { api, ctx, salvos, campos } = ambiente();
  const r = api.carregar([cab, item(), ...resumo('4.585,88')]);
  assert.equal(r.diferenca, 10345);
  api.desenhar();
  assert.match(campos.cusRastResumo.textContent, /103,45/);
  assert.equal(campos.cusRastLancarSel.disabled, true);
  assert.match(campos.cusRastLinhas.innerHTML, /data-rast-lancar="0" disabled/);
  await api.lancar(api.grupos());
  assert.equal(ctx.db.custos.length, 0);
  assert.equal(salvos.length, 0);
});
test('selecionar todos e desmarcar um veículo grava apenas o marcado', async () => {
  const { api, ctx, salvos, campos, eventos, iniciar } = ambiente();
  assert.doesNotMatch(iniciar().innerHTML, /Lançar todos/);
  api.carregar([cab, item(), 'DEF 5G67 Serviço adicional 103,45', ...resumo('4.585,88')]);
  api.desenhar();
  const mudar = target => eventos.change({ target });
  const confirmar = () => eventos.click({ target: { closest: () => ({ id: 'cusRastLancarSel', dataset: {} }) } });
  mudar({ id: 'cusRastTodos', checked: true });
  assert.equal(campos.cusRastTodos.checked, true);
  mudar({ dataset: { rastSel: '1' }, checked: false });
  assert.equal(campos.cusRastTodos.indeterminate, true);
  confirmar();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ctx.db.custos.map(c => c.veiculo), ['ABC-1234']);
  assert.equal(api.grupos().length, 1);
  assert.equal(api.grupos()[0].veiculo, 'DEF-5G67');
  assert.equal(campos.cusRastLancarSel.disabled, true);
  confirmar();
  assert.equal(salvos.length, 1);
});
test('item ilegível não desaparece: mostra texto escapado e bloqueia mesmo com totais iguais', async () => {
  const { api, campos, salvos } = ambiente();
  const r = api.carregar([cab, item(), 'DEF-5G67 <script> cobrança ilegível', ...resumo('4.482,43')]);
  assert.equal(r.pendencias.length, 1);
  api.desenhar();
  assert.match(campos.cusRastPendencias.innerHTML, /&lt;script&gt;/);
  assert.match(campos.cusRastPendencias.innerHTML, /Linha extraída 3/);
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 0);
});
test('total ausente e totais conflitantes impedem a confirmação', async () => {
  const { api, salvos } = ambiente();
  api.carregar([cab, item()]);
  assert.match(api.bloqueio(), /não identificado/);
  await api.lancar(api.grupos());
  const r = api.carregar([cab, item(), 'RESUMO', 'TOTAIS 1 4.585,88', 'TOTAIS 1 4.482,43']);
  assert.equal(r.pendencias.length, 1);
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 0);
});
test('não duplica o mesmo contrato repetido e exige conferência', () => {
  const { api } = ambiente();
  const r = api.interpretar([cab, item('103,45'), item('103,45'), 'RESUMO', 'TOTAIS 2 206,90']);
  assert.equal(r.soma, 10345);
  assert.equal(r.grupos[0].itens.length, 1);
  assert.equal(r.pendencias.length, 1);
  assert.match(r.pendencias[0].motivo, /repetido/);
});
test('edição manual para fechar a diferença não libera uma leitura divergente', async () => {
  const { api, salvos } = ambiente();
  api.carregar([cab, item(), ...resumo('4.585,88')]);
  api.editar(458588);
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 0);
});
test('leitura conferida também bloqueia valores editados até restaurar o original', async () => {
  const { api, salvos } = ambiente();
  api.carregar([cab, item(), ...resumo('4.482,43')]);
  api.editar(1);
  assert.match(api.bloqueio(), /Valor editado/);
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 0);
  api.editar(448243);
  assert.equal(api.bloqueio(), '');
});
test('lançamentos parciais mantêm conferência original e proteção contra repetição', async () => {
  const { api, ctx, salvos } = ambiente();
  api.carregar([cab, item(), 'DEF-5G67 Serviço adicional 103,45', ...resumo('4.585,88')]);
  await api.lancar([api.grupos()[0]]);
  assert.equal(salvos.length, 1);
  assert.equal(ctx.db.custos.length, 1);
  assert.equal(ctx.db.custos[0].valor, 4482.43);
  assert.equal(api.grupos().length, 1);
  assert.equal(api.bloqueio(), '');
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 2);
  assert.equal(ctx.db.custos.length, 2);
  api.carregar([cab, item(), 'DEF-5G67 Serviço adicional 103,45', ...resumo('4.585,88')]);
  await api.lancar(api.grupos());
  assert.equal(salvos.length, 2);
  assert.equal(ctx.db.custos.length, 2);
});
test('excluir da prévia não altera o total reconhecido nem custos existentes', () => {
  const { api, ctx, campos } = ambiente();
  api.carregar([cab, item(), 'DEF-5G67 Serviço adicional 103,45', ...resumo('4.585,88')]);
  api.excluir(); api.desenhar();
  assert.equal(api.bloqueio(), '');
  assert.match(campos.cusRastResumo.textContent, /4\.585,88/);
  assert.equal(api.grupos().length, 1);
  assert.equal(ctx.db.custos.length, 0);
});
