const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function modulo(document, window = {}) {
  window.document = document;
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'licenciamento.js'), 'utf8');
  vm.runInNewContext(fonte, { window, document, Option: function (text, value) { Object.assign(this, { text, value }); } });
  return window.FMLicenciamento;
}

function formulario(window) {
  const elementos = new Map();
  const campo = id => {
    if (!elementos.has(id)) {
      const eventos = new Map();
      elementos.set(id, {
        value: '', style: {}, selectionStart: 0, selectionEnd: 0,
        addEventListener: (tipo, fn) => eventos.set(tipo, fn),
        disparar: (tipo, evento) => eventos.get(tipo)?.(evento),
        setSelectionRange(inicio, fim) { this.selectionStart = inicio; this.selectionEnd = fim; },
        replaceChildren(...opcoes) { this.opcoes = opcoes; this.value = opcoes[0]?.value ?? ''; },
      });
    }
    return elementos.get(id);
  };
  let ligar;
  const api = modulo({ getElementById: campo, addEventListener: (tipo, fn) => { if (tipo === 'DOMContentLoaded') ligar = fn; } }, window);
  ligar();

  function inserir(id, texto, inputType = 'insertText') {
    const input = campo(id);
    const inicio = input.selectionStart, fim = input.selectionEnd;
    input.value = input.value.slice(0, inicio) + texto + input.value.slice(fim);
    input.setSelectionRange(inicio + texto.length, inicio + texto.length);
    input.disparar('input', { inputType });
  }
  function colar(id, texto) {
    let cancelado = false;
    campo(id).disparar('paste', {
      clipboardData: { getData: () => texto }, preventDefault: () => { cancelado = true; },
    });
    if (!cancelado) inserir(id, texto, 'insertFromPaste');
  }
  const valor = id => campo(id).value.replace(/\s/g, ' ');
  return { api, campo, inserir, colar, valor };
}

test('formata IPVA e taxa a cada dígito e atualiza o total sem sair do campo', () => {
  const { inserir, valor, campo } = formulario();
  const exemplos = ['R$ 0,02', 'R$ 0,25', 'R$ 2,57', 'R$ 25,78', 'R$ 257,86'];
  Array.from('25786').forEach((digito, i) => {
    inserir('lipva', digito);
    assert.equal(valor('lipva'), exemplos[i]);
    assert.equal(valor('lvalor'), exemplos[i]);
  });
  for (const digito of '11409') inserir('ltaxa', digito);
  assert.equal(valor('ltaxa'), 'R$ 114,09');
  assert.equal(valor('lvalor'), 'R$ 371,95');

  const ipva = campo('lipva');
  const valoresAposApagar = ['R$ 25,78', 'R$ 2,57', 'R$ 0,25', 'R$ 0,02', ''];
  const totaisAposApagar = ['R$ 139,87', 'R$ 116,66', 'R$ 114,34', 'R$ 114,11', 'R$ 114,09'];
  valoresAposApagar.forEach((esperado, i) => {
    const fim = ipva.value.length;
    ipva.setSelectionRange(fim - 1, fim);
    inserir('lipva', '', 'deleteContentBackward');
    assert.equal(valor('lipva'), esperado);
    assert.equal(valor('lvalor'), totaisAposApagar[i]);
  });
});

test('aceita colagem em reais sem deslocar centavos e mantém a máscara para dígitos soltos', () => {
  const { colar, valor } = formulario();
  colar('lipva', 'R$ 1.234,56');
  colar('ltaxa', '11409');
  assert.equal(valor('lipva'), 'R$ 1.234,56');
  assert.equal(valor('lvalor'), 'R$ 1.348,65');
  colar('lipva', '257,8');
  assert.equal(valor('lipva'), 'R$ 257,80');
  assert.equal(valor('lvalor'), 'R$ 371,89');
  colar('ltaxa', '-114,09');
  assert.equal(valor('ltaxa'), 'R$ 114,09');
});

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

