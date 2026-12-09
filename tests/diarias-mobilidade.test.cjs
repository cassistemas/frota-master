const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { centavos, formatarValorDigitado, diasDoMes, totais, aplicar, filtrarLancamentos } = require('../diarias-mobilidade.js');

const mes = '2028-02';
const outroMes = '2028-03';
const agora = '2028-02-20T12:00:00Z';
const valor = (dados, competencia = mes, v = 2501, baseValor = 0) => aplicar(dados, {acao:'tarifa', mes:competencia, valor:v, baseValor, agora});
const salvar = (dados, extras = {}) => aplicar(dados, {acao:'salvar', mes, agora, novoId:'l1', motorista:'Ana', motoristaId:'m1', dias:[mes + '-01', mes + '-29'], ...extras});
const mudar = (dados, extras) => aplicar(dados, {mes, agora, id:'l1', versao:agora, ...extras});

test('calendário respeita meses e anos bissextos e o valor é calculado em centavos', () => {
  assert.equal(diasDoMes(mes).at(-1), mes + '-29');
  assert.equal(diasDoMes('2027-02').length, 28);
  assert.deepEqual(diasDoMes('2028-13'), []);
  assert.equal(centavos('R$ 1.234,56'), 123456);
  assert.equal(centavos('25.01'), 2501);
  assert.equal(centavos('25,1'), 2510);
  assert.ok(Number.isNaN(centavos('25,001')));
});

test('lança dia a dia sem tarifa e calcula os valores quando a tarifa é definida', () => {
  assert.match(salvar([], {dias:['2028-02-30']}).mensagem, /dia válido/);
  assert.match(salvar([], {dias:[outroMes + '-01']}).mensagem, /dia válido/);
  const primeiro = salvar([], {dias:[mes + '-01', mes + '-01']}).dados;
  assert.deepEqual(primeiro[0].dias, [mes + '-01']);
  assert.equal(primeiro[0].status, 'Pendente');
  const rh = mudar(primeiro, {acao:'status', status:'Enviadas RH'}).dados;
  assert.equal(rh[0].status, 'Enviadas RH');
  assert.equal(totais(rh, mes).diasPorStatus['Enviadas RH'], 1);
  assert.match(mudar(rh, {acao:'status', status:'Pago'}).mensagem, /valor diário/);
  const comValor = valor(rh).dados;
  assert.equal(totais(comValor, mes)['Enviadas RH'], 2501);
  assert.equal(mudar(comValor, {acao:'status', status:'Pago'}).dados[0].status, 'Pago');
  assert.match(valor(comValor, mes, 3000, 2501).mensagem, /enviados ao RH/);
  assert.equal(mudar(primeiro, {acao:'cancelar'}).dados[0].valorCanceladoCentavos, null);
  const segundo = salvar(primeiro, {novoId:'l2', dias:[mes + '-29']}).dados;
  assert.equal(segundo.length, 2);
  assert.equal(totais(segundo, mes).dias, 2);
  const comTarifa = valor(segundo).dados;
  assert.equal(totais(comTarifa, mes).aPagar, 5002);
});

test('impede datas repetidas por motorista no mesmo mês, incluindo edições e lotes', () => {
  const primeiro = salvar([], {dias:[mes + '-01']}).dados;
  assert.match(salvar(primeiro, {novoId:'l2'}).mensagem, /01\/02\/2028/);
  const segundo = salvar(primeiro, {novoId:'l2', dias:[mes + '-29']}).dados;
  assert.match(salvar(segundo, {id:'l1', versao:agora}).mensagem, /29\/02\/2028/);
  const editado = salvar(segundo, {id:'l1', versao:agora, dias:[mes + '-02', mes + '-03']}).dados;
  assert.equal(totais(editado, mes).dias, 3);
  assert.equal(editado.length, 2);
  assert.match(salvar(editado, {id:'l1', versao:'versão antiga'}).mensagem, /mudou/);
});

