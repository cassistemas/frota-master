/* Status do cadastro bloqueia novos vínculos, sem retirar vínculos do histórico. */
(function (w) {
    'use strict';
    const placa = valor => String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const nome = valor => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toUpperCase();
    const vendido = v => nome(v?.vstatus) === 'VENDIDO';
    const inativo = m => nome(m?.motStatus) === 'INATIVO';

    function placaVendida(base, valor) {
        const chave = placa(valor);
        if (!chave) return false;
        const veiculos = base.veiculos || [];
        const atuais = veiculos.filter(v => placa(v?.vplaca) === chave);
        if (atuais.length) return atuais.some(vendido);
        const anteriores = veiculos.filter(v => (Array.isArray(v?.historicoPlacas) ? v.historicoPlacas : []).some(h =>
            [h?.placa, h?.placaAnterior, typeof h === 'string' ? h : ''].some(p => placa(p) === chave)));
        return anteriores.length > 0 && anteriores.every(vendido);
    }

    function motoristaInativo(base, valor) {
        const chave = nome(valor);
        if (!chave) return false;
        const correspondencias = (base.motoristas || []).filter(m => chave === nome(m?.motNome || m?.nome || m?.motorista || m?.mnome));
        return correspondencias.length > 0 && correspondencias.every(inativo);
    }

    function erro(base, modulo, registro, anterior) {
        if (!registro) return '';
        const vinculosAntigos = new Set((Array.isArray(anterior?.vinculos) ? anterior.vinculos : []).map(v => placa(v?.veiculo)));
        for (const [campo, valor] of Object.entries(registro)) {
            const veiculo = /(?:veiculo|placa|cavalo|carreta|reboque)(?:[123])?$/i.test(campo) && !/^(historico|antig|nova|tipo|modelo|nome|km|valor)/i.test(campo);
            if (veiculo && modulo !== 'veiculos' && typeof valor === 'string' && placa(valor) !== placa(anterior?.[campo]) && placaVendida(base, valor)) {
                return 'A placa ' + valor + ' está marcada como vendida e não pode receber novos lançamentos ou vínculos.';
            }
            if (/motorista(?:Nome)?$/i.test(campo) && typeof valor === 'string' && nome(valor) !== nome(anterior?.[campo]) && motoristaInativo(base, valor)) {
                return 'O motorista ' + valor + ' está inativo e não pode receber novos lançamentos ou vínculos.';
            }
        }
        for (const vinculo of Array.isArray(registro.vinculos) ? registro.vinculos : []) {
            if (!vinculosAntigos.has(placa(vinculo?.veiculo)) && placaVendida(base, vinculo?.veiculo)) {
                return 'A placa ' + vinculo.veiculo + ' está marcada como vendida e não pode receber novos vínculos.';
            }
        }
        return '';
    }

    function validar(base, modulo, registro, anterior) {
        const mensagem = erro(base, modulo, registro, anterior);
        if (mensagem) w.alert(mensagem);
        return !mensagem;
    }

    w.FMOperacao = { validar, erro, placaVendida, motoristaInativo, vendido, inativo };
})(window);
