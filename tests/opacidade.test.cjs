const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ler = arquivo => fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
const contexto = vm.createContext({ usuarioLogado: { tipo: 'admin' } });
vm.runInContext(ler('opacidade.js'), contexto);
const { situacao, alertas, validar, filtrar, podeAcessar } = contexto.FMOpacidade;
const referencia = '2026-06-15';
const frota = [
    { _rid: 'a', vplaca: 'ABC1D23', vstatus: 'Ativo' },
    { _rid: 'b', vplaca: 'DEF4G56', vstatus: 'Vendido' },
    { _rid: 'c', vplaca: 'GHI7J89', vstatus: 'Indisponível' }
];
const aprovado = { placa: 'ABC-1D23', dataTeste: '2026-06-01', resultado: 'aprovado', validade: '2026-07-15' };

test('validade avisa com 30 dias de antecedência, inclusive na data do vencimento', () => {
    assert.equal(situacao(aprovado, referencia), 'vencer');
    assert.equal(situacao({ ...aprovado, validade: '2026-07-16' }, referencia), 'vigente');
    assert.equal(situacao({ ...aprovado, validade: referencia }, referencia), 'vencer');
    assert.equal(situacao({ ...aprovado, validade: '2026-06-14' }, referencia), 'vencido');
    assert.equal(situacao({ ...aprovado, resultado: 'reprovado', validade: '' }, referencia), 'reprovado');
});

test('alertas consideram apenas o último teste por veículo não vendido', () => {
    const anterior = { ...aprovado, _rid: 'anterior', dataTeste: '2026-05-01', validade: '2026-06-01' };
    const vigente = { ...aprovado, _rid: 'novo', veiculoId: 'a', placa: 'XYZ9Z99', validade: '2026-07-16' };
    const vendido = { ...anterior, _rid: 'vendido', placa: 'DEF4G56' };
    const reprovado = { ...aprovado, _rid: 'reprovado', placa: 'GHI-7J89', resultado: 'reprovado', validade: '' };
    const fora = { ...anterior, _rid: 'fora', placa: 'ZZZ-9999' };
    assert.deepEqual(alertas([anterior, vigente, vendido, reprovado, fora], frota, referencia).map(t => t._rid), ['reprovado']);
    const reteste = { ...vigente, _rid: 'reteste', resultado: 'reprovado', validade: '', criadoEm: '2026-06-01T10:00:00Z' };
    assert.equal(alertas([anterior, vigente, reteste], frota, referencia)[0], reteste);
});

test('valida cadastro e datas, sem exigir validade para teste reprovado', () => {
    assert.equal(validar(aprovado, frota, null, referencia), '');
    assert.match(validar({ ...aprovado, placa: '' }, frota, aprovado, referencia), /veículo cadastrado/);
    assert.match(validar({ ...aprovado, placa: 'ZZZ-9999' }, frota, aprovado, referencia), /veículo cadastrado/);
    assert.match(validar({ ...aprovado, dataTeste: '2026-02-30' }, frota, null, referencia), /data de teste/);
    assert.match(validar({ ...aprovado, dataTeste: '2026-06-16' }, frota, null, referencia), /data de teste/);
    assert.match(validar({ ...aprovado, validade: '' }, frota, null, referencia), /validade/);
    assert.match(validar({ ...aprovado, validade: '2026-05-31' }, frota, null, referencia), /anterior/);
    assert.equal(validar({ ...aprovado, resultado: 'reprovado', validade: '' }, frota, null, referencia), '');
});

test('histórico filtra por placa, situação e datas inclusivas sem remover testes antigos', () => {
    const antigo = { ...aprovado, dataTeste: '2026-05-01', validade: '2026-06-01' };
    const outro = { ...aprovado, placa: 'DEF4G56' };
    const lista = [antigo, outro, aprovado];
    assert.deepEqual(filtrar(lista, { placa: 'abc1' }, referencia), [aprovado, antigo]);
    assert.deepEqual(filtrar(lista, { placa: 'abc-1', situacao: 'vencer', inicio: '2026-06-01', fim: '2026-06-01' }, referencia), [aprovado]);
});

test('aba está ligada ao cadastro e aos alertas do painel e herda acesso de Veículos', () => {
    const html = ler('index.html');
    assert.match(html, /id="fmAbasCadastro-veiculos"/);
    assert.match(html, /id="fmPainelOpacidade"[^>]+hidden/);
    assert.match(html, /src="\.\/opacidade\.js\?/);
    assert.match(html, /FMOpacidade\?\.marcarAlertas\(alertas\)/);
    assert.match(ler('paginacao.js'), /Inativos[\s\S]+>Opacidade<\/button>/);
    assert.equal(podeAcessar(), true);
    contexto.usuarioLogado = { permissoes: { veiculos: true } };
    assert.equal(podeAcessar(), true);
    contexto.usuarioLogado = { permissoes: { dashboard: true } };
    assert.equal(podeAcessar(), false);
});
