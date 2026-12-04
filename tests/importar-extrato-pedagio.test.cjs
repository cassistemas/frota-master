/* Executar: node --test tests/importar-extrato-pedagio.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fonte = fs.readFileSync(path.join(__dirname, '..', 'importar-extrato-pedagio.js'), 'utf8');
function planilha(outros, passagens = [['ABC-1234', 'tag1', '10/01/2026 10:00', 'R1', 'P1', 100, 'CAMINHAO']]) {
  const resumo = new Map();
  for (const r of passagens) {
    const key = r[0] + '|' + r[6], x = resumo.get(key) || [r[0], r[6], 0, 0];
    x[2]++; x[3] += r[5]; resumo.set(key, x);
  }
  const Sheets = {
    PASSAGENS_PEDAGIO: { rows: [['PLACA', 'TAG', 'DATA', 'RODOVIA', 'PRACA', 'VALOR', 'CATEGORIA'], ...passagens] },
    RESUMO_PASSAGENS_PEDAGIO: { rows: [['PLACA', 'CATEGORIA', 'PASSAGENS', 'VALOR'], ...resumo.values()] }
  };
  if (outros) Sheets.OUTROS_SERVICOS = { rows: outros };
  return { Sheets };
}
const cab = ['PLACA', 'DATA', 'DESCRICAO', 'VALOR'];
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function ambiente(ok = true) {
  const campos = {}, salvos = [], avisos = [], escritas = [];
  let documentos = new Map();
  const colecao = { doc: id => ({ id, parent: colecao }) };
  const ctx = { console, db: { custos: [], veiculos: [{ vplaca: 'ABC-1234' }, { vplaca: 'XYZ9999' }] },
    document: { readyState: 'loading', addEventListener() {}, getElementById(id) {
      return campos[id] ||= { textContent: '', innerHTML: '', hidden: false, closest() { return {}; } };
    } },
    XLSX: { utils: { sheet_to_json: sh => sh.rows.map(r => [...r]), encode_cell: () => 'A1' },
      SSF: { parse_date_code(serial, options) {
        // Valores conhecidos do Excel; não reproduz o conversor usado pelo importador.
        const value = serial + (options.date1904 ? 1462 : 0);
        if (Math.floor(value) === 46032) return { y: 2026, m: 1, d: 10 };
        if (Math.floor(value) === 46033) return { y: 2026, m: 1, d: 11 };
        if (value === 60) return { y: 1900, m: 2, d: 29 };
        return null;
      } }
    },
    fmModuloCarregado: () => true, fmModulosCarregados: { custos: true }, auth: { currentUser: { uid: 'u' } },
    confirm: () => true, alert: msg => avisos.push(msg),
    salvarNuvem: () => assert.fail('O pedágio não deve usar a fila geral'),
    dbCloud: {
      collection(nome) {
        assert.equal(nome, 'frota');
        return colecao;
      },
      async runTransaction(callback) {
        const leituras = [], alteracoes = [];
        salvos.push(leituras);
        const resultado = await callback({
          async get({ id }) {
            leituras.push(id);
            assert.match(id, /^custos(?:_parte_\d+)?$/);
            return { exists: documentos.has(id), data: () => documentos.get(id) };
          },
          set({ id }, payload, opcoes) {
            assert.match(id, /^custos(?:_parte_\d+)?$/);
            alteracoes.push(() => documentos.set(id, opcoes?.merge ? { ...documentos.get(id), ...payload } : payload));
          },
          delete({ id }) { alteracoes.push(() => documentos.delete(id)); }
        });
        if (typeof ok === 'function') await ok();
        else if (!ok) throw Object.assign(new Error('Acesso negado'), { code: 'permission-denied' });
        alteracoes.forEach(gravar => gravar());
        if (alteracoes.length) {
          const ref = colecao.doc('custos');
          const snapshot = r => ({ exists: documentos.has(r.id), data: () => documentos.get(r.id) });
          escritas.push((await ctx.FMCustosBanco.ler(ref, snapshot(ref), snapshot)).lista);
        }
        return resultado;
      }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'custos-banco.js'), 'utf8'), ctx);
  const a = html.indexOf('window.fmSalvarPedagioImportado ='), b = html.indexOf('// A tela do modulo esta aberta?', a);
  assert.ok(a >= 0 && b > a);
  vm.runInContext(html.slice(a, b), ctx);
  const acesso = `window.pedagioTeste = { ler:ler, previa:previa, confirmar:confirmar, confirmarResumo:confirmarResumo, desenhar:desenhar,
    carregar:function(wb) { var r = ler(wb, 'Extrato_397619.xlsx'); grupos = r.grupos; divergencias = r.divergencias; arquivo = 'Extrato_397619.xlsx'; return r; },
    data:function(p,d) { datasDevolucao[p] = d; }, mes:function(p,m) { competencias[p] = m; },
    dataResumo:function(i,d) { datasResumo[i] = d; }
  };`;
  vm.runInContext(fonte.replace('  function iniciar() {', acesso + '\n  function iniciar() {'), ctx);
  return { ctx, api: ctx.pedagioTeste, salvos, avisos, campos, escritas, prepararBanco: dados => { documentos.set('custos', { dados }); } };
}
test('scripts mantêm sintaxe válida', () => {
  new vm.Script(fonte);
  new vm.Script(fs.readFileSync(path.join(__dirname, '..', 'custos-frota.js'), 'utf8'));
});
test('abate devoluções positivas da mesma placa e mantém resumo de passagens separado', () => {
  const { api } = ambiente();
  const r = api.ler(planilha([cab, ['abc1234', '11/01/2026', 'EIXO SUSPENSO', '17,29'], ['XYZ-9999', '12/01/2026', 'DEVOLUCAO', 5]]), 'a.xlsx');
  const a = api.previa(r.grupos.find(g => g.placa === 'ABC1234'));
  const b = api.previa(r.grupos.find(g => g.placa === 'XYZ9999'));
  assert.equal(a.bruto, 10000); assert.equal(a.devolucoes, 1729); assert.equal(a.liquido, 8271);
  assert.equal(b.bruto, 0); assert.equal(b.liquido, -500);
  assert.equal(r.divergencias.length, 0);
  assert.equal(a.detalhes[1].original.DESCRICAO, 'EIXO SUSPENSO');
});
test('aceita dia e mês sem zero à esquerda nas passagens e devoluções', () => {
  const { api, salvos } = ambiente();
  for (const mes of ['1', '2', '10', '11']) {
    const wb = planilha([cab, ['ABC1234', `1/${mes}/2026 09:30:00`, 'EIXO SUSPENSO', 10]],
      [['ABC-1234', 'tag1', `2/${mes}/2026 10:00:00`, 'R1', 'P1', 100, 'CAMINHAO']]);
    const g = api.ler(wb, 'a.xlsx').grupos[0];
    const esperado = `2026-${mes.padStart(2, '0')}`;
    assert.equal(g.detalhes[0].data, esperado + '-02');
    assert.equal(g.detalhes[1].data, esperado + '-01');
    assert.equal(api.previa(g).mes, esperado);
    assert.equal(api.previa(g).liquido, 9000);
  }
  assert.equal(salvos.length, 0);
});
test('aceita datas seriais do Excel, inclusive no calendário 1904', () => {
  const { api } = ambiente();
  for (const date1904 of [false, true]) {
    const ajuste = date1904 ? 1462 : 0;
    const wb = planilha([cab, ['ABC1234', 46033.5 - ajuste, 'EIXO SUSPENSO', 10]],
      [['ABC-1234', 'tag1', 46032.25 - ajuste, 'R1', 'P1', 100, 'CAMINHAO']]);
    wb.Workbook = { WBProps: { date1904 } };
    const g = api.ler(wb, 'a.xlsx').grupos[0];
    assert.equal(g.detalhes[0].data, '2026-01-10');
    assert.equal(g.detalhes[1].data, '2026-01-11');
    assert.equal(api.previa(g).liquido, 9000);
  }
});
test('aceita data ISO sem confundir mês e dia', () => {
  const { api } = ambiente();
  const wb = planilha([cab, ['ABC1234', '2026-02-03T09:30:00', 'EIXO SUSPENSO', 10]],
    [['ABC-1234', 'tag1', '2026-02-04 10:00:00', 'R1', 'P1', 100, 'CAMINHAO']]);
  const g = api.ler(wb, 'a.xlsx').grupos[0];
  assert.equal(g.detalhes[0].data, '2026-02-04');
  assert.equal(g.detalhes[1].data, '2026-02-03');
});
test('datas impossíveis continuam bloqueadas com aba, linha e valor no aviso', () => {
  const { api, salvos } = ambiente();
  assert.throws(() => api.ler(planilha([cab, ['ABC1234', '31/02/2026', 'EIXO SUSPENSO', 10]]), 'a.xlsx'),
    /OUTROS_SERVICOS, linha 2: data.*31\/02\/2026/);
  for (const valor of ['29/02/2026', '2026-13-01', 60]) {
    const wb = planilha(null, [['ABC-1234', 'tag1', valor, 'R1', 'P1', 100, 'CAMINHAO']]);
    assert.throws(() => api.ler(wb, 'a.xlsx'), /PASSAGENS_PEDAGIO, linha 2: data/);
  }
  assert.equal(salvos.length, 0);
});
test('diagnóstico diferencia valor inválido de data inválida nas passagens', () => {
  const { api } = ambiente();
  const wb = planilha(null, [['ABC-1234', 'tag1', '10/01/2026', 'R1', 'P1', 0, 'CAMINHAO']]);
  assert.throws(() => api.ler(wb, 'a.xlsx'), /PASSAGENS_PEDAGIO, linha 2: valor.*"0"/);
});
test('encontra cabeçalhos abaixo de títulos e normaliza acentos, espaços e caixa sem gravar a prévia', () => {
  const { api, ctx, salvos } = ambiente();
  const wb = planilha([
    ['Serviços do extrato'], [], [' Placa   Veículo ', 'Data', 'Descrição', 'Valor Total'],
    ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 12.34]
  ]);
  wb.Sheets.PASSAGENS_PEDAGIO.rows.splice(0, 1, ['Extrato de pedágios'], [],
    [' placa ', ' Tag ', '\u00a0Data\u00a0', 'Rodovia', 'Praça ', 'Valor', 'Categoria']);
  wb.Sheets.RESUMO_PASSAGENS_PEDAGIO.rows.splice(0, 1, [], ['Resumo do período'],
    [' Placa ', 'categoria', ' Passagens ', 'Valor']);
  const r = api.carregar(wb);
  const x = api.previa(r.grupos[0]);
  assert.equal(x.detalhes[0].praca, 'P1');
  assert.equal(x.detalhes[1].linha, 4);
  assert.equal(x.detalhes[1].original['DESCRIÇÃO'], 'EIXO SUSPENSO');
  assert.equal(x.liquido, 8766);
  assert.equal(r.divergencias.length, 0);
  assert.equal(ctx.db.custos.length, 0);
  assert.equal(salvos.length, 0);
});

test('informa somente as colunas ausentes na aba que não tem cabeçalho completo', () => {
  const { api, salvos } = ambiente();
  const wb = planilha();
  wb.Sheets.PASSAGENS_PEDAGIO.rows.splice(0, 1, ['Título'], ['PLACA', '', 'DATA', 'RODOVIA', 'Praça', '', 'CATEGORIA']);
  assert.throws(() => api.ler(wb, 'a.xls'), /aba PASSAGENS_PEDAGIO: TAG, VALOR\. Nenhum lançamento foi salvo\./);
  wb.Sheets.PASSAGENS_PEDAGIO = planilha().Sheets.PASSAGENS_PEDAGIO;
  wb.Sheets.RESUMO_PASSAGENS_PEDAGIO.rows[0][2] = '';
  assert.throws(() => api.ler(wb, 'a.xls'), /aba RESUMO_PASSAGENS_PEDAGIO: PASSAGENS\./);
  assert.equal(salvos.length, 0);
});

test('mantém a linha real do erro quando a planilha tem títulos e linhas em branco', () => {
  const { api } = ambiente();
  const wb = planilha();
  const rows = wb.Sheets.PASSAGENS_PEDAGIO.rows;
  rows.unshift(['Extrato'], []);
  rows.splice(3, 0, []);
  rows[4][2] = 'data incorreta';
  assert.throws(() => api.ler(wb, 'a.xls'), /PASSAGENS_PEDAGIO, linha 5: data.*data incorreta/);
});

test('extratos sem OUTROS_SERVICOS continuam com valor bruto', () => {
  const { api } = ambiente();
  const x = api.previa(api.ler(planilha(), 'a.xlsx').grupos[0]);
  assert.equal(x.liquido, 10000); assert.equal(x.devolucoes, 0);
});
test('devolução sem data exige data real informada e competência explícita para meses mistos', () => {
  const { api } = ambiente();
  const g = api.carregar(planilha([cab, ['ABC1234', '', 'EIXO SUSPENSO', 10]])).grupos[0];
  assert.equal(api.previa(g).dataOk, false);
  api.data(g.id, '2026-02-30'); assert.equal(api.previa(g).dataOk, false);
  api.data(g.id, '2026-02-10'); assert.equal(api.previa(g).dataOk, true);
  assert.equal(api.previa(g).mes, '');
  api.mes(g.id, '2026-02'); assert.equal(api.previa(g).mes, '2026-02');
});
test('valida placa, valor e duplicatas de devolução antes de qualquer gravação', () => {
  const { api, salvos } = ambiente();
  for (const row of [['', '11/01/2026', 'EIXO SUSPENSO', 10], ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 'abc']]) {
    assert.throws(() => api.ler(planilha([cab, row]), 'a.xlsx'));
  }
  const row = ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 10];
  assert.throws(() => api.ler(planilha([cab, row, row]), 'a.xlsx'), /indistinguíveis/);
  assert.equal(salvos.length, 0);
});
test('valores não positivos não viram devoluções e geram aviso', () => {
  const { api } = ambiente();
  const r = api.ler(planilha([cab, ['ABC1234', '11/01/2026', 'SERVICO', -10]]), 'a.xlsx');
  assert.equal(api.previa(r.grupos[0]).liquido, 10000);
  assert.equal(r.avisos.length, 1);
});
test('confirma valor líquido com rastreabilidade e bloqueia reimportação mesmo renomeada', async () => {
  const { api, ctx, salvos } = ambiente();
  const wb = planilha([cab, ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 17.29]]);
  api.carregar(wb);
  assert.equal(ctx.db.custos.length, 0);
  await api.confirmar(0);
  assert.equal(ctx.db.custos.length, 1);
  const registro = ctx.db.custos[0];
  assert.equal(registro.valor, 82.71);
  assert.equal(registro.valorDevolucoesPedagio, 17.29);
  assert.equal(registro.detalhesPedagio[1].valor, -17.29);
  assert.equal(registro.detalhesPedagio[1].original.DESCRICAO, 'EIXO SUSPENSO');
  assert.equal(salvos.length, 1);
  const g = api.ler(wb, 'renomeado.xlsx').grupos[0];
  assert.equal(api.previa(g).detalhes.length, 0);
  await api.confirmar(0);
  assert.equal(ctx.db.custos.length, 1);
});
test('passagens já importadas recebem somente o crédito pendente sem alterar o custo anterior', async () => {
  const { api, ctx } = ambiente();
  const original = api.ler(planilha(), 'antigo.xlsx').grupos[0].detalhes[0];
  ctx.db.custos.push({ id: 'antigo', origem: 'pedagio_importado', veiculo: 'ABC-1234', valor: 100, detalhesPedagio: [original] });
  api.carregar(planilha([cab, ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 17.29]]));
  await api.confirmar(0);
  assert.equal(ctx.db.custos.length, 2);
  assert.equal(ctx.db.custos[0].valor, 100);
  assert.equal(ctx.db.custos[1].valor, -17.29);
  assert.equal(ctx.db.custos[1].detalhesPedagio.length, 1);
});
test('créditos iguais ao bruto mantêm lançamento zero e consomem as referências', async () => {
  const { api, ctx } = ambiente();
  const wb = planilha([cab, ['ABC1234', '11/01/2026', 'EIXO SUSPENSO', 100]]);
  api.carregar(wb); await api.confirmar(0);
  assert.equal(ctx.db.custos[0].valor, 0);
  assert.equal(api.previa(api.ler(wb, 'a.xlsx').grupos[0]).detalhes.length, 0);
});
test('duas placas aguardam separadamente, sem reenviar nem gravar outros módulos', async () => {
  const retornos = [], status = [];
  const { api, ctx, campos, salvos, escritas, prepararBanco } = ambiente(() => new Promise((resolve, reject) => retornos.push({ resolve, reject })));
  ctx.statusNuvem = mensagem => status.push(mensagem);
  const outroCusto = { id: 'já-no-banco', valor: 55 };
  prepararBanco([outroCusto]);
  ctx.db.preLancamentos = [{ id: 'pendente-local' }];
  const r = api.carregar(planilha(null, [
    ['ABC-1234', 'tag1', '10/11/2026', 'R1', 'P1', 100, 'CAMINHAO'],
    ['XYZ9999', 'tag2', '11/11/2026', 'R2', 'P2', 65, 'CAMINHAO']
  ]));
  const primeira = api.confirmar(0);
  assert.deepEqual(status, ['Salvando no banco...']);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(campos.cusPedResumo.textContent, /^Salvando no banco… ABC-1234/);
  assert.match(campos.cusPedLinhas.innerHTML, /ABC1234.*Aguardando confirmação do banco/);
  assert.match(campos.cusPedLinhas.innerHTML, /XYZ9999/);
  assert.equal(campos.cusPedArquivo.disabled, true);
  assert.equal(ctx.db.custos.length, 0);
  await api.confirmar(0);
  await api.confirmar(1);
  assert.equal(salvos.length, 1);
  assert.equal(status.length, 1);
  retornos[0].resolve();
  await primeira;
  assert.equal(status.at(-1), 'Salvo e confirmado no banco de dados');
  assert.match(campos.cusPedResumo.textContent, /^ABC-1234: lançamento confirmado no banco/);
  assert.doesNotMatch(campos.cusPedLinhas.innerHTML, /ABC1234/);
  assert.match(campos.cusPedLinhas.innerHTML, /XYZ9999/);
  assert.equal(campos.cusPedArquivo.disabled, false);

  const segunda = api.confirmar(1);
  assert.equal(status.at(-1), 'Salvando no banco...');
  await new Promise(resolve => setImmediate(resolve));
  retornos[1].reject(Object.assign(new Error('Acesso negado'), { code: 'permission-denied' }));
  await segunda;
  assert.match(status.at(-1), /Não foi possível confirmar o pedágio no banco/);
  assert.match(campos.cusPedResumo.textContent, /XYZ9999: não foi possível salvar.*O banco recusou o acesso/);
  assert.doesNotMatch(campos.cusPedResumo.textContent, /permission-denied/);
  assert.equal(api.previa(r.grupos[1]).detalhes.length, 1);
  assert.equal(ctx.db.custos.length, 1);
  assert.equal(escritas.length, 1);

  const tentativa = api.confirmar(1);
  await new Promise(resolve => setImmediate(resolve));
  retornos[2].resolve();
  await tentativa;
  assert.equal(campos.cusPedLinhas.innerHTML, '');
  assert.deepEqual(salvos, [['custos'], ['custos', 'custos_parte_1'], ['custos', 'custos_parte_1']]);
  assert.deepEqual(Array.from(escritas[1], c => c.id === outroCusto.id ? c.id : c.veiculo), ['já-no-banco', 'ABC-1234', 'XYZ9999']);
  assert.equal(ctx.db.preLancamentos[0].id, 'pendente-local');
});

test('reconcilia passagem já confirmada em outra sessão sem gravar duplicatas', async () => {
  const { api, ctx, prepararBanco, escritas, campos } = ambiente();
  const r = api.carregar(planilha(null, [
    ['ABC-1234', 'tag1', '10/01/2026', 'R1', 'P1', 100, 'CAMINHAO'],
    ['ABC-1234', 'tag1', '11/01/2026', 'R1', 'P1', 50, 'CAMINHAO']
  ]));
  prepararBanco([{ id: 'outra-sessao', origem: 'pedagio_importado', detalhesPedagio: [r.grupos[0].detalhes[0]] }]);
  await api.confirmar(0);
  assert.match(campos.cusPedResumo.textContent, /banco já tem itens/);
  assert.equal(escritas.length, 0);
  assert.equal(api.previa(r.grupos[0]).liquido, 5000);
  await api.confirmar(0);
  assert.equal(ctx.db.custos[1].valor, 50);
  assert.equal(escritas[0].length, 2);
});

test('diferença sem detalhe usa o mesmo envio e não duplica a referência do resumo', async () => {
  const { api, prepararBanco, escritas, campos } = ambiente();
  const wb = planilha();
  wb.Sheets.RESUMO_PASSAGENS_PEDAGIO.rows[1] = ['ABC-1234', 'CAMINHAO', 2, 120];
  api.carregar(wb);
  await api.confirmarResumo(0);
  assert.equal(escritas.length, 0);
  api.dataResumo(0, '2026-02-01');
  prepararBanco([{ id: 'resumo-remoto', origem: 'pedagio_resumo', referenciaResumo: 'extrato-397619|ABC1234|CAMINHAO' }]);
  await api.confirmarResumo(0);
  assert.equal(escritas.length, 0);
  assert.equal(campos.cusPedResumoLinhas.innerHTML, '');
  assert.match(campos.cusPedDivergencias.innerHTML, /\(lançado\)/);
});
test('apuração financeira conserva créditos negativos, zero e o filtro de datas', () => {
  const ctx = { console, db: { custos: [
    { id: 'credito', origem: 'pedagio_importado', valor: -10, detalhesPedagio: [{ data: '2026-01-11', valor: -10 }] },
    { id: 'zero', origem: 'pedagio_importado', valor: 0, detalhesPedagio: [{ data: '2026-01-10', valor: 10 }, { data: '2026-01-11', valor: -10 }] },
    { id: 'fora', origem: 'pedagio_importado', valor: 20, detalhesPedagio: [{ data: '2025-12-01', valor: 20 }] }
  ] }, document: { readyState: 'loading', addEventListener() {}, getElementById(id) {
    return { value: id === 'cusFiltroInicio' ? '2026-01-01' : id === 'cusFiltroFim' ? '2026-01-31' : '' };
  } } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'custos-frota.js'), 'utf8'), ctx);
  const itens = ctx.FMCustosAPI.todosBase();
  assert.equal(itens.find(x => x.id === 'credito').valor, -10);
  assert.equal(itens.find(x => x.id === 'zero').valor, 0);
  assert.equal(itens.some(x => x.id === 'fora'), false);
});
