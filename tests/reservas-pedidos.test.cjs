/* Executar: node --test tests/reservas-pedidos.test.cjs tests/reservas-calendario.test.cjs tests/reservas-dashboard.test.cjs */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const R = require('../reservas-regras.js');
const { montarEventos } = require('../reservas-calendario.js');
const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
const reserva = extra => Object.assign({ id:'r1', uid:'u1', status:'Aprovada', placa:'ABC-1234', numeroReserva:'12',
  dataSaida:'2099-08-20', horaSaida:'08:00', dataChegada:'2099-08-20', horaChegada:'18:00', destino:'Centro' }, extra);
const saida = extra => Object.assign({ svnumeroreserva:'12', svveiculo:'ABC1234', svreserva:'Reservado', svstatus:'Em Viagem',
  svdataSaida:'2099-08-20', svhoraSaida:'08:00', svdataChegada:'2099-08-20', svhoraChegada:'18:00' }, extra);

test('edição depende de autorização individual, consumida após envio', () => {
  for (const status of ['Pendente', 'Aprovada']) {
    const s = reserva({status});
    assert.ok(R.validarAcao(s, 'u1', 'editar'));
    assert.equal(R.validarAcao(s, 'u1', 'solicitar-edicao'), '');
    s.pedidoEdicao = {situacao:'Pendente'};
    assert.ok(R.validarAcao(s, 'u1', 'editar'));
    assert.ok(R.validarAcao(s, 'u1', 'solicitar-edicao'));
    s.pedidoEdicao.situacao = 'Autorizada';
    assert.equal(R.validarAcao(s, 'u1', 'editar'), '');
    assert.ok(R.validarAcao(s, 'outro', 'editar'));
    for (const situacao of ['Aguardando confirmação', 'Aplicada', 'Recusado']) {
      s.pedidoEdicao.situacao = situacao;
      assert.ok(R.validarAcao(s, 'u1', 'editar'));
    }
  }
});
test('cancelamento pendente bloqueia edição sem liberar a agenda', () => {
  const s = reserva({pedidoCancelamento:{situacao:'Pendente'}, pedidoEdicao:{situacao:'Autorizada'}});
  assert.ok(R.validarAcao(s, 'u1', 'editar'));
  assert.ok(R.validarAcao(s, 'u1', 'cancelar'));
  assert.equal(montarEventos({solicitacoes:[s], saidas:[saida()]}).eventos.length, 1);
  assert.equal(montarEventos({solicitacoes:[Object.assign({},s,{status:'Cancelada'})], saidas:[saida({svreserva:'Liberado',svstatus:'Cancelado'})]}).eventos.length, 0);
});
test('pedidos em análise bloqueiam a saída e mantêm o período reservado', () => {
  for (const [campo, situacoes] of [
    ['pedidoEdicao', ['Pendente', 'Aguardando confirmação', 'Processando']],
    ['pedidoCancelamento', ['Pendente', 'Processando']]
  ]) {
    for (const situacao of situacoes) {
      const s = reserva({[campo]:{situacao}});
      assert.equal(R.aguardandoAutorizacao(s), true);
      assert.match(R.validarAcao(s, 'u1', 'iniciar'), /Aguardando autorização.*saída bloqueada/);
      assert.equal(montarEventos({solicitacoes:[s], saidas:[saida()]}).eventos.length, 1);
    }
  }
});
test('a decisão libera a saída somente quando a reserva continua aprovada', () => {
  assert.equal(R.aguardandoAutorizacao(null), false);
  assert.equal(R.validarAcao(reserva(), 'u1', 'iniciar'), '');
  for (const situacao of ['Autorizada', 'Aplicada', 'Recusado', 'Encerrada']) {
    assert.equal(R.validarAcao(reserva({pedidoEdicao:{situacao}}), 'u1', 'iniciar'), '');
  }
  assert.equal(R.validarAcao(reserva({pedidoCancelamento:{situacao:'Recusado'}}), 'u1', 'iniciar'), '');
  assert.ok(R.validarAcao(reserva({status:'Cancelada',pedidoCancelamento:{situacao:'Aprovado'}}), 'u1', 'iniciar'));
  assert.ok(R.validarAcao(reserva(), 'outro', 'iniciar'));
  for (const extra of [{status:'Pendente'}, {status:'Em uso'}, {dataSaidaReal:'2099-08-20'}, {saidaRealEm:{seconds:1}}]) {
    assert.ok(R.validarAcao(reserva(extra), 'u1', 'iniciar'));
  }
  assert.ok(R.validarAcao(reserva({pedidoEdicao:{situacao:'Autorizada'},pedidoCancelamento:{situacao:'Pendente'}}), 'u1', 'iniciar'));
});
test('cartão desativa iniciar saída e exibe aviso até a decisão do administrador', () => {
  const html = ler('reserva.html');
  const trecho = html.slice(html.indexOf('  function cls(s)'), html.indexOf('  var POR_PAGINA=12'));
  const contexto = {R, auth:{currentUser:{uid:'u1'}}, estado:{admin:false}, esc:String};
  vm.createContext(contexto); vm.runInContext(trecho, contexto);
  for (const campo of ['pedidoEdicao', 'pedidoCancelamento']) {
    const s = reserva({[campo]:{situacao:'Pendente'}});
    assert.match(contexto.itemHtml(s, true), /data-iniciar="r1" disabled/);
    assert.match(contexto.itemHtml(s, true), /Aguardando autorização do administrador — saída bloqueada/);
    assert.match(contexto.itemHtml(s, false), /Aguardando autorização do administrador — saída bloqueada/);
    s[campo].situacao = 'Recusado';
    assert.doesNotMatch(contexto.itemHtml(s, true), /data-iniciar="r1" disabled|saída bloqueada/);
  }
});
test('histórico e viagens iniciadas não podem ser alterados pelo solicitante', () => {
  for (const extra of [{status:'Em uso'}, {status:'Concluída'}, {status:'Devolução informada'}, {status:'Cancelada'},
    {status:'Recusada'}, {dataSaidaReal:'2099-08-20'}, {saidaRealEm:{seconds:1}}]) {
    const s = reserva(Object.assign({pedidoEdicao:{situacao:'Autorizada'}}, extra));
    for (const acao of ['editar', 'cancelar', 'solicitar-edicao', 'excluir']) assert.ok(R.validarAcao(s,'u1',acao));
  }
  assert.ok(R.validarAcao(reserva(),'u1','excluir'));
});
test('edição não conflita consigo mesma, mas confere as demais reservas', () => {
  const original = reserva(), candidato = reserva();
  const ctx = {veiculos:[{vplaca:'ABC1234',vstatus:'Ativo'}],saidas:[saida()],solicitacoes:[original],reservaOriginal:original};
  assert.equal(R.validarSolicitacao(candidato,ctx), '');
  ctx.saidas.push(saida({svnumeroreserva:'13'}));
  assert.match(R.validarSolicitacao(candidato,ctx), /já possui/);
  ctx.saidas.pop(); ctx.solicitacoes.push(reserva({id:'r2'}));
  assert.match(R.validarSolicitacao(candidato,ctx), /outra solicitação/);
});
test('registro da saída revalida o documento atual mesmo com a tela desatualizada', async () => {
  const html = ler('reserva.html');
  const trecho = html.slice(html.indexOf('  function gravarComHoraServidor('), html.indexOf('  function localizar('));
  let atual = reserva(), gravacoes = [];
  const doc = () => ({exists:true, data:() => atual});
  const ref = {
    get:async () => doc(),
    update:async up => { gravacoes.push(up); atual = Object.assign({}, atual, up); }
  };
  const contexto = {
    R, auth:{currentUser:{uid:'u1'}},
    firebase:{firestore:{FieldValue:{serverTimestamp:() => 'hora-servidor'}}},
    fs:{runTransaction:async callback => callback({
      get:async () => doc(),
      update:(_ref, up) => { gravacoes.push(up); atual = Object.assign({}, atual, up); }
    })},
    partesData:() => ({data:'2099-08-20', hora:'08:00'})
  };
  vm.createContext(contexto); vm.runInContext(trecho, contexto);
  const iniciar = () => contexto.gravarComHoraServidor(ref, 'Aprovada', {status:'Em uso'}, 'saidaRealEm', 'SaidaReal');
  for (const [campo, situacoes] of [
    ['pedidoEdicao', ['Pendente', 'Aguardando confirmação', 'Processando']],
    ['pedidoCancelamento', ['Pendente', 'Processando']]
  ]) {
    for (const situacao of situacoes) {
      atual = reserva({[campo]:{situacao}}); gravacoes = [];
      await assert.rejects(iniciar(), /Aguardando autorização/);
      assert.equal(gravacoes.length, 0);
      assert.equal(atual.status, 'Aprovada');
      assert.equal(atual.saidaRealEm, undefined);
    }
  }
  atual = reserva({pedidoEdicao:{situacao:'Recusado'}}); gravacoes = [];
  await iniciar();
  assert.equal(gravacoes.length, 2);
  assert.equal(atual.status, 'Em uso');
  assert.equal(atual.saidaRealEm, 'hora-servidor');
  assert.equal(atual.dataSaidaReal, '2099-08-20');
});
test('hora automática não sobrescreve a correção salva durante o registro da devolução', async () => {
  const html = ler('reserva.html');
  const trecho = html.slice(html.indexOf('  function gravarComHoraServidor('), html.indexOf('  function localizar('));
  for (const corrigida of [false, true]) {
    let atual = reserva({status:'Em uso'}), transacoes = 0;
    const ref = {};
    const contexto = {R, auth:{currentUser:{uid:'u1'}}, partesData:() => ({data:'2025-08-20', hora:'17:45'}),
      firebase:{firestore:{FieldValue:{serverTimestamp:() => 'hora-servidor'}}},
      fs:{runTransaction:async fn => {
        if (++transacoes === 2 && corrigida) Object.assign(atual, {dataDevolucao:'2025-08-21', horaDevolucao:'09:30', editadoEm:'2025-08-21T10:00:00Z'});
        return fn({get:async () => ({exists:true, data:() => atual}), update:(_ref, up) => { atual = Object.assign({}, atual, up); }});
      }}};
    vm.runInNewContext(trecho, contexto);
    const final = await contexto.gravarComHoraServidor(ref, 'Em uso', {status:'Devolução informada'}, 'devolucaoEm', 'Devolucao');
    assert.equal(atual.status, 'Devolução informada');
    assert.equal(atual.horaDevolucao, corrigida ? '09:30' : '17:45');
    assert.equal(final.dataDevolucao, corrigida ? '2025-08-21' : '2025-08-20');
  }
});

