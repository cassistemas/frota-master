const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');

function ambiente() {
    const alertas = [];
    const renders = [];
    const campos = { filtroMuVeiculo: { value: 'ABC1234' } };
    const db = {
        multas: Array.from({ length: 15 }, (_, i) => ({ _rid: `m${i}`, muveiculo: 'ABC1234', mudata: '2025-06-01' })),
        motoristas: Array.from({ length: 15 }, (_, i) => ({ _rid: `d${i}` })),
        combustivel: []
    };
    const dados = ler('paginacao.js');
    const html = ler('index.html');
    const ctx = vm.createContext({
        db, console,
        document: { getElementById: id => campos[id] },
        window: { alert: texto => alertas.push(texto) },
        localStorage: { setItem() {}, getItem() {} },
        renderModulo: mod => renders.push(mod)
    });
    vm.runInContext(dados.slice(0, dados.indexOf('function getManutencoesFiltradas()')), ctx);
    vm.runInContext(html.slice(html.indexOf('function obterCombustiveisFiltrados('), html.indexOf('function intervalosCombustivel(')), ctx);
    const pagina = mod => vm.runInContext(`PAGINACAO.paginas.${mod}`, ctx);
    return { db, ctx, campos, renders, alertas, pagina };
}

test('cadastro principal só abre a página com um registro após confirmação, mesmo tardia', () => {
    const { db, ctx, pagina, renders } = ambiente();
    ctx.irPrimeiraPagina('motoristas');
    const novo = { _rid: 'novo' };
    db.motoristas.push(novo);
    const opcoes = ctx.fmOpcoesPaginaCadastro('motoristas', '', novo);
    for (const estado of ['enviando', 'pendente', 'fila', 'erro']) opcoes.aoEstado(estado);
    assert.equal(pagina('motoristas'), 1);
    assert.deepEqual(renders, ['motoristas']);
    opcoes.aoEstado('confirmado');
    assert.equal(pagina('motoristas'), 2);
    assert.equal(ctx.getDadosPaginados('motoristas')[0], novo);
    assert.equal(ctx.fmOpcoesPaginaCadastro('motoristas', '0', db.motoristas[0]), undefined);
    assert.equal(pagina('motoristas'), 2);
});

test('filtro é preservado: registro excluído avisa e retroativo visível vai ao fim', () => {
    const { db, ctx, campos, alertas, pagina } = ambiente();
    ctx.irPrimeiraPagina('multas');
    const oculto = { _rid: 'outro', muveiculo: 'XYZ9876' };
    db.multas.push(oculto);
    ctx.fmOpcoesPaginaCadastro('multas', '', oculto).aoEstado('confirmado');
    assert.equal(pagina('multas'), 1);
    assert.match(alertas[0], /filtros atuais/);
    const novo = { _rid: 'novo', muveiculo: 'ABC1234', mudata: '2020-01-01' };
    db.multas.push(novo);
    ctx.fmOpcoesPaginaCadastro('multas', '', novo).aoEstado('confirmado');
    assert.equal(pagina('multas'), 2);
    assert.deepEqual(Array.from(ctx.getDadosPaginadosCustom(ctx.getMultasFiltradas(), 'multas')), [novo]);
    assert.equal(campos.filtroMuVeiculo.value, 'ABC1234');
    ctx.mudarPagina('multas', -1);
    assert.equal(pagina('multas'), 1);
});

test('abastecimento retroativo aparece no fim da lista sem alterar a sequência de cálculo', () => {
    const { db, ctx, pagina } = ambiente();
    for (let i = 0; i < 15; i++) db.combustivel.push({ cdata: '2025-06-01', ckm: i });
    const novo = { _rid: 'retroativo', cdata: '2020-01-01', ckm: 0 };
    db.combustivel.push(novo);
    ctx.fmOpcoesPaginaCadastro('combustivel', '', novo).aoEstado('confirmado');
    assert.equal(pagina('combustivel'), 2);
    assert.equal(ctx.obterCombustiveisFiltrados(true)[15], novo);
    assert.equal(ctx.obterCombustiveisFiltrados()[0], novo);
});

test('paginação universal mantém a página em edição ou falha e mostra um cadastro retroativo confirmado no fim', () => {
    const viagens = Array.from({ length: 15 }, (_, i) => ({ _rid: `a${i}`, agdata: '2025-06-01' }));
    const tbody = { rows: [] };
    const barra = { innerHTML: '' };
    const ctx = vm.createContext({
        db: { agendamentos: viagens }, window: {}, console,
        document: {
            readyState: 'loading', addEventListener() {},
            getElementById(id) { return { listaAgendamentos: tbody, proPager_listaAgendamentos: barra }[id]; }
        },
        renderModulo() {
            tbody.rows = viagens.map(registro => ({ registro, style: {}, getAttribute: () => null }));
        }
    });
    const fonte = ler('paginacao.js');
    vm.runInContext(fonte.slice(0, fonte.indexOf('function getManutencoesFiltradas()')), ctx);
    vm.runInContext(ler('paginacao-universal.js'), ctx);
    ctx.renderModulo('agendamentos');
    ctx.window.proPaginar('listaAgendamentos', 1);
    const novo = { _rid: 'retroativo', agdata: '2020-01-01' };
    viagens.push(novo);
    const opcoes = ctx.fmOpcoesPaginaCadastro('agendamentos', '', novo);
    opcoes.aoEstado('erro');
    assert.match(barra.innerHTML, /Página 1 de 1/);
    opcoes.aoEstado('confirmado');
    assert.match(barra.innerHTML, /Página 2 de 2/);
    assert.deepEqual(tbody.rows.filter(row => row.style.display !== 'none').map(row => row.registro), [novo]);
    assert.equal(ctx.fmOpcoesPaginaCadastro('agendamentos', '0', viagens[0]), undefined);
});
