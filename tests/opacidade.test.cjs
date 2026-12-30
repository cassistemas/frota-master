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

test('formulário aceita data manual e calcula o vencimento em dias sem salvar ao pressionar Enter', async () => {
    const elementos = new Map();
    function elemento(id) {
        if (!elementos.has(id)) elementos.set(id, {
            value: '', hidden: true, eventos: {},
            addEventListener(nome, fn) { this.eventos[nome] = fn; },
            setAttribute() {}, focus() {},
            classList: { add() {}, toggle() {} }
        });
        return elementos.get(id);
    }
    const campo = nome => elemento('fmOp-' + nome);
    Object.defineProperty(elemento('fmPainelOpacidade'), 'innerHTML', {
        set(html) {
            assert.match(html, /<fieldset id="fmOp-campos" class="fm-op-grade" disabled>/);
            assert.match(html, /<div class="input-group"><input[^>]+id="fmOp-dataTeste"[\s\S]*?<button[^>]+id="fmOp-botao-dataTeste"/);
            assert.match(html, /<div class="d-flex flex-wrap gap-2 align-items-center justify-content-end">\s*<div id="fmOp-retorno" class="me-auto" role="status" aria-atomic="true"><\/div>\s*<button type="button" id="fmOp-cancelar" class="btn btn-outline-secondary">Cancelar<\/button>\s*<button id="fmOp-salvar" class="btn btn-primary" type="submit">Salvar<\/button>/);
            for (const [, id] of html.matchAll(/id="([^"]+)"/g)) elemento(id);
        }
    });
    const dados = { veiculos: frota, opacidade: [] };
    const avisos = [];
    const app = vm.createContext({
        document: { readyState: 'loading', addEventListener() {}, getElementById: id => elementos.get(id) },
        usuarioLogado: { tipo: 'admin' }, db: dados, fmModuloCarregado: () => true,
        statusNuvem: (texto, cor) => avisos.push({ texto, cor }), console: { error() {} },
        fmAbaCadastros() {}, fmNovoRegistroId: () => 'teste',
        dbCloud: {
            collection: () => ({ doc: () => ({}) }),
            runTransaction: fn => fn({ get: async () => ({ exists: true, data: () => ({ dados: dados.opacidade }) }), set() {} })
        }
    });
    app.window = app;
    vm.runInContext(ler('paginacao-universal.js'), app);
    vm.runInContext(ler('opacidade.js'), app);
    elemento('fmCadastroVeiculos');
    app.FMOpacidade.abrir();
    campo('form').reset = () => { for (const nome of ['placa', 'resultado', 'dataTeste', 'prazo', 'validade']) campo(nome).value = ''; };
    const preencher = (nome, valor) => { campo(nome).value = valor; campo(nome).eventos.input?.(); };
    const enviar = () => campo('form').eventos.submit({ preventDefault() {} });
    const aguardar = () => new Promise(resolve => setImmediate(resolve));

    campo('form').eventos.invalid();
    assert.match(campo('retorno').textContent, /Teste não salvo.*campos obrigatórios/);
    assert.match(campo('retorno').className, /\balert-danger\b/);
    assert.equal(dados.opacidade.length, 0);

    preencher('placa', 'ABC1D23');
    preencher('resultado', 'aprovado');
    preencher('dataTeste', '01062025');
    preencher('prazo', '30');
    assert.equal(campo('validade').value, '01/07/2025');
    assert.equal(campo('validade').readOnly, true);
    assert.equal(campo('botao-validade').disabled, true);
    preencher('prazo', '');
    assert.equal(campo('validade').readOnly, false);
    assert.equal(campo('validade').value, '');
    campo('botao-validade').eventos.click();
    assert.equal(campo('cal-validade').hidden, false);
    campo('cal-validade').value = '2025-07-10';
    campo('cal-validade').eventos.change();
    assert.equal(campo('validade').value, '10/07/2025');
    assert.equal(campo('cal-validade').hidden, true);
    preencher('dataTeste', '28/02/2024');
    preencher('prazo', '1');
    assert.equal(campo('validade').value, '29/02/2024');
    preencher('dataTeste', '28/02/2025');
    assert.equal(campo('validade').value, '01/03/2025');
    preencher('dataTeste', '31/12/2024');
    assert.equal(campo('validade').value, '01/01/2025');
    for (const nome of ['dataTeste', 'prazo', 'validade']) {
        let bloqueou = false;
        campo(nome).eventos.keydown({ key: 'Enter', preventDefault() { bloqueou = true; } });
        assert.equal(bloqueou, true);
    }
    assert.equal(dados.opacidade.length, 0);
    for (const invalido of ['0', '-2', '1.5', '1e2', '9007199254740991']) {
        preencher('prazo', invalido);
        assert.equal(campo('validade').value, '');
        enviar();
        assert.match(campo('retorno').textContent, /inteiro positivo/);
    }
    preencher('prazo', '1');
    assert.equal(avisos.length, 0);
    enviar();
    assert.deepEqual(avisos, [{ texto: 'Salvando teste de opacidade no banco…', cor: '#0d6efd' }]);
    assert.equal(campo('retorno').textContent, avisos[0].texto);
    assert.match(campo('retorno').className, /\balert-info\b/);
    await aguardar();
    assert.deepEqual(avisos.at(-1), { texto: 'Teste de opacidade salvo com sucesso.', cor: '#198754' });
    assert.equal(campo('retorno').textContent, avisos.at(-1).texto);
    assert.match(campo('retorno').className, /\balert-success\b/);
    assert.equal(dados.opacidade[0].validade, '2025-01-01');
    assert.equal('prazo' in dados.opacidade[0], false);
    assert.equal(campo('prazo').value, '');
    assert.equal(campo('validade').readOnly, false);

    preencher('placa', 'ABC1D23');
    preencher('resultado', 'aprovado');
    preencher('dataTeste', '31/02/2025');
    enviar();
    assert.match(campo('retorno').textContent, /data de teste válida/);
    preencher('dataTeste', '01032025');
    campo('dataTeste').eventos.blur({ target: campo('dataTeste') });
    assert.equal(campo('dataTeste').value, '01/03/2025');
    preencher('validade', '31/04/2025');
    enviar();
    assert.match(campo('retorno').textContent, /data de vencimento válida/);
    assert.equal(dados.opacidade.length, 1);
    preencher('validade', '31/03/2025');
    enviar();
    await aguardar();
    assert.equal(dados.opacidade[1].dataTeste, '2025-03-01');
    assert.equal(dados.opacidade[1].validade, '2025-03-31');

    const transacao = app.dbCloud.runTransaction;
    app.dbCloud.runTransaction = async () => { throw Object.assign(new Error('Sem conexão'), { code: 'unavailable' }); };
    preencher('placa', 'ABC1D23');
    preencher('resultado', 'reprovado');
    preencher('dataTeste', '01/04/2025');
    const inicioFalha = avisos.length;
    enviar();
    await aguardar();
    assert.deepEqual(avisos.slice(inicioFalha).map(a => a.cor), ['#0d6efd', '#dc3545']);
    assert.match(avisos.at(-1).texto, /Não foi possível salvar o teste de opacidade/);
    assert.equal(campo('retorno').textContent, avisos.at(-1).texto);
    assert.match(campo('retorno').className, /\balert-danger\b/);
    assert.equal(campo('dataTeste').value, '01/04/2025');
    assert.equal(campo('campos').disabled, false);
    assert.equal(dados.opacidade.length, 2);
    app.dbCloud.runTransaction = transacao;

    preencher('placa', 'ABC1D23');
    preencher('dataTeste', '01042025');
    preencher('prazo', '30');
    campo('botao-dataTeste').eventos.click();
    campo('cancelar').eventos.click();
    assert.equal(campo('placa').value, '');
    assert.equal(campo('dataTeste').value, '');
    assert.equal(campo('prazo').value, '');
    assert.equal(campo('validade').readOnly, false);
    assert.equal(campo('cal-dataTeste').hidden, true);
    assert.equal(campo('retorno').textContent, '');
    assert.equal(dados.opacidade.length, 2);

    const original = dados.opacidade[0];
    campo('lista').eventos.click({ target: { closest: () => ({ dataset: { id: original._rid, acao: 'editar' } }) } });
    assert.match(campo('retorno').textContent, /Editando o teste/);
    preencher('dataTeste', '01042025');
    campo('cancelar').eventos.click();
    assert.equal(campo('dataTeste').value, '');
    assert.equal(campo('retorno').textContent, '');
    assert.equal(dados.opacidade[0], original);

    dados.opacidade = [
        ...Array.from({ length: 20 }, (_, i) => ({ ...original, _rid: `impressao-${i}`, observacoes: `Observação ${i}` })),
        { ...original, placa: 'DEF4G56', veiculoId: 'b' }
    ];
    preencher('fPlaca', 'ABC1');
    assert.equal((campo('lista').innerHTML.match(/<tr>/g) || []).length, 15);
    const impressao = app.FMOpacidade.linhasParaImpressao();
    assert.equal(impressao.length, 20);
    assert.ok(impressao.every(linha => linha.length === 9 && linha[0] === 'ABC1D23'));
    const barra = campo('paginacao');
    const linhasNaTela = () => (campo('lista').innerHTML.match(/data-acao="editar"/g) || []).length;
    const clicarPagina = rotulo => {
        const botoes = [...barra.innerHTML.matchAll(/<button type="button" (disabled )?data-pro-pagina="(\d+)">([^<]+)<\/button>/g)];
        const [, disabled, destino] = botoes.find(botao => botao[3].includes(rotulo));
        barra.onclick({ target: { closest: () => ({ disabled: !!disabled, dataset: { proPagina: destino } }) } });
    };
    assert.match(barra.innerHTML, /1&ndash;15 de 20 registros/);
    assert.match(barra.innerHTML, /Página 1 de 2/);
    clicarPagina('Anterior');
    assert.equal(linhasNaTela(), 15);
    clicarPagina('Próxima');
    assert.equal(linhasNaTela(), 5);
    assert.match(barra.innerHTML, /16&ndash;20 de 20 registros/);
    assert.match(barra.innerHTML, /Página 2 de 2/);
    assert.equal(app.FMOpacidade.linhasParaImpressao().length, 20);
    clicarPagina('Anterior');
    assert.match(barra.innerHTML, /Página 1 de 2/);
    clicarPagina('Última');
    assert.match(barra.innerHTML, /Página 2 de 2/);
    clicarPagina('Primeira');
    assert.match(barra.innerHTML, /Página 1 de 2/);
    clicarPagina('Última');
    preencher('fPlaca', 'ABC');
    assert.match(barra.innerHTML, /Página 1 de 2/);
    clicarPagina('Última');
    campo('limpar').eventos.click();
    assert.match(barra.innerHTML, /16&ndash;21 de 21 registros/);
    assert.match(barra.innerHTML, /Página 2 de 2/);
    preencher('fPlaca', 'ZZZ');
    assert.equal(linhasNaTela(), 0);
    assert.doesNotMatch(barra.innerHTML, /<button/);

    // Use uma cópia independente, como o banco, para detectar versões alteradas só no navegador.
    let remotos = JSON.parse(JSON.stringify(dados.opacidade));
    app.dbCloud.runTransaction = fn => fn({
        get: async () => ({ exists: true, data: () => ({ dados: remotos }) }),
        set(_ref, payload) { remotos = JSON.parse(JSON.stringify(payload.dados)); }
    });
    app.setInterval = app.setTimeout = () => 0;
    vm.runInContext(ler('registro-usuario.js'), app);
    app.carimbarRegistros();
    app.confirm = () => true;
    app.console = { error() {} };
    const acao = (id, acao) => campo('lista').eventos.click({ target: { closest: () => ({ dataset: { id, acao } }) } });
    preencher('fPlaca', '');
    acao('impressao-0', 'excluir');
    await aguardar();
    assert.match(campo('retorno').textContent, /Teste excluído/);
    assert.equal(remotos.length, 20);
    assert.ok(!remotos.some(t => t._rid === 'impressao-0'));
    remotos.find(t => t._rid === 'impressao-1')._alteradoEm = '2025-01-01T10:00:00.000Z';
    acao('impressao-1', 'excluir');
    await aguardar();
    assert.match(campo('retorno').textContent, /mudou em outro acesso/);
    assert.equal(remotos.length, 20);

    const preferencias = new Map();
    app.auth = { currentUser: { uid: 'usuario-teste' } };
    app.localStorage = { setItem: (k, v) => preferencias.set(k, v), getItem: k => preferencias.get(k) };
    app.fmNovoRegistroId = () => 'teste-retroativo';
    preencher('fPlaca', 'ZZZ');
    preencher('placa', 'ABC1D23');
    preencher('resultado', 'reprovado');
    preencher('dataTeste', '01012024');
    enviar();
    await aguardar();
    assert.equal(campo('fPlaca').value, '');
    assert.match(barra.innerHTML, /Página 2 de 2/);
    assert.match(campo('lista').innerHTML, /data-id="teste-retroativo"/);
    clicarPagina('Primeira');
    let moduloAberto;
    app.navegar = id => { moduloAberto = id; };
    app.document.querySelector = () => ({});
    app.FMOpacidade.restaurarEntrada();
    assert.equal(moduloAberto, 'veiculos');
    assert.match(barra.innerHTML, /Página 2 de 2/);
    assert.match(campo('lista').innerHTML, /data-id="teste-retroativo"/);
    moduloAberto = undefined;
    app.auth.currentUser.uid = 'outro-usuario';
    app.FMOpacidade.restaurarEntrada();
    assert.equal(moduloAberto, undefined);
    app.auth.currentUser.uid = 'usuario-teste';
    app.usuarioLogado = { tipo: 'user', permissoes: {} };
    app.FMOpacidade.restaurarEntrada();
    assert.equal(moduloAberto, undefined);
});

