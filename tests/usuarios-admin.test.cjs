const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const inicio = html.indexOf('let solicitacaoEdicaoUsuarioAdmin =');
const fim = html.indexOf('function alterarTipoUsuario(', inicio);
assert.ok(inicio >= 0 && fim > inicio);
const script = new vm.Script(html.slice(inicio, fim));

function ambiente() {
  const ids = ['adm_uid', 'admNome', 'admEmail', 'admTipo', 'admSenha', 'admGrupoSenha',
    'btnVerSenhaUsuario', 'admSenhaIconeRisco', 'btnCancelarEdicaoUsuario', 'btnSalvarUsuario', 'perm_frota'];
  const campos = Object.fromEntries(ids.map(id => [id, {
    value: '', checked: false, disabled: false, textoAcessivel: '', focado: false,
    focus() { this.focado = true; },
    setAttribute(nome, valor) { if (nome === 'aria-label') this.textoAcessivel = valor; },
    classList: { oculto: false, toggle(classe, ocultar) { if (classe === 'hidden') this.oculto = ocultar; } }
  }]));
  const gravacoes = [];
  const ctx = vm.createContext({
    document: { getElementById: id => campos[id], querySelectorAll: () => [campos.perm_frota] },
    dbCloud: { collection: () => ({ doc: uid => ({
      get: async () => ({ data: () => ({ nome: 'Ana', email: 'ana@example.test', tipo: 'admin', permissoes: { frota: true } }) }),
      update: async dados => gravacoes.push({ uid, dados })
    }) }) },
    MODULOS: ['frota'], alert() {}
  });
  script.runInContext(ctx);
  ctx.limparFormularioUsuarioAdmin();
  function clicar(id) {
    const botao = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))?.[0];
    assert.match(botao, /type="button"/);
    return vm.runInContext(botao.match(/onclick="([^"]+)"/)[1], ctx);
  }
  return { campos, gravacoes, ctx, clicar };
}

test('olho mostra e oculta apenas a senha digitada, sem gravar', () => {
  const { campos, gravacoes, clicar } = ambiente();
  assert.match(html, /<input id="admSenha" type="password"/);
  campos.admSenha.value = 'senha de teste';
  clicar('btnVerSenhaUsuario');
  assert.equal(campos.admSenha.type, 'text');
  assert.equal(campos.btnVerSenhaUsuario.textoAcessivel, 'Ocultar senha');
  clicar('btnVerSenhaUsuario');
  assert.equal(campos.admSenha.type, 'password');
  assert.equal(campos.btnVerSenhaUsuario.textoAcessivel, 'Mostrar senha');
  assert.equal(campos.admSenha.value, 'senha de teste');
  assert.equal(gravacoes.length, 0);
});

test('cancelar descarta os campos e volta ao cadastro sem gravar', async () => {
  const { campos, gravacoes, ctx, clicar } = ambiente();
  campos.admSenha.value = 'senha de teste';
  clicar('btnVerSenhaUsuario');
  await ctx.editarUsuario('uid-1');
  assert.equal(campos.adm_uid.value, 'uid-1');
  assert.equal(campos.admGrupoSenha.classList.oculto, true);
  assert.equal(campos.admSenha.value, '');
  assert.equal(campos.btnCancelarEdicaoUsuario.classList.oculto, false);
  assert.equal(campos.btnSalvarUsuario.textContent, 'Salvar Alterações');
  assert.equal(campos.perm_frota.checked, true);

  campos.admNome.value = 'Alteração não salva';
  const outraEdicao = ctx.editarUsuario('uid-2');
  clicar('btnCancelarEdicaoUsuario');
  await outraEdicao;
  for (const id of ['adm_uid', 'admNome', 'admEmail', 'admSenha']) assert.equal(campos[id].value, '');
  assert.equal(campos.admTipo.value, 'user');
  assert.equal(campos.perm_frota.checked, false);
  assert.equal(campos.admSenha.type, 'password');
  assert.equal(campos.admGrupoSenha.classList.oculto, false);
  assert.equal(campos.btnCancelarEdicaoUsuario.classList.oculto, true);
  assert.equal(campos.btnSalvarUsuario.textContent, 'Criar Usuário');
  assert.equal(campos.admNome.focado, true);
  assert.equal(gravacoes.length, 0);
});

test('Salvar Alterações atualiza apenas os dados existentes e volta ao cadastro', async () => {
  const { campos, gravacoes, ctx } = ambiente();
  await ctx.editarUsuario('uid-1');
  campos.admNome.value = 'Ana Maria';
  await ctx.criarUsuarioAdmin();
  assert.deepEqual(JSON.parse(JSON.stringify(gravacoes)), [{
    uid: 'uid-1', dados: { nome: 'Ana Maria', tipo: 'admin', permissoes: { frota: true } }
  }]);
  assert.equal(campos.btnCancelarEdicaoUsuario.classList.oculto, true);
  assert.equal(campos.btnSalvarUsuario.disabled, false);
  assert.equal(campos.admSenha.type, 'password');
});