test('duas sessões mostram a devolução corrigida antes da confirmação, sem mudar o período previsto', async () => {
  const html = ler('reserva.html');
  let atual = reserva({status:'Devolução informada', dataSaidaReal:'2025-08-20', horaSaidaReal:'08:15',
    dataDevolucao:'2025-08-20', horaDevolucao:'17:45', criadoEm:'2025-08-19'});
  let escutaSolicitante, escutaAdmin, clickAdmin, iniciarAdmin, confirmacoes = 0, saves = 0;
  const avisos = [], gravacoes = [], painel = {}, campos = {};
  const doc = () => ({id:'r1', exists:true, data:() => atual});
  const snap = () => [doc(), {id:'r2', data:() => reserva({id:'r2', uid:'u2', placa:'OUT-1234', status:'Devolução informada'})}];
  const publicar = up => {
    gravacoes.push(up);
    atual = Object.assign({}, atual, up);
    escutaSolicitante(snap()); // A escuta do painel pode receber a atualização depois da outra sessão.
  };
  const ref = {get: async op => { assert.equal(op.source, 'server'); return doc(); }, update: async up => publicar(up)};
  const banco = {runTransaction: async fn => fn({get: async () => doc(), update: (_ref, up) => publicar(up)})};
  const elementos = Object.fromEntries(['listaMinhas','listaHistorico','hStatus','hUsuario','hDe','hAte','hResumo','hPag','hAnt','hProx'].map(id => [id,{value:''}]));
  const solicitante = vm.createContext({R, auth:{currentUser:{uid:'u1'}}, estado:{solicitacoes:[], escutas:[], agendaCarga:{}},
    fs:{collection: nome => nome === 'reservasVeiculos'
      ? {onSnapshot: cb => { escutaSolicitante = cb; }}
      : {doc: () => ({onSnapshot() {}})}},
    COL:'reservasVeiculos', $: id => elementos[id], esc:String, atualizarCalendario() {}, window:{}});
  vm.runInContext(html.slice(html.indexOf('  function montarMinhas()'), html.indexOf('  ["hStatus","hUsuario"')), solicitante);
  vm.runInContext(html.slice(html.indexOf('  function escutar()'), html.indexOf('  $("btnSolicitar").onclick')) + '\nescutar();', solicitante);
  escutaSolicitante(snap());

  const base = {saidaVeiculos:[saida()], veiculos:[]};
  const admin = vm.createContext({window:{FMReservasRegras:R}, db:base,
    dbCloud:{...banco, collection: () => ({doc: () => ref, onSnapshot: (opcoes, cb) => { assert.equal(opcoes.includeMetadataChanges, true); escutaAdmin = cb; return () => {}; }})},
    auth:{currentUser:{uid:'admin'}}, usuarioLogado:{tipo:'admin'}, location:{href:'https://frota.test/index.html'},
    document:{getElementById: id => id === 'fmReservasPainel' || id === 'saidaVeiculos' ? painel : (campos[id] ||= {value:''}),
      addEventListener: (_tipo, cb) => { clickAdmin = cb; }},
    setInterval: cb => { iniciarAdmin = cb; }, alert: aviso => avisos.push(aviso),
    confirm: txt => { confirmacoes++; assert.match(txt, /Devolução: 21\/08\/2025 09:30/); return true; },
    editar() {}, salvarSaidaVeiculo() { saves++; base.saidaVeiculos[0].svstatus = campos.svstatus.value; }});
  vm.runInContext(ler('reservas-aprovacao.js'), admin);
  iniciarAdmin(); escutaAdmin(snap());
  const clicar = (acao, dados = {}) => {
    const botao = {getAttribute: nome => nome === 'data-acao' ? acao : 'r1', closest: () => ({
      querySelectorAll: () => Object.entries(dados).map(([chave, value]) => ({value, getAttribute: () => chave}))})};
    clickAdmin({target:{closest: () => botao}});
  };
  assert.match(elementos.listaMinhas.innerHTML, /Devolução registrada: 20\/08\/2025 17:45/);
  clicar('editar-dev');
  assert.match(painel.innerHTML, /data-acao="devolucao" data-id="r1" disabled/);
  clicar('devolucao');
  clicar('salvar-dev', {dataSaidaReal:'2025-08-20', horaSaidaReal:'08:15', dataDevolucao:'2025-08-21', horaDevolucao:'09:30'});
  clicar('devolucao'); // Não confirma enquanto o salvamento aguarda o servidor.
  await new Promise(setImmediate);
  assert.deepEqual(avisos, []);
  assert.equal(gravacoes.length, 1);
  assert.equal(atual.uid, 'u1');
  assert.equal(atual.status, 'Devolução informada');
  assert.equal(saves, 0);
  assert.equal(confirmacoes, 0);
  assert.equal(atual.dataChegada, '2099-08-20');
  assert.equal(atual.horaChegada, '18:00');
  assert.match(elementos.listaMinhas.innerHTML, /Devolução registrada: 21\/08\/2025 09:30/);
  assert.match(elementos.listaMinhas.innerHTML, /Aguardando confirmação da devolução/);
  assert.doesNotMatch(elementos.listaMinhas.innerHTML, /17:45|data-devolver|OUT-1234/);
  assert.match(elementos.listaHistorico.innerHTML, /Devolução registrada<\/span>21\/08\/2025 · 09:30/);

  clicar('devolucao'); // O painel ainda tem 17:45 na lista local; a confirmação lê o servidor.
  await new Promise(setImmediate);
  assert.deepEqual(avisos, []);
  assert.equal(confirmacoes, 1);
  assert.equal(saves, 1);
  assert.equal(campos.svdataChegada.value, '2025-08-21');
  assert.equal(campos.svhoraChegada.value, '09:30');
  assert.equal(atual.status, 'Concluída');
  assert.match(elementos.listaMinhas.innerHTML, /Nenhuma reserva em andamento/);
  assert.match(elementos.listaHistorico.innerHTML, /Devolução registrada<\/span>21\/08\/2025 · 09:30/);
});