test('atualiza as placas elegíveis sem perder a seleção durante a leitura dos veículos', () => {
  const window = { db: { veiculos: [{ vplaca: 'TRO4E59' }] } };
  const { api, campo } = formulario(window);
  const seletor = campo('lveiculo');
  seletor.value = 'TRO4E59';
  window.db.veiculos.push({ vplaca: 'TRP2H05' }, { vplaca: 'VEN1D23', vstatus: 'Vendido' });
  api.atualizarVeiculos();
  assert.equal(seletor.value, 'TRO4E59');
  assert.match(seletor.innerHTML, /value="TRP2H05"/);
  assert.doesNotMatch(seletor.innerHTML, /VEN1D23/);
  window.db.veiculos.shift();
  api.atualizarVeiculos();
  assert.equal(seletor.value, 'TRO4E59');
  assert.match(seletor.innerHTML, /TRO4E59 \(fora da lista ativa\)/);
});

test('distingue envio pendente de confirmação e ignora retornos de um lançamento anterior', () => {
  const { api, campo } = formulario({ fmModuloCarregado: () => true });
  const aviso = campo('lStatusSalvamento');
  const primeiro = api.acompanharSalvamento({ lveiculo: 'TRO4E59' });
  primeiro('pendente');
  assert.match(aviso.textContent, /TRO4E59: Aguardando confirmação/);
  const segundo = api.acompanharSalvamento({ lveiculo: 'TRP2H05' });
  segundo('fila');
  primeiro('confirmado');
  assert.match(aviso.textContent, /TRP2H05: .*envio ainda está pendente/);
  segundo('confirmado');
  assert.match(aviso.textContent, /TRP2H05: Salvo e confirmado/);
});