test('exclui apenas o lançamento escolhido, inclusive se cancelado, sem apagar a tarifa ou outros dias', () => {
  const primeiro = salvar(valor([]).dados, {dias:[mes + '-01']}).dados;
  const segundo = salvar(primeiro, {novoId:'l2', dias:[mes + '-29']}).dados;
  assert.match(mudar(segundo, {acao:'excluir', versao:'versão antiga'}).mensagem, /mudou/);
  const excluido = mudar(segundo, {acao:'excluir'}).dados;
  assert.deepEqual(excluido.map(r => r._rid), ['mobilidade-tarifa-' + mes, 'l2']);
  assert.equal(totais(excluido, mes).aPagar, 2501);
  assert.equal(totais(salvar(excluido, {novoId:'l3', dias:[mes + '-01']}).dados, mes).aPagar, 5002);
  const cancelado = mudar(segundo, {acao:'cancelar'}).dados;
  assert.deepEqual(mudar(cancelado, {acao:'excluir'}).dados, excluido);
  assert.match(mudar(mudar(segundo, {acao:'status', status:'Pago'}).dados, {acao:'excluir'}).mensagem, /pagos não podem/);
});

test('valores de outros meses não afetam o fechamento anterior', () => {
  const fevereiro = salvar(valor([]).dados).dados;
  const marco = valor(fevereiro, outroMes, 5013).dados;
  const dados = salvar(marco, {mes:outroMes, novoId:'l2', dias:[outroMes + '-01']}).dados;
  assert.equal(totais(dados, mes).total, 5002);
  assert.equal(totais(dados, outroMes).total, 5013);
  assert.match(valor(dados, mes, 5000).mensagem, /atualizado/);
});

test('status pago não permite cancelamento; cancelamento válido mantém histórico sem somar', () => {
  const pendente = salvar(valor([]).dados).dados;
  const rh = mudar(pendente, {acao:'status', status:'Enviadas RH'}).dados;
  assert.equal(totais(rh, mes)['Enviadas RH'], 5002);
  assert.equal(totais(rh, mes).aPagar, 5002);
  assert.match(valor(rh, mes, 3000, 2501).mensagem, /enviados ao RH/);
  const pago = mudar(rh, {acao:'status', status:'Pago'}).dados;
  assert.equal(totais(pago, mes).Pago, 5002);
  assert.equal(totais(pago, mes).aPagar, 0);
  assert.match(mudar(pago, {acao:'cancelar'}).mensagem, /pagos não podem/);
  const cancelado = mudar(rh, {acao:'cancelar'}).dados;
  assert.equal(cancelado[1].status, 'Cancelado');
  assert.equal(cancelado[1].valorCanceladoCentavos, 5002);
  assert.deepEqual(cancelado[1].dias, [mes + '-01', mes + '-29']);
  assert.equal(totais(cancelado, mes).total, 0);
  assert.equal(totais(salvar(cancelado, {novoId:'l2'}).dados, mes).total, 5002);
});

test('dois motoristas usam a mesma tarifa e uma edição desatualizada não desfaz o status', () => {
  const primeiro = salvar(valor([]).dados).dados;
  const ambos = salvar(primeiro, {novoId:'l2', motorista:'Bruno', motoristaId:'m2', dias:[mes + '-01']}).dados;
  assert.equal(totais(ambos, mes).aPagar, 7503);
  const enviado = mudar(ambos, {acao:'status', status:'Enviadas RH', agora:'2028-02-21T12:00:00Z'}).dados;
  const desatualizado = salvar(enviado, {id:'l1', versao:agora, dias:[mes + '-01']});
  assert.match(desatualizado.mensagem, /mudou/);
  assert.equal(totais(enviado, mes)['Enviadas RH'], 5002);
  assert.equal(totais(enviado, mes).Pendente, 2501);
});

test('formata o valor digitado em reais sem preencher o campo vazio', () => {
  assert.equal(formatarValorDigitado(''), '');
  assert.match(formatarValorDigitado('2500'), /^R\$\s25,00$/);
  assert.equal(centavos(formatarValorDigitado('R$ 1.234,56')), 123456);
  assert.equal(centavos(formatarValorDigitado('99999999')), 99999999);
});

