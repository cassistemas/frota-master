(function (root) {
  'use strict';
  const campos = ['lveiculo', 'lano', 'lvencimento', 'lcompetencia', 'lipva', 'ltaxa', 'lvalor', 'lmeses'];
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const el = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const brl = c => moeda.format(c / 100);
  const placa = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const mesValido = s => /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
  const vencimentoValido = s => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const d = new Date(s + 'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
  };
  const historico = x => x.lipva == null && x.ltaxa == null;
  const lista = () => (typeof db !== 'undefined' ? db : root.db)?.licenciamento || [];
  const dadosForm = () => Object.fromEntries(campos.map(id => [id, el(id).value]));
  function centavos(v) {
    if (v == null || v === '') return 0;
    let n = v;
    if (typeof v !== 'number') {
      const s = String(v).trim().replace(/^R\$\s*/, '');
      if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s)) return NaN;
      n = Number(s.replace(/\./g, '').replace(',', '.'));
    }
    const c = Math.round(n * 100);
    return Number.isSafeInteger(c) ? c : NaN;
  }
  function valores(x) {
    const antigo = historico(x), ipva = centavos(x.lipva) || 0, taxa = centavos(x.ltaxa) || 0;
    return { antigo, ipva, taxa, total: antigo ? centavos(x.lvalor) || 0 : ipva + taxa };
  }
  function ano(x) { return x.lano || String(x.lvencimento || '').match(/^\d{4}/)?.[0] || ''; }
  function competencia(x) { return x.lcompetencia || String(x.lvencimento || '').slice(0, 7); }
  function meses(x) { return Number(x.lmeses || 1); }
  function distribuir(total, inicial, qtd) {
    if (!mesValido(inicial) || !Number.isSafeInteger(total) || total <= 0 || !Number.isInteger(qtd) || qtd < 1 || qtd > 120) return [];
    const [a, m] = inicial.split('-').map(Number), base = Math.floor(total / qtd), resto = total % qtd;
    if (a * 12 + m - 1 + qtd - 1 >= 10000 * 12) return [];
    return Array.from({ length: qtd }, (_, i) => {
      const indice = a * 12 + m - 1 + i;
      return { mes: String(Math.floor(indice / 12)).padStart(4, '0') + '-' + String(indice % 12 + 1).padStart(2, '0'), centavos: base + (i < resto ? 1 : 0) };
    });
  }
  function compBR(s) { return mesValido(s) ? s.slice(5) + '/' + s.slice(0, 4) : '—'; }
  function calcular(x, anterior) {
    const antigo = !!anterior && historico(anterior) && x.lipva === '' && x.ltaxa === '';
    const ipva = centavos(x.lipva), taxa = centavos(x.ltaxa);
    return { antigo, ipva, taxa, total: antigo ? centavos(anterior.lvalor) : ipva + taxa };
  }
  function preparar(x, anterior) {
    const v = calcular(x, anterior), qtd = meses(x), ref = ano(x);
    if (!placa(x.lveiculo) || !vencimentoValido(x.lvencimento)) return 'Informe O Veículo E A Data De Vencimento.';
    if (!/^\d{4}$/.test(String(ref)) || Number(ref) < 1900) return 'Informe Um Ano De Referência Válido.';
    if (!mesValido(competencia(x))) return 'Informe Uma Competência Inicial Válida.';
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 120) return 'Informe De 1 A 120 Meses.';
    if (v.ipva < 0 || v.taxa < 0 || !Number.isSafeInteger(v.total) || (!v.antigo && v.total <= 0)) return 'Informe Valores Válidos Para O IPVA Ou A Taxa De Licenciamento.';
    if ((v.total > 0 && v.total < qtd) || (v.total > 0 && !distribuir(v.total, competencia(x), qtd).length)) return 'Reduza A Quantidade De Meses Ou Revise A Competência Inicial.';
    Object.assign(x, { lano: String(ref), lvalor: v.total / 100, lmeses: qtd, lipva: v.antigo ? null : v.ipva / 100, ltaxa: v.antigo ? null : v.taxa / 100 });
    return '';
  }
  function previa() {
    const x = dadosForm(), idx = el('l_idx').value, v = calcular(x, idx === '' ? null : lista()[Number(idx)]);
    const qtd = meses(x), valoresValidos = Number.isSafeInteger(v.total) && v.ipva >= 0 && v.taxa >= 0;
    const linhas = valoresValidos && v.total >= qtd ? distribuir(v.total, competencia(x), qtd) : [];
    el('lvalor').value = valoresValidos ? brl(v.total) : '—';
    el('lvalorHistorico').hidden = !v.antigo;
    el('lprevia').hidden = !linhas.length;
    el('lpreviaLista').innerHTML = linhas.map(p => `<tr><td>${compBR(p.mes)}</td><td class="text-end">${brl(p.centavos)}</td></tr>`).join('');
  }
  function aposLimpar() { el('lmeses').value = '1'; el('lprevia').open = false; previa(); }
  function aposEditar(x) {
    const v = valores(x);
    el('lano').value = x.lano || '';
    el('lipva').value = v.antigo ? '' : brl(v.ipva);
    el('ltaxa').value = v.antigo ? '' : brl(v.taxa);
    el('lmeses').value = meses(x);
    previa();
  }
  function limpar() { root.limparForm('licenciamento', campos, 'l_idx'); }
  function salvar() { return root.salvar('licenciamento', campos, 'l_idx'); }
  function ligar() {
    if (!el('lipva')) return;
    campos.filter(id => id !== 'lvalor').forEach(id => el(id).addEventListener('input', previa));
    ['lipva', 'ltaxa'].forEach(id => el(id).addEventListener('blur', () => {
      const input = el(id), c = centavos(input.value);
      if (input.value.trim() && Number.isSafeInteger(c)) input.value = brl(c);
      previa();
    }));
    ['lFiltroAno', 'lFiltroPlaca'].forEach(id => el(id).addEventListener('change', () => {
      render();
      if (typeof root.proPaginar === 'function') root.proPaginar('listaLicenciamento', 1);
    }));
    previa();
  }
  root.FMLicenciamento = { salvar, limpar, preparar, aposLimpar, aposEditar, render, distribuir };
  if (root.document) document.addEventListener('DOMContentLoaded', ligar);

  function render() {
    const tb = el('listaLicenciamento');
    if (!tb) return;
    const registros = lista().map((x, i) => ({ x, i }));
    const anos = [...new Set(registros.map(({ x }) => String(ano(x))).filter(Boolean))].sort().reverse();
    const placas = new Map();
    registros.forEach(({ x }) => { const p = placa(x.lveiculo); if (p && !placas.has(p)) placas.set(p, x.lveiculo); });
    function preencher(id, inicial, opcoes) {
      const sel = el(id), atual = sel.value;
      sel.replaceChildren(new Option(inicial, ''), ...opcoes.map(([valor, texto]) => new Option(texto, valor)));
      sel.value = opcoes.some(([valor]) => valor === atual) ? atual : '';
      return sel.value;
    }
    const filtroAno = preencher('lFiltroAno', 'Todos Os Anos', anos.map(a => [a, a]));
    const filtroPlaca = preencher('lFiltroPlaca', 'Todas As Placas', [...placas].sort(([a], [b]) => a.localeCompare(b)));
    let ipva = 0, taxa = 0, antigos = 0;
    const veiculos = new Set();
    tb.innerHTML = registros.filter(({ x }) => (!filtroAno || String(ano(x)) === filtroAno) && (!filtroPlaca || placa(x.lveiculo) === filtroPlaca)).map(({ x, i }) => {
      const v = valores(x), p = placa(x.lveiculo);
      ipva += v.ipva; taxa += v.taxa;
      if (v.antigo) antigos += v.total;
      if (p) veiculos.add(p);
      const venc = typeof formatarVencimento === 'function' ? formatarVencimento(x.lvencimento) : esc(x.lvencimento);
      return `<tr><td>${esc(x.lveiculo || '—')}</td><td>${esc(ano(x) || '—')}</td><td>${venc}</td><td>${compBR(competencia(x))}</td><td>${v.antigo ? '—' : brl(v.ipva)}</td><td>${v.antigo ? '—' : brl(v.taxa)}</td><td><strong>${brl(v.total)}</strong></td><td>${esc(meses(x))}</td><td><button type="button" class="btn-edit" aria-label="Editar Licenciamento" onclick="editar('licenciamento',${i})">✎</button> <button type="button" class="btn-del" aria-label="Excluir Licenciamento" onclick="deletar('licenciamento',${i})">✕</button></td></tr>`;
    }).join('') || '<tr data-pro-vazio="1"><td colspan="9">Nenhum Licenciamento Encontrado.</td></tr>';
    el('lTotalIPVA').textContent = brl(ipva);
    el('lTotalTaxas').textContent = brl(taxa);
    el('lTotalGeral').textContent = brl(ipva + taxa + antigos);
    el('lTotalVeiculos').textContent = String(veiculos.size);
    const nota = el('lResumoHistorico');
    nota.hidden = antigos === 0;
    nota.textContent = 'O Total Inclui ' + brl(antigos) + ' De Registros Antigos Sem Separação Entre IPVA E Taxa.';
  }
})(window);