test('histórico mostra 12 itens por página e reajusta ao filtrar', () => {
  const html = ler('reserva.html');
  const inicio = html.indexOf('var POR_PAGINA=12'), fim = html.indexOf('["hStatus","hUsuario","hDe","hAte"].forEach',inicio);
  assert.ok(inicio>0 && fim>inicio);
  const elementos = Object.fromEntries(['hStatus','hUsuario','hDe','hAte','listaHistorico','hResumo','hPag','hAnt','hProx'].map(id=>[id,{value:''}]));
  const contexto = {auth:{currentUser:{uid:'u1'}}, estado:{admin:false,solicitacoes:Array.from({length:25},(_,i)=>reserva({id:'r'+i}))},
    $:id=>elementos[id], itemHtml:s=>s.id+';', esc:String};
  vm.createContext(contexto); vm.runInContext(html.slice(inicio,fim),contexto);
  vm.runInContext('montarHistorico()',contexto);
  assert.equal(elementos.listaHistorico.innerHTML.split(';').length-1,12);
  assert.equal(elementos.hPag.textContent,'Página 1 de 3');
  assert.equal(elementos.hAnt.disabled,true);
  vm.runInContext('hPagina=3; montarHistorico()',contexto);
  assert.equal(elementos.listaHistorico.innerHTML.split(';').length-1,1);
  assert.equal(elementos.hProx.disabled,true);
  elementos.hStatus.value='Cancelada'; vm.runInContext('montarHistorico()',contexto);
  assert.equal(elementos.hPag.textContent,'Página 1 de 1');
});
test('scripts de reservas permanecem válidos e conectados às páginas', () => {
  const html = ler('reserva.html'), index = ler('index.html');
  for (const bloco of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(bloco[1]);
  for (const nome of ['reservas-pedidos.js','reservas-aprovacao.js','reservas-regras.js','avisos-reserva.js']) new vm.Script(ler(nome));
  assert.match(index,/src="\.\/reservas-pedidos\.js\?v=/);
  assert.match(index,/reservaTransacao === true\) return resultadoSaida/);
  assert.match(ler('reservas-pedidos.js'),/salvarSaidaVeiculo\(\{reservaTransacao:true\}\)/);
  assert.doesNotMatch(html,/data-excluir|up\.status="Cancelada"/);
});
test('preparação da saída preserva o formulário e não publica estado intermediário', () => {
  const fonte = ler('reservas-pedidos.js');
  const trecho = fonte.slice(fonte.indexOf('function prepararSaida('), fonte.indexOf('async function decidir('));
  const ids = ['sv_idx','svreserva','svnumeroreserva','svveiculo','svmotorista','svdestino','svdataSaida','svhoraSaida','svdataChegada','svhoraChegada','svstatus','svobs'];
  const elementos = Object.fromEntries(ids.map(id => [id,{value:'formulário aberto',tagName:'INPUT'}]));
  const anterior = [saida({svnumeroreserva:'99'})];
  let chamadas = 0;
  const contexto = {db:{saidaVeiculos:anterior}, document:{getElementById:id=>elementos[id]},
    salvarSaidaVeiculo(opcoes) {
      chamadas++;
      assert.equal(opcoes.reservaTransacao,true);
      const idx = Number(elementos.sv_idx.value);
      assert.equal(elementos.svstatus.value,'Cancelado');
      const atual = Object.assign({},contexto.db.saidaVeiculos[idx],{svstatus:'Cancelado',svreserva:'Liberado'});
      contexto.db.saidaVeiculos[idx] = atual;
      return atual;
    }};
  vm.createContext(contexto); vm.runInContext(trecho,contexto);
  const resultado = contexto.prepararSaida([saida()],0,reserva(),undefined,true);
  assert.equal(chamadas,1);
  assert.equal(resultado[0].svstatus,'Cancelado');
  assert.equal(resultado[0].svreserva,'Liberado');
  assert.equal(contexto.db.saidaVeiculos,anterior);
  ids.forEach(id=>assert.equal(elementos[id].value,'formulário aberto'));
  contexto.salvarSaidaVeiculo=()=>false;
  assert.throws(()=>contexto.prepararSaida([saida()],0,reserva(),undefined,true),/Nenhuma alteração/);
  assert.equal(contexto.db.saidaVeiculos,anterior);
  ids.forEach(id=>assert.equal(elementos[id].value,'formulário aberto'));
});