test('remove só a tarifa da competência e preserva dias, histórico e outros meses', () => {
  const dados = valor(salvar(valor([], mes, 1000).dados).dados, outroMes).dados;
  const remover = (lista, baseValor = 1000) => aplicar(lista, {acao:'remover-tarifa', mes, baseValor, agora});
  assert.match(remover(dados, 2000).mensagem, /atualizado/);
  for (const status of ['Enviadas RH', 'Pago']) {
    assert.match(remover(mudar(dados, {acao:'status', status}).dados).mensagem, /pagos ou enviados ao RH/);
  }
  const removida = remover(dados).dados;
  assert.deepEqual(removida, dados.slice(1));
  assert.equal(totais(removida, mes).dias, 2);
  assert.equal(totais(removida, mes).total, 0);
  assert.equal(mudar(removida, {acao:'status', status:'Enviadas RH'}).dados.find(r => r._rid === 'l1').status, 'Enviadas RH');
  assert.match(mudar(removida, {acao:'status', status:'Pago'}).mensagem, /valor diário/);
});

test('combina motorista, status e intervalo inclusivo sem fatiar o lançamento ou mudar totais', () => {
  const primeiro = salvar(valor([]).dados).dados;
  const ambos = salvar(primeiro, {novoId:'l2', motorista:'Bruno', motoristaId:'m2', dias:[mes + '-15']}).dados;
  const dados = mudar(ambos, {acao:'status', status:'Enviadas RH'}).dados;
  const registros = dados.filter(r => r.tipo === 'lancamento');
  assert.deepEqual(filtrarLancamentos(registros, {}).map(r => r._rid), ['l1', 'l2']);
  assert.deepEqual(filtrarLancamentos(registros, {motorista:'m1', status:'Enviadas RH', inicio:mes + '-29', fim:mes + '-29'}), [registros[0]]);
  assert.deepEqual(filtrarLancamentos(registros, {motorista:'m1', status:'Pendente'}), []);
  assert.deepEqual(filtrarLancamentos(registros, {inicio:mes + '-02', fim:mes + '-28'}), [registros[1]]);
  assert.deepEqual(filtrarLancamentos(registros, {inicio:mes + '-29', fim:mes + '-01'}), []);
  assert.equal(totais(dados, mes).total, 7503);
});

test('monta competência e lançamento num bloco e exibe tarifa salva sem preencher o campo', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'diarias-mobilidade.js'), 'utf8');
  const elementos = new Map();
  const painel = {hidden:false};
  Object.defineProperty(painel, 'innerHTML', {set(html) {
    this.html = html;
    for (const [, id] of html.matchAll(/id="(mb_\w+)"/g)) {
      const eventos = new Map();
      elementos.set(id, {value:'', validity:{valid:true}, eventos, addEventListener: (nome, fn) => eventos.set(nome, fn), querySelectorAll() { return []; }});
    }
  }});
  elementos.set('diMobilidadeConteudo', painel);
  const meses = ['2028-02', '2028-03'];
  const dados = meses.map(competencia => ({tipo:'tarifa', competencia, valorCentavos:1000}));
  const contexto = {
    document:{getElementById: id => elementos.get(id) || null},
    usuarioLogado:{tipo:'admin'}, db:{mobilidade:dados, motoristas:[]}, fmModuloCarregado:() => true,
    Date:class extends Date { constructor(...args) { super(...(args.length ? args : ['2028-02-20T12:00:00Z'])); } }
  };
  vm.runInNewContext(script, contexto);
  contexto.FMMobilidade.abrir();
  assert.match(painel.html, /id="mb_bloco"[^>]*>[\s\S]*?id="mb_mes"[\s\S]*?id="mb_tarifa_form"[\s\S]*?id="mb_form"[\s\S]*?<\/form>\s*<\/div>\s*<div id="mb_totais"/);
  assert.match(painel.html, /Salvar Lançamento/);
  assert.equal(elementos.get('mb_valor').value, '');
  assert.match(elementos.get('mb_valor_atual').textContent, /Valor Diário Salvo: R\$\s10,00/);
  assert.equal(elementos.get('mb_campos').disabled, false);
  assert.equal(elementos.get('mb_tarifa_remover').hidden, false);
  const campo = elementos.get('mb_valor');
  campo.value = '2500';
  campo.eventos.get('input')({target:campo, inputType:'insertText'});
  assert.match(campo.value, /^R\$\s25,00$/);
  contexto.FMMobilidade.render();
  assert.match(campo.value, /^R\$\s25,00$/);
  const competencia = elementos.get('mb_mes');
  elementos.get('mb_filtro_status').value = 'Pendente';
  competencia.value = meses[1];
  competencia.eventos.get('change')();
  assert.equal(elementos.get('mb_filtro_status').value, '');
  assert.equal(campo.value, '');
  assert.match(elementos.get('mb_valor_atual').textContent, /Valor Diário Salvo: R\$\s10,00/);
  dados.length = 0;
  contexto.FMMobilidade.render();
  assert.equal(elementos.get('mb_valor').value, '');
  assert.match(elementos.get('mb_valor_atual').textContent, /Sem Valor Definido/);
  assert.equal(elementos.get('mb_tarifa_remover').hidden, true);
});