test('salva duas placas pelo formulário e pelo escritor existente, sem duplicar os pré-lançamentos', async () => {
  const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
  const trecho = (inicio, fim) => {
    const html = ler('index.html');
    const de = html.indexOf(inicio);
    const ate = html.indexOf(fim, de);
    assert.ok(de >= 0 && ate > de);
    return html.slice(de, ate);
  };
  const db = { licenciamento: [], preLancamentos: [], custos: [], veiculos: [{ vplaca: 'TRO4E59' }, { vplaca: 'TRP2H05' }] };
  const carregados = { licenciamento: false, custos: true, preLancamentos: true };
  const gravacoes = [], paginas = [];
  let proximoId = 0;
  const window = {
    db, fmModulosCarregados: carregados, fmAssinaturasBanco: {},
    fmModuloCarregado: mod => carregados[mod] === true,
    fmGravarPreLicenciamentoFaltantes: async encontrar => {
      const novos = encontrar(db.preLancamentos, db.custos, db.licenciamento);
      if (novos.length) {
        db.preLancamentos = db.preLancamentos.concat(novos);
        gravacoes.push(['preLancamentos', db.preLancamentos]);
        window.FMLicenciamento.atualizarSituacaoPre();
      }
    },
    proPaginar: (...args) => paginas.push(args),
  };
  const { api, campo } = formulario(window);
  const context = vm.createContext({
    db, window, auth: { currentUser: {} }, setTimeout, clearTimeout, console,
    document: { readyState: 'loading', addEventListener() {}, getElementById: campo },
    dbCloud: { collection: () => ({ doc: mod => ({ set: async payload => { gravacoes.push([mod, payload.dados]); } }) }) },
    fmAssinaturaModulo: JSON.stringify, fmFilaLer: () => [], fmFilaAdicionar() {}, fmFilaRemover() {}, statusNuvem() {},
    fmNovoRegistroId: () => `lic-${++proximoId}`,
    alert: texto => assert.fail(texto),
  });
  vm.runInContext(ler('competencia-despesas.js'), context);
  vm.runInContext(ler('custos-frota.js'), context);
  vm.runInContext(trecho('function salvarNuvem(', '// Edicao pontual de um custo existente.'), context);
  vm.runInContext(trecho('function fmPrepararRegistro(', 'function fmTextoChave('), context);
  vm.runInContext(trecho('function salvar(mod,', 'function feriasParaUtc('), context);
  vm.runInContext(trecho('function limparForm(', 'function editar('), context);
  window.salvar = context.salvar;
  window.limparForm = context.limparForm;

  function preencher(placa) {
    Object.entries(dados({ lveiculo: placa, lmeses: '1' })).forEach(([id, valor]) => { campo(id).value = valor; });
  }
  preencher('TRO4E59');
  assert.equal(campo('btn_salvar_licenciamento').disabled, true);
  assert.equal(api.salvar(), false);
  assert.equal(context.salvar('licenciamento', [], 'l_idx'), false);
  assert.equal(db.licenciamento.length, 0);
  assert.equal(gravacoes.length, 0);
  carregados.licenciamento = true;
  api.render();
  assert.equal(campo('btn_salvar_licenciamento').disabled, false);
  const primeiroEnvio = api.salvar();
  assert.match(campo('lStatusSalvamento').textContent, /TRO4E59: Enviando/);
  assert.equal(await primeiroEnvio, true);

  campo('lFiltroPlaca').value = 'TRO4E59';
  campo('lFiltroAno').value = '2027';
  preencher('TRP2H05');
  campo('lano').value = '2028';
  carregados.custos = false;
  assert.equal(await api.salvar(), true);
  assert.match(campo('lStatusSalvamento').textContent, /TRP2H05: Salvo e confirmado/);
  assert.match(campo('lStatusPreLancamento').textContent, /aguardando a sincronização/);
  assert.equal(campo('lAbrirPreLancamento').hidden, true);
  assert.equal(db.preLancamentos.length, 1);
  carregados.custos = true;
  await window.FMCustosAPI.conciliarPreLicenciamento();
  assert.match(campo('lStatusPreLancamento').textContent, /disponível para conferência/);
  assert.equal(campo('lAbrirPreLancamento').hidden, false);
  assert.equal(campo('lFiltroPlaca').value, '');
  assert.equal(campo('lFiltroAno').value, '');
  assert.match(campo('listaLicenciamento').innerHTML, /^<tr><td>TRO4E59<\/td>[\s\S]*<tr><td>TRP2H05<\/td>/);
  assert.deepEqual(paginas, [['listaLicenciamento', 'ultima'], ['listaLicenciamento', 'ultima']]);
  api.aposSalvar(false);
  assert.match(campo('listaLicenciamento').innerHTML, /^<tr><td>TRO4E59<\/td>[\s\S]*<tr><td>TRP2H05<\/td>/);
  assert.equal(paginas.length, 2);
  assert.deepEqual(db.licenciamento.map(x => [x._rid, x.lveiculo, x.lano, x.lvalor]), [
    ['lic-1', 'TRO4E59', '2027', 1300.03], ['lic-2', 'TRP2H05', '2028', 1300.03],
  ]);
  assert.deepEqual(gravacoes.map(([mod, lista]) => [mod, lista.length]), [
    ['licenciamento', 1], ['preLancamentos', 1], ['licenciamento', 2], ['preLancamentos', 2],
  ]);
  window.fmSincronizarPreLancamentos();
  assert.deepEqual(Array.from(db.preLancamentos, x => [x.origemChave, x.veiculo]), [
    ['licenciamento:lic-1', 'TRO4E59'], ['licenciamento:lic-2', 'TRP2H05'],
  ]);

  // Mesma placa, ano, vencimento e valor: a prévia descartada não bloqueia o novo cadastro.
  db.preLancamentos[0].situacaoPre = 'descartado';
  preencher('TRO4E59');
  campo('lcompetencia').value = '2027-01';
  assert.equal(await api.salvar(), true);
  window.fmSincronizarPreLancamentos();
  assert.deepEqual(db.licenciamento.filter(x => x.lveiculo === 'TRO4E59').map(x => [x._rid, x.lano, x.lcompetencia, x.lvalor]), [
    ['lic-1', '2027', '2026-12', 1300.03], ['lic-3', '2027', '2027-01', 1300.03],
  ]);
  assert.deepEqual(db.licenciamento.map(x => window.FMCustosAPI.situacaoPreLicenciamento(x)), ['descartado', 'pendente', 'pendente']);

  preencher('TRO4E59');
  campo('l_idx').value = '2';
  api.aposEditar(db.licenciamento[2]);
  // A releitura pode reordenar a lista enquanto o formulário está em edição.
  db.licenciamento.reverse();
  campo('ltaxa').value = 'R$ 200,02';
  assert.equal(await api.salvar(), true);
  db.licenciamento.reverse();
  window.fmSincronizarPreLancamentos();
  assert.deepEqual(db.licenciamento.map(x => [x._rid, x.lvalor]), [['lic-1', 1300.03], ['lic-2', 1300.03], ['lic-3', 1400.03]]);
  assert.equal(db.preLancamentos.find(x => x.origemChave === 'licenciamento:lic-3').valor, 1400.03);

  // Concluir um registro não altera seus campos financeiros nem os de outra placa/ano.
  const antes = { ...db.licenciamento[0] };
  const financeiroAntes = JSON.stringify([db.preLancamentos, db.custos]);
  const gravacoesAntes = gravacoes.length;
  let renderizacoesPainel = 0;
  Object.assign(window, {
    confirm: mensagem => { assert.match(mensagem, /TRO4E59 — ano 2027/); return true; },
    fmPrepararRegistro: context.fmPrepararRegistro,
    salvarNuvem: context.salvarNuvem,
    renderDashboard: () => { renderizacoesPainel++; },
  });
  assert.equal(await api.concluir(0), true);
  assert.equal(api.concluir(0), false);
  const { lconcluido, _alteradoEm, ...registro } = db.licenciamento[0];
  const { _alteradoEm: timestampAnterior, ...camposAnteriores } = antes;
  assert.equal(lconcluido, true);
  assert.deepEqual(registro, camposAnteriores);
  assert.equal(JSON.stringify([db.preLancamentos, db.custos]), financeiroAntes);
  assert.deepEqual(gravacoes.slice(gravacoesAntes).map(([mod]) => mod), ['licenciamento']);
  assert.equal(gravacoes.at(-1)[1][0].lconcluido, true);
  assert.equal(renderizacoesPainel, 1);
  assert.match(campo('listaLicenciamento').innerHTML, /Concluído/);
  assert.doesNotMatch(campo('listaLicenciamento').innerHTML, /FMLicenciamento\.concluir\(0\)/);

  preencher('TRO4E59');
  campo('lano').value = '2028';
  campo('lvencimento').value = '2028-03-12';
  assert.equal(await api.salvar(), true);
  assert.deepEqual(db.licenciamento.filter(x => x.lveiculo === 'TRO4E59').map(x => [x.lano, api.concluido(x)]), [
    ['2027', true], ['2027', false], ['2028', false],
  ]);
  const vencimentos = [];
  vm.runInNewContext(trecho('    db.licenciamento.forEach(l=>{', '    db.tacografo.forEach'), {
    db, analisar: (...args) => vencimentos.push(args),
  });
  assert.deepEqual(vencimentos, db.licenciamento.slice(1).map(x => [x.lveiculo, 'Licenc.', x.lvencimento]));
});

