const assert = require('node:assert/strict');
const test = require('node:test');
require('../custos-banco.js');
const armazenamento = globalThis.FMCustosBanco;

function simularBanco(inicial) {
    const documentos = new Map(inicial ? [['custos', structuredClone(inicial)]] : []);
    const colecao = { doc: id => ({ id, parent: colecao }) };
    const tamanho = obj => Buffer.byteLength(JSON.stringify(obj), 'utf8');
    const banco = {
        documentos,
        falhar: false,
        collection: nome => {
            assert.equal(nome, 'frota');
            return colecao;
        },
        async runTransaction(executar) {
            const gravacoes = [];
            const tx = {
                async get({ id }) {
                    assert.equal(gravacoes.length, 0, 'Todas as leituras devem anteceder as gravações');
                    const dados = documentos.get(id);
                    return { exists: !!dados, data: () => structuredClone(dados) };
                },
                set({ id }, dados, opcoes) {
                    const novo = opcoes?.merge ? { ...documentos.get(id), ...dados } : dados;
                    assert.ok(tamanho(novo) < 1048576, 'Cada documento deve caber no limite do Firestore');
                    gravacoes.push(() => documentos.set(id, structuredClone(novo)));
                },
                delete({ id }) { gravacoes.push(() => documentos.delete(id)); }
            };
            const resultado = await executar(tx);
            if (banco.falhar && gravacoes.length) throw Object.assign(new Error('permission denied'), { code: 'permission-denied' });
            gravacoes.forEach(gravar => gravar());
            return resultado;
        }
    };
    return banco;
}

function ler(banco) {
    return banco.runTransaction(tx => armazenamento.lerTransacao(tx, banco.collection('frota').doc('custos')));
}

test('migra histórico perto de 1 MiB e confirma duas placas em operações separadas', async () => {
    const historico = [{ id: 'antigo', obs: 'a'.repeat(649960) + '🚛'.repeat(97000) }];
    const banco = simularBanco({ dados: historico, atualizadoEm: 'antes' });
    const detalhe = 'Tarifa em São Gonçalo 🚚 '.repeat(600);
    const placas = ['ABC1D23', 'EFG4H56'].map((placa, i) => ({ id: `pedagio-${i}`, placa, competencia: '11/2026', detalhe }));
    assert.ok(Buffer.byteLength(JSON.stringify({ dados: historico.concat(placas[0]) })) > 1048576);
    assert.deepEqual((await ler(banco)).lista, historico);
    const confirmar = registro => banco.runTransaction(async tx => {
        const ref = banco.collection('frota').doc('custos');
        const atual = await armazenamento.lerTransacao(tx, ref);
        if (atual.lista.some(r => r.id === registro.id)) return false;
        armazenamento.gravar(tx, ref, atual, atual.lista.concat(registro), 'agora');
        return true;
    });
    assert.equal(await confirmar(placas[0]), true);
    assert.ok(banco.documentos.get('custos').custosPartes.total > 1);
    assert.deepEqual((await ler(banco)).lista, historico.concat(placas[0]));
    banco.falhar = true;
    await assert.rejects(confirmar(placas[1]), { code: 'permission-denied' });
    assert.deepEqual((await ler(banco)).lista, historico.concat(placas[0]));
    banco.falhar = false;
    assert.equal(await confirmar(placas[1]), true);
    assert.equal(await confirmar(placas[0]), false);
    assert.deepEqual((await ler(banco)).lista, historico.concat(placas));
});

test('edita e exclui registros sem apagar inclusões de outra sessão', async () => {
    const base = [{ id: 'editar', valor: 10 }, { id: 'excluir', valor: 20 }];
    const outro = { id: 'outro', valor: 30 };
    const banco = simularBanco({ dados: base.concat(outro) });
    const editado = { id: 'editar', valor: 15 };
    await armazenamento.salvar(banco, { dados: [editado], atualizadoEm: 'agora' }, base);
    assert.deepEqual((await ler(banco)).lista, [editado, outro]);
    banco.documentos.delete('custos_parte_1');
    await assert.rejects(ler(banco), { code: 'custos-leitura' });
});
