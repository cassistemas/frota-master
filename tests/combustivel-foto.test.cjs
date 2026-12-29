/* Executar com: node --test tests/combustivel-foto.test.cjs
   Testes simulados: não usam a chave real nem medem a precisão do Google. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../combustivel-foto.js'), 'utf8');

function ambiente(opcoes = {}) {
  const contagem = { imagens: 0, jpeg: 0, urls: 0 }, chamadas = [], dialogos = [];
  const campos = opcoes.campos || {};
  const ctx = {
    console, Promise, Date: opcoes.Date || Date, AbortController,
    Event: class { constructor(tipo) { this.type = tipo; } },
    setTimeout: (f, ms) => ms === 1500 ? 0 : setTimeout(f, ms), clearTimeout,
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById(id) { return campos[id] || null; },
      body: { appendChild(dialogo) { dialogos.push(dialogo); } },
      createElement(tag) {
        if (tag === 'dialog') {
          const botoes = {}, eventos = {};
          return { style: {}, setAttribute() {},
            querySelector(id) { return botoes[id] || (botoes[id] = {}); },
            addEventListener(tipo, fn) { eventos[tipo] = fn; },
            showModal() { this.aberto = true; },
            close() { this.aberto = false; }, remove() { this.removido = true; },
            cancelar() { eventos.cancel({ preventDefault() {} }); }
          };
        }
        return { width: 0, height: 0, getContext: () => ({ drawImage() {} }),
        toDataURL(tipo, qualidade) {
          contagem.jpeg++; assert.equal(tipo, 'image/jpeg'); assert.equal(qualidade, 0.85);
          return 'data:image/jpeg;base64,Zm90bw==';
        } }; }
    },
    localStorage: { getItem: () => 'chave-ficticia-apenas-para-teste' },
    location: { protocol: 'https:', hostname: 'localhost' },
    URL: { createObjectURL() { contagem.urls++; return 'blob:teste'; }, revokeObjectURL() {} },
    Image: class {
      constructor() { contagem.imagens++; this.naturalWidth = 2400; this.naturalHeight = 3200; }
      set src(v) { this.onload(); }
    },
    fetch: async (url, init) => { chamadas.push({ url, init }); return opcoes.resposta || {
      ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(dados()) }] } }] })
    }; },
    firebase: { auth: () => ({ currentUser: { getIdToken: async () => 'token-ficticio' } }) }
  };
  ctx.window = ctx;
  const exposicao = 'window.cupomTeste = { criarContexto, lerGeminiDireto, lerIA, comPrazo, conferirAnoCupom, preencher, extrair };\n';
  vm.runInNewContext(source.replace("  if (document.readyState === 'loading')", exposicao + "  if (document.readyState === 'loading')"), ctx);
  const contexto = ctx.cupomTeste.criarContexto({ type: 'image/jpeg', size: 1024 }, () => {});
  return { ...ctx.cupomTeste, contexto, contagem, chamadas, dialogos };
}
function dados() {
  return { data: '2026-01-10', posto: 'Posto Teste', placa: 'ABC1234', km: 123000,
    tipo: 'Diesel S10', litros: 100, valorLitro: 6, total: 600,
    arla: { litros: 10, valorLitro: 3, total: 30 } };
}

test('prepara uma única imagem/JPEG e mantém 1600 px e qualidade 0,85', async () => {
  const a = ambiente();
  const [foto, repetida] = await Promise.all([a.contexto.obterIA(), a.contexto.obterIA()]);
  await a.contexto.obterImagem();
  assert.equal(foto, repetida);
  assert.equal(foto.canvas.width, 1200); assert.equal(foto.canvas.height, 1600);
  assert.deepEqual(a.contagem, { imagens: 1, jpeg: 1, urls: 1 });
  a.contexto.liberar();
});

test('usa modelo fixo, JSON e mantém valores separados de combustível e ARLA', async () => {
  const a = ambiente(), res = await a.lerGeminiDireto(a.contexto, () => {});
  assert.equal(a.chamadas.length, 1);
  const { url, init } = a.chamadas[0], corpo = JSON.parse(init.body);
  assert.match(url, /gemini-2\.5-flash:generateContent$/);
  assert.doesNotMatch(url, /key=/);
  assert.equal(init.headers['x-goog-api-key'], 'chave-ficticia-apenas-para-teste');
  assert.equal(corpo.generationConfig.responseMimeType, 'application/json');
  assert.equal(corpo.generationConfig.thinkingConfig.thinkingBudget, 1024);
  assert.equal(res.dados.total, 600); assert.equal(res.dados.arla.total, 30);
  assert.equal(res.dados.conferido, true);
});

test('mostra a soma do combustível e do ARLA logo abaixo do posto, sem alterar os valores dos itens', async () => {
  const cupom = { ...dados(), litros: 228.9, total: 1373.40,
    arla: { litros: 18.023, valorLitro: 3, total: 54.07 } };
  const a = ambiente({ resposta: { ok: true, json: async () => ({ dados: cupom }) } });
  const { dados: leitura } = await a.lerIA(a.contexto, () => {});
  const r = a.preencher(leitura), i = r.lidos.indexOf('Posto: Posto Teste');
  assert.ok(i >= 0);
  assert.equal(r.lidos[i + 1], 'Total do cupom (combustível + ARLA): R$ 1.427,47');
  assert.equal(leitura.total, 1373.40);
  assert.equal(leitura.arla.total, 54.07);
});

test('OCR local soma os itens legíveis sem somar ARLA novamente ao total do rodapé', () => {
  const a = ambiente();
  const legivel = a.extrair('POSTO TESTE\nDIESEL S10 100,000 L 6,00 600,00\nARLA 32 10,000 L 3,00 30,00\nVALOR TOTAL 630,00');
  assert.ok(a.preencher(legivel).lidos.includes('Total do cupom (combustível + ARLA): R$ 630,00'));
  const incompleto = a.extrair('POSTO TESTE\nDIESEL S10\nARLA 32 10,000 L 3,00 30,00\nVALOR TOTAL 630,00');
  assert.ok(a.preencher(incompleto).lidos.includes('Total do cupom (combustível + ARLA): Não foi possível calcular com os valores lidos'));
});

test('cupom de um único produto mostra apenas o total desse produto', () => {
  const a = ambiente();
  assert.ok(a.preencher({ ...dados(), arla: null }).lidos.includes('Total do cupom: R$ 600,00'));
  const arla = a.extrair('POSTO TESTE\nARLA 32 10,000 L 3,00 30,00\nVALOR TOTAL 30,00');
  assert.ok(a.preencher(arla).lidos.includes('Total do cupom: R$ 30,00'));
});

test('erro do Gemini não inicia cascata de outros modelos; alternativa reutiliza o JPEG', async () => {
  const resposta = { ok: false, status: 503, json: async () => ({}) }, a = ambiente({ resposta });
  await assert.rejects(a.lerGeminiDireto(a.contexto, () => {}), /503/);
  assert.equal(a.chamadas.length, 1);
  resposta.ok = true; resposta.json = async () => ({ dados: dados() });
  const res = await a.lerIA(a.contexto, () => {});
  assert.equal(a.chamadas.length, 2);
  assert.equal(a.chamadas[1].url, '/api/public/ler-cupom');
  assert.equal(JSON.parse(a.chamadas[1].init.body).imagem, 'data:image/jpeg;base64,Zm90bw==');
  assert.equal(res.dados.litros, 100);
  assert.deepEqual(a.contagem, { imagens: 1, jpeg: 1, urls: 1 });
});

test('limite de tempo aborta a tarefa e ignora conclusão tardia', async () => {
  const a = ambiente(); let sinal, resolver;
  const tarefa = a.comPrazo(signal => { sinal = signal; return new Promise(ok => { resolver = ok; }); }, 5, 'tempo esgotado');
  await assert.rejects(tarefa, /tempo esgotado/);
  assert.equal(sinal.aborted, true);
  resolver('tarde demais');
  await Promise.resolve();
});

test('arquivo inválido é rejeitado antes de iniciar qualquer chamada de IA', async () => {
  const a = ambiente(), contexto = a.criarContexto({ type: 'text/plain', size: 12, name: 'teste.txt' }, () => {});
  await assert.rejects(contexto.obterImagem(), /FORMATO_INVALIDO/);
  assert.equal(a.chamadas.length, 0); assert.equal(a.contagem.imagens, 0);
});

function anoDoAparelho(ano) {
  return class extends Date { getFullYear() { return ano; } };
}

test('ano vigente ou data ausente não abre alerta', async () => {
  const a = ambiente({ Date: anoDoAparelho(2031) });
  assert.equal(await a.conferirAnoCupom({ data: '2031-04-15' }), '');
  assert.equal(await a.conferirAnoCupom({}), '');
  assert.equal(a.dialogos.length, 0);
});

test('corrige somente o ano após confirmação, inclusive em datas futuras', async () => {
  for (const original of ['2020-12-31', '2040-12-31']) {
    const a = ambiente({ Date: anoDoAparelho(2031) });
    const d = { ...dados(), data: original }, antes = { ...d };
    const promessa = a.conferirAnoCupom(d), dialogo = a.dialogos[0];
    assert.equal(d.data, original);
    assert.match(dialogo.innerHTML, /Atenção ao ano do cupom/);
    assert.match(dialogo.innerHTML, /2031/);
    dialogo.querySelector('#cFotoAnoCorrigir').onclick();
    assert.match(await promessa, /Ano corrigido/);
    assert.equal(d.data, '2031-12-31');
    assert.deepEqual(d, { ...antes, data: '2031-12-31' });
    assert.equal(dialogo.removido, true);
  }
});

test('manter data original ou pressionar Escape continua sem alterar os dados', async () => {
  for (const cancelar of [false, true]) {
    const a = ambiente({ Date: anoDoAparelho(2031) });
    const d = { ...dados(), data: '2024-02-29' }, antes = { ...d };
    const promessa = a.conferirAnoCupom(d), dialogo = a.dialogos[0];
    if (cancelar) dialogo.cancelar();
    else dialogo.querySelector('#cFotoAnoManter').onclick();
    assert.match(await promessa, /Data original mantida/);
    assert.deepEqual(d, antes);
    assert.equal(a.chamadas.length, 0);
  }
});

test('29/02 para ano não bissexto pede ajuste manual sem inventar outro dia', async () => {
  const a = ambiente({ Date: anoDoAparelho(2031) });
  const d = { data: '2024-02-29', litros: 100 };
  const promessa = a.conferirAnoCupom(d), dialogo = a.dialogos[0];
  assert.match(dialogo.innerHTML, /preencher a data manualmente/);
  dialogo.querySelector('#cFotoAnoCorrigir').onclick();
  assert.match(await promessa, /nenhum outro dia foi escolhido/);
  assert.equal(d.data, '');
  assert.equal(d.dataRequerAjuste, true);
  assert.equal(d.litros, 100);
});

test('29/02 para outro ano bissexto mantém dia e mês', async () => {
  const a = ambiente({ Date: anoDoAparelho(2032) });
  const d = { data: '2024-02-29' }, promessa = a.conferirAnoCupom(d);
  a.dialogos[0].querySelector('#cFotoAnoCorrigir').onclick();
  await promessa;
  assert.equal(d.data, '2032-02-29');
});

test('OCR local preserva anos distantes para a decisão explícita do usuário', () => {
  const a = ambiente({ Date: anoDoAparelho(2031) });
  for (const data of ['15/06/2021', '15/06/2011', '15/06/2041']) {
    assert.equal(a.extrair(data).data, data.split('/').reverse().join('-'));
  }
});

test('preenchimento exibe a data escolhida e continua sem salvar', async () => {
  for (const corrigir of [false, true]) {
    const eventos = [], datasCalendario = [];
    const campoData = { value: '2031-01-01', dispatchEvent(e) { eventos.push(e.type); },
      _flatpickr: { setDate(v) { datasCalendario.push(v); } } };
    const a = ambiente({ Date: anoDoAparelho(2031), campos: { cdata: campoData } });
    const d = { data: '2020-05-16', litros: 100, total: 600 };
    const promessa = a.conferirAnoCupom(d);
    a.dialogos[0].querySelector(corrigir ? '#cFotoAnoCorrigir' : '#cFotoAnoManter').onclick();
    await promessa;
    const r = a.preencher(d), esperada = corrigir ? '2031-05-16' : '2020-05-16';
    assert.equal(campoData.value, esperada);
    assert.ok(r.lidos.includes('Data: ' + esperada.split('-').reverse().join('/')));
    assert.ok(r.lidos.includes('Litros: 100,00'));
    assert.deepEqual(eventos, ['input', 'change']);
    assert.deepEqual(datasCalendario, [esperada]);
    assert.equal(a.chamadas.length, 0);
  }
});

test('ajuste manual limpa a data anterior do formulário e do calendário', async () => {
  const datasCalendario = [];
  const campoData = { value: '2031-01-01', dispatchEvent() {},
    _flatpickr: { setDate(v) { datasCalendario.push(v); } } };
  const a = ambiente({ Date: anoDoAparelho(2031), campos: { cdata: campoData } });
  const d = { data: '2024-02-29', litros: 100 }, promessa = a.conferirAnoCupom(d);
  a.dialogos[0].querySelector('#cFotoAnoCorrigir').onclick();
  await promessa;
  const r = a.preencher(d);
  assert.equal(campoData.value, '');
  assert.deepEqual(datasCalendario, ['']);
  assert.ok(r.faltam.includes('data'));
  assert.ok(r.lidos.includes('Litros: 100,00'));
});