test('a releitura do banco preserva licenciamentos e custos idênticos com vínculos diferentes', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const trecho = (inicio, fim) => {
    const de = html.indexOf(inicio), ate = html.indexOf(fim, de);
    assert.ok(de >= 0 && ate > de);
    return html.slice(de, ate);
  };
  const window = {};
  const contexto = vm.createContext({ window });
  vm.runInContext(trecho('function fmChaveRegistro(', 'function fmNovoRegistroId('), contexto);
  vm.runInContext(trecho('function fmTextoChave(', 'window.fmConferirDuplicados ='), contexto);

  const campos = { lveiculo: 'ABC1D23', lvencimento: '2027-03-12', lano: '2027', lcompetencia: '2027-03', lvalor: 1300.03 };
  const primeiro = { ...campos, _rid: 'lic-1', _alteradoEm: '2027-01-01' };
  const segundo = { ...campos, _rid: 'lic-2', _alteradoEm: '2027-01-01' };
  const editado = { ...primeiro, lvalor: 1400.03, _alteradoEm: '2027-01-02' };
  const { dados: registros } = window.fmDeduplicarLista('licenciamento', [primeiro, segundo, editado], true);
  assert.deepEqual(Array.from(registros, x => [x._rid, x.lvalor]), [['lic-1', 1400.03], ['lic-2', 1300.03]]);

  const custo = { origemModulo: 'licenciamento', data: campos.lvencimento, veiculo: campos.lveiculo, categoria: 'IPVA / Licenciamento', descricao: 'IPVA', valor: campos.lvalor };
  const custos = window.fmDeduplicarLista('custos', [
    { ...custo, id: 'custo-1', origemChave: 'licenciamento:lic-1' },
    { ...custo, id: 'custo-2', origemChave: 'licenciamento:lic-2' },
  ], false).dados;
  assert.deepEqual(Array.from(custos, x => x.id), ['custo-1', 'custo-2']);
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

  const segundo = { ...x, id: 'lic-2', lcompetencia: '2027-01' };
  db.licenciamento.push(segundo);
  window.fmSincronizarPreLancamentos();
  window.fmSincronizarPreLancamentos();
  assert.equal(db.preLancamentos.length, 2);
  assert.equal(window.FMCustosAPI.situacaoPreLicenciamento(segundo), 'pendente');
  const pre2 = db.preLancamentos.find(p => p.origemChave === 'licenciamento:lic-2');
  assert.equal(window.confirmarParaTeste(pre2.id, true).duplicado, false);
  assert.equal(window.confirmarParaTeste(pre2.id, true).jaProcessado, true);
  assert.deepEqual(db.custos.map(p => [p.origemChave, p.competencia]), [
    ['licenciamento:lic-1', '2026-12'], ['licenciamento:lic-2', '2027-01'],
  ]);
});