test('cards e ações da lista acompanham a confirmação do banco, sem alterar a lista em caso de falha', async () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'diarias-mobilidade.js'), 'utf8');
  const elementos = new Map();
  const painel = {hidden:false};
  Object.defineProperty(painel, 'innerHTML', {set(html) {
    for (const [, id] of html.matchAll(/id="(mb_\w+)"/g)) {
      const eventos = new Map();
      elementos.set(id, {value:'', validity:{valid:true}, eventos, addEventListener: (nome, fn) => eventos.set(nome, fn), querySelectorAll: () => [], showModal() { this.open = true; }, close() { this.open = false; }});
    }
  }});
  elementos.set('diMobilidadeConteudo', painel);
  let dados = salvar([], {dias:[mes + '-01']}).dados;
  let recusar = false, gravacoes = 0;
  const contexto = {
    document:{getElementById: id => elementos.get(id) || null},
    usuarioLogado:{tipo:'admin'}, db:{mobilidade:dados, motoristas:[]}, fmModuloCarregado:() => true,
    console:{error() {}},
    Date:class extends Date { constructor(...args) { super(...(args.length ? args : ['2028-02-20T12:00:00Z'])); } },
    dbCloud:{collection: () => ({doc: () => ({})}), async runTransaction(fn) {
      let proposta;
      const resultado = await fn({get: async () => ({exists:true, data: () => ({dados})}), set: (_, payload) => { proposta = payload.dados; }});
      if (recusar) throw Object.assign(new Error('Acesso negado'), {code:'permission-denied'});
      if (proposta) { dados = proposta; gravacoes++; }
      return resultado;
    }}
  };
  vm.runInNewContext(script, contexto);
  contexto.FMMobilidade.abrir();
  const el = id => elementos.get('mb_' + id);
  const disparar = (id, nome, e) => el(id).eventos.get(nome)(e);
  const acao = nome => disparar('lista', 'click', {target:{closest: () => ({dataset:{mbAcao:nome, id:'l1'}})}});
  const confirmar = () => disparar('confirmacao_ok', 'click');
  const card = (nome, valor) => assert.match(el('totais').innerHTML, new RegExp(`<h6>${nome}</h6><h4>${valor}</h4>`));
  card('Pendente', '1 Dia · Valor A Definir');
  card('Enviadas RH', 'R\\$\\s0,00');
  card('Pago', 'R\\$\\s0,00');
  assert.match(el('lista').innerHTML, /<option value="Enviadas RH">/);
  assert.match(el('lista').innerHTML, /<option value="Pago" disabled>/);
  await disparar('lista', 'change', {target:{dataset:{mbStatus:'l1'}, value:'Enviadas RH'}});
  card('Pendente', 'R\\$\\s0,00');
  card('Enviadas RH', '1 Dia · Valor A Definir');
  assert.equal(el('val' + 'or').disabled, false);
  acao('cancelar');
  assert.equal(el('confirmacao').open, true);
  assert.equal(gravacoes, 1);
  disparar('confirmacao_voltar', 'click');
  assert.equal(el('confirmacao').open, false);
  recusar = true;
  acao('cancelar');
  await confirmar();
  assert.match(el('aviso_lista').textContent, /Não Autorizou/);
  card('Enviadas RH', '1 Dia · Valor A Definir');
  recusar = false;
  acao('cancelar');
  await confirmar();
  assert.match(el('lista').innerHTML, /Cancelado/);
  card('Total A Pagar', 'R\\$\\s0,00');
  acao('excluir');
  await confirmar();
  assert.match(el('lista').innerHTML, /Nenhum Lançamento Nesta Competência/);
  assert.equal(gravacoes, 3);
});

