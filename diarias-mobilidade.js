/* Auxílio-combustível por competência, separado das diárias e de Custos. */
(function (root) {
  'use strict';
  const situacoes = ['Pendente', 'Enviadas RH', 'Pago'];
  const cancelado = 'Cancelado';
  const moeda = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
  const nomeBR = new Intl.Collator('pt-BR');
  const mesValido = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v || '') && v.slice(0, 4) !== '0000';
  const ativa = r => situacoes.includes(r.status);
  const lancamentos = (lista, mes) => lista.filter(r => r.tipo === 'lancamento' && r.competencia === mes);
  const tarifa = (lista, mes) => lista.find(r => r.tipo === 'tarifa' && r.competencia === mes);
  const chaveMotorista = m => String(m._rid || m._fid || m.id || root.fmChaveNegocio('motoristas', m));
  function centavos(v) {
    const texto = String(v || '').trim().replace(/^R\$\s*/, '');
    const normal = texto.includes(',') && /^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(texto) ? texto.replace(/\./g, '').replace(',', '.') : texto;
    if (!/^\d+(?:\.\d{1,2})?$/.test(normal)) return NaN;
    const [reais, decimal = ''] = normal.split('.');
    const n = Number(reais) * 100 + Number((decimal + '00').slice(0, 2));
    return Number.isSafeInteger(n) ? n : NaN;
  }
  function formatarValorDigitado(v) {
    const digitos = String(v).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    return digitos ? moeda.format(Number(digitos.slice(0, 8)) / 100) : '';
  }
  function filtrarLancamentos(registros, {motorista, status, inicio, fim}) {
    if (!(motorista || status || inicio || fim)) return registros;
    if (inicio && fim && inicio > fim) return [];
    return registros.filter(r => (!motorista || r.motoristaId === motorista) &&
      (!status || r.status === status) && (!(inicio || fim) ||
      r.dias.some(dia => (!inicio || dia >= inicio) && (!fim || dia <= fim))));
  }
  const tarifaBloqueada = (registros, valorAtual) => registros.some(r => r.status === 'Pago' || (valorAtual > 0 && r.status === 'Enviadas RH'));
  function diasDoMes(mes) {
    if (!mesValido(mes)) return [];
    const fim = new Date(mes + '-01T12:00:00Z');
    fim.setUTCMonth(fim.getUTCMonth() + 1, 0);
    return Array.from({length:fim.getUTCDate()}, (_, i) => mes + '-' + String(i + 1).padStart(2, '0'));
  }
  function totais(lista, mes) {
    const rate = tarifa(lista, mes)?.valorCentavos || 0;
    const t = {'Pendente':0, 'Enviadas RH':0, 'Pago':0, dias:0, total:0, aPagar:0, diasPorStatus:{'Pendente':0, 'Enviadas RH':0, 'Pago':0}};
    for (const r of lancamentos(lista, mes).filter(ativa)) {
      const valor = r.dias.length * rate;
      t.dias += r.dias.length;
      t.diasPorStatus[r.status] += r.dias.length;
      t[r.status] += valor;
      t.total += valor;
      if (r.status !== 'Pago') t.aPagar += valor;
    }
    return t;
  }
  // A mesma regra é reavaliada contra o documento servidor em cada tentativa da transação.
  function aplicar(lista, op) {
    const falha = mensagem => ({mensagem});
    const atualizar = (r, i) => ({dados:i < 0 ? lista.concat(r) : lista.map((x, j) => i === j ? r : x)});
    if (!mesValido(op.mes)) return falha('Selecione uma competência válida.');
    const regs = lancamentos(lista, op.mes), rate = tarifa(lista, op.mes);
    const removerTarifa = op.acao === 'remover-tarifa';
    if (op.acao === 'tarifa' || removerTarifa) {
      if (!removerTarifa && (!Number.isSafeInteger(op.valor) || op.valor <= 0 || op.valor > 99999999)) return falha('Informe um valor diário entre R$ 0,01 e R$ 999.999,99.');
      if ((rate?.valorCentavos || 0) !== op.baseValor) return falha('O valor do mês foi atualizado. Confira o valor atual antes de tentar novamente.');
      if (tarifaBloqueada(regs, rate?.valorCentavos)) return falha('O valor diário não pode ser alterado ou removido se houver lançamentos pagos ou enviados ao RH neste mês.');
      if (removerTarifa) return {dados:rate ? lista.filter(x => x !== rate) : lista};
      if (rate?.valorCentavos === op.valor) return {dados:lista};
      return atualizar({_rid:'mobilidade-tarifa-' + op.mes, tipo:'tarifa', competencia:op.mes, valorCentavos:op.valor, _alteradoEm:op.agora}, lista.indexOf(rate));
    }
    const r = op.id ? regs.find(x => x._rid === op.id) : null;
    if (op.id && (!r || r._alteradoEm !== op.versao || (!ativa(r) && op.acao !== 'excluir'))) return falha('O lançamento mudou. Confira a lista antes de tentar novamente.');
    if (op.acao === 'excluir') {
      if (!r) return falha('Selecione um lançamento para excluir.');
      if (r.status === 'Pago') return falha('Lançamentos pagos não podem ser excluídos.');
      return {dados:lista.filter(x => x !== r)};
    }
    if (op.acao === 'cancelar') {
      if (!r || r.status === 'Pago') return falha('Lançamentos pagos não podem ser cancelados.');
      return atualizar({...r, status:cancelado, canceladoEm:op.agora, valorCanceladoCentavos:rate ? r.dias.length * rate.valorCentavos : null, _alteradoEm:op.agora}, lista.indexOf(r));
    }
    if (op.acao === 'status') {
      if (!r || !situacoes.includes(op.status)) return falha('Selecione um status válido.');
      if (!(rate?.valorCentavos > 0) && op.status === 'Pago') return falha('Defina o valor diário antes de marcar como pago.');
      return atualizar({...r, status:op.status, _alteradoEm:op.agora}, lista.indexOf(r));
    }
    if (op.acao !== 'salvar') return falha('Ação inválida.');
    if (!op.motoristaId || !op.motorista) return falha('Selecione um motorista cadastrado.');
    if (r && r.status === 'Pago') return falha('Lançamentos pagos não podem ser editados.');
    const dias = [...new Set(op.dias)].sort();
    const diasValidos = diasDoMes(op.mes);
    if (!dias.length || dias.some(d => !diasValidos.includes(d))) return falha('Informe ao menos um dia válido desta competência.');
    const jaLancados = new Set(regs.filter(x => x !== r && ativa(x) && x.motoristaId === op.motoristaId).flatMap(x => x.dias));
    const repetidos = dias.filter(d => jaLancados.has(d));
    if (repetidos.length) return falha('Já existe lançamento para este motorista em: ' + repetidos.map(d => d.split('-').reverse().join('/')).join(', ') + '. Retire as datas repetidas ou edite o lançamento existente.');
    return atualizar({...r, _rid:r ? r._rid : op.novoId, tipo:'lancamento', competencia:op.mes, motoristaId:op.motoristaId, motorista:op.motorista, dias, status:r ? r.status : 'Pendente', _alteradoEm:op.agora}, lista.indexOf(r));
  }
  const api = {centavos, formatarValorDigitado, diasDoMes, totais, aplicar, filtrarLancamentos};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  root.FMMobilidade = api;
  const el = id => document.getElementById(id);
  const painel = () => el('diMobilidadeConteudo');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const dinheiro = c => moeda.format(c / 100);
  const dataBR = d => d.split('-').reverse().join('/');
  const habilitado = () => typeof usuarioLogado !== 'undefined' && !!usuarioLogado && (usuarioLogado.tipo === 'admin' || usuarioLogado.permissoes?.diarias === true);
  const lista = () => typeof db !== 'undefined' && Array.isArray(db.mobilidade) ? db.mobilidade : [];
  const pronto = () => root.fmModuloCarregado?.('mobilidade') && root.fmModuloCarregado?.('motoristas');
  const hojeLocal = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
  const cadastro = () => (db.motoristas || []).filter(m => String(m.motNome || '').trim()).slice().sort((a, b) => nomeBR.compare(a.motNome, b.motNome));
  const statusCor = {'Pendente':'critico','Enviadas RH':'info','Pago':'ok','Cancelado':'neutro'};
  let mes = '', edicao = null, baseValor = 0, ocupado = false, erroLeitura = false, versaoSessao = 0, confirmacao = null;
  const aviso = (texto, naLista = false, noFormulario = false) => {
    el('mb_aviso').textContent = naLista || noFormulario ? '' : texto;
    el('mb_aviso_lista').textContent = naLista ? texto : '';
    el('mb_aviso_form').textContent = noFormulario ? texto : '';
  };
  const desativado = v => v ? ' disabled' : '';
  const idsFiltros = ['mb_filtro_motorista', 'mb_filtro_status', 'mb_filtro_inicio', 'mb_filtro_fim'];
  let filtrosAplicados = {};
  function limparFiltros() {
    idsFiltros.forEach(id => { el(id).value = ''; });
    filtrosAplicados = {};
  }
  function aplicarFiltros() {
    const [motorista, status, inicio, fim] = idsFiltros.map(id => el(id).value);
    const dataForaDoMes = idsFiltros.slice(2).some(id => !el(id).validity.valid);
    const nomeMotorista = motorista ? el('mb_filtro_motorista').selectedOptions?.[0]?.textContent : '';
    filtrosAplicados = {motorista, nomeMotorista, status, inicio, fim, dataForaDoMes};
    renderLista(registrosDoMes());
  }
  const registrosDoMes = () => lancamentos(lista(), mes).sort((a, b) => Number(!ativa(a)) - Number(!ativa(b)) || nomeBR.compare(a.motorista, b.motorista) || a.dias[0].localeCompare(b.dias[0]));

  function montar() {
    if (el('mb_mes')) return;
    painel().innerHTML = `
      <p class="text-muted">Registre os dias trabalhados para calcular o auxílio-combustível. Esta aba não realiza pagamentos nem lança custos automaticamente.</p>
      <div id="mb_aviso" class="small mb-3" role="status" aria-live="polite"></div>
      <div id="mb_bloco" class="glass-container">
        <h4 id="mb_titulo">Novo Lançamento</h4>
        <div class="mb-linha mb-linha-valor">
          <div><label class="form-label" for="mb_mes">Competência</label><input type="month" class="form-control" id="mb_mes" data-enter-ignore required></div>
          <form id="mb_tarifa_form" class="mb-linha">
            <div class="mb-campo-valor"><label class="form-label" for="mb_valor">Valor Diário (R$)</label><input id="mb_valor" class="form-control" inputmode="numeric" placeholder="Opcional" maxlength="16" autocomplete="off" required aria-describedby="mb_valor_atual mb_valor_ajuda"></div>
            <button id="mb_tarifa_salvar" class="btn btn-primary" type="submit">Salvar Valor Diário</button>
            <button id="mb_tarifa_remover" class="btn btn-outline-danger" type="button" hidden>Remover Valor Diário</button>
          </form>
        </div>
        <div class="small mt-2"><strong id="mb_valor_atual"></strong> <span id="mb_valor_ajuda" class="text-muted"></span></div>
        <form id="mb_form" class="mt-3" aria-labelledby="mb_titulo">
          <fieldset id="mb_campos">
            <div class="mb-linha">
              <div class="mb-campo-motorista"><label class="form-label" for="mb_motorista">Motorista</label><select id="mb_motorista" class="form-select" required></select></div>
              <div class="mb-campo-modo"><label class="form-label" for="mb_modo">Como Lançar</label><select id="mb_modo" class="form-select"><option value="dia">Dia A Dia</option><option value="calendario">Vários Dias (Calendário)</option></select></div>
              <div id="mb_data_campo" class="mb-campo-data"><label class="form-label" for="mb_data">Data Trabalhada</label><input id="mb_data" type="date" class="form-control" required></div>
            </div>
            <fieldset id="mb_calendario" class="mt-2" hidden><legend class="form-label fs-6">Dias Trabalhados</legend><div id="mb_dias" class="d-grid gap-2" style="grid-template-columns:repeat(7,minmax(0,1fr));max-width:36rem"></div></fieldset>
            <div class="mb-linha mt-3">
              <div id="mb_previa" class="small fw-semibold me-auto" aria-live="polite"></div>
              <div class="d-flex flex-wrap gap-2">
                <button type="submit" class="btn btn-success">Salvar Lançamento</button>
                <button type="button" id="mb_descartar" class="btn btn-outline-secondary">Cancelar</button>
              </div>
            </div>
            <div id="mb_aviso_form" class="small fw-semibold text-end" role="status" aria-live="polite"></div>
          </fieldset>
        </form>
      </div>
      <div id="mb_totais" class="row g-3 mb-3"></div>
      <details id="mb_resumo_motoristas" class="glass-container" hidden><summary class="fw-semibold">Resumo Por Motorista</summary><ul id="mb_resumo_lista" class="mb-0 mt-2"></ul></details>
      <div class="glass-container"><h4>Lançamentos Da Competência</h4>
        <fieldset class="mb-3"><legend class="fs-6 fw-semibold">Filtros</legend><div class="mb-linha">
          <div class="mb-campo-motorista"><label class="form-label" for="mb_filtro_motorista">Motorista</label><select id="mb_filtro_motorista" class="form-select" data-enter-ignore></select></div>
          <div><label class="form-label" for="mb_filtro_status">Status</label><select id="mb_filtro_status" class="form-select" data-enter-ignore><option value="">Todos</option>${[...situacoes, cancelado].map(s => `<option>${s}</option>`).join('')}</select></div>
          <div class="mb-campo-data"><label class="form-label" for="mb_filtro_inicio">Data Inicial</label><input id="mb_filtro_inicio" type="date" class="form-control" data-enter-ignore></div>
          <div class="mb-campo-data"><label class="form-label" for="mb_filtro_fim">Data Final</label><input id="mb_filtro_fim" type="date" class="form-control" data-enter-ignore></div>
          <div class="d-flex flex-wrap gap-2">
            <button type="button" id="mb_filtros_aplicar" class="btn btn-primary">Filtrar</button>
            <button type="button" id="mb_filtros_limpar" class="btn btn-outline-secondary">Limpar Filtros</button>
          </div>
        </div><div id="mb_filtro_info" class="small text-muted mt-2" role="status"></div></fieldset>
        <div class="d-flex flex-wrap gap-2 mb-2" role="group" aria-label="Exportar lançamentos da consulta">
          <button type="button" id="mb_exportar_excel" class="btn btn-outline-success" disabled>Exportar Excel</button>
          <button type="button" id="mb_exportar_pdf" class="btn btn-outline-danger" disabled>Exportar PDF</button>
        </div>
        <div id="mb_aviso_lista" class="small mb-2" role="status" aria-live="polite"></div>
        <dialog id="mb_confirmacao" aria-labelledby="mb_confirmacao_titulo" aria-describedby="mb_confirmacao_texto">
          <h4 id="mb_confirmacao_titulo"></h4>
          <p id="mb_confirmacao_texto"></p>
          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button id="mb_confirmacao_voltar" type="button" class="btn btn-outline-secondary" autofocus>Voltar</button>
            <button id="mb_confirmacao_ok" type="button" class="btn btn-danger"></button>
          </div>
        </dialog>
        <div class="table-responsive"><table class="table align-middle" data-sem-relatorio>
          <thead><tr><th>Motorista</th><th>Dias Trabalhados</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead><tbody id="mb_lista"></tbody>
        </table></div><div id="mb_paginas"></div></div>`;
    el('mb_mes').addEventListener('change', trocarMes);
    el('mb_modo').addEventListener('change', atualizarModo);
    el('mb_data').addEventListener('input', renderPrevia);
    el('mb_dias').addEventListener('change', renderPrevia);
    el('mb_valor').addEventListener('input', e => {
      const valor = formatarValorDigitado(e.target.value);
      e.target.value = e.inputType?.startsWith('delete') && centavos(valor) === 0 ? '' : valor;
    });
    el('mb_tarifa_form').addEventListener('submit', prepararTarifa);
    el('mb_tarifa_remover').addEventListener('click', removerTarifa);
    el('mb_form').addEventListener('submit', salvarLancamento);
    el('mb_descartar').addEventListener('click', () => {
      if (ocupado) return;
      limparEdicao(true);
      aviso('Preenchimento descartado. Nenhum lançamento foi alterado.');
    });
    el('mb_filtros_aplicar').addEventListener('click', aplicarFiltros);
    el('mb_filtros_limpar').addEventListener('click', () => { limparFiltros(); render(); });
    el('mb_exportar_excel').addEventListener('click', () => exportarConsulta('excel'));
    el('mb_exportar_pdf').addEventListener('click', () => exportarConsulta('pdf'));
    el('mb_lista').addEventListener('change', alterarStatus);
    el('mb_lista').addEventListener('click', executarAcao);
    const dialogo = el('mb_confirmacao');
    el('mb_confirmacao_voltar').addEventListener('click', fecharConfirmacao);
    dialogo.addEventListener('cancel', e => { e.preventDefault(); fecharConfirmacao(); });
    el('mb_confirmacao_ok').addEventListener('click', () => {
      const executar = confirmacao;
      fecharConfirmacao();
      return executar?.();
    });
  }
  function fecharConfirmacao() {
    confirmacao = null;
    const dialogo = el('mb_confirmacao');
    if (dialogo?.open) dialogo.close();
  }
  function pedirConfirmacao(titulo, texto, botao, executar) {
    const dialogo = el('mb_confirmacao');
    if (dialogo.open) return;
    el('mb_confirmacao_titulo').textContent = titulo;
    el('mb_confirmacao_texto').textContent = texto;
    el('mb_confirmacao_ok').textContent = botao;
    confirmacao = executar;
    dialogo.showModal();
  }

  function montarDias() {
    const dias = diasDoMes(mes);
    const rotulos = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
    const inicio = dias.length ? new Date(dias[0] + 'T12:00:00Z').getUTCDay() : 0;
    el('mb_dias').innerHTML = rotulos.map(x => `<span class="text-center small text-muted" aria-hidden="true">${x}</span>`).join('') +
      '<span aria-hidden="true"></span>'.repeat(inicio) + dias.map(d => `<div class="text-center"><input class="btn-check" type="checkbox" id="mb_dia_${d}" value="${d}" autocomplete="off" aria-label="Dia trabalhado: ${dataBR(d)}"><label class="btn btn-sm btn-outline-primary w-100 px-0" for="mb_dia_${d}">${d.slice(-2)}</label></div>`).join('');
  }
  const modoDia = () => el('mb_modo').value === 'dia';
  const diasSelecionados = () => modoDia() ? [el('mb_data').value].filter(Boolean) : Array.from(el('mb_dias').querySelectorAll('input:checked'), c => c.value);
  function atualizarModo() {
    const dia = modoDia();
    el('mb_data_campo').hidden = !dia;
    el('mb_data').disabled = !dia;
    el('mb_calendario').hidden = dia;
    el('mb_calendario').disabled = dia;
    renderPrevia();
  }
  function renderPrevia() {
    const n = diasSelecionados().length;
    const resumo = baseValor > 0 ? dinheiro(n * baseValor) : 'Sem Valor Definido';
    el('mb_previa').textContent = `${n} ${n === 1 ? 'Dia Selecionado' : 'Dias Selecionados'} · ${resumo}`;
  }
  function prepararDatas() {
    const dias = diasDoMes(mes);
    for (const id of ['mb_data', 'mb_filtro_inicio', 'mb_filtro_fim']) {
      el(id).min = dias[0];
      el(id).max = dias[dias.length - 1];
    }
    montarDias();
  }
  function limparEdicao(descartar = false) {
    edicao = null;
    el('mb_motorista').value = '';
    if (descartar) el('mb_modo').value = 'dia';
    const hoje = hojeLocal();
    el('mb_data').value = !descartar && hoje.startsWith(mes + '-') ? hoje : '';
    el('mb_dias').querySelectorAll('input:checked').forEach(c => { c.checked = false; });
    atualizarModo();
    render();
  }
  function trocarMes() {
    const novo = el('mb_mes').value;
    if (!mesValido(novo)) { el('mb_mes').value = mes; return; }
    if (novo === mes) return;
    fecharConfirmacao();
    mes = novo;
    el('mb_valor').value = '';
    limparFiltros();
    prepararDatas();
    limparEdicao();
    aviso('');
  }
  function render() {
    if (!el('mb_mes') || painel().hidden || !habilitado()) return;
    const rate = tarifa(lista(), mes)?.valorCentavos || 0;
    if (rate !== baseValor) {
      baseValor = rate;
      el('mb_valor').value = '';
    }
    const registros = registrosDoMes();
    const travado = tarifaBloqueada(registros, rate);
    const podeGravar = pronto() && !ocupado;
    el('mb_mes').disabled = ocupado;
    el('mb_campos').disabled = !podeGravar;
    el('mb_valor').disabled = el('mb_tarifa_salvar').disabled = el('mb_tarifa_remover').disabled = !podeGravar || travado;
    el('mb_tarifa_remover').hidden = !rate;
    el('mb_valor_atual').textContent = !pronto() ? '' : rate ? 'Valor Diário Salvo: ' + dinheiro(rate) : 'Sem Valor Definido.';
    el('mb_valor_ajuda').textContent = erroLeitura ? 'Não foi possível carregar a Mobilidade no banco. Confira o acesso ou recarregue a página.' : !pronto() ? 'Aguardando carregamento do banco e do cadastro de motoristas…' : travado ? 'O valor do mês fica bloqueado quando há lançamentos enviados ao RH ou pagos.' : (rate ? 'O Valor Se Aplica A Todos Os Motoristas Do Mês.' : 'Você Pode Lançar Dias E Alterar O Status Para Enviadas RH Sem Valor Diário. Para Marcar Como Pago, Salve Um Valor.') + ' Digite Também Os Centavos: 2500 = R$ 25,00.';
    el('mb_titulo').textContent = edicao ? 'Editar Lançamento' : 'Novo Lançamento';
    const sel = el('mb_motorista'), escolhido = sel.value || edicao?.motoristaId || '';
    const motoristas = new Map(cadastro().map(m => [chaveMotorista(m), m.motNome]));
    const historico = edicao && !motoristas.has(edicao.motoristaId);
    sel.innerHTML = '<option value="">Selecione Um Motorista Cadastrado</option>' +
      [...motoristas].map(([id, nome]) => `<option value="${esc(id)}">${esc(nome)}</option>`).join('') +
      (historico ? `<option value="${esc(edicao.motoristaId)}">${esc(edicao.motorista)} (Fora Do Cadastro)</option>` : '');
    sel.value = escolhido;
    renderPrevia();
    const t = totais(lista(), mes);
    const diasTexto = n => `${n} ${n === 1 ? 'Dia' : 'Dias'}`;
    const totalDoCard = (c, dias) => rate || !dias ? dinheiro(c) : `${diasTexto(dias)} · Valor A Definir`;
    const cards = [['Dias Trabalhados', t.dias], ...situacoes.map(s => [s, totalDoCard(t[s], t.diasPorStatus[s])]),
      ['Total A Pagar', totalDoCard(t.aPagar, t.dias - t.diasPorStatus.Pago)], ['Total Do Mês', totalDoCard(t.total, t.dias)]];
    el('mb_totais').innerHTML = pronto() ? cards.map(([nome, valor]) => `<div class="col-6 col-lg-4 col-xl-2"><div class="stat-card h-100"><h6>${nome}</h6><h4>${esc(valor)}</h4></div></div>`).join('') : '';
    const porMotorista = new Map();
    for (const r of registros.filter(ativa)) {
      const resumo = porMotorista.get(r.motoristaId) || {nome:motoristas.get(r.motoristaId) || r.motorista, dias:0};
      resumo.dias += r.dias.length;
      porMotorista.set(r.motoristaId, resumo);
    }
    el('mb_resumo_motoristas').hidden = !porMotorista.size;
    el('mb_resumo_lista').innerHTML = [...porMotorista.values()].map(({nome, dias}) => `<li>${esc(nome)}: ${diasTexto(dias)} · ${rate ? dinheiro(dias * rate) : 'Valor A Definir'}</li>`).join('');
    const filtro = el('mb_filtro_motorista'), filtroAtual = filtro.value;
    const nomesFiltro = new Map(registros.map(r => [r.motoristaId, motoristas.get(r.motoristaId) || r.motorista]));
    const {motorista: motoristaAplicado, nomeMotorista} = filtrosAplicados;
    // Mantém a opção visível se o último lançamento do motorista sair da lista.
    if (motoristaAplicado && !nomesFiltro.has(motoristaAplicado)) {
      nomesFiltro.set(motoristaAplicado, motoristas.get(motoristaAplicado) || nomeMotorista || motoristaAplicado);
    }
    filtro.innerHTML = '<option value="">Todos</option>' + [...nomesFiltro].sort((a, b) => nomeBR.compare(a[1], b[1])).map(([id, nome]) => `<option value="${esc(id)}">${esc(nome)}</option>`).join('');
    filtro.value = nomesFiltro.has(filtroAtual) ? filtroAtual : '';
    renderLista(registros);
  }
  const registrosFiltrados = registros => filtrosAplicados.dataForaDoMes ? [] : filtrarLancamentos(registros, filtrosAplicados);
  const valorDoLancamento = (r, rate) => ativa(r) ? (rate > 0 ? r.dias.length * rate : null) : r.valorCanceladoCentavos;
  function exportarConsulta(formato) {
    if (!habilitado() || !pronto() || ocupado || erroLeitura || painel()?.hidden) return;
    const visiveis = registrosFiltrados(registrosDoMes());
    if (!visiveis.length) return;
    const {motorista, nomeMotorista, status, inicio, fim} = filtrosAplicados;
    const filtro = [motorista && `Motorista: ${nomeMotorista || 'selecionado'}`, status && `Status: ${status}`,
      inicio && `A partir de ${dataBR(inicio)}`, fim && `Até ${dataBR(fim)}`].filter(Boolean).join(' | ') || 'Nenhum';
    const linhas = visiveis.map(r => ({motorista:r.motorista, dias:r.dias.length, datas:r.dias.map(dataBR).join(', '),
      valorCentavos:valorDoLancamento(r, baseValor), status:r.status}));
    const tipo = formato === 'excel' ? 'Excel' : 'PDF';
    try {
      root.FMMobilidadeExportacao[formato]({competencia:mes, filtro, linhas});
      el('mb_aviso_lista').textContent = `Arquivo ${tipo} gerado.`;
    } catch (err) {
      console.error('Exportação de Mobilidade:', err);
      el('mb_aviso_lista').textContent = `Não foi possível gerar o ${tipo}. Recarregue a página e tente novamente.`;
    }
  }
  function renderLista(registros, novoId) {
    const {motorista, status, inicio, fim, dataForaDoMes} = filtrosAplicados;
    const comFiltro = motorista || status || inicio || fim;
    const intervaloInvertido = inicio && fim && inicio > fim;
    // A tabela acompanha a ordem do cadastro, sem alterar a ordem das exportações.
    const visiveis = registrosFiltrados(lancamentos(lista(), mes));
    el('mb_filtro_info').textContent = dataForaDoMes ? 'Informe Datas Dentro Da Competência.' : intervaloInvertido ? 'A Data Final Deve Ser Igual Ou Posterior À Data Inicial.' : comFiltro && pronto() ? `Exibindo ${visiveis.length} De ${registros.length} Lançamentos.` : '';
    const rate = baseValor;
    const desligado = desativado(!pronto() || ocupado);
    el('mb_exportar_excel').disabled = el('mb_exportar_pdf').disabled = !pronto() || ocupado || erroLeitura || !visiveis.length;
    const pager = root.FMDiariasPaginacao;
    const barra = el('mb_paginas');
    const chave = JSON.stringify([mes, motorista, status, inicio, fim, dataForaDoMes]);
    const paginas = Math.max(1, Math.ceil(visiveis.length / (pager?.porPagina || 15)));
    const mostrarNovo = Boolean(novoId && visiveis.some(r => r._rid === novoId));
    const pagina = mostrarNovo ? paginas : barra?.chave === chave ? Math.min(barra.pagina || 1, paginas) : 1;
    if (barra) {
      barra.chave = chave;
      barra.pagina = pagina;
      pager?.montar(barra, pagina, paginas, destino => { barra.pagina = destino; renderLista(registros); });
    }
    el('mb_lista').innerHTML = (pager ? visiveis.slice((pagina - 1) * pager.porPagina, pagina * pager.porPagina) : visiveis).map(r => {
      const id = esc(r._rid), ativo = ativa(r);
      const valorCentavos = valorDoLancamento(r, rate);
      const valor = valorCentavos == null ? 'Sem Valor Definido' : dinheiro(valorCentavos);
      const data = r.dias.map(dataBR).join(', ');
      const status = ativo ? `<select class="form-select form-select-sm fm-status-rapido fm-status-plantao fm-status-cor-${statusCor[r.status]}" data-mb-status="${id}" aria-label="Status de ${esc(r.motorista)} em ${esc(data)}" data-enter-ignore${desligado}>${situacoes.map(s => `<option value="${esc(s)}"${s === r.status ? ' selected' : ''}${desativado(!rate && s === 'Pago' && s !== r.status)}>${s}</option>`).join('')}</select>` : '<span class="badge text-bg-secondary">Cancelado</span>';
      const acoesAtivo = ativo ? `<button type="button" class="btn btn-sm btn-outline-primary" data-mb-acao="editar" data-id="${id}"${desligado}>Editar</button><button type="button" class="btn btn-sm btn-outline-danger" data-mb-acao="cancelar" data-id="${id}"${desligado}>Cancelar Lançamento</button>` : '';
      const acoes = r.status !== 'Pago' ? `<div class="d-flex flex-wrap gap-2">${acoesAtivo}<button type="button" class="btn btn-sm btn-outline-danger" data-mb-acao="excluir" data-id="${id}"${desligado}>Excluir</button></div>` : '—';
      return `<tr><td>${esc(r.motorista)}</td><td><strong>${r.dias.length} ${r.dias.length === 1 ? 'Dia' : 'Dias'}</strong><div class="small text-muted">${esc(data)}</div></td><td class="text-nowrap">${valor}</td><td>${status}</td><td>${acoes}</td></tr>`;
    }).join('') || `<tr><td colspan="5">${!pronto() ? 'Dados Ainda Não Confirmados Pelo Banco.' : comFiltro || dataForaDoMes ? 'Nenhum Lançamento Para Os Filtros Selecionados.' : 'Nenhum Lançamento Nesta Competência.'}</td></tr>`;
    return mostrarNovo;
  }
  function registro(id) { return lancamentos(lista(), mes).find(r => r._rid === id); }
  async function gravar(op, sucesso, depois, naLista = false) {
    if (!habilitado() || !pronto() || ocupado) { render(); return; }
    const atual = versaoSessao;
    const listaAntes = db.mobilidade;
    const operacao = {...op, mes, agora:new Date().toISOString()};
    const noFormulario = op.acao === 'salvar';
    const informar = (texto, cor) => {
      aviso(texto, naLista, noFormulario);
      if (noFormulario && typeof statusNuvem === 'function') statusNuvem(texto, cor);
    };
    ocupado = true; render(); informar('Salvando no banco de dados…', '#0d6efd');
    try {
      const ref = dbCloud.collection('frota').doc('mobilidade');
      const resultado = await dbCloud.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (atual !== versaoSessao || !habilitado()) return {mensagem:'Entre no sistema para salvar a alteração.'};
        const dados = snap.data()?.dados;
        if (snap.exists && !Array.isArray(dados)) return {mensagem:'Não foi possível ler os lançamentos no banco. Nenhum dado foi alterado.'};
        const anterior = dados || [];
        const r = aplicar(anterior, operacao);
        if (r.dados && r.dados !== anterior) tx.set(ref, {dados:r.dados, atualizadoEm:operacao.agora}, {merge:true});
        return r;
      });
      if (atual !== versaoSessao || !habilitado()) return;
      if (resultado.mensagem) {
        informar(noFormulario ? 'Lançamento não salvo. ' + resultado.mensagem : resultado.mensagem, '#dc3545');
        return;
      }
      // Mostra o resultado confirmado mesmo se o listener ainda não o recebeu.
      // Se ele já atualizou o módulo, não sobrescreve a leitura mais recente.
      if (db.mobilidade === listaAntes) db.mobilidade = resultado.dados;
      depois?.();
      let foraFiltro = false;
      if (noFormulario && !op.id && op.novoId && mes === operacao.mes && el('mb_paginas')) {
        foraFiltro = !renderLista(registrosDoMes(), op.novoId);
      }
      informar(foraFiltro ? 'Lançamento salvo, mas não aparece nos filtros atuais.' : sucesso, '#198754');
    } catch (err) {
      if (atual !== versaoSessao) return;
      console.error('Mobilidade:', err);
      informar(err.code === 'permission-denied' ? 'O Banco Não Autorizou Esta Alteração. Confira Seu Acesso Com O Administrador.' : 'Não Foi Possível Confirmar A Alteração No Banco. Confira Sua Conexão E Tente Novamente.', '#dc3545');
    } finally {
      if (atual === versaoSessao) { ocupado = false; render(); }
    }
  }
  function prepararTarifa(e) {
    e.preventDefault();
    const campo = el('mb_valor');
    const valor = centavos(campo.value);
    gravar({acao:'tarifa', valor, baseValor}, 'Valor diário salvo nesta competência.', () => { campo.value = ''; });
  }
  function removerTarifa() {
    if (!baseValor || ocupado || !pronto() || !habilitado()) return;
    const valorAnterior = baseValor;
    pedirConfirmacao('Remover Valor Diário', 'Os Dias Lançados Nesta Competência Serão Mantidos.', 'Remover Valor Diário', () =>
      gravar({acao:'remover-tarifa', baseValor:valorAnterior}, 'Valor Diário Removido. Os Dias Lançados Foram Mantidos.', () => { el('mb_valor').value = ''; }));
  }
  function salvarLancamento(e) {
    e.preventDefault();
    if (!habilitado() || !pronto() || ocupado) return;
    const selecionado = el('mb_motorista').value;
    const motorista = cadastro().find(m => chaveMotorista(m) === selecionado);
    if (!motorista && (!edicao || edicao.motoristaId !== selecionado)) { aviso('Selecione um motorista cadastrado.', false, true); return; }
    const dias = diasSelecionados();
    if (!dias.length) { aviso('Informe ao menos um dia trabalhado.', false, true); return; }
    const lancamentoDiario = !edicao && modoDia();
    const sucesso = edicao ? 'Edição salva e confirmada no banco de dados.' : 'Lançamento salvo e confirmado no banco de dados.';
    return gravar({acao:'salvar', id:edicao?._rid, versao:edicao?._alteradoEm, novoId:edicao ? '' : fmNovoRegistroId(), motoristaId:selecionado, motorista:motorista?.motNome || edicao?.motorista, dias}, sucesso, () => {
      limparEdicao();
      if (lancamentoDiario) {
        el('mb_motorista').value = selecionado;
        el('mb_data').value = '';
        renderPrevia();
      }
    });
  }
  function alterarStatus(e) {
    const s = e.target, r = registro(s.dataset.mbStatus);
    if (!r || !ativa(r) || r.status === s.value) return;
    return gravar({acao:'status', id:r._rid, versao:r._alteradoEm, status:s.value}, 'Status Atualizado.', null, true);
  }
  function executarAcao(e) {
    const b = e.target.closest('[data-mb-acao]');
    if (!b || ocupado || !pronto() || !habilitado()) return;
    const r = registro(b.dataset.id), acao = b.dataset.mbAcao;
    if (!r || r.status === 'Pago' || (!ativa(r) && acao !== 'excluir')) return;
    const aoSalvar = () => { if (edicao?._rid === r._rid) limparEdicao(); };
    const identificacao = `${r.motorista} (${r.dias.map(dataBR).join(', ')})`;
    if (acao === 'editar') {
      edicao = r;
      el('mb_motorista').value = '';
      el('mb_modo').value = r.dias.length === 1 ? 'dia' : 'calendario';
      el('mb_data').value = r.dias.length === 1 ? r.dias[0] : '';
      el('mb_dias').querySelectorAll('input').forEach(c => { c.checked = r.dias.includes(c.value); });
      atualizarModo(); render(); aviso('');
      el('mb_motorista').focus();
    } else if (acao === 'excluir') {
      pedirConfirmacao('Excluir Lançamento', `${identificacao}: O Lançamento Será Retirado Da Lista E Dos Totais. Esta Ação Não Pode Ser Desfeita.`, 'Excluir Lançamento', () =>
        gravar({acao, id:r._rid, versao:r._alteradoEm}, 'Lançamento Excluído.', aoSalvar, true));
    } else if (acao === 'cancelar') {
      pedirConfirmacao('Cancelar Lançamento', `${identificacao}: O Lançamento Ficará No Histórico E Sairá Dos Totais.`, 'Cancelar Lançamento', () =>
        gravar({acao, id:r._rid, versao:r._alteradoEm}, 'Lançamento Cancelado E Mantido No Histórico.', aoSalvar, true));
    }
  }
  api.abrir = function () {
    if (!habilitado() || !painel()) return;
    montar();
    if (!mes) {
      mes = hojeLocal().slice(0, 7);
      el('mb_mes').value = mes;
      prepararDatas();
      limparEdicao();
    } else render();
  };
  api.render = render;
  api.erroLeitura = function (erro) { erroLeitura = erro; render(); };
  api.limparSessao = function () {
    fecharConfirmacao();
    versaoSessao++; mes = ''; edicao = null; baseValor = -1; ocupado = erroLeitura = false;
    filtrosAplicados = {};
    if (painel()) painel().replaceChildren();
  };
})(typeof window !== 'undefined' ? window : globalThis);