test('concilia TRP-2H05 e TRO-4E59 em qualquer ordem de leitura, sem reabrir itens encerrados', async () => {
  for (const ordem of [['preLancamentos', 'licenciamento', 'custos'], ['custos', 'preLancamentos', 'licenciamento'], ['licenciamento', 'custos', 'preLancamentos']]) {
    const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
    const html = ler('index.html');
    const db = { licenciamento: ['TRP-2H05', 'TRO-4E59', 'ABC-1D23', 'DEF-4G56'].map((lveiculo, i) => {
      const x = dados({ lveiculo, id: 'lic-' + i });
      assert.equal(modulo().preparar(x, null), '');
      return x;
    }), preLancamentos: [], custos: [] };
    const carregados = new Set();
    const remoto = { licenciamento: db.licenciamento, preLancamentos: [
      { origemChave: 'licenciamento:lic-2', origemModulo: 'licenciamento', situacaoPre: 'descartado' },
      { origemChave: 'licenciamento:lic-3', origemModulo: 'licenciamento', situacaoPre: 'confirmado' },
    ] };
    let transacoes = 0, gravacoes = 0;
    const window = { fmModuloCarregado: mod => carregados.has(mod), FMCustosBanco: { lerTransacao: async () => ({ lista: [] }) } };
    const context = vm.createContext({ db, window, auth: { currentUser: {} }, console,
      document: { readyState: 'loading', addEventListener() {} },
      dbCloud: { collection: () => ({ doc: mod => mod }), runTransaction: async executar => {
        transacoes++;
        return executar({ get: async mod => ({ exists: true, data: () => ({ dados: remoto[mod] }) }),
          set: (mod, payload) => { gravacoes++; remoto[mod] = payload.dados; } });
      } },
    });
    const inicio = html.indexOf('window.fmGravarPreLicenciamentoFaltantes =');
    vm.runInContext(html.slice(inicio, html.indexOf('// Reverte somente o par', inicio)), context);
    vm.runInContext(ler('competencia-despesas.js'), context);
    vm.runInContext(ler('custos-frota.js'), context);
    const api = window.FMCustosAPI;
    for (const mod of ordem.slice(0, -1)) {
      carregados.add(mod);
      await api.conciliarPreLicenciamento();
      assert.equal(transacoes, 0);
    }
    carregados.add(ordem[2]);
    window.fmSincronizarPreLancamentos();
    assert.equal(db.preLancamentos.length, 0);
    await api.conciliarPreLicenciamento();
    assert.equal(gravacoes, 1);
    assert.deepEqual(Array.from(remoto.preLancamentos.slice(2), x => x.veiculo), ['TRP-2H05', 'TRO-4E59']);
    await api.conciliarPreLicenciamento(); // Mesmo antes da atualização local, o banco impede duplicação.
    assert.equal(gravacoes, 1);
    db.preLancamentos = remoto.preLancamentos;
    assert.equal(api.situacaoPreLicenciamento(db.licenciamento[0]), 'pendente');
    assert.equal(api.situacaoPreLicenciamento(db.licenciamento[2]), 'descartado');
    assert.equal(api.situacaoPreLicenciamento(db.licenciamento[3]), 'confirmado');
  }
});

