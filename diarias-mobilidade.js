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
  function diasDoMes(mes) {
    if (!mesValido(mes)) return [];
    const fim = new Date(mes + '-01T12:00:00Z');
    fim.setUTCMonth(fim.getUTCMonth() + 1, 0);
    return Array.from({length:fim.getUTCDate()}, (_, i) => mes + '-' + String(i + 1).padStart(2, '0'));
  }
  function totais(lista, mes) {
    const rate = tarifa(lista, mes)?.valorCentavos || 0;
    const t = {'Pendente':0, 'Enviadas RH':0, 'Pago':0, dias:0, total:0, aPagar:0};
    for (const r of lancamentos(lista, mes).filter(ativa)) {
      const valor = r.dias.length * rate;
      t.dias += r.dias.length;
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
    if (op.acao === 'tarifa') {
      if (!Number.isSafeInteger(op.valor) || op.valor <= 0 || op.valor > 99999999) return falha('Informe um valor diário entre R$ 0,01 e R$ 999.999,99.');
      if ((rate?.valorCentavos || 0) !== op.baseValor) return falha('O valor do mês foi atualizado. Confira o valor atual antes de salvar novamente.');
      if (rate?.valorCentavos === op.valor) return {dados:lista};
      if (regs.some(r => r.status === 'Pago' || r.status === 'Enviadas RH')) return falha('O valor diário só pode ser alterado quando não há lançamentos pagos ou enviados ao RH neste mês.');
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
      if (!rate && op.status !== 'Pendente') return falha('Defina o valor diário antes de enviar ao RH ou marcar como pago.');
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
  const api = {centavos, diasDoMes, totais, aplicar};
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
  let mes = '', edicao = null, baseValor = 0, ocupado = false, erroLeitura = false, versaoSessao = 0;
  const aviso = texto => { el('mb_aviso').textContent = texto; };
  const desativado = v => v ? ' disabled' : '';

  function montar() {
    if (el('mb_mes')) return;
    painel().innerHTML = `
      <p class="text-muted">Registre os dias trabalhados para calcular o auxílio-combustível. Esta aba não realiza pagamentos nem lança custos automaticamente.</p>
      <div id="mb_aviso" class="small mb-3" role="status" aria-live="polite"></div>
      <div class="glass-container">
        <h4>Competência e valor diário</h4>
        <div class="row g-3 align-items-end">
          <div class="col-12 col-sm-5 col-lg-3"><label class="form-label" for="mb_mes">Competência</label><input type="month" class="form-control" id="mb_mes" required></div>
          <div class="col"><form id="mb_tarifa_form"><div class="row g-2 align-items-end">
            <div class="col-12 col-sm-6 col-lg-5"><label class="form-label" for="mb_valor">Valor por dia (R$) <span class="text-muted">· opcional para lançar dias</span></label><input id="mb_valor" class="form-control" inputmode="decimal" placeholder="Ex.: 25,00" maxlength="16" required aria-describedby="mb_valor_ajuda"></div>
            <div class="col-auto"><button id="mb_tarifa_salvar" class="btn btn-primary" type="submit">Salvar valor diário</button></div>
          </div></form></div>
        </div>
        <div id="mb_valor_ajuda" class="small text-muted mt-2"></div>
      </div>
      <form id="mb_form" class="glass-container" aria-labelledby="mb_titulo">
        <h4 id="mb_titulo">Novo lançamento</h4>
        <fieldset id="mb_campos">
          <div class="row g-3">
            <div class="col-12 col-lg-5"><label class="form-label" for="mb_motorista">Motorista</label><select id="mb_motorista" class="form-select" required></select></div>
            <div class="col-12 col-sm-6 col-lg-4"><label class="form-label" for="mb_modo">Como lançar</label><select id="mb_modo" class="form-select"><option value="dia">Dia a dia</option><option value="calendario">Vários dias (calendário)</option></select></div>
            <div id="mb_data_campo" class="col-12 col-sm-6 col-lg-3"><label class="form-label" for="mb_data">Data trabalhada</label><input id="mb_data" type="date" class="form-control" required></div>
            <fieldset id="mb_calendario" class="col-12" hidden><legend class="form-label fs-6">Dias trabalhados</legend><div id="mb_dias" class="d-grid gap-2" style="grid-template-columns:repeat(7,minmax(0,1fr));max-width:36rem"></div></fieldset>
          </div>
          <div id="mb_previa" class="small fw-semibold mt-3" aria-live="polite"></div>
          <div class="d-flex flex-wrap justify-content-end gap-2 mt-3"><button type="button" id="mb_descartar" class="btn btn-outline-secondary" hidden>Cancelar edição</button><button type="submit" class="btn btn-success">Salvar lançamento</button></div>
        </fieldset>
      </form>
      <div id="mb_totais" class="row g-3 mb-3"></div>
      <details id="mb_resumo_motoristas" class="glass-container" hidden><summary class="fw-semibold">Resumo por motorista</summary><ul id="mb_resumo_lista" class="mb-0 mt-2"></ul></details>
      <div class="glass-container"><h4>Lançamentos da competência</h4><div class="table-responsive"><table class="table align-middle" data-sem-relatorio>
        <thead><tr><th>Motorista</th><th>Dias trabalhados</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead><tbody id="mb_lista"></tbody>
      </table></div></div>`;
    el('mb_mes').addEventListener('change', trocarMes);
    el('mb_modo').addEventListener('change', atualizarModo);
    el('mb_data').addEventListener('input', renderPrevia);
    el('mb_dias').addEventListener('change', renderPrevia);
    el('mb_tarifa_form').addEventListener('submit', prepararTarifa);
    el('mb_form').addEventListener('submit', salvarLancamento);
    el('mb_descartar').addEventListener('click', () => { limparEdicao(); aviso('Edição descartada.'); });
    el('mb_lista').addEventListener('change', alterarStatus);
    el('mb_lista').addEventListener('click', executarAcao);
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
    const resumo = baseValor > 0 ? dinheiro(n * baseValor) : 'Valor diário ainda não definido';
    el('mb_previa').textContent = `${n} ${n === 1 ? 'dia selecionado' : 'dias selecionados'} · ${resumo}`;
  }
  function prepararDatas() {
    const dias = diasDoMes(mes);
    el('mb_data').min = dias[0];
    el('mb_data').max = dias[dias.length - 1];
    montarDias();
  }
  function limparEdicao() {
    edicao = null;
    el('mb_motorista').value = '';
    const hoje = hojeLocal();
    el('mb_data').value = hoje.startsWith(mes + '-') ? hoje : '';
    el('mb_dias').querySelectorAll('input:checked').forEach(c => { c.checked = false; });
    atualizarModo();
    render();
  }
  function trocarMes() {
    const novo = el('mb_mes').value;
    if (!mesValido(novo)) { el('mb_mes').value = mes; return; }
    if (novo === mes) return;
    mes = novo;
    baseValor = -1;
    prepararDatas();
    limparEdicao();
    aviso('');
  }
  function render() {
    if (!el('mb_mes') || painel().hidden || !habilitado()) return;
    const rate = tarifa(lista(), mes)?.valorCentavos || 0;
    if (rate !== baseValor) {
      baseValor = rate;
      el('mb_valor').value = rate ? (rate / 100).toFixed(2).replace('.', ',') : '';
    }
    const registros = lancamentos(lista(), mes).slice().sort((a, b) => Number(!ativa(a)) - Number(!ativa(b)) || nomeBR.compare(a.motorista, b.motorista) || a.dias[0].localeCompare(b.dias[0]));
    const travado = registros.some(r => r.status === 'Pago' || r.status === 'Enviadas RH');
    const podeGravar = pronto() && !ocupado;
    el('mb_mes').disabled = ocupado;
    el('mb_campos').disabled = !podeGravar;
    el('mb_valor').disabled = el('mb_tarifa_salvar').disabled = !podeGravar || travado;
    el('mb_valor_ajuda').textContent = erroLeitura ? 'Não foi possível carregar a Mobilidade no banco. Confira o acesso ou recarregue a página.' : !pronto() ? 'Aguardando carregamento do banco e do cadastro de motoristas…' : travado ? 'O valor do mês fica bloqueado quando há lançamentos enviados ao RH ou pagos.' : rate ? 'O mesmo valor se aplica a todos os motoristas deste mês.' : 'Você pode lançar os dias agora e definir depois o valor diário, que será igual para todos deste mês. O valor é necessário apenas para enviar ao RH ou marcar como pago.';
    el('mb_titulo').textContent = edicao ? 'Editar lançamento' : 'Novo lançamento';
    el('mb_descartar').hidden = !edicao;
    const sel = el('mb_motorista'), escolhido = sel.value || edicao?.motoristaId || '';
    const motoristas = new Map(cadastro().map(m => [chaveMotorista(m), m.motNome]));
    const historico = edicao && !motoristas.has(edicao.motoristaId);
    sel.innerHTML = '<option value="">Selecione um motorista cadastrado</option>' +
      [...motoristas].map(([id, nome]) => `<option value="${esc(id)}">${esc(nome)}</option>`).join('') +
      (historico ? `<option value="${esc(edicao.motoristaId)}">${esc(edicao.motorista)} (não está no cadastro)</option>` : '');
    sel.value = escolhido;
    renderPrevia();
    const t = totais(lista(), mes);
    const totalEmReais = c => rate ? dinheiro(c) : 'Sem valor definido';
    el('mb_totais').innerHTML = [['Dias trabalhados',t.dias], ['Pendente',totalEmReais(t.Pendente)], ['Enviadas RH',totalEmReais(t['Enviadas RH'])], ['Pago',totalEmReais(t.Pago)], ['Total a pagar',totalEmReais(t.aPagar)], ['Total do mês',totalEmReais(t.total)]].map(([nome, valor]) => `<div class="col-6 col-lg-4 col-xl-2"><div class="stat-card h-100"><h6>${nome}</h6><h4>${esc(valor)}</h4></div></div>`).join('');
    const porMotorista = new Map();
    for (const r of registros.filter(ativa)) {
      const resumo = porMotorista.get(r.motoristaId) || {nome:motoristas.get(r.motoristaId) || r.motorista, dias:0};
      resumo.dias += r.dias.length;
      porMotorista.set(r.motoristaId, resumo);
    }
    el('mb_resumo_motoristas').hidden = !porMotorista.size;
    el('mb_resumo_lista').innerHTML = [...porMotorista.values()].map(({nome, dias}) => `<li>${esc(nome)}: ${dias} ${dias === 1 ? 'dia' : 'dias'} · ${totalEmReais(dias * rate)}</li>`).join('');
    el('mb_lista').innerHTML = registros.map(r => {
      const id = esc(r._rid), desligado = desativado(!podeGravar), ativo = ativa(r);
      const valor = ativo ? totalEmReais(r.dias.length * rate) : r.valorCanceladoCentavos == null ? 'Sem valor definido' : dinheiro(r.valorCanceladoCentavos);
      const data = r.dias.map(dataBR).join(', ');
      const status = ativo ? `<select class="form-select form-select-sm fm-status-rapido fm-status-plantao fm-status-cor-${statusCor[r.status]}" data-mb-status="${id}" aria-label="Status de ${esc(r.motorista)} em ${esc(data)}"${desligado}>${situacoes.map(s => `<option value="${esc(s)}"${s === r.status ? ' selected' : ''}${desativado(!rate && s !== 'Pendente')}>${s}</option>`).join('')}</select>` : '<span class="badge text-bg-secondary">Cancelado</span>';
      const acoesAtivo = ativo ? `<button type="button" class="btn btn-sm btn-outline-primary" data-mb-acao="editar" data-id="${id}"${desligado}>Editar</button><button type="button" class="btn btn-sm btn-outline-danger" data-mb-acao="cancelar" data-id="${id}"${desligado}>Cancelar lançamento</button>` : '';
      const acoes = r.status !== 'Pago' ? `<div class="d-flex flex-wrap gap-2">${acoesAtivo}<button type="button" class="btn btn-sm btn-outline-danger" data-mb-acao="excluir" data-id="${id}"${desligado}>Excluir</button></div>` : '—';
      return `<tr><td>${esc(r.motorista)}</td><td><strong>${r.dias.length} ${r.dias.length === 1 ? 'dia' : 'dias'}</strong><div class="small text-muted">${esc(data)}</div></td><td class="text-nowrap">${valor}</td><td>${status}</td><td>${acoes}</td></tr>`;
    }).join('') || `<tr><td colspan="5">${pronto() ? 'Nenhum lançamento nesta competência.' : 'Dados ainda não confirmados pelo banco.'}</td></tr>`;
  }
  function registro(id) { return lancamentos(lista(), mes).find(r => r._rid === id); }
  async function gravar(op, sucesso, depois) {
    if (!habilitado() || !pronto() || ocupado) { render(); return; }
    const atual = versaoSessao;
    const operacao = {...op, mes, agora:new Date().toISOString()};
    ocupado = true; render(); aviso('Salvando no banco…');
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
      if (atual !== versaoSessao) return;
      if (resultado.mensagem) { aviso(resultado.mensagem); return; }
      depois?.();
      aviso(sucesso);
    } catch (err) {
      if (atual !== versaoSessao) return;
      console.error('Mobilidade:', err);
      aviso(err.code === 'permission-denied' ? 'O banco não autorizou esta alteração. Confira seu acesso com o administrador.' : 'Não foi possível confirmar a alteração no banco. Confira sua conexão e tente novamente.');
    } finally {
      if (atual === versaoSessao) { ocupado = false; render(); }
    }
  }
  function prepararTarifa(e) {
    e.preventDefault();
    const valor = centavos(el('mb_valor').value);
    gravar({acao:'tarifa', valor, baseValor}, 'Valor diário salvo nesta competência.');
  }
  function salvarLancamento(e) {
    e.preventDefault();
    if (!habilitado() || !pronto() || ocupado) return;
    const selecionado = el('mb_motorista').value;
    const motorista = cadastro().find(m => chaveMotorista(m) === selecionado);
    if (!motorista && (!edicao || edicao.motoristaId !== selecionado)) { aviso('Selecione um motorista cadastrado.'); return; }
    const dias = diasSelecionados();
    if (!dias.length) { aviso('Informe ao menos um dia trabalhado.'); return; }
    const lancamentoDiario = !edicao && modoDia();
    gravar({acao:'salvar', id:edicao?._rid, versao:edicao?._alteradoEm, novoId:edicao ? '' : fmNovoRegistroId(), motoristaId:selecionado, motorista:motorista?.motNome || edicao?.motorista, dias}, 'Lançamento salvo.', () => {
      limparEdicao();
      if (lancamentoDiario) {
        el('mb_motorista').value = selecionado;
        el('mb_data').value = '';
      }
    });
  }
  function alterarStatus(e) {
    const s = e.target, r = registro(s.dataset.mbStatus);
    if (!r || !ativa(r) || r.status === s.value) return;
    gravar({acao:'status', id:r._rid, versao:r._alteradoEm, status:s.value}, 'Status atualizado.');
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
      if (root.confirm(`Excluir definitivamente o lançamento de ${identificacao}? Ele será retirado da lista e dos totais. Esta ação não pode ser desfeita.`)) {
        gravar({acao:'excluir', id:r._rid, versao:r._alteradoEm}, 'Lançamento excluído.', aoSalvar);
      }
    } else if (acao === 'cancelar' && root.confirm(`Cancelar o lançamento de ${identificacao}? Ele ficará no histórico e sairá dos totais.`)) {
      gravar({acao:'cancelar', id:r._rid, versao:r._alteradoEm}, 'Lançamento cancelado e mantido no histórico.', aoSalvar);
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
    versaoSessao++; mes = ''; edicao = null; baseValor = -1; ocupado = erroLeitura = false;
    if (painel()) painel().replaceChildren();
  };
})(typeof window !== 'undefined' ? window : globalThis);
