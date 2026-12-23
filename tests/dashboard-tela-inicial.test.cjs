const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const funcoes = ['navegar', 'iniciarSistema', 'aplicarPermissoes'].map(nome => {
  const trecho = html.match(new RegExp(`^function ${nome}\\([^\\n]*\\{[\\s\\S]*?^}`, 'm'));
  assert.ok(trecho, nome);
  return trecho[0];
}).join('\n');

function ambiente(usuario, aberta = 'licenciamento') {
  const modulos = ['manual', 'dashboard', 'veiculos', 'licenciamento', 'admin'];
  function elemento(classes = []) {
    const lista = new Set(classes);
    return { style: {}, dataset: {}, classList: {
      add: c => lista.add(c), remove: c => lista.delete(c), contains: c => lista.has(c)
    } };
  }
  const links = modulos.map(id => ({ ...elemento(id === aberta ? ['active'] : []), getAttribute: chave => chave === 'data-module' ? id : null }));
  const telas = modulos.map(id => elemento(id === aberta ? [] : ['hidden']));
  const campos = Object.fromEntries(['loginTela', 'sistema', 'sistemaMain', 'userAvatar', 'userNome', 'userTipo'].map(id => [id, elemento()]));
  const eventos = [];
  const ctx = {
    usuarioLogado: { nome: 'Teste', ...usuario }, MAP: {},
    escutarUsuarios() {}, carregarPermissoesAdmin() {},
    renderModulo() {}, renderDashboard() { eventos.push('dashboard'); },
    fmModuloCarregado: () => true,
    FMLicenciamento: { irParaUltimaPagina() { eventos.push('ultimaPagina'); } },
    alert: mensagem => assert.fail(mensagem),
    document: {
      querySelectorAll: seletor => ({ '.sidebar a': links, '.main>div': telas })[seletor] || [],
      querySelector: seletor => links.find(link => seletor === `.sidebar a[data-module="${link.getAttribute('data-module')}"]`) || null,
      getElementById: id => campos[id] || telas[modulos.indexOf(id)] || null
    }
  };
  ctx.window = ctx;
  vm.runInNewContext('let saidaAguardandoPaginaInicial = false, licenciamentoAguardandoPaginaInicial = false;\n' + funcoes, ctx);
  function abertaAgora(esperada) {
    assert.deepEqual(modulos.filter((_, i) => !telas[i].classList.contains('hidden')), [esperada]);
    assert.deepEqual(modulos.filter((_, i) => links[i].classList.contains('active')), [esperada]);
  }
  return { ctx, eventos, abertaAgora };
}

test('Dashboard abre na entrada para administradores e usuários com permissão', () => {
  for (const usuario of [{ tipo: 'admin' }, { tipo: 'user', permissoes: { dashboard: true, licenciamento: true } }]) {
    const { ctx, eventos, abertaAgora } = ambiente(usuario);
    ctx.iniciarSistema();
    abertaAgora('dashboard');
    assert.deepEqual(eventos, ['dashboard']);
  }
});

test('sem acesso ao Dashboard, a entrada preserva uma tela permitida', () => {
  for (const [permissoes, esperada] of [[{ licenciamento: true }, 'licenciamento'], [{ veiculos: true }, 'manual']]) {
    const { ctx, eventos, abertaAgora } = ambiente({ tipo: 'user', permissoes }, 'dashboard');
    ctx.iniciarSistema();
    abertaAgora(esperada);
    assert.deepEqual(eventos, esperada === 'licenciamento' ? ['ultimaPagina'] : []);
  }
});

test('repetir a inicialização na mesma sessão não interrompe a navegação', () => {
  const { ctx, abertaAgora } = ambiente({ tipo: 'admin' });
  ctx.iniciarSistema();
  ctx.navegar('veiculos', ctx.document.querySelector('.sidebar a[data-module="veiculos"]'));
  ctx.iniciarSistema();
  abertaAgora('veiculos');
  ctx.fmSistemaIniciado = false;
  ctx.iniciarSistema();
  abertaAgora('dashboard');
});