function montarMobilidade(dados, ambiente = {}) {
  const script = fs.readFileSync(path.join(__dirname, '..', 'diarias-mobilidade.js'), 'utf8');
  const elementos = new Map();
  const dias = diasDoMes(mes).map(value => ({value, checked:false}));
  const painel = {hidden:false, set innerHTML(html) {
    this.html = html;
    for (const [, id] of html.matchAll(/id="(mb_\w+)"/g)) {
      const eventos = new Map();
      elementos.set(id, {
        value:id === 'mb_modo' ? 'dia' : '', validity:{valid:true}, eventos,
        addEventListener: (nome, fn) => eventos.set(nome, fn), focus() {},
        querySelectorAll: seletor => id !== 'mb_dias' ? [] : seletor === 'input:checked' ? dias.filter(d => d.checked) : dias
      });
    }
  }};
  const db = {mobilidade:dados, motoristas:[{id:'m1', motNome:'Ana'}, {id:'m2', motNome:'Bruno'}]};
  let tentativasDeGravar = 0;
  const contexto = {
    document:{getElementById: id => id === 'diMobilidadeConteudo' ? painel : elementos.get(id) || null},
    usuarioLogado:{tipo:'admin'}, db, fmModuloCarregado:() => true,
    Date:class extends Date { constructor(...args) { super(...(args.length ? args : ['2028-02-20T12:00:00Z'])); } },
    dbCloud:{collection() { tentativasDeGravar++; throw new Error('Operação deve ser somente local'); }},
    ...ambiente
  };
  vm.runInNewContext(script, contexto);
  contexto.FMMobilidade.abrir();
  const el = id => elementos.get('mb_' + id);
  const disparar = (id, evento, e) => el(id).eventos.get(evento)?.(e);
  return {el, dias, painel, disparar, db, tentativas:() => tentativasDeGravar, render:contexto.FMMobilidade.render};
}

test('salvar e editar mostram o status do banco no formulário e no aviso geral', async () => {
  let dados = [], recusar = false;
  let confirmar;
  const esperaBanco = new Promise(resolve => { confirmar = resolve; });
  const avisos = [];
  const {el, disparar, db} = montarMobilidade(dados, {
    fmNovoRegistroId:() => 'l1',
    statusNuvem:(texto, cor) => avisos.push({texto, cor}),
    console:{error() {}},
    dbCloud:{collection:() => ({doc:() => ({})}), async runTransaction(fn) {
      let proposta;
      const resultado = await fn({get:async () => ({exists:true, data:() => ({dados})}), set:(_, payload) => { proposta = payload.dados; }});
      await esperaBanco;
      if (recusar) throw Object.assign(new Error('Acesso negado'), {code:'permission-denied'});
      if (proposta) dados = proposta;
      return resultado;
    }}
  });
  const enviar = () => disparar('form', 'submit', {preventDefault() {}});
  const conferirAviso = (texto, cor) => {
    assert.match(el('aviso_form').textContent, texto);
    assert.deepEqual(avisos.at(-1), {texto:el('aviso_form').textContent, cor});
  };
  el('motorista').value = 'm1';
  el('data').value = mes + '-01';
  const pendente = enviar();
  conferirAviso(/Salvando no banco de dados/, '#0d6efd');
  assert.equal(db.mobilidade.length, 0);
  confirmar();
  await pendente;
  conferirAviso(/Lançamento salvo e confirmado no banco de dados/, '#198754');
  assert.equal(db.mobilidade[0].dias[0], mes + '-01');

  el('data').value = mes + '-01';
  await enviar();
  conferirAviso(/Lançamento não salvo.*Já existe lançamento/, '#dc3545');
  assert.equal(db.mobilidade.length, 1);

  disparar('lista', 'click', {target:{closest:() => ({dataset:{mbAcao:'editar', id:'l1'}})}});
  el('data').value = mes + '-02';
  recusar = true;
  await enviar();
  conferirAviso(/Banco Não Autorizou/, '#dc3545');
  assert.equal(el('titulo').textContent, 'Editar Lançamento');
  assert.equal(el('data').value, mes + '-02');
  assert.equal(db.mobilidade[0].dias[0], mes + '-01');
  recusar = false;
  await enviar();
  conferirAviso(/Edição salva e confirmada no banco de dados/, '#198754');
  assert.equal(db.mobilidade[0].dias[0], mes + '-02');
});

