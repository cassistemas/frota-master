const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ler = nome => fs.readFileSync(path.join(__dirname, '..', nome), 'utf8');
const html = ler('index.html');
const fonte = ler('paginacao.js');
const trecho = (texto, inicio, fim) => texto.slice(texto.indexOf(inicio), texto.indexOf(fim));
const registros = total => Array.from({ length: total }, (_, i) => ({
    svnumeroreserva: String(i + 1), svmotorista: i < 16 ? 'Ana' : 'Beto'
}));

function montar(confirmado, total) {
    const ultimaRenderizacao = {};
    const paineis = new Map(['dashboard', 'saidaVeiculos'].map(id => [id, {
        classList: new Set(id === 'dashboard' ? [] : ['hidden'])
    }]));
    for (const { classList } of paineis.values()) classList.remove = classList.delete;
    const campo = { value: '' };
    const menu = { classList: { add() {} } };
    let receber;
    const context = vm.createContext({
        db: { saidaVeiculos: registros(total) }, usuarioLogado: { tipo: 'admin' },
        localStorage: { getItem: () => null, setItem() {} },
        document: {
            getElementById: id => id === 'filtroSVMotorista' ? campo : paineis.get(id),
            querySelectorAll: seletor => seletor === '.main>div' ? [...paineis.values()] : []
        },
        dbCloud: { collection: () => ({ doc: () => ({ onSnapshot: (_, callback) => { receber = callback; return () => {}; } }) }) },
        carregarVeiculosSelect() {}, renderDashboard() {}, clearTimeout() {}, setTimeout() {},
        fmAssinaturaModulo: JSON.stringify,
        window: {
            fmModulosCarregados: { saidaVeiculos: confirmado }, fmAssinaturasBanco: {}, fmRenderPendente: {},
            fmModuloCarregado: id => context.window.fmModulosCarregados[id] === true,
            fmModuloVisivel: id => paineis.has(id) && !paineis.get(id).classList.has('hidden')
        }
    });
    vm.runInContext(trecho(fonte, 'const PAGINACAO =', 'function getMultasFiltradas()') +
        trecho(fonte, 'function getSaidaVeiculosFiltrados()', 'function aplicarFiltroSaidaVeiculos()') +
        trecho(html, 'let saidaAguardandoPaginaInicial', 'function ordenarFornecedores()') +
        html.match(/^function escutarDados\(modulo\)\{[\s\S]*?^\}/m)[0] + `
        function renderModulo(id) {
            if (id !== 'saidaVeiculos') return;
            const linhas = getDadosPaginadosCustom(getSaidaVeiculosFiltrados(), id);
            registrar(PAGINACAO.paginas[id], linhas.at(-1)?.svnumeroreserva);
        }
    `, context);
    context.registrar = (pagina, ultimo) => Object.assign(ultimaRenderizacao, { pagina, ultimo });
    return {
        ultimaRenderizacao, campo,
        abrir: id => context.navegar(id, menu),
        voltar: () => context.mudarPagina('saidaVeiculos', -1),
        escutar: () => context.escutarDados('saidaVeiculos'),
        receber: (total, fromCache = false) => receber({
            exists: true, data: () => ({ dados: registros(total) }), metadata: { fromCache }
        })
    };
}

test('Saída abre na última página, permite voltar e reinicia ao reabrir pelo menu', () => {
    const app = montar(true, 46);
    app.abrir('saidaVeiculos');
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 4, ultimo: '46' });
    app.voltar();
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 3, ultimo: '45' });
    app.abrir('dashboard');
    app.campo.value = 'Ana';
    app.abrir('saidaVeiculos');
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 2, ultimo: '16' });
});

test('Ao abrir antes da leitura, Saída vai até os lançamentos do servidor apenas na primeira carga', async () => {
    const app = montar(false, 0);
    app.escutar();
    app.abrir('saidaVeiculos');
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 1, ultimo: undefined });
    await app.receber(16, true);
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 2, ultimo: '16' });
    await app.receber(46);
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 4, ultimo: '46' });
    app.voltar();
    await app.receber(61);
    assert.deepEqual(app.ultimaRenderizacao, { pagina: 3, ultimo: '45' });
});