test('restaura descarte direto ou de cadastro antigo sem gravar custos nem duplicar prévias', async () => {
  const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
  const html = ler('index.html');
  const db = { licenciamento: ['TRP-2H05', 'TRO-4E59', 'ABC-1D23'].map((lveiculo, i) => {
    const x = dados({ lveiculo, id: 'lic-' + i });
    assert.equal(modulo().preparar(x, null), '');
    return x;
  }), preLancamentos: [], custos: [] };
  const [direto, antigo, bloqueado] = db.licenciamento;
  // Registros anteriores à separação por identidade ainda podem ter vínculos legados.
  delete antigo.fmPreLicenciamentoPorRegistro;
  delete bloqueado.fmPreLicenciamentoPorRegistro;
  const novoDaMesmaPlaca = { ...direto, id: 'lic-novo' };
  db.licenciamento.push(novoDaMesmaPlaca);
  db.preLancamentos = [direto, antigo, bloqueado].map((x, i) => ({
    id: 'pre-antigo-' + i, origemChave: i === 1 ? 'licenciamento:removido' : 'licenciamento:' + x.id,
    origemModulo: 'licenciamento', situacaoPre: 'descartado', veiculo: x.lveiculo.replace('-', ''),
    data: x.lvencimento, valor: x.lvalor,
  }));
  const remoto = { ...db, custos: [{ categoria: 'IPVA / Licenciamento', veiculo: bloqueado.lveiculo, data: bloqueado.lvencimento, valor: bloqueado.lvalor }] };
  const gravacoes = [], avisos = [];
  const window = { db, fmModuloCarregado: () => true, confirm: () => true, alert: aviso => avisos.push(aviso),
    FMCustosBanco: { lerTransacao: async () => ({ lista: remoto.custos }) } };
  const { api: tela, campo } = formulario(window);
  const context = vm.createContext({ db, window, auth: { currentUser: {} }, console, fmFilaLer: () => [],
    document: { readyState: 'loading', addEventListener() {}, getElementById: campo },
    dbCloud: { collection: () => ({ doc: mod => mod }), runTransaction: async executar => executar({
      get: async mod => ({ exists: true, data: () => ({ dados: remoto[mod] }) }),
      set: (mod, payload) => { gravacoes.push(mod); remoto[mod] = db[mod] = payload.dados; },
    }) },
  });
  const inicio = html.indexOf('window.fmGravarRestauracaoPreLicenciamento =');
  vm.runInContext(html.slice(inicio, html.indexOf('// Reverte somente o par', inicio)), context);
  vm.runInContext(ler('competencia-despesas.js'), context);
  vm.runInContext(ler('custos-frota.js'), context);
  const api = window.FMCustosAPI;
  tela.render();
  const linhas = campo('listaLicenciamento').innerHTML;
  assert.match(linhas, /class="l-pre-acao" data-l-pre="0"[^>]*aria-label="Restaurar pré-lançamento">Restaurar prévia<\/button>/);
  // A tela ainda não recebeu o custo de índice 2; a transação deve detectá-lo no banco.
  assert.match(linhas, /class="l-pre-acao" data-l-pre="2"[^>]*aria-label="Restaurar pré-lançamento">Restaurar prévia<\/button>/);
  await tela.abrirPreLancamento(0);
  assert.match(avisos[0], /Pré-lançamento restaurado/);
  assert.equal(api.situacaoPreLicenciamento(direto), 'pendente');
  assert.equal(api.situacaoPreLicenciamento(novoDaMesmaPlaca), 'aguardando');
  remoto.licenciamento = db.licenciamento.concat({ ...antigo, id: 'lic-duplicado' });
  assert.equal(await api.restaurarPreLicenciamento(antigo), 'conflito');
  assert.deepEqual(gravacoes, ['preLancamentos']);
  remoto.licenciamento = db.licenciamento;
  assert.equal(await api.restaurarPreLicenciamento(antigo), 'restaurado');
  assert.equal(await api.restaurarPreLicenciamento(antigo), 'pendente');
  assert.equal(await api.restaurarPreLicenciamento(bloqueado), 'confirmado');
  assert.deepEqual(gravacoes, ['preLancamentos', 'preLancamentos']);
  assert.equal(db.preLancamentos.length, 3);
  assert.equal(db.custos.length, 0);
  assert.equal(remoto.custos.length, 1);
  assert.equal(db.preLancamentos.find(x => x.id === 'pre-antigo-2').situacaoPre, 'descartado');
  const preAntigo = db.preLancamentos.find(x => x.origemChave === 'licenciamento:' + antigo.id);
  assert.equal(preAntigo.competencia, antigo.lcompetencia);
  assert.equal(preAntigo.parcelas, antigo.lmeses);
  assert.equal(preAntigo.valor, antigo.lvalor);
});