test('Cancelar limpa um lançamento novo ou uma edição sem gravar nem mexer na competência ou na tarifa', () => {
  const dados = salvar(valor([]).dados).dados;
  const {el, dias, painel, disparar, db, tentativas} = montarMobilidade(dados);
  assert.match(painel.html, /Salvar Lançamento<\/button>\s*<button type="button" id="mb_descartar"[^>]*>Cancelar<\/button>/);
  const cards = el('totais').innerHTML;
  const conferirLimpeza = () => {
    assert.equal(el('titulo').textContent, 'Novo Lançamento');
    assert.equal(el('motorista').value, '');
    assert.equal(el('modo').value, 'dia');
    assert.equal(el('data').value, '');
    assert.equal(el('calendario').hidden, true);
    assert.ok(dias.every(d => !d.checked));
    assert.match(el('previa').textContent, /^0 Dias Selecionados/);
    assert.equal(el('mes').value, mes);
    assert.match(el('valor_atual').textContent, /Valor Diário Salvo: R\$\s25,01/);
    assert.equal(el('totais').innerHTML, cards);
    assert.strictEqual(db.mobilidade, dados);
    assert.equal(tentativas(), 0);
  };
  el('motorista').value = 'm2';
  el('data').value = mes + '-05';
  el('modo').value = 'calendario';
  disparar('modo', 'change');
  dias[0].checked = true;
  disparar('descartar', 'click');
  conferirLimpeza();
  disparar('lista', 'click', {target:{closest: () => ({dataset:{mbAcao:'editar', id:'l1'}})}});
  assert.equal(el('titulo').textContent, 'Editar Lançamento');
  assert.equal(el('motorista').value, 'm1');
  assert.equal(dias.filter(d => d.checked).length, 2);
  disparar('descartar', 'click');
  conferirLimpeza();
});

test('Filtrar aplica os critérios só ao clicar, e Limpar Filtros restaura a lista sem mudar os cards', () => {
  const dados = salvar(salvar(valor([]).dados).dados, {novoId:'l2', motorista:'Bruno', motoristaId:'m2', dias:[mes + '-15']}).dados;
  const {el, painel, disparar, render, tentativas} = montarMobilidade(dados);
  assert.match(painel.html, /id="mb_filtros_aplicar"[^>]*>Filtrar<\/button>\s*<button type="button" id="mb_filtros_limpar"/);
  const cards = el('totais').innerHTML;
  const lista = () => el('lista').innerHTML;
  const todos = lista();
  el('filtro_motorista').value = 'm1';
  el('filtro_status').value = 'Pendente';
  el('filtro_inicio').value = mes + '-29';
  el('filtro_fim').value = mes + '-29';
  disparar('filtro_motorista', 'change');
  render();
  assert.equal(lista(), todos);
  disparar('filtros_aplicar', 'click');
  assert.match(lista(), /<td>Ana<\/td>/);
  assert.doesNotMatch(lista(), /<td>Bruno<\/td>/);
  assert.match(el('filtro_info').textContent, /Exibindo 1 De 2 Lançamentos/);
  const listaFiltrada = lista();
  el('filtro_status').value = 'Pago';
  disparar('filtro_status', 'change');
  render();
  assert.equal(lista(), listaFiltrada);
  disparar('filtros_limpar', 'click');
  for (const campo of ['motorista', 'status', 'inicio', 'fim']) assert.equal(el('filtro_' + campo).value, '');
  assert.equal(el('filtro_info').textContent, '');
  assert.equal(lista(), todos);
  assert.equal(el('totais').innerHTML, cards);

  el('filtro_status').value = 'Pago';
  disparar('filtros_aplicar', 'click');
  assert.match(lista(), /Nenhum Lançamento Para Os Filtros Selecionados/);
  el('mes').value = outroMes;
  disparar('mes', 'change');
  assert.equal(el('filtro_status').value, '');
  assert.equal(el('filtro_info').textContent, '');
  assert.match(lista(), /Nenhum Lançamento Nesta Competência/);
  el('mes').value = mes;
  disparar('mes', 'change');
  assert.equal(lista(), todos);
  assert.equal(tentativas(), 0);
});

