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

test('salva um lançamento ativo por motorista e mês e permite corrigir seus dias', () => {
  assert.match(salvar([]).mensagem, /valor diário/);
  const base = valor([]).dados;
  assert.match(salvar(base, {dias:['2028-02-30']}).mensagem, /dia válido/);
  assert.match(salvar(base, {dias:[outroMes + '-01']}).mensagem, /dia válido/);
  const primeiro = salvar(base, {dias:[mes + '-01', mes + '-01']}).dados;
  assert.equal(totais(primeiro, mes).total, 2501);
  assert.match(salvar(primeiro, {novoId:'l2'}).mensagem, /Já existe/);
  const editado = salvar(primeiro, {id:'l1', versao:agora}).dados;
  assert.equal(totais(editado, mes).total, 5002);
  assert.equal(editado.length, 2);
  assert.match(salvar(editado, {id:'l1', versao:'versão antiga'}).mensagem, /mudou/);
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
