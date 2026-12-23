const test = require('node:test');
const assert = require('node:assert/strict');
const { botoes, destino, montar } = require('../diarias-paginacao.js');

function desativados(html) {
    return Array.from(html.matchAll(/data-diarias-pagina="([^"]+)" disabled/g), match => match[1]);
}

test('paginação de Diárias apresenta os cinco controles na ordem pedida', () => {
    const html = botoes(2, 3, 'data-diarias-pagina');
    assert.match(html, /« Primeira[\s\S]*‹ Anterior[\s\S]*PÁGINA 2 DE 3[\s\S]*Próxima ›[\s\S]*Última »/);
    assert.deepEqual(desativados(html), []);
});

test('paginação desativa somente as direções indisponíveis e respeita os limites', () => {
    assert.deepEqual(desativados(botoes(1, 3, 'data-diarias-pagina')), ['primeira', 'anterior']);
    assert.deepEqual(desativados(botoes(3, 3, 'data-diarias-pagina')), ['proxima', 'ultima']);
    assert.deepEqual(desativados(botoes(1, 1, 'data-diarias-pagina')), ['primeira', 'anterior', 'proxima', 'ultima']);
    assert.equal(destino('primeira', 3, 4), 1);
    assert.equal(destino('anterior', 3, 4), 2);
    assert.equal(destino('proxima', 3, 4), 4);
    assert.equal(destino('ultima', 2, 4), 4);
    assert.equal(destino('anterior', 1, 4), 1);
    assert.equal(destino('proxima', 4, 4), 4);
    assert.equal(destino('exportar', 2, 4), null);
});

test('paginação montada ignora controles desativados e restaura o foco depois da navegação', () => {
    let foco, pagina;
    const container = {
        querySelector(seletor) {
            if (seletor === 'button:not(:disabled)') return { focus: opcoes => { foco = opcoes; } };
            return null;
        }
    };
    montar(container, 1, 2, nova => { pagina = nova; });
    const acionar = (acao, disabled) => container.onclick({ target: { closest: () => ({ disabled, dataset: { diariasPagina: acao } }) } });
    acionar('primeira', true);
    assert.equal(pagina, undefined);
    acionar('proxima', false);
    assert.equal(pagina, 2);
    assert.deepEqual(foco, { preventScroll: true });
});