test('Excel e PDF exportam os mesmos lançamentos da consulta, sem gravar no banco', () => {
  const outraCompetencia = salvar([], {mes:outroMes, novoId:'l3', dias:[outroMes + '-01']}).dados;
  const registros = salvar(salvar(valor(outraCompetencia).dados).dados, {novoId:'l2', motorista:'Bruno', motoristaId:'m2', dias:[mes + '-29']}).dados;
  const cancelados = mudar(registros, {acao:'cancelar'}).dados;
  const dados = valor(cancelados, mes, 3000, 2501).dados;
  const copia = structuredClone(dados);
  const arquivos = [], planilha = {D6:{}, D7:{}};
  let celulas, tabela;
  const contexto = {
    XLSX:{utils:{aoa_to_sheet(dados) { celulas = dados; return planilha; }, book_new:() => ({}), book_append_sheet() {}},
      writeFile:(_, nome) => arquivos.push(nome)},
    jspdf:{jsPDF:class {
      internal = {pageSize:{getWidth:() => 297}};
      setFontSize() {}
      text() {}
      splitTextToSize(texto) { return [texto]; }
      autoTable(opcoes) { tabela = opcoes; }
      save(nome) { arquivos.push(nome); }
    }}
  };
  const script = fs.readFileSync(path.join(__dirname, '..', 'diarias-mobilidade-exportacao.js'), 'utf8');
  vm.runInNewContext(script, contexto);
  const {el, disparar, tentativas} = montarMobilidade(dados, {FMMobilidadeExportacao:contexto.FMMobilidadeExportacao});
  const exportar = formato => disparar('exportar_' + formato, 'click');
  const linhas = dados => JSON.parse(JSON.stringify(dados));

  assert.equal(el('exportar_excel').disabled, false);
  exportar('excel');
  assert.deepEqual(linhas(celulas.slice(5)), [
    ['Bruno', 1, '29/02/2028', 30, 'Pendente'],
    ['Ana', 2, '01/02/2028, 29/02/2028', 50.02, 'Cancelado']
  ]);
  assert.equal(planilha.D7.z, '"R$" #,##0.00');

  el('filtro_status').value = 'Cancelado';
  el('filtro_inicio').value = mes + '-29';
  disparar('filtros_aplicar', 'click');
  el('filtro_status').value = 'Pago'; // O campo ainda não foi aplicado à consulta.
  exportar('pdf');
  assert.deepEqual(linhas(tabela.body), [['Ana', 2, '01/02/2028, 29/02/2028', 'R$ 50,02', 'Cancelado']]);
  assert.equal(tabela.showHead, 'everyPage');

  disparar('filtros_aplicar', 'click');
  assert.equal(el('exportar_excel').disabled, true);
  assert.equal(el('exportar_pdf').disabled, true);
  exportar('excel');
  exportar('pdf');
  assert.deepEqual(arquivos, [`mobilidade-${mes}.xlsx`, `mobilidade-${mes}.pdf`]);
  assert.deepEqual(dados, copia);
  assert.equal(tentativas(), 0);
});

test('Mobilidade é carregada como aba de Diárias e mantém persistência separada', () => {
  const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
  const html = ler('index.html');
  const script = ler('diarias-mobilidade.js');
  assert.match(html, /id="diarias"[\s\S]*?id="diAbaMobilidade"[^>]*>Mobilidade<\/button>/);
  assert.match(html, /id="diMobilidadeConteudo" hidden/);
  assert.match(html, /src="\.\/diarias-mobilidade-exportacao\.js\?v=[^"]+"[^>]*><\/script>\s*<script src="\.\/diarias-mobilidade\.js\?v=/);
  assert.match(script, /db\.motoristas/);
  assert.match(script, /permissoes\?\.diarias === true/);
  assert.match(script, /runTransaction/);
  assert.doesNotMatch(script, /db\.(diarias|custos)\b/);
});
