const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'fretes-terceiros.js'), 'utf8');

function montarCard() {
  const campos = new Map();
  const criarCampo = (id = '') => ({
    id, value: '', disabled: false, dataset: {}, hidden: true, atributos: {}, eventos: {}, children: [],
    addEventListener(tipo, fn) { this.eventos[tipo] = fn; },
    setAttribute(nome, valor) { this.atributos[nome] = valor; },
    removeAttribute(nome) { delete this.atributos[nome]; },
    set textContent(texto) { this.texto = texto; this.children = []; },
    get textContent() { return this.texto; },
    appendChild(filho) { this.children.push(filho); },
    scrollIntoView() {},
    disparar(tipo, detalhes = {}) { this.eventos[tipo]({ preventDefault() {}, ...detalhes }); }
  });
  const campo = id => {
    if (!campos.has(id)) campos.set(id, criarCampo(id));
    return campos.get(id);
  };
  const digitar = (id, valor) => { campo(id).value = valor; campo(id).disparar('input'); };
  const opcoes = id => campo(id + 'Opcoes').children.map(item => item.textContent);
  const consultas = [];
  const distancias = [];
  const alertas = [];
  const cards = [];
  const contexto = {
    window: { preverCardFrete: f => cards.push(f) },
    document: { getElementById: campo, createElement: () => criarCampo() },
    val: id => campo(id).value,
    setVal: (id, valor) => { campo(id).value = valor; },
    telefoneBR: v => v,
    alert: texto => alertas.push(texto),
    cidadesDaUF: uf => new Promise(resolver => consultas.push({ uf, resolver })),
    cacheGet: () => null,
    cacheSet() {},
    geocodificar: () => Promise.resolve({ lat: -29, lon: -51 }),
    fetch: () => new Promise(resolver => distancias.push(km => resolver({ json: () => ({ routes: [{ distance: km * 1000 }] }) }))),
    kmTexto: km => km + ' km'
  };
  vm.createContext(contexto);
  vm.runInContext(fonte.slice(fonte.indexOf('  function cardBuscaLocal('), fonte.indexOf('  // soma automatica dos fretes pagos'))
    + '\n' + fonte.match(/^  function normTxt\(t\) .*$/m)[0]
    + '\n' + fonte.match(/  var UFS = \[[\s\S]*?\n  \];/)[0], contexto);
  contexto.window.renderAbaCard();
  return { campo, digitar, opcoes, consultas, distancias, alertas, cards, janela: contexto.window };
}

const aguardar = () => new Promise(resolve => setImmediate(resolve));
const origemUF = 'cardorigemuf';
const origemCidade = 'cardorigemcid';
const destinoUF = 'carddestinouf';
const destinoCidade = 'carddestinocid';

test('busca por estado e por cidade sem acentos e confirma nomes oficiais no card', async () => {
  const { campo, digitar, opcoes, consultas, distancias, cards, janela } = montarCard();
  digitar(origemUF, 'rio grande do s');
  assert.deepEqual(opcoes(origemUF), ['RS — Rio Grande do Sul']);
  campo(origemUF).disparar('keydown', { key: 'Enter' });
  assert.equal(campo(origemUF).value, 'RS');
  digitar(destinoUF, 'rs');
  assert.deepEqual(consultas.map(x => x.uf), ['RS', 'RS']);
  consultas.forEach(x => x.resolver(['Caxias do Sul', 'São Marcos', 'São José do Norte']));
  await aguardar();
  digitar(origemCidade, 'cax');
  assert.deepEqual(opcoes(origemCidade), ['Caxias do Sul']);
  campo(origemCidade).disparar('keydown', { key: 'ArrowDown' });
  campo(origemCidade).disparar('keydown', { key: 'Enter' });
  digitar(destinoCidade, 'sao m');
  assert.deepEqual(opcoes(destinoCidade), ['São Marcos']);
  digitar(destinoCidade, 'sao marcos');
  await aguardar();
  distancias[0](37);
  await aguardar();
  janela.gerarCardSelecionado();
  assert.equal(cards[0].freorigem, 'Caxias do Sul-RS');
  assert.equal(cards[0].fredestino, 'São Marcos-RS');
  assert.equal(cards[0].fredistancia, '37 km');
});

test('trocar a UF invalida a rota e ignora a lista e a distância de consultas antigas', async () => {
  const { campo, digitar, opcoes, consultas, distancias, cards, alertas, janela } = montarCard();
  digitar(origemUF, 'RS');
  digitar(destinoUF, 'SC');
  consultas[0].resolver(['Caxias do Sul']);
  consultas[1].resolver(['Chapecó']);
  await aguardar();
  digitar(origemCidade, 'Caxias do Sul');
  digitar(destinoCidade, 'Chapeco');
  await aguardar();
  assert.equal(campo('carddistancia').value, 'Calculando...');
  digitar(origemUF, 'SP');
  digitar(origemUF, 'PR');
  consultas[3].resolver(['Curitiba']);
  consultas[2].resolver(['São Paulo']);
  distancias[0](450);
  await aguardar();
  digitar(origemCidade, 'c');
  assert.deepEqual(opcoes(origemCidade), ['Curitiba']);
  assert.equal(campo('carddistancia').value, '');
  janela.gerarCardSelecionado();
  assert.equal(cards.length, 0);
  assert.equal(alertas.length, 1);
  janela.limparCardFrete();
  assert.equal(campo(origemUF).value, '');
  assert.equal(campo(origemCidade).disabled, true);
});
