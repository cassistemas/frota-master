const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function carregar(arquivo, inicio, fim, contexto) {
    const fonte = fs.readFileSync(path.join(__dirname, '..', arquivo), 'utf8');
    const de = fonte.indexOf(inicio), ate = fonte.indexOf(fim, de + inicio.length);
    assert.ok(de >= 0 && ate > de, `Trecho não encontrado em ${arquivo}`);
    return vm.runInNewContext(fonte.slice(de, ate), contexto);
}

test('Estoque só abre a última página do tipo confirmado e visível', async () => {
    let confirmar;
    const avisos = [], renders = [], pag = {entrada:1, saida:1, saldo:1};
    const lista = Array.from({length:15}, (_, i) => ({mov:{eid:`antigo-${i}`}}));
    const novo = {eid:'retroativo', edata:'2020-01-01'};
    lista.push({mov:novo});
    const contexto = {pag, filtrados:() => lista, itensPorPagina:() => 15,
        renderModulo:mod => renders.push(mod), alert:msg => avisos.push(msg)};
    carregar('estoque-pro.js', 'function mostrarMovimentoSalvo(', '/* ---- selects / datalist ---- */', contexto);
    const pendente = contexto.mostrarMovimentoSalvo('Entrada', novo, new Promise(resolve => { confirmar = resolve; }));
    assert.equal(pag.entrada, 1);
    confirmar(true);
    await pendente;
    assert.deepEqual(pag, {entrada:2, saida:1, saldo:1});
    assert.deepEqual(renders, ['estoque']);

    await contexto.mostrarMovimentoSalvo('Saída', novo, false);
    await contexto.mostrarMovimentoSalvo('Saída', {eid:'fora-do-filtro'}, true);
    assert.equal(pag.saida, 1);
    assert.deepEqual(renders, ['estoque']);
    assert.match(avisos[0], /não aparece nos filtros atuais/);
});

test('Seguros não muda de página em edição, falha ou cadastro fora do filtro', async () => {
    const novo = {_rid:'novo', tipo:'principal'}, avisos = [], destinos = [];
    const contexto = {aba:'principal', gravarSeguros:async () => false, atualizar() {},
        aviso:msg => avisos.push(msg), consultar:destino => destinos.push(destino),
        tipo:r => r.tipo, filtrados:() => [{...novo}]};
    carregar('seguros-frota.js', 'async function persistir(', 'function filtrados(', contexto);
    await contexto.persistir('Salvo.', novo);
    assert.match(avisos.at(-1), /não confirmou/);
    contexto.gravarSeguros = async () => true;
    await contexto.persistir('Edição salva.');
    assert.deepEqual(destinos, []);
    await contexto.persistir('Salvo.', novo);
    assert.deepEqual(destinos, ['ultima']);
    contexto.filtrados = () => [];
    await contexto.persistir('Salvo.', novo);
    assert.deepEqual(destinos, ['ultima']);
    assert.match(avisos.at(-1), /não aparece nos filtros atuais/);
});

test('Histórico de Reservas ordena pela criação e preserva os filtros e a página em atualização comum', () => {
    const elementos = Object.fromEntries(['hStatus','hUsuario','hDe','hAte','listaHistorico','hResumo','hPag','hAnt','hProx'].map(id => [id,{value:''}]));
    const solicitacoes = Array.from({length:12}, (_, i) => ({id:`antiga-${i}`, uid:'u',
        status:'Pendente', criadoEm:`2026-11-${String(i + 1).padStart(2,'0')}`, dataSaida:'2027-12-01'}));
    const contexto = {$:id => elementos[id], auth:{currentUser:{uid:'u'}}, estado:{solicitacoes}, itemHtml:s => s.id};
    carregar('reserva.html', 'var POR_PAGINA=12', '["hStatus","hUsuario","hDe","hAte"].forEach', contexto);
    const nova = {id:'nova', uid:'u', status:'Pendente', criadoEm:'2026-12-01', dataSaida:'2027-01-01'};
    solicitacoes.unshift(nova); // A ordem do snapshot não é a ordem de cadastro.
    elementos.hDe.value = '2027-06-01';
    assert.equal(contexto.montarHistorico(nova.id), false);
    assert.equal(elementos.hPag.textContent, 'Página 1 de 1');
    assert.equal(elementos.hDe.value, '2027-06-01');

    elementos.hDe.value = '';
    contexto.montarHistorico();
    assert.equal(elementos.hPag.textContent, 'Página 1 de 2');
    assert.equal(contexto.montarHistorico(nova.id), true);
    assert.equal(elementos.hPag.textContent, 'Página 2 de 2');
    assert.equal(elementos.listaHistorico.innerHTML, nova.id);
    contexto.montarHistorico();
    assert.equal(elementos.hPag.textContent, 'Página 2 de 2');
});