test('formulário de Opacidade organiza os campos em duas linhas que se ajustam ao painel', () => {
    const js = ler('opacidade.js');
    assert.match(js, /class="fm-op-linha fm-op-linha-teste"[\s\S]*?id="fmOp-placa"[\s\S]*?entradaData\('dataTeste'[\s\S]*?id="fmOp-resultado"[\s\S]*?id="fmOp-prazo"[\s\S]*?entradaData\('validade'[\s\S]*?class="fm-op-linha fm-op-linha-laudo"[\s\S]*?id="fmOp-laudo"[\s\S]*?id="fmOp-empresa"[\s\S]*?id="fmOp-medicao"[\s\S]*?id="fmOp-observacoes"/);
    const css = ler('pro-ui.css');
    const [, grade] = css.match(/#fmOp-form \.fm-op-grade\s*\{([^}]+)\}/);
    assert.match(grade, /\bwidth:\s*100%/);
    assert.doesNotMatch(grade, /max-width:/);
    assert.match(css, /#fmOp-form \.fm-op-linha\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,/);
    assert.match(css, /@container fm-opacidade[^{]*\{\s*#fmOp-form \.fm-op-linha-teste\s*\{[^}]*\}\s*#fmOp-form \.fm-op-linha-laudo/);
    assert.match(css, /#fmOp-form \.input-group\s*\{\s*flex-wrap:\s*nowrap;/);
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
