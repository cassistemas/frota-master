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
  const concluido = x => x?.lconcluido === true;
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
    if (!anterior || anterior.fmPreLicenciamentoPorRegistro) x.fmPreLicenciamentoPorRegistro = true;
    return '';
  }
  const identidade = registro => registro?.id || registro?._id || registro?._rid || registro?._fid || registro?.uid || registro?._origemUid || registro?.codigo;
  let registroEmEdicao = null;
  function indiceEmEdicao(indice) {
    if (indice === '') return '';
    const posicao = registroEmEdicao == null ? -1 : lista().findIndex(x => identidade(x) === registroEmEdicao);
    return posicao < 0 ? null : String(posicao);
  }
  function previa() {
    const x = dadosForm(), idx = indiceEmEdicao(el('l_idx').value), v = calcular(x, idx === '' || idx == null ? null : lista()[Number(idx)]);
    const qtd = meses(x), valoresValidos = Number.isSafeInteger(v.total) && v.ipva >= 0 && v.taxa >= 0;
    const linhas = valoresValidos && v.total >= qtd ? distribuir(v.total, competencia(x), qtd) : [];
    el('lvalor').value = valoresValidos ? brl(v.total) : '—';
    el('lvalorHistorico').hidden = !v.antigo;
    el('lprevia').hidden = !linhas.length;
    el('lpreviaLista').innerHTML = linhas.map(p => `<tr><td>${compBR(p.mes)}</td><td class="text-end">${brl(p.centavos)}</td></tr>`).join('');
  }
  function aposLimpar() {
    registroEmEdicao = null;
    el('lmeses').value = '1';
    el('lprevia').open = false;
    atualizarBotao();
    previa();
  }
  function aposEditar(x) {
    registroEmEdicao = identidade(x);
    atualizarBotao();
    const v = valores(x);
    el('lano').value = x.lano || '';
    el('lipva').value = v.antigo ? '' : brl(v.ipva);
    el('ltaxa').value = v.antigo ? '' : brl(v.taxa);
    el('lmeses').value = meses(x);
    previa();
  }
  function limpar() { root.limparForm('licenciamento', campos, 'l_idx'); }
  function pronto() { return root.fmModuloCarregado?.('licenciamento') === true; }
  function salvar() {
    atualizarBotao();
    if (!pronto()) return false;
    return root.salvar('licenciamento', campos, 'l_idx');
  }
  function status(texto) {
    const aviso = el('lStatusSalvamento');
    if (aviso) aviso.textContent = texto;
  }
  function atualizarBotao() {
    const btn = el('btn_salvar_licenciamento');
    if (!btn) return;
    const carregado = pronto();
    btn.textContent = el('l_idx')?.value ? 'Salvar Alterações' : 'Adicionar Licenciamento';
    btn.disabled = !carregado;
    if (!carregado) status('Carregando os dados de Licenciamento…');
    else if (salvamentoAtual === 0) status('');
  }
  function atualizarVeiculos() {
    const sel = el('lveiculo');
    if (!sel) return;
    const atual = sel.value;
    const base = typeof db !== 'undefined' ? db : root.db;
    const opcoes = (base?.veiculos || []).filter(v => v?.vplaca && String(v.vstatus || '').toUpperCase() !== 'VENDIDO');
    const nova = opcoes.find(v => v.vplaca === atual) || opcoes.find(v => placa(v.vplaca) === placa(atual));
    const html = '<option value="">Veículo...</option>' + opcoes.map(v => `<option value="${esc(v.vplaca)}">${esc(v.vplaca)}</option>`).join('') +
      (atual && !nova ? `<option value="${esc(atual)}">${esc(atual)} (fora da lista ativa)</option>` : '');
    sel.innerHTML = html;
    sel.value = nova?.vplaca || atual || '';
  }
  let salvamentoAtual = 0, registroAcompanhado = null;
  function atualizarSituacaoPre() {
    const aviso = el('lStatusPreLancamento'), atalho = el('lAbrirPreLancamento');
    const api = root.FMCustosAPI;
    const situacao = registroAcompanhado && (api?.situacaoPreLicenciamento?.(registroAcompanhado) || 'aguardando');
    if (aviso) aviso.textContent = ({
      aguardando: 'Pré-lançamento: aguardando a sincronização com a Gestão da Frota.',
      pendente: 'Pré-lançamento disponível para conferência.',
      confirmado: 'O custo deste licenciamento já consta em Lançamentos.',
      descartado: 'O pré-lançamento foi descartado. Você pode restaurá-lo para conferência.',
      conflito: 'Não foi possível identificar a qual registro antigo esta prévia ou custo pertence. Nada foi alterado.',
      indisponivel: 'Não há pré-lançamento pendente para este licenciamento.'
    })[situacao] || '';
    if (atalho) {
      atalho.hidden = situacao !== 'pendente' && situacao !== 'descartado';
      configurarAtalhoPre(atalho, situacao);
    }
    el('listaLicenciamento')?.querySelectorAll?.('[data-l-pre]').forEach(botao => {
      const registro = lista()[Number(botao.dataset.lPre)];
      if (registro) configurarAtalhoPre(botao, api?.situacaoPreLicenciamento?.(registro));
    });
  }
  function configurarAtalhoPre(botao, situacao) {
    const restaurar = situacao === 'descartado';
    const rotulo = restaurar ? 'Restaurar pré-lançamento' : 'Ver pré-lançamento';
    botao.textContent = botao.id === 'lAbrirPreLancamento' ? rotulo : restaurar ? 'Restaurar prévia' : 'Ver prévia';
    botao.setAttribute?.('aria-label', rotulo);
    botao.title = rotulo;
  }
  async function abrirPreLancamento(indice, botao) {
    const registro = Number.isInteger(indice) ? lista()[indice] : registroAcompanhado;
    if (!registro) return;
    const api = root.FMCustosAPI;
    const situacao = api?.situacaoPreLicenciamento?.(registro);
    if (situacao === 'pendente') return api.abrirPreLicenciamento(registro);
    if (situacao !== 'descartado') {
      root.alert(({
        confirmado: 'O custo deste licenciamento já consta em Lançamentos.',
        conflito: 'Não foi possível identificar a qual registro antigo esta prévia ou custo pertence. Nada foi alterado.',
        indisponivel: 'Este registro não gera pré-lançamento.'
      })[situacao] || 'A prévia deste registro ainda está aguardando sincronização.');
      return;
    }
    if (!root.confirm(`Restaurar o pré-lançamento de ${registro.lveiculo} — ano ${ano(registro) || '—'}, competência ${compBR(competencia(registro))}, total ${brl(valores(registro).total)}? Ele voltará para conferência. Nenhum custo será lançado agora.`)) return;
    if (botao) botao.disabled = true;
    try {
      const retorno = await api.restaurarPreLicenciamento(registro);
      atualizarSituacaoPre();
      root.alert(({
        restaurado: 'Pré-lançamento restaurado. Confira em Gestão da Frota → Lançamentos → Pré-lançamentos.',
        pendente: 'Este pré-lançamento já está disponível para conferência.',
        confirmado: 'O custo deste licenciamento já consta em Lançamentos. Nada foi alterado.',
        conflito: 'Há outro licenciamento ou pré-lançamento vinculado. Nada foi alterado para evitar duplicidade.',
        ocupado: 'Aguarde a sincronização antes de restaurar o pré-lançamento.',
        indisponivel: 'Esta prévia não está mais disponível para restauração. Atualize a página e confira o registro.'
      })[retorno] || 'Não foi possível confirmar a restauração no banco. Tente novamente.');
    } finally {
      if (botao) botao.disabled = false;
    }
  }
  function irParaUltimaPagina() {
    root.proPaginar?.('listaLicenciamento', 'ultima');
  }
  function aposSalvar(novoRegistro) {
    if (novoRegistro) {
      ['lFiltroAno', 'lFiltroPlaca'].forEach(id => { const filtro = el(id); if (filtro) filtro.value = ''; });
    }
    render();
    if (novoRegistro) irParaUltimaPagina();
  }
  function acompanharSalvamento(registro) {
    const envio = ++salvamentoAtual;
    const situacoes = {
      enviando: 'Enviando ao banco…',
      confirmado: 'Salvo e confirmado no banco.',
      fila: 'Registrado nesta sessão. O envio ainda está pendente; não cadastre novamente.',
      pendente: 'Aguardando confirmação do banco. Não cadastre novamente.',
      erro: 'O banco não confirmou o salvamento. Confira a sincronização antes de cadastrar novamente.'
    };
    registroAcompanhado = registro;
    atualizarSituacaoPre();
    return estado => {
      if (envio === salvamentoAtual && situacoes[estado]) {
        status(registro.lveiculo + ': ' + situacoes[estado]);
        atualizarSituacaoPre();
      }
    };
  }
  const camposMoeda = ['lipva', 'ltaxa'];
  const somenteDigitos = valor => valor.replace(/\D/g, '');
  function mascararMoeda(input, evento) {
    const bruto = input.value, digitos = somenteDigitos(bruto);
    if (!digitos || (evento.inputType?.startsWith('delete') && !/[1-9]/.test(digitos))) {
      input.value = '';
      return;
    }
    const aDireita = somenteDigitos(bruto.slice(input.selectionStart ?? bruto.length)).length;
    const centavosTexto = digitos.replace(/^0+(?=\d)/, '').padStart(3, '0');
    const reais = centavosTexto.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const formatado = 'R$\u00a0' + reais + ',' + centavosTexto.slice(-2);
    if (bruto === formatado) return;
    input.value = formatado;
    let posicao = formatado.length, restantes = aDireita;
    while (restantes > 0 && posicao > 3) {
      if (/\d/.test(formatado[--posicao])) restantes--;
    }
    if (evento.inputType !== 'deleteContentForward') {
      while (posicao > 3 && /[.,]/.test(formatado[posicao - 1])) posicao--;
    }
    input.setSelectionRange(posicao, posicao);
  }
  function ligar() {
    if (!el('lipva')) return;
    campos.filter(id => id !== 'lvalor').forEach(id => {
      const input = el(id);
      const monetario = camposMoeda.includes(id);
      input.addEventListener('input', evento => {
        if (monetario) mascararMoeda(input, evento);
        previa();
      });
      if (!monetario) return;
      input.addEventListener('paste', evento => {
        const texto = evento.clipboardData?.getData('text').trim();
        // Dígitos soltos passam pela máscara; valores em reais substituem o campo inteiro.
        if (!texto || /^\d+$/.test(texto)) return;
        evento.preventDefault();
        const c = centavos(texto);
        if (!Number.isSafeInteger(c) || c < 0) return;
        input.value = brl(c);
        previa();
      });
    });
    ['lFiltroAno', 'lFiltroPlaca'].forEach(id => el(id).addEventListener('change', () => {
      render();
      if (typeof root.proPaginar === 'function') root.proPaginar('listaLicenciamento', 1);
    }));
    atualizarVeiculos();
    atualizarBotao();
    previa();
  }
  function concluir(indice) {
    if (!pronto() || !Number.isInteger(indice)) return false;
    const registros = lista(), registro = registros[indice];
    if (!registro || concluido(registro)) return false;
    if (!root.confirm(`Concluir o licenciamento de ${registro.lveiculo} — ano ${ano(registro) || '—'}? Ele sairá das pendências de vencimento e continuará no histórico. Nenhum custo ou pré-lançamento será alterado.`)) return false;
    const atualizado = root.fmPrepararRegistro('licenciamento', { ...registro, lconcluido: true }, registro);
    registros[indice] = atualizado;
    const aoEstado = acompanharSalvamento(atualizado);
    const envio = root.salvarNuvem(['licenciamento'], { aoEstado, somenteSituacaoLicenciamento: true });
    render();
    root.renderDashboard?.();
    return envio;
  }
  root.FMLicenciamento = { salvar, limpar, preparar, pronto, atualizarVeiculos, indiceEmEdicao, aposLimpar, aposEditar, aposSalvar, acompanharSalvamento, atualizarSituacaoPre, abrirPreLancamento, concluir, concluido, render, irParaUltimaPagina, distribuir };
  if (root.document) document.addEventListener('DOMContentLoaded', ligar);

  function render() {
    atualizarBotao();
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
      const restaurar = v.total > 0 && root.FMCustosAPI?.situacaoPreLicenciamento?.(x) === 'descartado';
      const rotulo = restaurar ? 'Restaurar pré-lançamento' : 'Ver pré-lançamento';
      const atalho = v.total > 0 ? `<button type="button" class="l-pre-acao" data-l-pre="${i}" onclick="FMLicenciamento.abrirPreLancamento(${i}, this)" title="${rotulo}" aria-label="${rotulo}">${restaurar ? 'Restaurar prévia' : 'Ver prévia'}</button>` : '';
      const finalizado = concluido(x);
      const situacao = finalizado ? '<span class="badge text-bg-success">Concluído</span>' : '<span class="badge text-bg-warning">Pendente</span>';
      const acaoConclusao = finalizado ? '' : `<button type="button" class="l-pre-acao" onclick="FMLicenciamento.concluir(${i})" aria-label="Concluir licenciamento de ${esc(x.lveiculo)} — ano ${esc(ano(x) || '—')}"${pronto() ? '' : ' disabled'}>Concluir</button>`;
      return `<tr><td>${esc(x.lveiculo || '—')}</td><td>${esc(ano(x) || '—')}</td><td>${venc}</td><td>${compBR(competencia(x))}</td><td>${v.antigo ? '—' : brl(v.ipva)}</td><td>${v.antigo ? '—' : brl(v.taxa)}</td><td><strong>${brl(v.total)}</strong></td><td>${esc(meses(x))}</td><td>${situacao}</td><td><div class="l-acoes"><button type="button" class="btn-edit" aria-label="Editar Licenciamento" onclick="editar('licenciamento',${i})">✎</button><button type="button" class="btn-del" aria-label="Excluir Licenciamento" onclick="deletar('licenciamento',${i})">✕</button>${acaoConclusao}${atalho}</div></td></tr>`;
    }).join('') || '<tr data-pro-vazio="1"><td colspan="10">Nenhum Licenciamento Encontrado.</td></tr>';
    el('lTotalIPVA').textContent = brl(ipva);
    el('lTotalTaxas').textContent = brl(taxa);
    el('lTotalGeral').textContent = brl(ipva + taxa + antigos);
    el('lTotalVeiculos').textContent = String(veiculos.size);
    const nota = el('lResumoHistorico');
    nota.hidden = antigos === 0;
    nota.textContent = 'O Total Inclui ' + brl(antigos) + ' De Registros Antigos Sem Separação Entre IPVA E Taxa.';
  }
})(window);
