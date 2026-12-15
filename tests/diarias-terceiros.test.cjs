const test = require('node:test');
const assert = require('node:assert/strict');
const {dia, centavos, calcular, alterar, custosEncerrados, linhasHistorico} = require('../diarias-terceiros.js');

const hoje = '2026-03-05';
const base = () => ({registros:[], padrao:0});
const novo = (campos = {}) => ({tipo:'salvar', id:'diaria-1', registro:{nome:'Motorista', placa:'ABC1D23', inicio:'2026-03-01', fim:'', valor:15000, ...campos}});
function pagar(dados, tipo, valor, data = hoje, id = 'pg') {
    const [r] = dados.registros;
    return alterar(dados, {tipo:'pagamento', id:r.id, rev:r.rev, pagamento:{id,tipo,data,valor}}, hoje);
}

test('valida datas do calendário e interpreta o valor em centavos', () => {
    assert.ok(Number.isNaN(dia('2026-02-29')));
    assert.ok(Number.isInteger(dia('2024-02-29')));
    assert.equal(centavos('1.234,50'), 123450);
    assert.equal(centavos('150,1'), 15010);
    assert.ok(Number.isNaN(centavos('150,001')));
});

test('conta os dias corridos, incluindo as pontas, sem acumular dias futuros', () => {
    const [r] = alterar(base(), novo(), hoje).registros;
    assert.deepEqual(calcular(r, hoje), {dias:5,total:75000,adiantado:0,final:0,saldo:75000,encerrado:false,status:'Em andamento'});
    assert.equal(calcular({...r, fim:'2026-03-02'}, hoje).dias, 2);
    assert.equal(calcular({...r, fim:r.inicio}, hoje).dias, 1);
    assert.equal(calcular({...r, fim:'2026-03-10'}, hoje).dias, 5);
    assert.equal(calcular({...r, inicio:'2026-03-06'}, hoje).status, 'Programado');
    assert.equal(calcular({...r, inicio:'2026-03-06'}, hoje).total, 0);
});

test('soma adiantamentos e quita somente o saldo integral do período encerrado', () => {
    let dados = alterar(base(), novo(), hoje);
    dados = pagar(dados, 'adiantamento', 12345, '2026-03-02', 'pg1');
    dados = pagar(dados, 'adiantamento', 7655, '2026-03-04', 'pg2');
    assert.equal(calcular(dados.registros[0], hoje).saldo, 55000);
    assert.throws(() => pagar(dados, 'final', 55000), /período encerrado/);
    const editar = {...novo({fim:hoje}), edicao:true, rev:dados.registros[0].rev};
    dados = alterar(dados, editar, hoje);
    assert.equal(calcular(dados.registros[0], hoje).status, 'A pagar');
    assert.throws(() => pagar(dados, 'final', 55000, '2026-03-04'), /período encerrado/);
    assert.throws(() => pagar(dados, 'final', 54999), /saldo atualizado/);
    dados = pagar(dados, 'final', 55000, hoje, 'pg3');
    assert.equal(calcular(dados.registros[0], hoje).status, 'Quitado');
    assert.throws(() => alterar(dados, {...novo(), edicao:true, rev:dados.registros[0].rev}, hoje), /Remova o pagamento final/);
    dados = alterar(dados, {tipo:'removerPagamento', id:editar.id, rev:dados.registros[0].rev, pagamentoId:'pg3'}, hoje);
    assert.equal(calcular(dados.registros[0], hoje).saldo, 55000);
});

test('sinaliza pagamento a maior, bloqueia revisão antiga e não altera valores ao mudar o padrão', () => {
    let dados = alterar(base(), novo({fim:'2026-03-02'}), hoje);
    const antiga = dados.registros[0];
    dados = pagar(dados, 'adiantamento', 32500);
    assert.equal(calcular(dados.registros[0], hoje).saldo, -2500);
    assert.equal(calcular(dados.registros[0], hoje).status, 'Pago a maior');
    assert.throws(() => alterar(dados, {tipo:'excluir', id:antiga.id, rev:antiga.rev}, hoje), /mudou no banco/);
    dados = alterar(dados, {tipo:'padrao', valor:20000}, hoje);
    assert.equal(dados.padrao, 20000);
    assert.equal(dados.registros[0].valor, 15000);
    dados = alterar(dados, {tipo:'excluir', id:antiga.id, rev:dados.registros[0].rev}, hoje);
    assert.deepEqual(dados.registros, []);
});

test('reconhece o total no fim da viagem, no mês de encerramento e sem duplicar pagamentos', () => {
    let dados = alterar(base(), novo({inicio:'2026-02-28', fim:hoje, valor:12345}), hoje);
    assert.deepEqual(custosEncerrados(dados.registros, '2026-03-04'), []);
    const [custo] = custosEncerrados(dados.registros, hoje);
    assert.equal(custo.valor, 740.70);
    assert.equal(custo.competencia, '2026-03');
    assert.equal(custo.data, hoje);
    assert.equal(custo.categoria, 'Diárias / Adicionais');
    assert.equal(custo.veiculo, 'ABC1D23');
    assert.equal(custo.automatico, true);
    dados = pagar(dados, 'adiantamento', 14070);
    dados = pagar(dados, 'final', 60000);
    assert.deepEqual(custosEncerrados(dados.registros, hoje), [custo]);
});

test('corrige o custo pelo ID da viagem e retira o custo ao reabrir ou excluir', () => {
    let dados = alterar(base(), novo({fim:hoje}), hoje);
    const [antes] = custosEncerrados(dados.registros, hoje);
    const igual = {...dados.registros[0], id:'outra-viagem'};
    assert.equal(custosEncerrados([...dados.registros, igual], hoje).length, 2);
    const editar = campos => alterar(dados, {...novo(campos), edicao:true, rev:dados.registros[0].rev}, hoje);
    dados = editar({fim:'2026-03-04', placa:'XYZ9A87', valor:10025});
    const [depois] = custosEncerrados(dados.registros, hoje);
    assert.equal(depois.id, antes.id);
    assert.equal(depois.origemChave, antes.origemChave);
    assert.equal(depois.veiculo, 'XYZ9A87');
    assert.equal(depois.data, '2026-03-04');
    assert.equal(depois.valor, 401);
    assert.deepEqual(custosEncerrados(editar({fim:''}).registros, hoje), []);
    const excluido = alterar(dados, {tipo:'excluir', id:dados.registros[0].id, rev:dados.registros[0].rev}, hoje);
    assert.deepEqual(custosEncerrados(excluido.registros, hoje), []);
});

test('histórico lista só data, tipo e valor, em ordem cronológica e sem alterar o registro', () => {
    const pagamentos = [
        {id:'pg-2', data:'2026-03-04', tipo:'adiantamento', valor:15000},
        {id:'pg-1', data:'2026-03-02', tipo:'adiantamento', valor:20000},
        {id:'pg-3', data:hoje, tipo:'final', valor:40000}
    ];
    assert.deepEqual(linhasHistorico(pagamentos), [
        {data:'2026-03-02', tipo:'Adiantamento', valor:20000},
        {data:'2026-03-04', tipo:'Adiantamento', valor:15000},
        {data:hoje, tipo:'Pagamento final', valor:40000}
    ]);
    assert.equal(pagamentos[0].id, 'pg-2');
    assert.deepEqual(linhasHistorico([]), []);
});
