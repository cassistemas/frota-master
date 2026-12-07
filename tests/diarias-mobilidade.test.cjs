const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { centavos, diasDoMes, totais, aplicar } = require('../diarias-mobilidade.js');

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
  assert.match(mudar(primeiro, {acao:'status', status:'Enviadas RH'}).mensagem, /valor diário/);
  assert.match(mudar(primeiro, {acao:'status', status:'Pago'}).mensagem, /valor diário/);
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

test('Mobilidade é carregada como aba de Diárias e mantém persistência separada', () => {
  const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
  const html = ler('index.html');
  const script = ler('diarias-mobilidade.js');
  assert.match(html, /id="diarias"[\s\S]*?id="diAbaMobilidade"[^>]*>Mobilidade<\/button>/);
  assert.match(html, /id="diMobilidadeConteudo" hidden/);
  assert.match(html, /src="\.\/diarias-mobilidade\.js\?v=/);
  assert.match(script, /db\.motoristas/);
  assert.match(script, /permissoes\?\.diarias === true/);
  assert.match(script, /runTransaction/);
  assert.doesNotMatch(script, /db\.(diarias|custos)\b/);
});
