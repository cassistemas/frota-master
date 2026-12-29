const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function contexto() {
    const avisos = [];
    const window = { alert: mensagem => avisos.push(mensagem) };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'cadastros-operacionais.js'), 'utf8'), { window });
    const base = {
        veiculos: [{ vplaca: 'ABC-1D23', vstatus: 'Vendido', historicoPlacas: [{ placaAnterior: 'ABC-1234' }] }],
        motoristas: [{ motNome: 'João da Silva', motStatus: 'Inativo' }]
    };
    return { base, avisos, regras: window.FMOperacao };
}

test('bloqueia novas placas vendidas no formulário e em registros de importação', () => {
    const { base, avisos, regras } = contexto();
    assert.equal(regras.validar(base, 'combustivel', { cveiculo: 'abc1d23' }), false);
    assert.match(avisos[0], /vendida/);
    assert.match(regras.erro(base, 'custos', { veiculo: 'ABC1234' }), /vendida/);
    assert.match(regras.erro(base, 'custos', { veiculo: 'ABC1D23' }, { veiculo: 'XYZ4321' }), /vendida/);
});

test('bloqueia novo vínculo com motorista inativo sem impedir correções no histórico', () => {
    const { base, regras } = contexto();
    assert.match(regras.erro(base, 'producoes', { motorista: ' joao  da silva ' }), /inativo/);
    const anterior = { muveiculo: 'ABC-1D23', mumotorista: 'João da Silva', mustatus: 'Pendente' };
    assert.equal(regras.erro(base, 'multas', { ...anterior, mustatus: 'Pago' }, anterior), '');
});

test('reativação libera novos vínculos sem mudar os lançamentos anteriores', () => {
    const { base, regras } = contexto();
    base.veiculos[0].vstatus = 'Ativo';
    base.motoristas[0].motStatus = 'Ativo';
    assert.equal(regras.erro(base, 'saidaVeiculos', { svveiculo: 'ABC-1D23', svmotorista: 'João da Silva' }), '');
});
